use crate::{files, storage::Store};
use serde::Serialize;
use std::{
    io::Read,
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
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
    use std::sync::atomic::{AtomicBool, Ordering};
    static FOUND: AtomicBool = AtomicBool::new(false);
    if FOUND.load(Ordering::Relaxed) {
        return true;
    }
    let found = Command::new(select)
        .arg("-p")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| PathBuf::from(String::from_utf8_lossy(&o.stdout).trim()))
        .is_some_and(|dir| dir.join("usr/bin/git").is_file());
    if found {
        FOUND.store(true, Ordering::Relaxed);
    }
    found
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

fn run(dir: &Path, args: &[&str]) -> Result<String, String> {
    if !developer_tools(Path::new("/usr/bin/xcode-select")) {
        return Err(NO_TOOLS.into());
    }
    let mut cmd = Command::new("/usr/bin/git");
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().starts_with("GIT_") {
            cmd.env_remove(name);
        }
    }
    cmd.current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .args([
            "--no-pager",
            "--no-optional-locks",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "color.ui=false",
            "-c",
            "log.showSignature=false",
        ])
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd
        .spawn()
        .map_err(|_| "Git indisponível. Confira as ferramentas de linha de comando do macOS.")?;
    let stdout = child.stdout.take().ok_or(FAILED)?;
    let reader = thread::spawn(move || {
        let mut data = Vec::new();
        stdout
            .take(2097153)
            .read_to_end(&mut data)
            .map_err(|_| FAILED)?;
        if data.len() > 2097152 {
            return Err(LIMIT);
        }
        String::from_utf8(data).map_err(|_| "O Git retornou dados incompatíveis com UTF-8.")
    });
    let start = Instant::now();
    let ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if start.elapsed() < Duration::from_secs(15) => {
                thread::sleep(Duration::from_millis(20))
            }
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
    let data = reader.join().map_err(|_| FAILED)??;
    if ok {
        Ok(data)
    } else {
        Err(FAILED.into())
    }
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
fn diff(base: &Path, repo: &str, path: &str) -> Result<String, String> {
    let dir = checked(base, repo)?;
    let relative = Path::new(path);
    if path.is_empty()
        || !relative
            .components()
            .all(|c| matches!(c,Component::Normal(n) if !n.eq_ignore_ascii_case(".git")))
    {
        return Err(INVALID.into());
    }
    let cap = files::root(dir.clone())?;
    if let Some(parent) = relative.parent() {
        files::validate(&cap, parent)?
    }
    let state = run(
        &dir,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--ignore-submodules=all",
            "--no-renames",
            "--",
            path,
        ],
    )?;
    if state.starts_with("?? ") {
        let text = files::preview(&cap, relative)?;
        return Ok(format!(
            "--- /dev/null\n+++ {path}\n{}",
            text.lines()
                .map(|line| format!("+{line}\n"))
                .collect::<String>()
        ));
    }
    let mut display = String::new();
    for (staged, label) in [(true, "Preparadas"), (false, "Locais")] {
        let mut args = vec![
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--ignore-submodules=all",
        ];
        if staged {
            args.push("--cached")
        }
        args.extend(["--", path]);
        let result = run(&dir, &args)?;
        if !result.is_empty() {
            display.push_str(&format!("{label}\n{result}\n"))
        }
    }
    Ok(display)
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
#[tauri::command]
pub async fn git_diff(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    path: String,
) -> Result<String, String> {
    let base = store.project_path(project)?;
    tauri::async_runtime::spawn_blocking(move || diff(&base, &repo, &path))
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
        let changes = diff(&base, "api", "arquivo 1").unwrap();
        assert!(changes.contains("+b") && changes.contains("+c"));
        assert!(diff(&base, "api", "-novo").unwrap().contains("+texto"));
        assert!(diff(&base, "api", "remover").unwrap().contains("-a"));
        assert!(diff(&base, "api", "../x").is_err());
        assert!(overview(&base, "..").is_err());
    }
}
