pub mod assist;
pub mod work;

use crate::{files, storage::Store};
use serde::Serialize;
use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tauri::State;

#[derive(Debug, Serialize)]
pub struct Change {
    status: String,
    path: String,
}
#[derive(Debug, Serialize)]
pub struct Overview {
    branch: String,
    changes: Vec<Change>,
    history: String,
}
const INVALID: &str = "Repositório Git inválido ou fora do projeto.";
const LIMIT: &str = "A saída supera o limite de 2 MiB da prévia.";
const FAILED: &str = "O Git não conseguiu ler o repositório. Confira o diretório e as permissões.";

/// Mensagem reconhecida pelo frontend para oferecer a instalação.
pub const NO_TOOLS: &str =
    "Instale as Ferramentas de Linha de Comando da Apple para ver as mudanças do Git.";

/// Num Mac sem Command Line Tools, /usr/bin/git é um atalho que abre o
/// diálogo de instalação. Confere antes, sem executar o atalho.
fn developer_tools(select: &Path) -> bool {
    Command::new(select)
        .arg("-p")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| PathBuf::from(String::from_utf8_lossy(&o.stdout).trim()))
        .is_some_and(|dir| dir.join("usr/bin/git").is_file())
}
/// Guarda só o resultado positivo: a instalação pode ocorrer com o app aberto.
fn available() -> bool {
    use std::sync::atomic::{AtomicBool, Ordering};
    static FOUND: AtomicBool = AtomicBool::new(false);
    if !FOUND.load(Ordering::Relaxed) && developer_tools(Path::new("/usr/bin/xcode-select")) {
        FOUND.store(true, Ordering::Relaxed);
    }
    FOUND.load(Ordering::Relaxed)
}

/// Abre o instalador oficial da Apple. O próprio macOS pede a confirmação.
#[tauri::command]
pub fn install_developer_tools() -> Result<(), String> {
    Command::new("/usr/bin/xcode-select")
        .arg("--install")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|_| "Não foi possível abrir o instalador da Apple.".into())
}

/// Lê um fluxo até o limite, em outra thread. O canal evita esperar por um
/// processo em segundo plano que herdou a saída, como os iniciados por hooks.
fn collect(stream: impl Read + Send + 'static) -> mpsc::Receiver<Result<Vec<u8>, String>> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut data = Vec::new();
        let result = match stream.take(2097153).read_to_end(&mut data) {
            Err(_) => Err(FAILED.into()),
            Ok(_) if data.len() > 2097152 => Err(LIMIT.into()),
            Ok(_) => Ok(data),
        };
        let _ = tx.send(result);
    });
    rx
}
struct Output {
    ok: bool,
    stdout: Vec<u8>,
    stderr: String,
}
/// Executa sem terminal, com limite de tempo e de saída.
fn execute(mut cmd: Command, limit: Duration) -> Result<Output, String> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd
        .spawn()
        .map_err(|_| "Git indisponível. Confira as ferramentas de linha de comando do macOS.")?;
    let out = collect(child.stdout.take().ok_or(FAILED)?);
    let err = collect(child.stderr.take().ok_or(FAILED)?);
    let start = Instant::now();
    let ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if start.elapsed() < limit => thread::sleep(Duration::from_millis(10)),
            _ => {
                #[cfg(unix)]
                unsafe {
                    libc::kill(-(child.id() as i32), libc::SIGKILL);
                }
                let _ = child.kill();
                let _ = child.wait();
                return Err("O Git não respondeu a tempo.".into());
            }
        }
    };
    let wait = Duration::from_secs(5);
    let stdout = out.recv_timeout(wait).map_err(|_| FAILED)??;
    let stderr = err
        .recv_timeout(wait)
        .ok()
        .and_then(Result::ok)
        .map(|data| String::from_utf8_lossy(&data).into_owned())
        .unwrap_or_default();
    Ok(Output { ok, stdout, stderr })
}
/// Base comum: sem variáveis GIT_* herdadas e sem pedir senha.
fn command(dir: &Path) -> Result<Command, String> {
    if !available() {
        return Err(NO_TOOLS.into());
    }
    let mut cmd = Command::new("/usr/bin/git");
    clean(&mut cmd);
    cmd.current_dir(dir).env("GIT_TERMINAL_PROMPT", "0");
    Ok(cmd)
}
fn clean(cmd: &mut Command) {
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().starts_with("GIT_") {
            cmd.env_remove(name);
        }
    }
}
/// Consulta: nunca executa hooks nem baixa objetos.
fn query(dir: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let mut cmd = command(dir)?;
    cmd.env("GIT_NO_LAZY_FETCH", "1")
        .args([
            "--no-pager",
            "--no-optional-locks",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "color.ui=false",
            "-c",
            "log.showSignature=false",
        ])
        .args(args);
    let result = execute(cmd, Duration::from_secs(15))?;
    if result.ok {
        Ok(result.stdout)
    } else {
        Err(FAILED.into())
    }
}
fn run(dir: &Path, args: &[&str]) -> Result<String, String> {
    let args: Vec<_> = std::iter::once("--literal-pathspecs")
        .chain(args.iter().copied())
        .collect();
    String::from_utf8(query(dir, &args)?)
        .map_err(|_| "O Git retornou dados incompatíveis com UTF-8.".into())
}

fn checked(base: &Path, repo: &str) -> Result<PathBuf, String> {
    let cwd = files::directory(base, repo)?;
    let marker = cwd.join(".git");
    let meta = marker.symlink_metadata().map_err(|_| INVALID)?;
    if !meta.is_dir() && !meta.is_file() {
        return Err(INVALID.into());
    }
    if meta.is_file() {
        let mut text = String::new();
        std::fs::File::open(&marker)
            .map_err(|_| INVALID)?
            .take(4096)
            .read_to_string(&mut text)
            .map_err(|_| INVALID)?;
        let gitdir = cwd
            .join(text.trim().strip_prefix("gitdir: ").ok_or(INVALID)?)
            .canonicalize()
            .map_err(|_| INVALID)?;
        if !gitdir.starts_with(base) {
            return Err("A pasta de metadados do Git está fora do projeto. Abra uma pasta que contenha ambos.".into());
        }
    }
    let top = run(&cwd, &["rev-parse", "--show-toplevel"])?;
    if Path::new(top.trim_end_matches('\n')) != cwd {
        return Err(INVALID.into());
    }
    Ok(cwd)
}
fn overview(base: &Path, repo: &str) -> Result<Overview, String> {
    let dir = checked(base, repo)?;
    let data = run(
        &dir,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--ignore-submodules=all",
            "--no-renames",
        ],
    )?;
    let mut changes = Vec::new();
    for record in data.split_terminator('\0') {
        let status = record.get(..2).ok_or(FAILED)?.to_owned();
        let path = record.get(3..).ok_or(FAILED)?.to_owned();
        changes.push(Change { status, path })
    }
    let branch = run(&dir, &["symbolic-ref", "--short", "HEAD"])
        .or_else(|_| run(&dir, &["rev-parse", "--short", "HEAD"]))?
        .trim_end()
        .to_owned();
    let history = if run(&dir, &["rev-parse", "--verify", "HEAD"]).is_ok() {
        run(
            &dir,
            &[
                "log",
                "-n",
                "15",
                "--no-show-signature",
                "--format=%h · %as · %s",
                "--",
            ],
        )?
    } else {
        String::new()
    };
    Ok(Overview {
        branch,
        changes,
        history,
    })
}
#[tauri::command]
pub async fn git_overview(
    store: State<'_, Store>,
    project: i64,
    repo: String,
) -> Result<Overview, String> {
    let base = store.project_path(project)?;
    tauri::async_runtime::spawn_blocking(move || overview(&base, &repo))
        .await
        .map_err(|_| FAILED)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    #[test]
    fn missing_developer_tools_is_detected_without_running_git() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let select = tmp.path().join("xcode-select");
        std::fs::write(&select, "#!/bin/sh\nexit 2\n").unwrap();
        std::fs::set_permissions(&select, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(!developer_tools(&select));
        let tools = tmp.path().join("tools");
        std::fs::create_dir_all(tools.join("usr/bin")).unwrap();
        std::fs::write(tools.join("usr/bin/git"), "").unwrap();
        std::fs::write(&select, format!("#!/bin/sh\necho {}\n", tools.display())).unwrap();
        assert!(developer_tools(&select));
    }
    #[test]
    fn reads_staged_local_added_and_removed() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().canonicalize().unwrap();
        let dir = base.join("api");
        std::fs::create_dir(&dir).unwrap();
        let git = |args: &[&str]| {
            assert!(Command::new("/usr/bin/git")
                .current_dir(&dir)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .args([
                    "-c",
                    "core.hooksPath=/dev/null",
                    "-c",
                    "user.name=Teste",
                    "-c",
                    "user.email=test@example.invalid"
                ])
                .args(args)
                .output()
                .unwrap()
                .status
                .success())
        };
        git(&["init", "-b", "main"]);
        assert!(overview(&base, "api").unwrap().history.is_empty());
        std::fs::write(dir.join("arquivo 1"), "a\n").unwrap();
        std::fs::write(dir.join("remover"), "a\n").unwrap();
        git(&["add", "."]);
        git(&["commit", "-m", "Inicial"]);
        std::fs::write(dir.join("arquivo 1"), "b\n").unwrap();
        git(&["add", "arquivo 1"]);
        std::fs::write(dir.join("arquivo 1"), "c\n").unwrap();
        std::fs::remove_file(dir.join("remover")).unwrap();
        std::fs::write(dir.join("-novo"), "texto").unwrap();
        let result = overview(&base, "api").unwrap();
        assert_eq!(result.branch, "main");
        assert!(result.history.contains("Inicial"));
        assert_eq!(result.changes.len(), 3);
        assert!(overview(&base, "..").is_err());
    }
}
