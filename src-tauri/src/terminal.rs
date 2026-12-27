use crate::{files, storage::Store};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering},
        mpsc::{sync_channel, SyncSender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{ipc::Channel, State};

const CLOSED: &str = "Terminal encerrado.";
const FAILURE: &str = "Não foi possível abrir o terminal.";
type Reader = Box<dyn Read + Send>;
struct Tab {
    project: i64,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    input: SyncSender<String>,
}
#[derive(Clone, Default)]
pub struct Terminals(Arc<Mutex<HashMap<u32, Tab>>>);
static NEXT: AtomicU32 = AtomicU32::new(1);

fn size(cols: u16, rows: u16) -> Result<PtySize, String> {
    if !(2..=2000).contains(&cols) || !(1..=1000).contains(&rows) {
        return Err("Dimensões inválidas.".into());
    }
    Ok(PtySize {
        cols,
        rows,
        ..Default::default()
    })
}
impl Tab {
    fn launch(
        project: i64,
        cwd: &Path,
        dimensions: PtySize,
        shell: PathBuf,
    ) -> Result<(Self, Reader), String> {
        let mut command = CommandBuilder::new(shell);
        #[cfg(unix)]
        command.arg("-i");
        command.cwd(cwd);
        command.env("PATH", crate::agents::process::path());
        Self::spawn(project, dimensions, command)
    }
    fn spawn(
        project: i64,
        dimensions: PtySize,
        mut command: CommandBuilder,
    ) -> Result<(Self, Reader), String> {
        let pair = native_pty_system()
            .openpty(dimensions)
            .map_err(|_| FAILURE)?;
        let reader = pair.master.try_clone_reader().map_err(|_| FAILURE)?;
        let mut writer = pair.master.take_writer().map_err(|_| FAILURE)?;
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        let child = pair.slave.spawn_command(command).map_err(|_| FAILURE)?;
        drop(pair.slave);
        let (input, rx) = sync_channel::<String>(256);
        thread::spawn(move || {
            while let Ok(data) = rx.recv() {
                if writer
                    .write_all(data.as_bytes())
                    .and_then(|_| writer.flush())
                    .is_err()
                {
                    break;
                }
            }
        });
        Ok((
            Self {
                project,
                master: pair.master,
                child,
                input,
            },
            reader,
        ))
    }
}
impl Drop for Tab {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(Some(_))) {
            return;
        }
        #[cfg(unix)]
        if let Some(id) = self.child.process_id() {
            // A PTY foreground job can be in its own group within the shell session.
            let sid = id as i32;
            let foreground = self.master.process_group_leader().unwrap_or(sid);
            for group in [foreground, sid] {
                if group > 1 && unsafe { libc::getsid(group) } == sid {
                    unsafe {
                        libc::kill(-group, libc::SIGHUP);
                    }
                }
            }
            for _ in 0..10 {
                if matches!(self.child.try_wait(), Ok(Some(_))) {
                    return;
                }
                thread::sleep(Duration::from_millis(15))
            }
            if foreground > 1 && unsafe { libc::getsid(foreground) } == sid {
                unsafe {
                    libc::kill(-foreground, libc::SIGKILL);
                }
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Terminals {
    pub fn busy(&self) -> bool {
        self.0.lock().is_ok_and(|tabs| !tabs.is_empty())
    }

    fn remove(&self, id: u32) {
        let tab = self.0.lock().ok().and_then(|mut map| map.remove(&id));
        drop(tab)
    }
    pub fn stop_all(&self) {
        let tabs = self.0.lock().ok().map(|mut map| std::mem::take(&mut *map));
        drop(tabs)
    }
    pub fn has_project(&self, project: i64) -> bool {
        self.0
            .lock()
            .is_ok_and(|map| map.values().any(|tab| tab.project == project))
    }
}
#[tauri::command]
pub async fn start_terminal(
    store: State<'_, Store>,
    terminals: State<'_, Terminals>,
    project: i64,
    path: String,
    cols: u16,
    rows: u16,
    output: Channel<Vec<u8>>,
) -> Result<u32, String> {
    let base = store.project_path(project)?;
    let registry = terminals.inner().clone();
    let dimensions = size(cols, rows)?;
    let (tab, reader) = tauri::async_runtime::spawn_blocking(move || {
        let cwd = files::directory(&base, &path)?;
        #[cfg(windows)]
        let shell = std::env::var_os("COMSPEC")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute() && p.is_file())
            .ok_or(FAILURE)?;
        #[cfg(unix)]
        let shell = std::env::var_os("SHELL")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute() && p.is_file())
            .unwrap_or_else(|| {
                PathBuf::from(if cfg!(target_os = "macos") {
                    "/bin/zsh"
                } else {
                    "/bin/sh"
                })
            });
        Tab::launch(project, &cwd, dimensions, shell)
    })
    .await
    .map_err(|_| FAILURE)??;
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    {
        let mut map = registry.0.lock().map_err(|_| FAILURE)?;
        store.project_path(project)?;
        map.insert(id, tab);
    }
    pump(registry, id, reader, move |bytes, _| {
        output.send(bytes).is_ok()
    });
    Ok(id)
}
fn setup_success(tab: &mut Tab) -> bool {
    for _ in 0..50 {
        match tab.child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) => thread::sleep(Duration::from_millis(10)),
            Err(_) => break,
        }
    }
    false
}
fn pump(
    registry: Terminals,
    id: u32,
    mut reader: Reader,
    send: impl Fn(Vec<u8>, Option<bool>) -> bool + Send + 'static,
) {
    thread::spawn(move || {
        let mut bytes = [0; 8192];
        loop {
            match reader.read(&mut bytes) {
                Ok(0) => break,
                Ok(n) => {
                    if !send(bytes[..n].to_vec(), None) {
                        break;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        let mut tab = registry.0.lock().ok().and_then(|mut tabs| tabs.remove(&id));
        let ok = tab
            .as_mut()
            .is_some_and(|t| t.project == SETUP && setup_success(t));
        drop(tab);
        send(vec![], Some(ok));
    });
}
/// Instala, atualiza ou entra num agente (ADR 040). O comando vem da lista
/// fechada de agents::setup e usa as mesmas abas de terminal, sem projeto.
#[tauri::command]
pub async fn start_setup(
    terminals: State<'_, Terminals>,
    agent: crate::agents::Agent,
    action: crate::agents::setup::Action,
    cols: u16,
    rows: u16,
    output: Channel<(Vec<u8>, Option<bool>)>,
) -> Result<u32, String> {
    let registry = terminals.inner().clone();
    let dimensions = size(cols, rows)?;
    let (tab, reader) = tauri::async_runtime::spawn_blocking(move || {
        let plan = crate::agents::setup::resolve(agent, action)?;
        let mut command = CommandBuilder::new(plan.program);
        command.args(plan.args);
        let home = std::env::var_os("HOME").map(PathBuf::from).ok_or(FAILURE)?;
        command.cwd(home);
        crate::agents::process::apply_pty(&mut command);
        Tab::spawn(SETUP, dimensions, command)
    })
    .await
    .map_err(|_| FAILURE)??;
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    registry.0.lock().map_err(|_| FAILURE)?.insert(id, tab);
    pump(registry, id, reader, move |bytes, ok| {
        output.send((bytes, ok)).is_ok()
    });
    Ok(id)
}
/// Projeto fictício das abas de configuração, que nunca colide com um id do SQLite.
const SETUP: i64 = -1;
#[tauri::command]
pub fn terminal_input(
    terminals: State<'_, Terminals>,
    id: u32,
    data: String,
) -> Result<(), String> {
    if data.len() > 131072 {
        return Err("Entrada muito grande.".into());
    }
    terminals
        .0
        .lock()
        .map_err(|_| CLOSED)?
        .get(&id)
        .ok_or(CLOSED)?
        .input
        .try_send(data)
        .map_err(|_| "Terminal indisponível ou ocupado.".into())
}
#[tauri::command]
pub fn resize_terminal(
    terminals: State<'_, Terminals>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    terminals
        .0
        .lock()
        .map_err(|_| CLOSED)?
        .get(&id)
        .ok_or(CLOSED)?
        .master
        .resize(size(cols, rows)?)
        .map_err(|_| CLOSED.into())
}
#[tauri::command]
pub async fn close_terminal(terminals: State<'_, Terminals>, id: u32) -> Result<(), String> {
    terminals.remove(id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn setup_command_runs_in_pty_with_agent_environment() {
        let mut command = CommandBuilder::new("/bin/sh");
        command.args([
            "-c",
            "printf 'pty:%s' \"$PATH\" | head -c 40; test -t 1 && echo ' tty'",
        ]);
        crate::agents::process::apply_pty(&mut command);
        let (tab, mut reader) = Tab::spawn(SETUP, size(80, 24).unwrap(), command).unwrap();
        let mut text = String::new();
        let _ = reader.read_to_string(&mut text);
        assert!(text.contains("pty:"), "{text}");
        assert!(text.contains("tty"), "{text}");
        drop(tab);
    }
    #[test]
    fn setup_checks_actual_exit() {
        for code in [0, 1] {
            let mut command = CommandBuilder::new("/bin/sh");
            command.args(["-c", &format!("exit {code}")]);
            let (mut tab, _reader) = Tab::spawn(SETUP, size(80, 24).unwrap(), command).unwrap();
            assert_eq!(setup_success(&mut tab), code == 0);
        }
    }
    #[test]
    fn interactive_pty_and_resize() {
        let tmp = tempfile::tempdir().unwrap();
        let cwd = tmp.path().canonicalize().unwrap();
        let (tab, mut reader) =
            Tab::launch(1, &cwd, size(80, 24).unwrap(), "/bin/sh".into()).unwrap();
        tab.master.resize(size(95, 33).unwrap()).unwrap();
        assert_eq!(tab.master.get_size().unwrap().rows, 33);
        let (tx, rx) = sync_channel(1);
        thread::spawn(move || {
            let mut bytes = Vec::new();
            let _ = reader.read_to_end(&mut bytes);
            let _ = tx.send(String::from_utf8_lossy(&bytes).into_owned());
        });
        tab.input
            .send("pwd; stty size; printf 'OK-%d\\n' 73; exit\n".to_string())
            .unwrap();
        let text = rx.recv_timeout(Duration::from_secs(6)).unwrap();
        assert!(
            text.contains("OK-73")
                && text.contains("33 95")
                && text.contains(cwd.to_str().unwrap()),
            "{text}"
        );
        assert!(size(0, 0).is_err());
    }
}
