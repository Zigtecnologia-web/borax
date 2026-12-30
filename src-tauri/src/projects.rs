use crate::storage::Store;
use serde::Serialize;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use tauri::State;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: i64,
    name: String,
    path: String,
    favorite: bool,
    created_at: String,
    updated_at: String,
    last_accessed_at: String,
}

fn database_error(_: rusqlite::Error) -> String {
    "Falha ao acessar o catálogo de projetos.".into()
}

impl Store {
    pub(crate) fn db(&self) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, String> {
        self.0.lock().map_err(|_| "Banco indisponível.".into())
    }
    pub fn project_path(&self, id: i64) -> Result<PathBuf, String> {
        let path: String = self
            .db()?
            .query_row("SELECT path FROM projects WHERE id=?1", [id], |r| r.get(0))
            .map_err(|_| "Projeto não encontrado.")?;
        Ok(PathBuf::from(path))
    }
    fn catalog(&self) -> Result<Vec<Project>, String> {
        let db = self.db()?;
        let mut stmt=db.prepare("SELECT id,name,path,favorite,created_at,updated_at,last_accessed_at FROM projects ORDER BY last_accessed_at DESC,id DESC").map_err(database_error)?;
        let rows = stmt
            .query_map([], |row| {
                Ok(Project {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    favorite: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    last_accessed_at: row.get(6)?,
                })
            })
            .map_err(database_error)?;
        rows.collect::<rusqlite::Result<_>>()
            .map_err(database_error)
    }
    pub(crate) fn register(&self, selection: &Path, name: Option<&str>) -> Result<i64, String> {
        let root = selection
            .canonicalize()
            .map_err(|_| "Pasta indisponível.")?;
        let path = if let Some(name) = name {
            let name = valid_name(name)?;
            let dir = root.join(name);
            fs::create_dir(&dir).map_err(|err| match err.kind() {
                ErrorKind::AlreadyExists => EXISTS,
                _ => "Não foi possível criar a pasta. Confira o nome e a permissão de escrita.",
            })?;
            dir
        } else {
            root
        };
        fs::read_dir(&path).map_err(|_| "Não foi possível ler a pasta selecionada.")?;
        let text = path
            .to_str()
            .ok_or("Caminho com codificação incompatível.")?;
        let label = path.file_name().and_then(|n| n.to_str()).unwrap_or(text);
        let mut db = self.db()?;
        let tx = db.transaction().map_err(database_error)?;
        let id:i64=tx.query_row("INSERT INTO projects(name,path) VALUES(?1,?2)
            ON CONFLICT(path) DO UPDATE SET last_accessed_at=excluded.last_accessed_at,updated_at=excluded.updated_at RETURNING id",
            [label,text],|row|row.get(0)).map_err(database_error)?;
        tx.execute(
            "UPDATE sessions SET project_id=?1 WHERE working_directory=?2 AND project_id<>?1",
            rusqlite::params![id, text],
        )
        .map_err(database_error)?;
        tx.commit().map_err(database_error)?;
        Ok(id)
    }
    pub(crate) fn forget(&self, id: i64) -> Result<(), String> {
        let mut db = self.db()?;
        let tx = db.transaction().map_err(database_error)?;
        let count = tx
            .execute(
                "DELETE FROM projects WHERE id=?1 AND NOT EXISTS(
        SELECT 1 FROM sessions JOIN turns ON sessions.id=turns.session_id
        WHERE sessions.project_id=?1 AND turns.status IN ('running','permission'))",
                [id],
            )
            .map_err(database_error)?;
        if count == 0 {
            return Err("Encerre as execuções do projeto antes de removê-lo.".into());
        }
        tx.execute(
            "DELETE FROM preferences WHERE key IN (?1,?2)",
            [format!("environment.{id}"), format!("jira.{id}")],
        )
        .map_err(database_error)?;
        tx.commit().map_err(database_error)
    }
}
/// Mensagem que a interface reconhece para oferecer abrir o projeto existente.
pub const EXISTS: &str = "Esse nome já existe. Escolha outro ou abra a pasta existente.";

/// Pasta padrão dos projetos novos: Documentos/BÓRAX.
fn default_parent() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or("Pasta pessoal indisponível.")?;
    Ok(PathBuf::from(home).join("Documents").join("BÓRAX"))
}

impl Store {
    /// Cria `parent/name` e cadastra. Com `reuse`, abre a pasta que já existir.
    pub(crate) fn create_in(&self, parent: &Path, name: &str, reuse: bool) -> Result<i64, String> {
        let name = valid_name(name)?;
        fs::create_dir_all(parent).map_err(|_| {
            "Não foi possível criar a pasta Documentos/BÓRAX. Permita o acesso a Documentos em Ajustes do Sistema > Privacidade e Segurança."
        })?;
        let dir = parent.join(name);
        if reuse && dir.is_dir() {
            return self.register(&dir, None);
        }
        self.register(parent, Some(name))
    }
}

fn valid_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    if name.is_empty()
        || name.starts_with('.')
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
        || name.len() > 255
    {
        return Err("Informe apenas um nome de pasta válido, sem barras ou dois-pontos.".into());
    }
    Ok(name)
}
#[tauri::command]
pub fn list_projects(store: State<'_, Store>) -> Result<Vec<Project>, String> {
    store.catalog()
}

#[tauri::command]
pub async fn pick_project(
    store: State<'_, Store>,
    name: Option<String>,
) -> Result<Option<i64>, String> {
    let title = match name.as_deref() {
        Some(n) => crate::i18n::say!(
            "Onde criar a pasta “{}”?",
            "Where should the folder “{}” be created?",
            valid_name(n)?
        ),
        None => crate::i18n::pick("Abrir projeto existente", "Open existing project").to_owned(),
    };
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title(title)
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    store.register(folder.path(), name.as_deref()).map(Some)
}

/// Cria o projeto em Documentos/BÓRAX sem abrir diálogo.
#[tauri::command]
pub fn create_project(store: State<'_, Store>, name: String, reuse: bool) -> Result<i64, String> {
    store.create_in(&default_parent()?, &name, reuse)
}

#[tauri::command]
pub async fn activate_project(store: State<'_, Store>, id: i64) -> Result<(), String> {
    crate::files::root(store.project_path(id)?)?;
    store
        .db()?
        .execute(
            "UPDATE projects SET last_accessed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1",
            [id],
        )
        .map_err(database_error)?;
    Ok(())
}
#[tauri::command]
pub fn favorite_project(store: State<'_, Store>, id: i64, favorite: bool) -> Result<(), String> {
    store.db()?.execute("UPDATE projects SET favorite=?1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?2",rusqlite::params![favorite,id]).map_err(database_error)?;
    Ok(())
}
#[tauri::command]
pub fn remove_project(
    jobs: State<'_, crate::chat::Jobs>,
    mcp: State<'_, crate::mcp::Manager>,
    store: State<'_, Store>,
    terminals: State<'_, crate::terminal::Terminals>,
    id: i64,
) -> Result<(), String> {
    if terminals.has_project(id) {
        return Err("Feche os terminais do projeto antes de removê-lo.".into());
    }
    jobs.forget_project(&store, id)?;
    mcp.detach(id);
    crate::mcp::resume::forget_project(&store, id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrates_registers_reopens_and_forgets() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("old.sqlite");
        let old = rusqlite::Connection::open(&db).unwrap();
        old.execute_batch(include_str!("../migrations/001.sql"))
            .unwrap();
        old.execute(
            "INSERT INTO preferences(key,value) VALUES('appearance',?1)",
            [serde_json::to_string(&crate::storage::Preferences::default()).unwrap()],
        )
        .unwrap();
        drop(old);
        let store = Store::open(&db).unwrap();
        assert_eq!(store.load().unwrap(), Default::default());
        let id = store.register(dir.path(), Some("Meu app")).unwrap();
        let root = dir.path().join("Meu app");
        let file = root.join("teste.txt");
        fs::write(&file, "preservar").unwrap();
        assert!(store.register(dir.path(), Some("Meu app")).is_err());
        assert_eq!(store.register(&root, None).unwrap(), id);
        drop(store);
        let store = Store::open(&db).unwrap();
        let catalog = store.catalog().unwrap();
        assert_eq!(catalog.len(), 1);
        assert_eq!(catalog[0].name, "Meu app");
        store.forget(id).unwrap();
        assert!(store.project_path(id).is_err());
        assert_eq!(fs::read_to_string(file).unwrap(), "preservar");
    }
    #[test]
    fn creates_in_default_folder_and_reuses_only_when_asked() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("db.sqlite")).unwrap();
        let parent = dir.path().join("Documents").join("BÓRAX");
        let id = store.create_in(&parent, " Meu app ", false).unwrap();
        let root = parent.canonicalize().unwrap().join("Meu app");
        assert!(root.is_dir());
        fs::write(root.join("a.txt"), "preservar").unwrap();
        assert_eq!(
            store.create_in(&parent, "Meu app", false),
            Err(EXISTS.into())
        );
        assert_eq!(store.create_in(&parent, "Meu app", true).unwrap(), id);
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "preservar");
        assert_eq!(store.catalog().unwrap().len(), 1);
        assert!(store.create_in(&parent, "../fora", false).is_err());
        assert!(!dir.path().join("Documents").join("fora").exists());
    }
    #[test]
    fn rejects_unsafe_names() {
        for n in [
            " ", "..", ".", ".oculto", "../fora", "/tmp", "a/b", "a:b", "a\nxyz",
        ] {
            assert!(valid_name(n).is_err());
        }
    }
}
