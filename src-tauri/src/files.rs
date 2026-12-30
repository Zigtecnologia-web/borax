use crate::storage::Store;
use cap_std::{ambient_authority, fs::Dir};
use serde::Serialize;
use std::{
    io::Read,
    path::{Component, Path, PathBuf},
};
use tauri::State;

const IGNORED: &[&str] = &[
    "node_modules",
    "target",
    "vendor",
    "dist",
    "build",
    ".next",
    ".cache",
    ".worktrees",
    "__pycache__",
    ".venv",
    ".DS_Store",
];
const MAX_BYTES: u64 = 1024 * 1024;
const MISSING: &str = "Pasta indisponível ou movida. Abra novamente pelo seletor.";
const DENIED: &str = "Caminho fora do projeto ou link simbólico.";
const UNREADABLE: &str = "Não foi possível ler o item. Verifique as permissões e atualize a lista.";

pub fn root(path: PathBuf) -> Result<Dir, String> {
    if path.canonicalize().map_err(|_| MISSING)? != path {
        return Err(MISSING.into());
    }
    Dir::open_ambient_dir(path, ambient_authority()).map_err(|_| MISSING.into())
}
pub(crate) fn validate(dir: &Dir, path: &Path) -> Result<(), String> {
    let mut current = PathBuf::new();
    for component in path.components() {
        let Component::Normal(name) = component else {
            return Err(DENIED.into());
        };
        if name.eq_ignore_ascii_case(".git") {
            return Err(DENIED.into());
        }
        current.push(name);
        if dir
            .symlink_metadata(&current)
            .map_err(|_| UNREADABLE)?
            .is_symlink()
        {
            return Err(DENIED.into());
        }
    }
    Ok(())
}
#[derive(Serialize, Debug)]
pub struct Entry {
    path: String,
    name: String,
    folder: bool,
}
#[derive(Serialize, Debug, Default)]
pub struct Listing {
    items: Vec<Entry>,
    limited: bool,
    unreadable: usize,
}

fn list(dir: &Dir, relative: &str, query: &str, ignored: bool) -> Result<Listing, String> {
    let start = Path::new(relative);
    validate(dir, start)?;
    let filter = query.trim().to_lowercase();
    let mut result = Listing::default();
    let mut pending = vec![start.to_path_buf()];
    let mut visited = 0;
    'scan: while let Some(parent) = pending.pop() {
        let entries = if parent.as_os_str().is_empty() {
            dir.entries()
        } else {
            dir.read_dir(&parent)
        };
        let entries = match entries {
            Ok(entries) => entries,
            Err(_) if parent == start => return Err(UNREADABLE.into()),
            Err(_) => {
                result.unreadable += 1;
                continue;
            }
        };
        for item in entries {
            visited += 1;
            if visited > 50000 {
                result.limited = true;
                break 'scan;
            }
            let Ok(item) = item else {
                result.unreadable += 1;
                continue;
            };
            let Ok(name) = item.file_name().into_string() else {
                result.unreadable += 1;
                continue;
            };
            if name.eq_ignore_ascii_case(".git") || (!ignored && IGNORED.contains(&name.as_str())) {
                continue;
            }
            let Ok(kind) = item.file_type() else {
                result.unreadable += 1;
                continue;
            };
            if !ignored && kind.is_file() && name.starts_with("._") {
                continue;
            }
            let folder = kind.is_dir();
            if !folder && !kind.is_file() {
                continue;
            }
            let path = parent.join(&name);
            if !filter.is_empty() {
                if folder {
                    pending.push(path.clone())
                }
                if !name.to_lowercase().contains(&filter) {
                    continue;
                }
            }
            result.items.push(Entry {
                path: path.to_string_lossy().into_owned(),
                name,
                folder,
            });
            if result.items.len() >= if filter.is_empty() { 5000 } else { 300 } {
                result.limited = true;
                break 'scan;
            }
        }
    }
    result
        .items
        .sort_by_cached_key(|item| (!item.folder, item.name.to_lowercase()));
    Ok(result)
}
pub(crate) fn preview(dir: &Dir, path: &Path) -> Result<String, String> {
    validate(dir, path)?;
    if !dir
        .symlink_metadata(path)
        .map_err(|_| UNREADABLE)?
        .is_file()
    {
        return Err("Selecione um arquivo de texto.".into());
    }
    let mut bytes = Vec::new();
    dir.open(path)
        .map_err(|_| UNREADABLE)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| UNREADABLE)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("A prévia aceita arquivos de até 1 MiB.".into());
    }
    if bytes.contains(&0) {
        return Err("Arquivo binário sem prévia de texto.".into());
    }
    String::from_utf8(bytes).map_err(|_| "A prévia requer texto em UTF-8.".into())
}

#[derive(Serialize, Debug)]
pub struct Repository {
    path: String,
    branch: Option<String>,
}
pub(crate) fn repository(dir: &Dir, parent: &Path) -> Option<Repository> {
    let marker = parent.join(".git");
    let metadata = dir.symlink_metadata(&marker).ok()?;
    let label = parent.to_string_lossy().into_owned();
    let mut text = String::new();
    if metadata.is_file() {
        dir.open(marker)
            .ok()?
            .take(4096)
            .read_to_string(&mut text)
            .ok()?;
        return text.starts_with("gitdir: ").then_some(Repository {
            path: label,
            branch: None,
        });
    }
    if !metadata.is_dir() {
        return None;
    }
    let head = marker.join("HEAD");
    if !dir.symlink_metadata(&head).ok()?.is_file() {
        return None;
    }
    dir.open(head)
        .ok()?
        .take(1024)
        .read_to_string(&mut text)
        .ok()?;
    let value = text.trim();
    if !value.starts_with("ref: ")
        && !(matches!(value.len(), 40 | 64) && value.bytes().all(|c| c.is_ascii_hexdigit()))
    {
        return None;
    }
    Some(Repository {
        path: label,
        branch: value.strip_prefix("ref: refs/heads/").map(str::to_owned),
    })
}

#[tauri::command]
pub async fn list_files(
    store: State<'_, Store>,
    id: i64,
    path: String,
    query: String,
    ignored: bool,
) -> Result<Listing, String> {
    let base = store.project_path(id)?;
    tauri::async_runtime::spawn_blocking(move || list(&root(base)?, &path, &query, ignored))
        .await
        .map_err(|_| UNREADABLE)?
}
#[tauri::command]
pub async fn read_file(store: State<'_, Store>, id: i64, path: String) -> Result<String, String> {
    let base = store.project_path(id)?;
    tauri::async_runtime::spawn_blocking(move || preview(&root(base)?, Path::new(&path)))
        .await
        .map_err(|_| UNREADABLE)?
}
const WRITE_ERROR: &str = "Não foi possível salvar. Verifique as permissões e o espaço em disco.";
const CONFLICT: &str = "O arquivo mudou no disco. Seu rascunho foi mantido.";

#[cfg(windows)]
fn save(_: &Dir, _: &Path, _: &str, _: &str) -> Result<(), String> {
    Err("Edição segura indisponível no Windows.".into())
}
#[cfg(unix)]
fn save(dir: &Dir, path: &Path, original: &str, content: &str) -> Result<(), String> {
    use cap_std::fs::{MetadataExt, OpenOptions, OpenOptionsExt, PermissionsExt};
    use std::io::Write;
    use std::sync::atomic::{AtomicU64, Ordering};

    if original.len() > MAX_BYTES as usize
        || content.len() > MAX_BYTES as usize
        || content.contains('\0')
        || original.contains('\0')
    {
        return Err("Salve apenas texto UTF-8 de até 1 MiB.".into());
    }
    validate(dir, path)?;
    let name = Path::new(path.file_name().ok_or(DENIED)?);
    let parent = dir
        .open_dir(
            path.parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or(Path::new(".")),
        )
        .map_err(|_| UNREADABLE)?;
    let meta = parent.symlink_metadata(name).map_err(|_| UNREADABLE)?;
    if !meta.is_file() || meta.nlink() != 1 || meta.permissions().readonly() {
        return Err("Selecione um arquivo gravável sem links.".into());
    }
    if preview(&parent, name)? != original {
        return Err(CONFLICT.into());
    }
    // Teste a permissão do arquivo original sem truncá-lo.
    parent
        .open_with(
            name,
            OpenOptions::new()
                .write(true)
                .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK),
        )
        .map_err(|_| WRITE_ERROR)?;
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let tmp = format!(
        ".borax-{}-{}.tmp",
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    );
    let mut file = parent
        .open_with(
            &tmp,
            OpenOptions::new().create_new(true).write(true).mode(0o600),
        )
        .map_err(|_| WRITE_ERROR)?;
    let result = (|| -> Result<(), String> {
        let mut perms = meta.permissions();
        perms.set_mode(meta.mode() & 0o777);
        file.write_all(content.as_bytes())
            .and_then(|_| file.set_permissions(perms))
            .and_then(|_| file.sync_all())
            .map_err(|_| WRITE_ERROR)?;
        // O agente pode ter salvo durante a escrita do temporário.
        validate(dir, path)?;
        let current = dir.symlink_metadata(path).map_err(|_| UNREADABLE)?;
        let written = file.metadata().map_err(|_| WRITE_ERROR)?;
        let staged = parent.symlink_metadata(&tmp).map_err(|_| WRITE_ERROR)?;
        if !staged.is_file()
            || staged.ino() != written.ino()
            || staged.dev() != written.dev()
            || staged.nlink() != 1
        {
            return Err(WRITE_ERROR.into());
        }
        if current.dev() != meta.dev()
            || current.ino() != meta.ino()
            || current.mode() != meta.mode()
            || current.nlink() != 1
            || preview(&parent, name)? != original
        {
            return Err(CONFLICT.into());
        }
        parent
            .rename(&tmp, &parent, name)
            .map_err(|_| WRITE_ERROR.to_string())
    })();
    if result.is_err() {
        let _ = parent.remove_file(&tmp);
    }
    result
}

#[tauri::command]
pub async fn save_file(
    window: tauri::Window,
    store: State<'_, Store>,
    id: i64,
    path: String,
    original: String,
    content: String,
) -> Result<(), String> {
    use tauri::Emitter;
    if window.label() != "main" {
        return Err(DENIED.into());
    }
    let base = store.project_path(id)?;
    tauri::async_runtime::spawn_blocking(move || {
        static SAVES: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _guard = SAVES.lock().map_err(|_| WRITE_ERROR)?;
        save(&root(base)?, Path::new(&path), &original, &content)
    })
    .await
    .map_err(|_| WRITE_ERROR)??;
    let _ = window.emit("files-change", id);
    Ok(())
}

#[tauri::command]
pub async fn detect_git(
    store: State<'_, Store>,
    id: i64,
    path: String,
) -> Result<Vec<Repository>, String> {
    let base = store.project_path(id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = root(base)?;
        let mut repos = Vec::new();
        let parent = Path::new(&path);
        let entries = list(&dir, &path, "", false)?;
        if let Some(repo) = repository(&dir, parent) {
            repos.push(repo)
        }
        for entry in entries.items.into_iter().filter(|item| item.folder) {
            if let Some(repo) = repository(&dir, Path::new(&entry.path)) {
                repos.push(repo)
            }
        }
        Ok(repos)
    })
    .await
    .map_err(|_| UNREADABLE)?
}

#[tauri::command]
pub async fn open_external(store: State<'_, Store>, id: i64, path: String) -> Result<(), String> {
    let base = store.project_path(id)?;
    let dir = root(base.clone())?;
    let relative = Path::new(&path);
    validate(&dir, relative)?;
    if !path.is_empty()
        && !dir
            .symlink_metadata(relative)
            .map_err(|_| UNREADABLE)?
            .is_file()
    {
        return Err("Arquivo indisponível.".into());
    }
    let full = base.join(relative);
    if !full
        .canonicalize()
        .map_err(|_| UNREADABLE)?
        .starts_with(&base)
    {
        return Err(DENIED.into());
    }
    crate::platform::open(&full, !path.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[cfg(unix)]
    #[test]
    fn manual_edits_and_agent_writes_can_alternate() {
        use cap_std::fs::MetadataExt;
        let project = tempfile::tempdir().unwrap();
        let dir = root(project.path().canonicalize().unwrap()).unwrap();
        dir.create_dir("src").unwrap();
        let path = Path::new("src/Olá.sh");
        dir.write(path, "").unwrap();
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(project.path().join(path), fs::Permissions::from_mode(0o755)).unwrap();
        save(&dir, path, "", "Olá\r\n").unwrap();
        assert_eq!(dir.metadata(path).unwrap().mode() & 0o777, 0o755);
        let agent = format!("{}agente", dir.read_to_string(path).unwrap());
        dir.write(path, &agent).unwrap();
        assert_eq!(
            save(&dir, path, "Olá\r\n", "rascunho").unwrap_err(),
            CONFLICT
        );
        assert_eq!(preview(&dir, path).unwrap(), "Olá\r\nagente");
        save(&dir, path, &agent, "final").unwrap();
        assert_eq!(preview(&dir, path).unwrap(), "final");
        assert_eq!(dir.read_dir("src").unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn save_rejects_invalid_targets_and_content() {
        let project = tempfile::tempdir().unwrap();
        let dir = root(project.path().canonicalize().unwrap()).unwrap();
        dir.create_dir(".git").unwrap();
        dir.write(".git/config", "").unwrap();
        dir.write("ok", "").unwrap();
        dir.write("binary", [0]).unwrap();
        std::os::unix::fs::symlink("ok", project.path().join("link")).unwrap();
        for path in [
            ".git/config",
            "missing",
            "../ok",
            "/ok",
            "link",
            "binary",
            ".",
        ] {
            assert!(save(&dir, Path::new(path), "", "x").is_err());
        }
        for text in ["x\0", &"é".repeat(MAX_BYTES as usize)] {
            assert!(save(&dir, Path::new("ok"), "", text).is_err());
        }
        save(&dir, Path::new("ok"), "", "texto").unwrap();
        assert_eq!(dir.read_to_string("ok").unwrap(), "texto");
        assert_eq!(dir.read_to_string(".git/config").unwrap(), "");
    }

    #[test]
    fn only_dot_underscore_files_are_added_to_ignored_items() {
        let project = tempfile::tempdir().unwrap();
        let dir = root(project.path().canonicalize().unwrap()).unwrap();
        for name in [
            ".env",
            ".gitignore",
            ".htaccess",
            "._index.php",
            "index.php",
        ] {
            dir.write(name, "").unwrap();
        }
        dir.create_dir("._folder").unwrap();
        dir.write("._folder/._extra.env", "").unwrap();
        dir.write("._folder/.env.local", "").unwrap();

        let paths = |query, ignored| {
            let mut items = list(&dir, "", query, ignored)
                .unwrap()
                .items
                .into_iter()
                .map(|item| item.path)
                .collect::<Vec<_>>();
            items.sort();
            items
        };
        assert_eq!(
            paths("", false),
            ["._folder", ".env", ".gitignore", ".htaccess", "index.php"]
        );
        assert_eq!(paths("index", false), ["index.php"]);
        assert_eq!(paths("env", false), ["._folder/.env.local", ".env"]);
        assert_eq!(
            paths("env", true),
            ["._folder/._extra.env", "._folder/.env.local", ".env"]
        );
        assert!(paths("", true).contains(&"._index.php".to_string()));
    }

    #[test]
    fn listing_search_and_ignored_folders() {
        let project = tempfile::tempdir().unwrap();
        let base = project.path();
        fs::create_dir(base.join("src")).unwrap();
        fs::create_dir(base.join("node_modules")).unwrap();
        fs::write(base.join("src/Olá.rs"), "fn main() {}").unwrap();
        fs::write(base.join("node_modules/Olá.js"), "").unwrap();
        let dir = root(base.canonicalize().unwrap()).unwrap();
        let top = list(&dir, "", "", false).unwrap();
        assert_eq!(top.items.len(), 1);
        assert_eq!(top.items[0].name, "src");
        let matches = list(&dir, "", "OLÁ", false).unwrap();
        assert_eq!(matches.items.len(), 1);
        assert_eq!(
            preview(&dir, Path::new(&matches.items[0].path)).unwrap(),
            "fn main() {}"
        );
        assert_eq!(list(&dir, "", "ol", true).unwrap().items.len(), 2);
    }
    #[test]
    fn rejects_binary_and_oversized_files() {
        let project = tempfile::tempdir().unwrap();
        let dir = root(project.path().canonicalize().unwrap()).unwrap();
        dir.write("binary", [0, 1, 2]).unwrap();
        dir.write("large", vec![65; MAX_BYTES as usize + 1])
            .unwrap();
        for name in [
            "binary",
            "large",
            "missing",
            "/etc/passwd",
            "../file",
            ".git/config",
        ] {
            assert!(preview(&dir, Path::new(name)).is_err());
        }
    }
    #[cfg(unix)]
    #[test]
    fn refuses_external_links_and_replaced_root() {
        let project = tempfile::tempdir().unwrap();
        let base = project.path().canonicalize().unwrap();
        let other = tempfile::tempdir().unwrap();
        fs::write(other.path().join("outside"), "secret").unwrap();
        std::os::unix::fs::symlink(other.path(), base.join("link")).unwrap();
        let dir = root(base.clone()).unwrap();
        assert!(root(base.join("link")).is_err());
        assert!(preview(&dir, Path::new("link/outside")).is_err());
        assert!(list(&dir, "link", "", true).is_err());
        assert!(list(&dir, "", "outside", true).unwrap().items.is_empty())
    }
    #[test]
    fn detects_repository_and_worktree_without_following_pointers() {
        let project = tempfile::tempdir().unwrap();
        let dir = root(project.path().canonicalize().unwrap()).unwrap();
        assert!(repository(&dir, Path::new("")).is_none());
        dir.create_dir_all("app/.git").unwrap();
        dir.write("app/.git/HEAD", "ref: refs/heads/main\n")
            .unwrap();
        assert_eq!(
            repository(&dir, Path::new("app"))
                .unwrap()
                .branch
                .as_deref(),
            Some("main")
        );
        dir.write(".git", "gitdir: /other").unwrap();
        assert!(repository(&dir, Path::new("")).unwrap().branch.is_none());
    }
}

pub fn directory(base: &Path, relative: &str) -> Result<PathBuf, String> {
    let dir = root(base.to_owned())?;
    let path = Path::new(relative);
    validate(&dir, path)?;
    let full = base.join(path).canonicalize().map_err(|_| MISSING)?;
    if !full.starts_with(base) || !full.is_dir() {
        return Err(DENIED.into());
    }
    Ok(full)
}

#[tauri::command]
pub async fn choose_directory(
    store: State<'_, Store>,
    project: i64,
) -> Result<Option<String>, String> {
    let base = store.project_path(project)?;
    let Some(chosen) = rfd::AsyncFileDialog::new()
        .set_title(crate::i18n::pick(
            "Escolha uma pasta dentro do projeto",
            "Choose a folder inside the project",
        ))
        .set_directory(&base)
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let path = chosen
        .path()
        .strip_prefix(&base)
        .map_err(|_| DENIED)?
        .to_str()
        .ok_or(DENIED)?;
    directory(&base, path)?;
    Ok(Some(path.to_owned()))
}
