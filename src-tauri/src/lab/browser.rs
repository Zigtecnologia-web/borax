use super::{Message, CLOSED};
use crate::os::{self, Tree};
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc::SyncSender,
    thread,
};

/// Nome do executável neste sistema.
pub(super) const SHELL: &str = if cfg!(windows) {
    "chrome-headless-shell.exe"
} else {
    "chrome-headless-shell"
};
pub(super) fn executable() -> Option<PathBuf> {
    let folder = format!("chrome-headless-shell-{}", super::install::platform());
    let mut candidates: Vec<(u32, PathBuf)> = os::cache()
        .and_then(|c| c.join("ms-playwright").read_dir().ok())
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let revision = entry
                .file_name()
                .to_str()?
                .strip_prefix("chromium_headless_shell-")?
                .parse()
                .ok()?;
            Some((revision, entry.path().join(&folder).join(SHELL)))
        })
        .collect();
    candidates.sort_by_key(|p| std::cmp::Reverse(p.0));
    candidates
        .into_iter()
        .map(|(_, p)| p)
        .chain(
            super::install::root()
                .map(|r| super::install::installed(&r))
                .unwrap_or_default(),
        )
        .chain(system_browsers())
        .find(|p| p.is_file())
}
/// Navegadores Chromium instalados pelo usuário.
#[cfg(target_os = "macos")]
fn system_browsers() -> Vec<PathBuf> {
    let chrome = "Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    let mut found = vec![Path::new("/").join(chrome)];
    found.extend(os::home().map(|h| h.join(chrome)));
    found.push("/Applications/Chromium.app/Contents/MacOS/Chromium".into());
    found
}
#[cfg(windows)]
fn system_browsers() -> Vec<PathBuf> {
    let roots: Vec<PathBuf> = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .iter()
        .filter_map(|key| std::env::var_os(key).map(PathBuf::from))
        .filter(|p| p.is_absolute())
        .collect();
    // O Edge vem com o Windows e fala o mesmo protocolo.
    [
        "Google/Chrome/Application/chrome.exe",
        "Chromium/Application/chrome.exe",
        "Microsoft/Edge/Application/msedge.exe",
    ]
    .iter()
    .flat_map(|path| roots.iter().map(move |root| root.join(path)))
    .collect()
}
/// O Chromium do snap fica de fora: ele não alcança o perfil temporário.
#[cfg(not(any(target_os = "macos", windows)))]
fn system_browsers() -> Vec<PathBuf> {
    [
        "/opt/google/chrome/chrome",
        "/usr/lib/chromium/chromium",
        "/usr/lib64/chromium-browser/chromium-browser",
        "/opt/microsoft/msedge/msedge",
    ]
    .map(PathBuf::from)
    .into()
}

/// Processo de navegador dedicado, com o protocolo em JSON separado por NUL.
/// macOS e Linux usam os descritores 3 e 4; o Windows, dois pipes anônimos
/// informados em --remote-debugging-io-pipes. Nenhuma porta é aberta. A ordem
/// dos campos importa: o processo e os filhos morrem antes de o perfil sair.
pub(super) struct Pipe {
    writer: Writer,
    _tree: Tree,
    _profile: tempfile::TempDir,
}

impl Pipe {
    /// `args` recebe a pasta temporária do perfil, que também é o HOME.
    pub(super) fn launch(
        program: &Path,
        args: impl FnOnce(&Path) -> Vec<String>,
        env: &[(&str, String)],
        tx: SyncSender<Message>,
        failure: &'static str,
    ) -> Result<Self, String> {
        let profile = tempfile::tempdir().map_err(|_| CLOSED)?;
        let mut cmd = Command::new(program);
        cmd.current_dir(profile.path())
            .env_clear()
            .envs(os::system_env())
            .env("HOME", profile.path());
        if cfg!(windows) {
            // O Chrome consulta as pastas conhecidas do Windows antes de
            // aceitar o perfil isolado. AppData precisa existir em USERPROFILE.
            cmd.env("USERPROFILE", profile.path());
            for (key, folder) in [
                ("LOCALAPPDATA", "AppData/Local"),
                ("APPDATA", "AppData/Roaming"),
                ("TEMP", "AppData/Local/Temp"),
                ("TMP", "AppData/Local/Temp"),
            ] {
                let path = profile.path().join(folder);
                std::fs::create_dir_all(&path).map_err(|_| failure)?;
                cmd.env(key, path);
            }
        } else {
            cmd.env("PATH", "/usr/bin:/bin");
            // No Linux, o Chromium deixa uma trava no temporário ao ser encerrado
            // à força. Dentro do perfil, ela sai junto.
            if cfg!(target_os = "linux") {
                cmd.env("TMPDIR", profile.path());
            }
        }
        cmd.envs(env.iter().map(|(k, v)| (k, v)))
            .args(args(profile.path()))
            .stderr(Stdio::null());
        let (tree, reader, writer) = connect(cmd).map_err(|_| failure)?;
        thread::spawn(move || {
            let mut input = BufReader::new(reader);
            loop {
                let mut bytes = Vec::new();
                if input
                    .by_ref()
                    .take(24 * 1024 * 1024)
                    .read_until(0, &mut bytes)
                    .is_err()
                    || bytes.pop() != Some(0)
                {
                    break;
                }
                let Ok(event) = serde_json::from_slice(&bytes) else {
                    break;
                };
                if tx.send(Message::Event(event)).is_err() {
                    return;
                }
            }
            let _ = tx.send(Message::Closed);
        });
        Ok(Self {
            writer,
            _tree: tree,
            _profile: profile,
        })
    }
    pub(super) fn write(&mut self, message: &Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(message).map_err(|_| CLOSED)?;
        bytes.push(0);
        self.writer.send(bytes).map_err(|_| CLOSED.into())
    }
}

#[cfg(unix)]
struct Writer(std::os::unix::net::UnixStream);
#[cfg(unix)]
impl Writer {
    fn send(&mut self, bytes: Vec<u8>) -> io::Result<()> {
        io::Write::write_all(&mut self.0, &bytes)
    }
}
#[cfg(unix)]
impl Drop for Writer {
    fn drop(&mut self) {
        let _ = self.0.shutdown(std::net::Shutdown::Both);
    }
}
#[cfg(unix)]
fn connect(mut cmd: Command) -> io::Result<(Tree, impl Read + Send, Writer)> {
    use std::os::{
        fd::OwnedFd,
        unix::{net::UnixStream, process::CommandExt},
    };
    let (pipe, remote) = UnixStream::pair()?;
    pipe.set_write_timeout(Some(std::time::Duration::from_secs(2)))?;
    let reader = pipe.try_clone()?;
    cmd.stdin(Stdio::from(OwnedFd::from(remote.try_clone()?)))
        .stdout(Stdio::from(OwnedFd::from(remote)));
    // The browser reads and writes NUL-delimited JSON on descriptors 3 and 4.
    // Only async-signal-safe descriptor operations run between fork and exec.
    unsafe {
        cmd.pre_exec(|| {
            if libc::dup2(0, 3) < 0 || libc::dup2(1, 4) < 0 {
                return Err(io::Error::last_os_error());
            }
            libc::close(0);
            libc::close(1);
            Ok(())
        });
    }
    Ok((Tree::spawn(cmd)?, reader, Writer(pipe)))
}

/// Um pipe anônimo não tem limite de tempo na escrita. Uma thread escreve, e a
/// fila cheia vira erro: um navegador travado não prende o Lab.
#[cfg(windows)]
struct Writer(SyncSender<Vec<u8>>);
#[cfg(windows)]
impl Writer {
    fn send(&mut self, bytes: Vec<u8>) -> io::Result<()> {
        self.0
            .try_send(bytes)
            .map_err(|_| io::ErrorKind::BrokenPipe.into())
    }
}
#[cfg(windows)]
fn connect(mut cmd: Command) -> io::Result<(Tree, impl Read + Send, Writer)> {
    let (input, to_browser) = os::win::pipe()?;
    let (from_browser, output) = os::win::pipe()?;
    input.inherit()?;
    output.inherit()?;
    cmd.arg(format!(
        "--remote-debugging-io-pipes={},{}",
        input.raw() as usize,
        output.raw() as usize
    ))
    .stdin(Stdio::null())
    .stdout(Stdio::null());
    let tree = Tree::spawn(cmd)?;
    // Só o navegador fica com estas pontas: o fim dele encerra a leitura.
    drop((input, output));
    let (tx, queue) = std::sync::mpsc::sync_channel::<Vec<u8>>(256);
    let mut file = to_browser.file();
    thread::spawn(move || {
        for bytes in queue {
            if io::Write::write_all(&mut file, &bytes).is_err() {
                break;
            }
        }
    });
    Ok((tree, from_browser.file(), Writer(tx)))
}

pub struct Browser {
    pipe: Pipe,
    pub session: String,
    seq: u64,
}

impl Browser {
    pub(super) fn launch(tx: SyncSender<Message>) -> Result<Self, String> {
        let program = executable().ok_or(super::NO_BROWSER)?;
        let pipe = Pipe::launch(
            &program,
            |profile| {
                [
                    "--headless",
                    "--remote-debugging-pipe",
                    "--no-first-run",
                    "--disable-background-networking",
                    "--disable-sync",
                    "--disable-extensions",
                    "--disable-default-apps",
                    "--disable-quic",
                    "--disable-notifications",
                    "--disable-breakpad",
                    "--disable-component-update",
                    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
                    "--no-default-browser-check",
                    "--deny-permission-prompts",
                    "--proxy-server=http://127.0.0.1:0",
                    // Only loopback hosts skip the unreachable proxy.
                    "--proxy-bypass-list=<-loopback>;localhost;127.0.0.1;[::1]",
                ]
                .into_iter()
                .map(String::from)
                .chain([
                    format!("--user-data-dir={}", profile.join("browser-data").display()),
                    "about:blank".into(),
                ])
                .collect()
            },
            &[],
            tx,
            "Não foi possível iniciar o Chromium.",
        )?;
        Ok(Self {
            pipe,
            session: String::new(),
            seq: 0,
        })
    }
    pub fn call(&mut self, method: &str, params: Value) -> Result<u64, String> {
        self.seq += 1;
        let mut request = json!({"id":self.seq,"method":method,"params":params});
        if !self.session.is_empty()
            && !method.starts_with("Target.")
            && !method.starts_with("Browser.")
        {
            request["sessionId"] = json!(self.session);
        }
        self.pipe.write(&request)?;
        Ok(self.seq)
    }
}
