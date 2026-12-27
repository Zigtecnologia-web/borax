//! Voice Provider: única parte do Voice Engine que conhece o sistema
//! operacional. O texto segue pelo stdin do processo, sem shell.

use serde::Serialize;
use std::{
    io::Write,
    path::PathBuf,
    process::{Child, Command, Stdio},
};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct VoiceInfo {
    pub id: String,
    pub name: String,
    pub language: String,
}

#[derive(Debug, Clone)]
pub struct Options {
    /// Voz específica ou None para a padrão do idioma.
    pub voice: Option<String>,
    pub language: String,
    /// 1.0 é a velocidade padrão. Validada entre 0.5 e 2.0.
    pub rate: f32,
    /// Entre 0.0 e 1.0.
    pub volume: f32,
}

pub trait Provider: Send + Sync {
    fn name(&self) -> &'static str;
    /// Ok quando o mecanismo está pronto. Err traz a orientação para resolver.
    fn check(&self) -> Result<(), String>;
    fn voices(&self) -> Vec<VoiceInfo>;
    /// Inicia a fala em segundo plano. Encerrar o processo interrompe a fala.
    fn spawn(&self, text: &str, options: &Options) -> Result<Child, String>;
}

/// Seleção automática: o restante da aplicação não conhece o sistema.
pub fn system() -> Box<dyn Provider> {
    #[cfg(target_os = "macos")]
    return Box::new(MacSay);
    #[cfg(target_os = "windows")]
    return Box::new(WindowsSpeech);
    #[cfg(target_os = "linux")]
    return Box::new(LinuxSpeech);
    #[allow(unreachable_code)]
    Box::new(Unsupported)
}

pub struct Unsupported;
impl Provider for Unsupported {
    fn name(&self) -> &'static str {
        "none"
    }
    fn check(&self) -> Result<(), String> {
        Err("Este sistema não tem leitura por voz no BÓRAX.".into())
    }
    fn voices(&self) -> Vec<VoiceInfo> {
        Vec::new()
    }
    fn spawn(&self, _: &str, _: &Options) -> Result<Child, String> {
        Err(self.check().unwrap_err())
    }
}

pub(crate) fn start(mut cmd: Command, text: &str) -> Result<Child, String> {
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|_| "Não foi possível iniciar a voz do sistema.".to_owned())?;
    let mut stdin = child.stdin.take().ok_or("Entrada da voz indisponível.")?;
    if stdin.write_all(text.as_bytes()).is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("A voz do sistema encerrou inesperadamente.".into());
    }
    drop(stdin);
    Ok(child)
}

fn output(cmd: &mut Command) -> Option<String> {
    cmd.stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Procura um executável no PATH e em diretórios comuns, que o PATH de
/// aplicativos gráficos pode omitir.
#[allow(dead_code)]
fn find(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(["/usr/bin", "/usr/local/bin", "/bin"].map(PathBuf::from))
        .map(|dir| dir.join(name))
        .find(|p| p.is_file())
}

/// Idioma no formato do macOS e do espeak (pt_BR, pt-br) para BCP 47.
pub fn normalize_language(locale: &str) -> String {
    let mut parts = locale.split(['_', '-']);
    let lang = parts.next().unwrap_or_default().to_lowercase();
    match parts.next() {
        Some(region) if !region.is_empty() => format!("{lang}-{}", region.to_uppercase()),
        _ => lang,
    }
}

pub fn matches_language(voice: &str, wanted: &str) -> bool {
    let voice = normalize_language(voice);
    let wanted = normalize_language(wanted);
    voice == wanted || (!wanted.contains('-') && voice.split('-').next() == Some(wanted.as_str()))
}

// ---------------------------------------------------------------- macOS

#[cfg(any(target_os = "macos", test))]
pub struct MacSay;

#[cfg(any(target_os = "macos", test))]
impl MacSay {
    const PATH: &'static str = "/usr/bin/say";
    pub fn parse(listing: &str) -> Vec<VoiceInfo> {
        listing
            .lines()
            .filter_map(|line| {
                let left = line.split('#').next()?.trim_end();
                let (name, locale) = left.rsplit_once(char::is_whitespace)?;
                let name = name.trim();
                (!name.is_empty() && locale.contains('_')).then(|| VoiceInfo {
                    id: name.to_owned(),
                    name: name.to_owned(),
                    language: normalize_language(locale),
                })
            })
            .collect()
    }
    pub fn command(&self, options: &Options) -> Command {
        let mut cmd = Command::new(Self::PATH);
        cmd.args(["-f", "-"]);
        let voice = options.voice.clone().or_else(|| {
            self.voices()
                .into_iter()
                .find(|v| matches_language(&v.language, &options.language))
                .map(|v| v.id)
        });
        if let Some(voice) = voice {
            cmd.arg("-v").arg(voice);
        }
        // O padrão do say fica perto de 185 palavras por minuto.
        let rate = (185.0 * options.rate).round() as u32;
        cmd.arg("-r").arg(rate.to_string());
        cmd
    }
}

#[cfg(any(target_os = "macos", test))]
impl Provider for MacSay {
    fn name(&self) -> &'static str {
        "macos-say"
    }
    fn check(&self) -> Result<(), String> {
        if std::path::Path::new(Self::PATH).is_file() {
            Ok(())
        } else {
            Err("A voz do macOS não foi encontrada em /usr/bin/say.".into())
        }
    }
    fn voices(&self) -> Vec<VoiceInfo> {
        output(Command::new(Self::PATH).args(["-v", "?"]))
            .map(|s| Self::parse(&s))
            .unwrap_or_default()
    }
    fn spawn(&self, text: &str, options: &Options) -> Result<Child, String> {
        self.check()?;
        // O volume usa o comando embutido do say. O processador remove
        // colchetes do conteúdo, que não consegue injetar comandos.
        let volume = format!("[[volm {:.2}]] ", options.volume.clamp(0.0, 1.0));
        start(self.command(options), &(volume + text))
    }
}

// ---------------------------------------------------------------- Windows

#[cfg(any(target_os = "windows", test))]
pub struct WindowsSpeech;

#[cfg(any(target_os = "windows", test))]
impl WindowsSpeech {
    // Parâmetros seguem por variáveis de ambiente e o texto pelo stdin:
    // nada do conteúdo é interpolado no script.
    const SPEAK: &'static str = "$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Speech;$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;if($env:BORAX_VOICE){$s.SelectVoice($env:BORAX_VOICE)}else{$m=$s.GetInstalledVoices()|Where-Object{$_.Enabled -and ($_.VoiceInfo.Culture.Name -eq $env:BORAX_LANG -or $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $env:BORAX_LANG)}|Select-Object -First 1;if($m){$s.SelectVoice($m.VoiceInfo.Name)}};$s.Rate=[int]$env:BORAX_RATE;$s.Volume=[int]$env:BORAX_VOLUME;$s.Speak([Console]::In.ReadToEnd())";
    const LIST: &'static str = "[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Speech;(New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices()|Where-Object{$_.Enabled}|ForEach-Object{$_.VoiceInfo.Name+\"`t\"+$_.VoiceInfo.Culture.Name}";
    fn powershell(script: &str) -> Command {
        let mut cmd = Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ]);
        cmd
    }
    pub fn parse(listing: &str) -> Vec<VoiceInfo> {
        listing
            .lines()
            .filter_map(|line| {
                let (name, culture) = line.trim().split_once('\t')?;
                Some(VoiceInfo {
                    id: name.to_owned(),
                    name: name.to_owned(),
                    language: normalize_language(culture),
                })
            })
            .collect()
    }
    /// System.Speech usa velocidade de -10 a 10 e volume de 0 a 100.
    pub fn scale(options: &Options) -> (i32, u32) {
        let rate = ((options.rate - 1.0) * 10.0).round().clamp(-10.0, 10.0) as i32;
        (
            rate,
            (options.volume.clamp(0.0, 1.0) * 100.0).round() as u32,
        )
    }
}

#[cfg(any(target_os = "windows", test))]
impl Provider for WindowsSpeech {
    fn name(&self) -> &'static str {
        "windows-speech"
    }
    fn check(&self) -> Result<(), String> {
        if self.voices().is_empty() {
            Err("Nenhuma voz do Windows foi encontrada. Instale uma voz em Configurações > Hora e idioma > Fala.".into())
        } else {
            Ok(())
        }
    }
    fn voices(&self) -> Vec<VoiceInfo> {
        output(&mut Self::powershell(Self::LIST))
            .map(|s| Self::parse(&s))
            .unwrap_or_default()
    }
    fn spawn(&self, text: &str, options: &Options) -> Result<Child, String> {
        let (rate, volume) = Self::scale(options);
        let mut cmd = Self::powershell(Self::SPEAK);
        cmd.env("BORAX_VOICE", options.voice.as_deref().unwrap_or_default())
            .env("BORAX_LANG", &options.language)
            .env("BORAX_RATE", rate.to_string())
            .env("BORAX_VOLUME", volume.to_string());
        start(cmd, text)
    }
}

// ---------------------------------------------------------------- Linux

#[cfg(any(target_os = "linux", test))]
pub struct LinuxSpeech;

#[cfg(any(target_os = "linux", test))]
impl LinuxSpeech {
    pub fn parse_espeak(listing: &str) -> Vec<VoiceInfo> {
        listing
            .lines()
            .skip(1)
            .filter_map(|line| {
                let cols: Vec<&str> = line.split_whitespace().collect();
                let (lang, name) = (cols.get(1)?, cols.get(3)?);
                Some(VoiceInfo {
                    id: (*lang).to_owned(),
                    name: format!("{} ({})", name.replace('_', " "), lang),
                    language: normalize_language(lang),
                })
            })
            .collect()
    }
    /// espeak-ng usa palavras por minuto (padrão 175) e amplitude de 0 a 200.
    pub fn espeak_args(options: &Options) -> Vec<String> {
        let voice = options
            .voice
            .clone()
            .unwrap_or_else(|| options.language.to_lowercase());
        vec![
            "--stdin".into(),
            "-v".into(),
            voice,
            "-s".into(),
            ((175.0 * options.rate).round() as u32).to_string(),
            "-a".into(),
            ((options.volume.clamp(0.0, 1.0) * 100.0).round() as u32).to_string(),
        ]
    }
}

#[cfg(any(target_os = "linux", test))]
impl Provider for LinuxSpeech {
    fn name(&self) -> &'static str {
        "linux-local"
    }
    fn check(&self) -> Result<(), String> {
        if find("espeak-ng").is_some() || find("spd-say").is_some() {
            Ok(())
        } else {
            Err("Instale espeak-ng ou speech-dispatcher pelo gerenciador de pacotes da distribuição, por exemplo: sudo apt install espeak-ng.".into())
        }
    }
    fn voices(&self) -> Vec<VoiceInfo> {
        find("espeak-ng")
            .and_then(|bin| output(Command::new(bin).arg("--voices")))
            .map(|s| Self::parse_espeak(&s))
            .unwrap_or_default()
    }
    fn spawn(&self, text: &str, options: &Options) -> Result<Child, String> {
        if let Some(bin) = find("espeak-ng") {
            let mut cmd = Command::new(bin);
            cmd.args(Self::espeak_args(options));
            return start(cmd, text);
        }
        let bin = find("spd-say").ok_or_else(|| self.check().unwrap_err())?;
        let mut cmd = Command::new(bin);
        // -e lê o stdin e -w aguarda o fim, para que parar o processo pare a fala.
        let rate = ((options.rate - 1.0) * 100.0).round().clamp(-100.0, 100.0) as i32;
        let volume = ((options.volume.clamp(0.0, 1.0) * 200.0) - 100.0).round() as i32;
        let lang = options
            .language
            .split('-')
            .next()
            .unwrap_or("pt")
            .to_owned();
        cmd.args(["-e", "-w", "-l", &lang])
            .arg("-r")
            .arg(rate.to_string())
            .arg("-i")
            .arg(volume.to_string());
        start(cmd, text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts() -> Options {
        Options {
            voice: None,
            language: "pt-BR".into(),
            rate: 1.5,
            volume: 0.5,
        }
    }

    #[test]
    fn parses_macos_voices_with_spaces() {
        let list = "Luciana             pt_BR    # Olá, meu nome é Luciana.\nEddy (Português (Brasil)) pt_BR    # Olá!\nAlex                en_US    # Hello\n";
        let voices = MacSay::parse(list);
        assert_eq!(voices.len(), 3);
        assert_eq!(voices[1].id, "Eddy (Português (Brasil))");
        assert_eq!(voices[1].language, "pt-BR");
    }

    #[test]
    fn parses_windows_and_espeak_voices() {
        let win = WindowsSpeech::parse(
            "Microsoft Maria Desktop\tpt-BR\r\nMicrosoft Zira Desktop\ten-US\r\n",
        );
        assert_eq!(win[0].language, "pt-BR");
        let espeak = "Pty Language       Age/Gender VoiceName          File                 Other Languages\n 5  pt-br           --/M      Portuguese_(Brazil) roa/pt-BR\n";
        let voices = LinuxSpeech::parse_espeak(espeak);
        assert_eq!(voices[0].id, "pt-br");
        assert_eq!(voices[0].language, "pt-BR");
    }

    #[test]
    fn scales_options_per_engine() {
        assert_eq!(WindowsSpeech::scale(&opts()), (5, 50));
        let args = LinuxSpeech::espeak_args(&opts());
        assert_eq!(args, ["--stdin", "-v", "pt-br", "-s", "263", "-a", "50"]);
        let mut explicit = opts();
        explicit.voice = Some("Luciana".into());
        let cmd = MacSay.command(&explicit);
        let args: Vec<_> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(args, ["-f", "-", "-v", "Luciana", "-r", "278"]);
    }

    #[test]
    fn matches_language_by_region_or_family() {
        assert!(matches_language("pt_BR", "pt-BR"));
        assert!(matches_language("pt-br", "pt"));
        assert!(!matches_language("pt_PT", "pt-BR"));
    }

    /// Verificação real e silenciosa: o say do macOS grava a síntese em arquivo.
    #[cfg(target_os = "macos")]
    #[test]
    fn macos_say_synthesizes_locally() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("voz.aiff");
        let mut cmd = MacSay.command(&opts());
        cmd.arg("-o").arg(&file);
        let mut child = start(cmd, "Teste da voz do BÓRAX.").unwrap();
        assert!(child.wait().unwrap().success());
        assert!(std::fs::metadata(&file).unwrap().len() > 1000);
    }
}
