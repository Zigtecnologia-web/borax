use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};
use tauri::{ipc::Channel, State};

enum Signal {
    Permission(bool),
    Text(String, bool),
    Failed,
    Stop,
    Cancel,
}
const CANCELLED: &str = "Ditado cancelado.";
const EMPTY: &str = "Não reconheci a fala. Tente novamente.";
const BUSY: &str = "O microfone já está em uso pelo ditado.";

#[derive(Default)]
pub struct Microphone(Mutex<Option<(u32, mpsc::Sender<Signal>)>>);
impl Microphone {
    fn begin(&self, id: u32) -> Result<(mpsc::Sender<Signal>, mpsc::Receiver<Signal>), String> {
        let mut slot = self.0.lock().map_err(|_| BUSY)?;
        if id == 0 || slot.is_some() {
            return Err(BUSY.into());
        }
        let (tx, rx) = mpsc::channel();
        *slot = Some((id, tx.clone()));
        Ok((tx, rx))
    }
    fn signal(&self, id: Option<u32>, signal: Signal) {
        if let Ok(slot) = self.0.lock() {
            if let Some((active, tx)) = slot.as_ref() {
                if id.is_none() || id == Some(*active) {
                    let _ = tx.send(signal);
                }
            }
        }
    }
    pub fn cancel(&self) {
        self.signal(None, Signal::Cancel)
    }
}

#[tauri::command]
pub fn stop_dictation(mic: State<'_, Microphone>, id: u32, cancel: bool) {
    mic.signal(Some(id), if cancel { Signal::Cancel } else { Signal::Stop });
}

#[tauri::command]
pub async fn dictate(
    mic: State<'_, Microphone>,
    id: u32,
    updates: Channel<String>,
) -> Result<String, String> {
    let (tx, rx) = mic.begin(id)?;
    let result = tauri::async_runtime::spawn_blocking(move || record(tx, rx, updates)).await;
    *mic.0.lock().map_err(|_| BUSY)? = None;
    result.map_err(|_| "Falha ao iniciar o ditado.")?
}

fn listen(
    rx: &mpsc::Receiver<Signal>,
    mut update: impl FnMut(String) -> bool,
    mut stop: impl FnMut(),
) -> Result<String, String> {
    let mut text = String::new();
    let mut deadline = Instant::now() + Duration::from_secs(60);
    let mut finishing = false;
    if !update(String::new()) {
        return Err(CANCELLED.into());
    }
    loop {
        match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok(Signal::Text(value, done)) => {
                if !value.trim().is_empty() {
                    text = value;
                }
                if done {
                    break;
                }
                if !update(text.clone()) {
                    return Err(CANCELLED.into());
                }
            }
            Ok(Signal::Stop) | Err(mpsc::RecvTimeoutError::Timeout) => {
                if finishing {
                    break;
                }
                stop();
                finishing = true;
                deadline = Instant::now() + Duration::from_secs(3);
            }
            Ok(Signal::Failed) => break,
            _ => return Err(CANCELLED.into()),
        }
    }
    if text.is_empty() {
        Err(EMPTY.into())
    } else {
        Ok(text)
    }
}

#[cfg(not(target_os = "macos"))]
fn record(
    _: mpsc::Sender<Signal>,
    _: mpsc::Receiver<Signal>,
    _: Channel<String>,
) -> Result<String, String> {
    Err("Ditado disponível apenas no macOS.".into())
}

#[cfg(target_os = "macos")]
fn record(
    tx: mpsc::Sender<Signal>,
    rx: mpsc::Receiver<Signal>,
    updates: Channel<String>,
) -> Result<String, String> {
    use block2::RcBlock;
    use objc2::{rc::autoreleasepool, runtime::Bool, AnyThread};
    use objc2_av_foundation::{AVCaptureDevice, AVMediaTypeAudio};
    use objc2_avf_audio::{AVAudioEngine, AVAudioPCMBuffer, AVAudioTime};
    use objc2_foundation::{NSBundle, NSError, NSLocale, NSString};
    use objc2_speech::{
        SFSpeechAudioBufferRecognitionRequest, SFSpeechRecognitionResult, SFSpeechRecognizer,
        SFSpeechRecognizerAuthorizationStatus as Auth,
    };
    use std::ptr::NonNull;
    let english = crate::i18n::english();
    let missing = if english {
        "Ditado local em inglês indisponível. Ative o Ditado em Inglês (EUA) nos Ajustes do Sistema → Teclado e tente novamente."
    } else {
        "Ditado local indisponível. Ative o Ditado em Português (Brasil) nos Ajustes do Sistema → Teclado e tente novamente."
    };
    const AUDIO: &str = "Microfone indisponível. Confira a entrada em Ajustes do Sistema → Som.";
    let permission = |name: &str| match rx.recv_timeout(Duration::from_secs(90)) {
        Ok(Signal::Permission(true)) => Ok(()),
        Ok(Signal::Permission(false)) => Err(format!(
            "Permita o acesso do BÓRAX em Ajustes do Sistema → Privacidade e Segurança → {name}."
        )),
        _ => Err(CANCELLED.to_string()),
    };
    // TCC terminates applications that request access without usage descriptions.
    for key in [
        "NSMicrophoneUsageDescription",
        "NSSpeechRecognitionUsageDescription",
    ] {
        if NSBundle::mainBundle()
            .objectForInfoDictionaryKey(&NSString::from_str(key))
            .is_none()
        {
            return Err("Abra o aplicativo BÓRAX.app para usar o ditado.".into());
        }
    }
    // Each worker owns its engine and task. Apple copies the blocks. Buffer and
    // recognition result pointers are borrowed only for the duration of a callback.
    autoreleasepool(|_| unsafe {
        let speech = tx.clone();
        SFSpeechRecognizer::requestAuthorization(&RcBlock::new(move |status: Auth| {
            let _ = speech.send(Signal::Permission(status == Auth::Authorized));
        }));
        permission("Reconhecimento de Fala")?;
        let locale = NSLocale::localeWithLocaleIdentifier(&NSString::from_str(if english {
            "en-US"
        } else {
            "pt-BR"
        }));
        let recognizer = SFSpeechRecognizer::initWithLocale(SFSpeechRecognizer::alloc(), &locale)
            .ok_or(missing)?;
        if !recognizer.supportsOnDeviceRecognition() || !recognizer.isAvailable() {
            return Err(missing.into());
        }
        let audio = tx.clone();
        AVCaptureDevice::requestAccessForMediaType_completionHandler(
            AVMediaTypeAudio.ok_or(AUDIO)?,
            &RcBlock::new(move |ok: Bool| {
                let _ = audio.send(Signal::Permission(ok.as_bool()));
            }),
        );
        permission("Microfone")?;
        let engine = AVAudioEngine::new();
        let input = engine.inputNode();
        let format = input.outputFormatForBus(0);
        if format.channelCount() == 0 || format.sampleRate() <= 0.0 {
            return Err(AUDIO.into());
        }
        let request = SFSpeechAudioBufferRecognitionRequest::new();
        request.setRequiresOnDeviceRecognition(true);
        request.setShouldReportPartialResults(true);
        let feed = request.clone();
        let tap = RcBlock::new(
            move |buffer: NonNull<AVAudioPCMBuffer>, _: NonNull<AVAudioTime>| {
                feed.appendAudioPCMBuffer(buffer.as_ref())
            },
        );
        input.installTapOnBus_bufferSize_format_block(0, 1024, None, RcBlock::as_ptr(&tap));
        let callback = RcBlock::new(
            move |result: *mut SFSpeechRecognitionResult, error: *mut NSError| {
                if let Some(value) = result.as_ref() {
                    let _ = tx.send(Signal::Text(
                        value.bestTranscription().formattedString().to_string(),
                        value.isFinal(),
                    ));
                }
                if !error.is_null() {
                    let _ = tx.send(Signal::Failed);
                }
            },
        );
        let task = recognizer.recognitionTaskWithRequest_resultHandler(&request, &callback);
        let mut stopped = false;
        let mut stop = || {
            if !stopped {
                engine.stop();
                input.removeTapOnBus(0);
                request.endAudio();
                stopped = true;
            }
        };
        let result = if rx.try_recv().is_ok() {
            Err(CANCELLED.into())
        } else if engine.startAndReturnError().is_err() {
            Err(AUDIO.into())
        } else {
            listen(&rx, |text| updates.send(text).is_ok(), &mut stop)
        };
        stop();
        task.cancel();
        result
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_recording_and_stale_stop() {
        let mic = Microphone::default();
        assert!(mic.begin(0).is_err());
        let (_, rx) = mic.begin(3).unwrap();
        assert!(mic.begin(4).is_err());
        mic.signal(Some(4), Signal::Stop);
        assert!(rx.try_recv().is_err());
        mic.cancel();
        assert_eq!(listen(&rx, |_| true, || panic!()).unwrap_err(), CANCELLED);
    }
    #[test]
    fn stop_waits_for_final_transcript() {
        let (tx, rx) = mpsc::channel();
        tx.send(Signal::Text("prévia".into(), false)).unwrap();
        tx.send(Signal::Stop).unwrap();
        let mut seen = vec![];
        let result = listen(
            &rx,
            |s| {
                seen.push(s);
                true
            },
            || tx.send(Signal::Text("final".into(), true)).unwrap(),
        );
        assert_eq!(result.unwrap(), "final");
        assert_eq!(seen, ["", "prévia"]);
    }
    #[test]
    fn silence_and_cancellation_never_commit_partial_text() {
        let (tx, rx) = mpsc::channel();
        tx.send(Signal::Failed).unwrap();
        assert_eq!(listen(&rx, |_| true, || {}).unwrap_err(), EMPTY);
        tx.send(Signal::Text("rascunho".into(), false)).unwrap();
        tx.send(Signal::Cancel).unwrap();
        assert_eq!(listen(&rx, |_| true, || {}).unwrap_err(), CANCELLED);
    }
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "consulta suporte de idioma no macOS sem abrir o microfone"]
    fn local_speech_support() {
        use objc2::AnyThread;
        use objc2_foundation::{NSLocale, NSString};
        use objc2_speech::SFSpeechRecognizer;
        let locale = NSLocale::localeWithLocaleIdentifier(&NSString::from_str("pt-BR"));
        unsafe {
            let recognizer =
                SFSpeechRecognizer::initWithLocale(SFSpeechRecognizer::alloc(), &locale).unwrap();
            println!(
                "pt-BR local: {}, disponível: {}",
                recognizer.supportsOnDeviceRecognition(),
                recognizer.isAvailable()
            );
        }
    }
}
