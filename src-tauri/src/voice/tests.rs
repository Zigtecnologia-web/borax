//! Testes do Voice Manager com um provider de teste. Os processos `sh` são
//! reais e isolados; nenhum áudio é produzido.
#![cfg(unix)]

use super::*;
use std::{
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
};

struct Fixture {
    log: PathBuf,
    spoken: Arc<Mutex<Vec<String>>>,
    broken: Arc<AtomicBool>,
    seconds: &'static str,
    /// Atraso ao iniciar, como consultar vozes antes de falar.
    delay: Duration,
}

impl Provider for Fixture {
    fn name(&self) -> &'static str {
        "fixture"
    }
    fn check(&self) -> Result<(), String> {
        if self.broken.load(Ordering::SeqCst) {
            Err("Provider de teste indisponível.".into())
        } else {
            Ok(())
        }
    }
    fn voices(&self) -> Vec<VoiceInfo> {
        Vec::new()
    }
    fn spawn(&self, text: &str, _: &Options) -> Result<Child, String> {
        std::thread::sleep(self.delay);
        self.check()?;
        self.spoken.lock().unwrap().push(text.to_owned());
        let mut cmd = Command::new("sh");
        cmd.args([
            "-c",
            "echo start >> \"$1\"; sleep \"$2\"; echo end >> \"$1\"",
            "sh",
        ])
        .arg(&self.log)
        .arg(self.seconds);
        provider::start(cmd, text)
    }
}

struct Harness {
    voice: Voice,
    spoken: Arc<Mutex<Vec<String>>>,
    broken: Arc<AtomicBool>,
    log: PathBuf,
    _dir: tempfile::TempDir,
}

impl Harness {
    fn new(settings: VoiceSettings, seconds: &'static str) -> Self {
        Self::slow(settings, seconds, Duration::ZERO)
    }
    fn slow(settings: VoiceSettings, seconds: &'static str, delay: Duration) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("speech.log");
        let spoken = Arc::new(Mutex::new(Vec::new()));
        let broken = Arc::new(AtomicBool::new(false));
        let voice = Voice::new(
            Box::new(Fixture {
                log: log.clone(),
                spoken: spoken.clone(),
                broken: broken.clone(),
                seconds,
                delay,
            }),
            settings,
        );
        Self {
            voice,
            spoken,
            broken,
            log,
            _dir: dir,
        }
    }
    fn spoken(&self) -> Vec<String> {
        self.spoken.lock().unwrap().clone()
    }
    fn log(&self) -> Vec<String> {
        std::fs::read_to_string(&self.log)
            .unwrap_or_default()
            .lines()
            .map(str::to_owned)
            .collect()
    }
    /// Aguarda o processo de teste começar de fato a "falar".
    fn started(&self) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !self.log().iter().any(|l| l == "start") {
            assert!(Instant::now() < deadline, "a fala não começou");
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    fn wait(&self, state: State) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while self.voice.status().state != state {
            assert!(
                Instant::now() < deadline,
                "estado {:?}",
                self.voice.status()
            );
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}

impl Drop for Harness {
    fn drop(&mut self) {
        self.voice.shutdown();
    }
}

fn enabled() -> VoiceSettings {
    VoiceSettings {
        enabled: true,
        ..Default::default()
    }
}

fn summary(turn: i64, text: &str) -> String {
    let _ = turn;
    format!("Resposta.\nAUDIO_BRIEF:\n{text}\nEND_AUDIO_BRIEF")
}

fn completed<'a>(turn: i64, text: &'a str) -> AgentEvent<'a> {
    AgentEvent::ResponseCompleted {
        agent: "Claude",
        turn,
        text,
    }
}

#[test]
fn disabled_voice_produces_no_audio_and_keeps_nothing() {
    let h = Harness::new(VoiceSettings::default(), "0");
    let text = summary(1, "Resumo.");
    h.voice.notify(completed(1, &text));
    h.voice.notify(AgentEvent::ApprovalRequired {
        agent: "Codex",
        turn: 2,
        key: "k",
    });
    std::thread::sleep(Duration::from_millis(100));
    assert!(h.spoken().is_empty());
    let status = h.voice.status();
    assert_eq!(status.state, State::Disabled);
    assert!(!status.has_last);
    assert!(h.voice.repeat().is_err());
}

#[test]
fn speaks_one_message_at_a_time() {
    let h = Harness::new(enabled(), "0.15");
    let texts: Vec<_> = (1..=3)
        .map(|i| summary(i, &format!("Resumo {i}.")))
        .collect();
    for (i, text) in texts.iter().enumerate() {
        h.voice.notify(completed(i as i64 + 1, text));
    }
    std::thread::sleep(Duration::from_millis(50));
    h.wait(State::Idle);
    assert_eq!(h.spoken(), ["Resumo 1.", "Resumo 2.", "Resumo 3."]);
    assert_eq!(h.log(), ["start", "end", "start", "end", "start", "end"]);
}

#[test]
fn approval_interrupts_a_summary() {
    let h = Harness::new(enabled(), "0.6");
    let text = summary(1, "Resumo longo.");
    h.voice.notify(completed(1, &text));
    h.wait(State::Speaking);
    h.started();
    h.voice.notify(AgentEvent::ApprovalRequired {
        agent: "Claude",
        turn: 2,
        key: "1-x",
    });
    h.wait(State::Idle);
    assert_eq!(
        h.spoken(),
        ["Resumo longo.", "Claude precisa da sua aprovação."]
    );
    // A primeira fala foi encerrada antes do fim.
    assert_eq!(h.log(), ["start", "start", "end"]);
}

#[test]
fn disabling_stops_speech_and_clears_the_queue() {
    let h = Harness::new(enabled(), "0.6");
    let texts: Vec<_> = (1..=3)
        .map(|i| summary(i, &format!("Resumo {i}.")))
        .collect();
    for (i, text) in texts.iter().enumerate() {
        h.voice.notify(completed(i as i64 + 1, text));
    }
    h.wait(State::Speaking);
    h.started();
    let status = h.voice.apply(VoiceSettings::default()).unwrap();
    assert_eq!(status.state, State::Disabled);
    assert_eq!(status.queued, 0);
    std::thread::sleep(Duration::from_millis(800));
    assert_eq!(h.spoken(), ["Resumo 1."]);
    assert_eq!(h.log(), ["start"]);
    // Reabilitar não recupera nada do que estava pendente.
    h.voice.apply(enabled()).unwrap();
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(h.spoken().len(), 1);
}

#[test]
fn mute_suspends_without_replaying_on_resume() {
    let h = Harness::new(enabled(), "0");
    let muted = VoiceSettings {
        muted: true,
        ..enabled()
    };
    assert_eq!(h.voice.apply(muted.clone()).unwrap().state, State::Muted);
    let first = summary(1, "Primeiro.");
    let second = summary(2, "Segundo.");
    h.voice.notify(completed(1, &first));
    h.voice.notify(completed(2, &second));
    assert!(h.voice.repeat().is_err());
    h.voice.apply(enabled()).unwrap();
    std::thread::sleep(Duration::from_millis(150));
    assert!(h.spoken().is_empty(), "nada acumulado durante o silêncio");
    let status = h.voice.status();
    assert!(status.has_last);
    h.voice.repeat().unwrap();
    h.wait(State::Idle);
    assert_eq!(h.spoken(), ["Segundo."]);
}

#[test]
fn duplicates_and_disabled_categories_are_ignored() {
    let h = Harness::new(
        VoiceSettings {
            read_questions: false,
            ..enabled()
        },
        "0",
    );
    for _ in 0..3 {
        h.voice.notify(AgentEvent::ApprovalRequired {
            agent: "Codex",
            turn: 7,
            key: "1-a",
        });
    }
    h.voice.notify(AgentEvent::QuestionPending {
        agent: "Codex",
        turn: 7,
        key: "2-b",
        question: Some("Qual banco?"),
    });
    // Sem AUDIO_BRIEF e sem leitura de resultados, a resposta não é lida.
    h.voice
        .notify(completed(8, "Resposta inteira que não deve ser narrada."));
    std::thread::sleep(Duration::from_millis(100));
    h.wait(State::Idle);
    assert_eq!(h.spoken(), ["Codex precisa da sua aprovação."]);
}

#[test]
fn manual_mode_keeps_the_message_for_play() {
    let h = Harness::new(
        VoiceSettings {
            auto_speak: false,
            ..enabled()
        },
        "0",
    );
    let text = summary(1, "Disponível para ouvir.");
    h.voice.notify(completed(1, &text));
    std::thread::sleep(Duration::from_millis(100));
    assert!(h.spoken().is_empty());
    h.voice.repeat().unwrap();
    h.wait(State::Idle);
    h.voice.repeat().unwrap();
    h.wait(State::Idle);
    assert_eq!(
        h.spoken(),
        ["Disponível para ouvir.", "Disponível para ouvir."]
    );
}

#[test]
fn provider_failure_is_reported_and_recoverable() {
    let h = Harness::new(enabled(), "0");
    h.broken.store(true, Ordering::SeqCst);
    let failed = AgentEvent::ExecutionFailed {
        agent: "Claude",
        turn: 3,
    };
    h.voice.notify(failed);
    h.wait(State::Error);
    assert!(h.voice.status().problem.is_some());
    assert!(h.voice.test().is_err());
    h.broken.store(false, Ordering::SeqCst);
    assert_eq!(h.voice.retry().state, State::Idle);
    h.voice.test().unwrap();
    h.wait(State::Idle);
    assert_eq!(h.spoken(), ["A leitura por voz do BÓRAX está funcionando."]);
}

#[test]
fn questions_are_read_only_when_short() {
    let s = enabled();
    let now = Instant::now();
    let short = AgentEvent::QuestionPending {
        agent: "Claude",
        turn: 1,
        key: "a",
        question: Some("Qual **banco** usar?"),
    };
    assert_eq!(
        short.utterance(&s, now).unwrap().text,
        "Claude pergunta: Qual banco usar?"
    );
    let long_text = "palavra ".repeat(40);
    let long = AgentEvent::QuestionPending {
        agent: "Claude",
        turn: 1,
        key: "b",
        question: Some(&long_text),
    };
    assert_eq!(
        long.utterance(&s, now).unwrap().text,
        "Claude está aguardando sua resposta."
    );
    let done = completed(2, "Sem resumo.");
    let results = VoiceSettings {
        read_execution_results: true,
        ..enabled()
    };
    assert_eq!(
        done.utterance(&results, now).unwrap().text,
        "Claude concluiu a tarefa."
    );
}

#[test]
fn agent_instructions_follow_the_settings() {
    assert_eq!(agent_instructions(&VoiceSettings::default()), None);
    assert_eq!(
        agent_instructions(&VoiceSettings {
            read_summaries: false,
            ..enabled()
        }),
        None
    );
    let text = agent_instructions(&enabled()).unwrap();
    assert!(
        text.contains("AUDIO_BRIEF:") && text.contains("END_AUDIO_BRIEF") && text.contains("pt-BR")
    );
}

#[test]
fn validates_settings_at_the_boundary() {
    assert!(enabled().validate().is_ok());
    for bad in [
        VoiceSettings {
            speaking_rate: 3.0,
            ..enabled()
        },
        VoiceSettings {
            volume: -0.1,
            ..enabled()
        },
        VoiceSettings {
            voice: "-o /tmp/x".into(),
            ..enabled()
        },
        VoiceSettings {
            voice: "a;b".into(),
            ..enabled()
        },
        VoiceSettings {
            language: "português".into(),
            ..enabled()
        },
    ] {
        assert!(bad.validate().is_err(), "{bad:?}");
    }
    let raw = serde_json::json!({"enabled": true, "voice": "Eddy (Português (Brasil))"});
    let parsed: VoiceSettings = serde_json::from_value(raw).unwrap();
    assert!(parsed.validate().is_ok() && parsed.read_summaries);
    assert!(serde_json::from_value::<VoiceSettings>(serde_json::json!({"unknown": 1})).is_err());
}

#[test]
fn settings_persist_after_reopening() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("voice.sqlite3");
    let store = crate::storage::Store::open(&path).unwrap();
    assert_eq!(load(&store), VoiceSettings::default());
    let saved = VoiceSettings {
        muted: true,
        speaking_rate: 1.25,
        ..enabled()
    };
    persist(&store, &saved).unwrap();
    drop(store);
    let store = crate::storage::Store::open(&path).unwrap();
    assert_eq!(load(&store), saved);
    // Um valor corrompido volta ao padrão seguro, com a voz desabilitada.
    store
        .write_value(STORE_KEY, "{\"enabled\":true,\"speakingRate\":9}")
        .unwrap();
    assert_eq!(load(&store), VoiceSettings::default());
}

#[test]
fn slow_provider_never_blocks_agent_events() {
    let h = Harness::slow(enabled(), "0.3", Duration::from_millis(400));
    let first = summary(1, "Primeiro.");
    h.voice.notify(completed(1, &first));
    h.wait(State::Speaking);
    let started = Instant::now();
    h.voice.notify(AgentEvent::QuestionPending {
        agent: "Codex",
        turn: 2,
        key: "q",
        question: None,
    });
    h.voice.status();
    assert!(started.elapsed() < Duration::from_millis(150));
    // Desativar enquanto a fala é iniciada descarta o processo recém-criado.
    h.voice.apply(VoiceSettings::default()).unwrap();
    std::thread::sleep(Duration::from_millis(900));
    assert_eq!(h.voice.status().state, State::Disabled);
    assert!(!h.log().iter().any(|l| l == "end"), "{:?}", h.log());
    assert_eq!(h.spoken(), ["Primeiro."]);
}
