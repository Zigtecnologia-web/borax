use super::{Message, CLOSED};
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc::SyncSender,
    thread,
    time::Duration,
};

#[cfg(unix)]
use std::os::{
    fd::OwnedFd,
    unix::{net::UnixStream, process::CommandExt},
};
pub(super) fn executable() -> Option<PathBuf> {
    let home = PathBuf::from(std::env::var_os("HOME")?);
    let cache = home.join("Library/Caches/ms-playwright");
    let mut candidates = Vec::new();
    if let Ok(entries) = cache.read_dir() {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(revision) = name
                .to_str()
                .and_then(|s| s.strip_prefix("chromium_headless_shell-"))
                .and_then(|s| s.parse::<u32>().ok())
            else {
                continue;
            };
            let arch = if cfg!(target_arch = "aarch64") {
                "arm64"
            } else {
                "x64"
            };
            candidates.push((
                revision,
                entry.path().join(format!(
                    "chrome-headless-shell-mac-{arch}/chrome-headless-shell"
                )),
            ));
        }
    }
    candidates.sort_by_key(|p| std::cmp::Reverse(p.0));
    candidates
        .into_iter()
        .map(|(_, p)| p)
        .chain(
            super::install::root()
                .map(|r| super::install::installed(&r))
                .unwrap_or_default(),
        )
        .chain([
            PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            home.join("Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            PathBuf::from("/Applications/Chromium.app/Contents/MacOS/Chromium"),
        ])
        .find(|p| p.is_file())
}

/// Processo de navegador dedicado, com o protocolo em JSON separado por NUL
/// nos descritores 3 e 4. Morre com todo o grupo de processos.
#[cfg(windows)]
pub(super) enum Pipe {}
#[cfg(windows)]
impl Pipe {
    pub(super) fn launch(
        _: &Path,
        _: impl FnOnce(&Path) -> Vec<String>,
        _: &[(&str, String)],
        _: SyncSender<Message>,
        _: &'static str,
    ) -> Result<Self, String> {
        Err("O Device Lab requer descritores Unix.".into())
    }
    pub(super) fn write(&mut self, _: &Value) -> Result<(), String> {
        match *self {}
    }
}
#[cfg(unix)]
pub(super) struct Pipe {
    child: Child,
    _profile: tempfile::TempDir,
    pipe: UnixStream,
}

#[cfg(unix)]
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
        let (pipe, remote) = UnixStream::pair().map_err(|_| CLOSED)?;
        pipe.set_write_timeout(Some(Duration::from_secs(2)))
            .map_err(|_| CLOSED)?;
        let reader = pipe.try_clone().map_err(|_| CLOSED)?;
        let mut cmd = Command::new(program);
        cmd.current_dir(profile.path())
            .env_clear()
            .env("HOME", profile.path())
            .env("PATH", "/usr/bin:/bin")
            .envs(env.iter().map(|(k, v)| (k, v)))
            .args(args(profile.path()))
            .stdin(Stdio::from(OwnedFd::from(
                remote.try_clone().map_err(|_| CLOSED)?,
            )))
            .stdout(Stdio::from(OwnedFd::from(remote)))
            .stderr(Stdio::null())
            .process_group(0);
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
        let child = cmd.spawn().map_err(|_| failure)?;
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
            child,
            _profile: profile,
            pipe,
        })
    }
    pub(super) fn write(&mut self, message: &Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(message).map_err(|_| CLOSED)?;
        bytes.push(0);
        self.pipe.write_all(&bytes).map_err(|_| CLOSED.into())
    }
}
#[cfg(unix)]
impl Drop for Pipe {
    fn drop(&mut self) {
        let _ = self.pipe.shutdown(std::net::Shutdown::Both);
        // Only the dedicated browser process group, never the user's browser.
        unsafe {
            libc::kill(-(self.child.id() as i32), libc::SIGKILL);
        }
        let _ = self.child.wait();
    }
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
                    format!("--user-data-dir={}", profile.display()),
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
