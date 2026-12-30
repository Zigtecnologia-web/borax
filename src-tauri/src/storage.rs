use crate::agents::{Agent, PermissionMode};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::Mutex};

#[derive(Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}
#[derive(Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Density {
    #[default]
    #[serde(alias = "balanced", alias = "dense")]
    Minimal,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Panel {
    visible: bool,
    width: u16,
}
#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Preferences {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    models: Option<ModelChoices>,
    #[serde(default)]
    claude: PermissionMode,
    #[serde(default)]
    codex: PermissionMode,
    #[serde(default, rename = "mcpProfile")]
    mcp_profile: McpProfile,
    #[serde(default, skip_serializing_if = "Collapsed::empty")]
    collapsed: Collapsed,
    #[serde(
        default,
        rename = "hideBori",
        skip_serializing_if = "std::ops::Not::not"
    )]
    hide_bori: bool,
    #[serde(
        default,
        rename = "hideChanges",
        skip_serializing_if = "std::ops::Not::not"
    )]
    hide_changes: bool,
    /// Desliga o repasse das chaves de API exportadas no shell (ADR 041).
    #[serde(
        default,
        rename = "ignoreShellKeys",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub ignore_shell_keys: bool,
    /// Quais eventos viram notificação do sistema (ADR 107).
    #[serde(default, skip_serializing_if = "Notifications::is_default")]
    pub notifications: Notifications,
    /// Idioma da interface; ausente = seguir o sistema (ADR 118).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    language: Option<crate::i18n::Language>,
    theme: Theme,
    density: Density,
    left: Panel,
    right: Panel,
}

/// Notificações nativas por tipo de evento; todas ligadas por padrão (ADR 107).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Notifications {
    #[serde(default = "on")]
    pub approvals: bool,
    #[serde(default = "on")]
    pub done: bool,
    #[serde(default = "on")]
    pub failed: bool,
}
fn on() -> bool {
    true
}
impl Default for Notifications {
    fn default() -> Self {
        Self {
            approvals: true,
            done: true,
            failed: true,
        }
    }
}
impl Notifications {
    fn is_default(&self) -> bool {
        self == &Self::default()
    }
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ModelChoices {
    agent: Agent,
    #[serde(skip_serializing_if = "Option::is_none")]
    claude: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    codex: Option<String>,
}

#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Collapsed {
    workspace: bool,
    development: bool,
    testing: bool,
}
impl Collapsed {
    fn empty(&self) -> bool {
        self == &Self::default()
    }
}
#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum McpProfile {
    Claude,
    #[default]
    Codex,
    Inspector,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            models: None,
            claude: PermissionMode::Manual,
            codex: PermissionMode::Manual,
            mcp_profile: McpProfile::Codex,
            collapsed: Collapsed::default(),
            hide_bori: false,
            hide_changes: false,
            ignore_shell_keys: false,
            notifications: Notifications::default(),
            language: None,
            theme: Theme::System,
            density: Density::Minimal,
            left: Panel {
                visible: true,
                width: 224,
            },
            right: Panel {
                visible: true,
                width: 258,
            },
        }
    }
}
impl Preferences {
    fn validate(&self) -> Result<(), String> {
        if let Some(models) = &self.models {
            if [&models.claude, &models.codex]
                .into_iter()
                .flatten()
                .any(|id| !crate::agents::models::valid_id(id))
            {
                return Err("Identificador de modelo inválido.".into());
            }
        }
        self.claude.validate(Agent::Claude)?;
        self.codex.validate(Agent::Codex)?;
        if [self.left.width, self.right.width]
            .iter()
            .all(|w| (190..=460).contains(w))
        {
            Ok(())
        } else {
            Err("Largura de painel inválida.".into())
        }
    }
}
#[derive(Clone)]
pub struct Store(pub(crate) std::sync::Arc<Mutex<Connection>>);
type StorageError = Box<dyn std::error::Error>;
impl Store {
    pub fn open_desktop(path: &Path) -> Result<Self, StorageError> {
        if path.is_file() {
            let db = Connection::open(path)?;
            let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
            if matches!(version, 5..=16) {
                let backup = path.with_extension(format!("v{version}.sqlite3"));
                if !backup.try_exists()? {
                    let tmp = tempfile::NamedTempFile::new_in(
                        path.parent().ok_or("Diretório inválido")?,
                    )?;
                    db.execute(
                        "VACUUM INTO ?1",
                        [tmp.path().to_str().ok_or("Caminho inválido")?],
                    )?;
                    tmp.persist_noclobber(backup)?;
                }
            }
        }
        Self::open(path)
    }

    pub fn open(path: &Path) -> Result<Self, StorageError> {
        let mut db = Connection::open(path)?;
        let tx = db.transaction()?;
        let version: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if !(0..=17).contains(&version) {
            return Err("Versão de banco incompatível".into());
        }
        if version == 0 {
            tx.execute_batch(include_str!("../migrations/001.sql"))?;
        }
        if version < 2 {
            tx.execute_batch(include_str!("../migrations/002.sql"))?;
        }
        if version < 3 {
            tx.execute_batch(include_str!("../migrations/003.sql"))?;
        }
        if version < 4 {
            tx.execute_batch(include_str!("../migrations/004.sql"))?;
        }
        if version < 5 {
            tx.execute_batch(include_str!("../migrations/005.sql"))?;
        }
        if version < 6 {
            tx.execute_batch(include_str!("../migrations/006.sql"))?;
        }
        if version < 7 {
            tx.execute_batch(include_str!("../migrations/007.sql"))?;
        }
        if version < 8 {
            tx.execute_batch(include_str!("../migrations/008.sql"))?;
        }
        if version < 9 {
            tx.execute_batch(include_str!("../migrations/009.sql"))?;
        }
        if version < 10 {
            tx.execute_batch(include_str!("../migrations/010.sql"))?;
        }
        if version < 11 {
            tx.execute_batch(include_str!("../migrations/011.sql"))?;
        }
        if version < 12 {
            // ADD COLUMN cannot be repeated, so the migration runs only once.
            let planned = tx
                .prepare("SELECT 1 FROM pragma_table_info('turns') WHERE name='plan'")?
                .exists([])?;
            if planned {
                tx.execute_batch("PRAGMA user_version=12")?;
            } else {
                tx.execute_batch(include_str!("../migrations/012.sql"))?;
            }
        }
        if version < 13 {
            tx.execute_batch(include_str!("../migrations/013.sql"))?;
        }
        if version < 14 {
            tx.execute_batch(include_str!("../migrations/014.sql"))?;
        }
        if version < 15 {
            tx.execute_batch(include_str!("../migrations/015.sql"))?;
        }
        if version < 16 {
            tx.execute_batch(include_str!("../migrations/016.sql"))?;
        }
        if version < 17 {
            tx.execute_batch(include_str!("../migrations/017.sql"))?;
        }
        // Checks cut short by a restart never finished.
        tx.execute("DELETE FROM turn_pages WHERE shown=0", [])?;
        tx.execute("UPDATE turns SET status='stopped',permission=NULL WHERE status IN ('running','permission')",[])?;
        tx.execute_batch("CREATE TEMP TABLE live_usage(turn_id INTEGER PRIMARY KEY,used INTEGER NOT NULL,capacity INTEGER)")?;
        tx.commit()?;
        Ok(Self(std::sync::Arc::new(Mutex::new(db))))
    }
    pub fn load(&self) -> Result<Preferences, String> {
        let db = self.0.lock().map_err(|_| "Banco indisponível.")?;
        let raw: Option<String> = db
            .query_row(
                "SELECT value FROM preferences WHERE key='appearance'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Falha ao ler preferências.")?;
        let Some(raw) = raw else {
            return Ok(Preferences::default());
        };
        // Compatibilidade apenas na leitura do banco. O IPC continua estrito.
        let mut saved: serde_json::Value =
            serde_json::from_str(&raw).map_err(|_| "Preferências incompatíveis.")?;
        if saved.get("mcpProfile").and_then(|v| v.as_str()) == Some("opencode") {
            saved["mcpProfile"] = serde_json::json!(McpProfile::default());
        }
        let prefs: Preferences =
            serde_json::from_value(saved).map_err(|_| "Preferências incompatíveis.")?;
        prefs.validate()?;
        Ok(prefs)
    }
    /// Valor bruto de outra preferência, como a voz, no mesmo armazenamento.
    pub fn read_value(&self, key: &str) -> Result<Option<String>, String> {
        let db = self.0.lock().map_err(|_| "Banco indisponível.")?;
        db.query_row("SELECT value FROM preferences WHERE key=?1", [key], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|_| "Falha ao ler preferências.".into())
    }
    pub fn write_value(&self, key: &str, value: &str) -> Result<(), String> {
        if key == "appearance" {
            return Err("Chave reservada.".into());
        }
        self.0.lock().map_err(|_| "Banco indisponível.")?.execute("INSERT INTO preferences(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[key,value]).map_err(|_|"Falha ao salvar preferências.")?;
        Ok(())
    }
    pub fn save(&self, prefs: &Preferences) -> Result<(), String> {
        prefs.validate()?;
        let raw = serde_json::to_string(prefs).map_err(|_| "Preferências inválidas.")?;
        self.0.lock().map_err(|_|"Banco indisponível.")?.execute("INSERT INTO preferences(key,value) VALUES('appearance',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[raw]).map_err(|_|"Falha ao salvar preferências.")?;
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retired_profile_preserves_settings_without_accepting_invalid_ipc() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.sqlite")).unwrap();
        let prefs = Preferences {
            hide_bori: true,
            ..Default::default()
        };
        let mut saved = serde_json::json!(prefs);
        saved["mcpProfile"] = serde_json::json!("opencode");
        assert!(serde_json::from_value::<Preferences>(saved.clone()).is_err());
        store
            .db()
            .unwrap()
            .execute(
                "INSERT OR REPLACE INTO preferences(key,value) VALUES('appearance',?)",
                [saved.to_string()],
            )
            .unwrap();
        assert_eq!(store.load().unwrap(), prefs);
    }
    #[test]
    fn legacy_density_preserves_other_preferences() {
        let prefs = Preferences {
            theme: Theme::Dark,
            ..Default::default()
        };
        let mut saved = serde_json::json!(prefs);
        assert_eq!(saved["density"], "minimal");
        for legacy in ["balanced", "dense"] {
            saved["density"] = serde_json::json!(legacy);
            assert_eq!(
                serde_json::from_value::<Preferences>(saved.clone()).unwrap(),
                prefs
            );
        }
    }
    #[test]
    fn persists_after_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        let store = Store::open(&path).unwrap();
        assert_eq!(store.load().unwrap(), Preferences::default());
        let prefs = Preferences {
            claude: PermissionMode::Auto,
            codex: PermissionMode::WorkspaceWrite,
            mcp_profile: McpProfile::Claude,
            models: Some(ModelChoices {
                agent: Agent::Codex,
                claude: Some("sonnet".into()),
                codex: Some("gpt-example".into()),
            }),
            hide_bori: true,
            hide_changes: true,
            ignore_shell_keys: true,
            theme: Theme::Dark,
            collapsed: Collapsed {
                development: true,
                ..Default::default()
            },
            ..Default::default()
        };
        store.save(&prefs).unwrap();
        drop(store);
        assert_eq!(Store::open(&path).unwrap().load().unwrap(), prefs);
    }
    #[test]
    fn notifications_default_on_and_reject_unknown_kinds() {
        let raw = serde_json::to_value(Preferences::default()).unwrap();
        assert!(raw.get("notifications").is_none());
        let mut partial = raw.clone();
        partial["notifications"] = serde_json::json!({"done": false});
        let prefs: Preferences = serde_json::from_value(partial).unwrap();
        assert!(prefs.notifications.approvals && !prefs.notifications.done);
        assert!(prefs.notifications.failed);
        let mut unknown = raw;
        unknown["notifications"] = serde_json::json!({"sound": true});
        assert!(serde_json::from_value::<Preferences>(unknown).is_err());
    }

    #[test]
    fn validates_model_preferences_without_requiring_a_live_catalog() {
        let mut raw = serde_json::to_value(Preferences::default()).unwrap();
        assert!(raw.get("models").is_none());
        for id in ["", "--model", "a b", "default", &"z".repeat(201)] {
            raw["models"] = serde_json::json!({"agent":"claude","claude":id});
            assert!(serde_json::from_value::<Preferences>(raw.clone())
                .unwrap()
                .validate()
                .is_err());
        }
        raw["models"] = serde_json::json!({"agent":"claude","codex":"gpt-example"});
        assert!(serde_json::from_value::<Preferences>(raw)
            .unwrap()
            .validate()
            .is_ok());
    }
    #[test]
    fn reviews_are_visible_by_default_and_require_boolean() {
        let mut raw = serde_json::to_value(Preferences::default()).unwrap();
        assert!(raw.get("hideChanges").is_none());
        raw["hideChanges"] = serde_json::json!("false");
        assert!(serde_json::from_value::<Preferences>(raw).is_err());
    }
    #[test]
    fn mascot_is_visible_by_default_and_requires_boolean() {
        let mut raw = serde_json::to_value(Preferences::default()).unwrap();
        assert!(raw.get("hideBori").is_none());
        raw["hideBori"] = serde_json::json!("false");
        assert!(serde_json::from_value::<Preferences>(raw).is_err());
    }
    #[test]
    fn accepts_legacy_navigation_and_rejects_unknown_groups() {
        let mut raw = serde_json::to_value(Preferences::default()).unwrap();
        assert!(raw.get("collapsed").is_none());
        assert_eq!(
            serde_json::from_value::<Preferences>(raw.clone()).unwrap(),
            Preferences::default()
        );
        raw["collapsed"] = serde_json::json!({"testing":true});
        assert!(
            serde_json::from_value::<Preferences>(raw.clone())
                .unwrap()
                .collapsed
                .testing
        );
        for bad in [
            serde_json::json!({"other":true}),
            serde_json::json!({"workspace":"false"}),
        ] {
            raw["collapsed"] = bad;
            assert!(serde_json::from_value::<Preferences>(raw.clone()).is_err());
        }
    }
    #[test]
    fn rejects_invalid_width() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let mut p = Preferences {
            codex: PermissionMode::Auto,
            ..Default::default()
        };
        assert!(store.save(&p).is_err());
        p.codex = PermissionMode::Manual;
        p.left.width = 500;
        assert!(store.save(&p).is_err());
        assert_eq!(store.load().unwrap(), Preferences::default());
    }
    #[test]
    fn refuses_future_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        Connection::open(&path)
            .unwrap()
            .execute_batch("PRAGMA user_version=18")
            .unwrap();
        assert!(Store::open(&path).is_err());
    }
    #[test]
    fn migration_17_drops_the_discarded_quality_tables() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        drop(Store::open(&path).unwrap());
        let db = Connection::open(&path).unwrap();
        db.execute_batch(
            "CREATE TABLE quality_runs(id INTEGER PRIMARY KEY);
             CREATE INDEX quality_runs_root ON quality_runs(id);
             CREATE TABLE quality_approvals(root TEXT);
             PRAGMA user_version=16;",
        )
        .unwrap();
        drop(db);
        drop(Store::open(&path).unwrap());
        let db = Connection::open(&path).unwrap();
        let left: i64 = db
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name LIKE 'quality%'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
        let version: i64 = db
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, 17);
    }
}

#[test]
fn desktop_keeps_pre_migration_snapshot() -> Result<(), StorageError> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("studio.sqlite3");
    let db = Connection::open(&path)?;
    for sql in [
        include_str!("../migrations/001.sql"),
        include_str!("../migrations/002.sql"),
        include_str!("../migrations/003.sql"),
        include_str!("../migrations/004.sql"),
        include_str!("../migrations/005.sql"),
        include_str!("../migrations/006.sql"),
    ] {
        db.execute_batch(sql)?;
    }
    db.execute(
        "INSERT INTO mcp_servers(name,config) VALUES ('fixture','{}')",
        [],
    )?;
    drop(db);
    drop(Store::open_desktop(&path)?);
    drop(Store::open_desktop(&path)?);
    for (file, version) in [(path, 17), (dir.path().join("studio.v6.sqlite3"), 6)] {
        let db = Connection::open(file)?;
        assert_eq!(
            db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?,
            version
        );
        assert_eq!(
            db.query_row("SELECT name FROM mcp_servers", [], |r| r
                .get::<_, String>(0))?,
            "fixture"
        );
    }
    Ok(())
}

#[test]
fn desktop_keeps_schema_nine_before_turn_timing() -> Result<(), StorageError> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("studio.sqlite3");
    let store = Store::open(&path)?;
    store
        .0
        .lock()
        .unwrap()
        .execute_batch("ALTER TABLE turns DROP COLUMN finished_at; PRAGMA user_version=9;")?;
    drop(store);
    drop(Store::open_desktop(&path)?);
    let snapshot = dir.path().join("studio.v9.sqlite3");
    assert!(snapshot.is_file());
    assert_eq!(
        Connection::open(snapshot)?.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?,
        9
    );
    Connection::open(path)?.prepare("SELECT finished_at FROM turns")?;
    Ok(())
}

#[test]
fn reviews_upgrade_saves_a_private_schema_ten_copy() -> Result<(), StorageError> {
    let temp = tempfile::tempdir()?;
    let path = temp.path().join("studio.sqlite3");
    let store = Store::open(&path)?;
    store.0.lock().unwrap().execute_batch(
        "DROP TRIGGER reviews_forget; DROP TABLE reviews; PRAGMA user_version=10;",
    )?;
    drop(store);
    let upgraded = Store::open_desktop(&path)?;
    upgraded
        .0
        .lock()
        .unwrap()
        .prepare("SELECT summary FROM reviews")?;
    let backup = temp.path().join("studio.v10.sqlite3");
    assert!(backup.exists());
    assert_eq!(
        Connection::open(backup)?.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?,
        10
    );
    Ok(())
}

#[test]
fn plan_upgrade_keeps_turns_as_ordinary_and_saves_a_schema_eleven_copy() -> Result<(), StorageError>
{
    let temp = tempfile::tempdir()?;
    let path = temp.path().join("studio.sqlite3");
    let store = Store::open(&path)?;
    store.0.lock().unwrap().execute_batch(
        "INSERT INTO projects(path,name) VALUES('/tmp/x','x');
         INSERT INTO sessions(project_id,working_directory,agent,title) VALUES(1,'/tmp/x','claude','t');
         INSERT INTO turns(session_id,prompt,status) VALUES(1,'antes','done');
         ALTER TABLE turns DROP COLUMN plan; PRAGMA user_version=11;",
    )?;
    drop(store);
    let upgraded = Store::open_desktop(&path)?;
    let plan: i64 = upgraded
        .0
        .lock()
        .unwrap()
        .query_row("SELECT plan FROM turns", [], |r| r.get(0))?;
    assert_eq!(plan, 0);
    let backup = temp.path().join("studio.v11.sqlite3");
    assert_eq!(
        Connection::open(backup)?.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?,
        11
    );
    Ok(())
}
