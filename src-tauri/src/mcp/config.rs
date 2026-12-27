use crate::{agents::process, storage::Store};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{env, os::unix::fs::PermissionsExt, path::PathBuf};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(skip)]
    pub directory: Option<PathBuf>,
    pub name: String,
    pub description: String,
    pub executable: String,
    pub args: Vec<String>,
    pub timeout: u64,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub settings: super::transport::Settings,
    #[serde(default)]
    pub retries: u8,
    #[serde(default)]
    pub execution: u64,
    #[serde(default)]
    pub cwd: bool,
    #[serde(default)]
    pub auto: bool,
}
pub(super) fn sensitive(s: &str) -> bool {
    let s = s.to_ascii_lowercase();
    [
        "token=",
        "token:",
        "--token",
        "access_token",
        "password",
        "secret",
        "api-key",
        "api_key",
        "apikey",
        "authorization",
        "bearer ",
        "sk-proj-",
        "sk-ant-",
        "ghp_",
        "npm_",
    ]
    .iter()
    .any(|k| s.contains(k))
        || (s.contains("://") && s.contains('@'))
}
impl Config {
    pub fn validate(&self) -> Result<PathBuf, String> {
        let exe = &self.executable;
        if self.name.trim().is_empty()
            || self.name.trim() != self.name
            || self.name.len() > 100
            || self.description.len() > 500
            || !(1..=120).contains(&self.timeout)
        {
            return Err("Confira nome, descrição e limite de 1 a 120 segundos.".into());
        }
        if self.args.len() > 64
            || self
                .args
                .iter()
                .chain([exe, &self.name, &self.description])
                .any(|s| {
                    s.len() > 2048
                        || s.chars().any(|c| {
                            c.is_control()
                                || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
                        })
                        || sensitive(s)
                })
        {
            return Err("Use somente texto público, sem credenciais ou caracteres de controle e até 64 argumentos.".into());
        }
        self.settings.validate(!self.url.is_empty())?;
        if self.retries > 3 || self.execution > 300 {
            return Err("Limites ou escopo inválidos.".into());
        }
        if !self.url.is_empty() {
            super::transport::url(&self.url)?;
            if !exe.is_empty() || !self.args.is_empty() || self.cwd {
                return Err("HTTP não aceita comando.".into());
            }
            return Ok(PathBuf::new());
        }
        if exe.is_empty()
            || exe.trim() != exe
            || exe.starts_with('-')
            || (exe.contains('/') && !exe.starts_with('/'))
        {
            return Err("Informe o nome ou caminho absoluto do executável.".into());
        }
        let path = env::split_paths(&process::path())
            .map(|dir| dir.join(exe))
            .find(|p| {
                p.metadata()
                    .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
            })
            .ok_or(if matches!(exe.as_str(), "npx" | "node" | "npm") {
                "Node.js não encontrado. Instale pelo site nodejs.org e tente de novo."
            } else {
                "Executável ausente ou sem permissão de execução."
            })?;
        Ok(path)
    }
}
const DB: &str = "Falha ao acessar servidores MCP.";
pub fn list(store: &Store) -> Result<Vec<(i64, Config)>, String> {
    let db = store.db()?;
    let mut stmt = db
        .prepare("SELECT id,config FROM mcp_servers ORDER BY name")
        .map_err(|_| DB)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get::<_, String>(1)?)))
        .map_err(|_| DB)?;
    rows.map(|row| {
        let (id, raw) = row.map_err(|_| DB)?;
        Ok((id, serde_json::from_str(&raw).map_err(|_| DB)?))
    })
    .collect()
}
pub fn get(store: &Store, id: i64) -> Result<Config, String> {
    list(store)?
        .into_iter()
        .find(|(key, _)| *key == id)
        .map(|(_, c)| c)
        .ok_or("Servidor não encontrado.".into())
}
pub fn save(store: &Store, id: Option<i64>, c: &Config) -> Result<i64, String> {
    c.validate()?;
    let raw = serde_json::to_string(c).map_err(|_| DB)?;
    let db = store.db()?;
    let result = if let Some(key) = id {
        db.execute(
            "UPDATE mcp_servers SET name=?,config=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
            params![c.name, raw, key],
        )
    } else {
        db.execute(
            "INSERT INTO mcp_servers(name,config) VALUES(?,?)",
            params![c.name, raw],
        )
    };
    match result {
        Ok(1) => Ok(id.unwrap_or_else(|| db.last_insert_rowid())),
        Err(e) if e.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation) => {
            Err("Nome já cadastrado.".into())
        }
        _ => Err(DB.into()),
    }
}
pub fn remove(store: &Store, id: i64) -> Result<(), String> {
    match store
        .db()?
        .execute("DELETE FROM mcp_servers WHERE id=?", [id])
    {
        Ok(1) => Ok(()),
        _ => Err(DB.into()),
    }
}

impl Config {
    // Only handle an unambiguous npx invocation with pre-existing install consent.
    pub(super) fn latest_args(&self) -> Option<Vec<String>> {
        if !self.url.is_empty()
            || !std::path::Path::new(&self.executable)
                .file_name()?
                .to_str()?
                .eq_ignore_ascii_case("npx")
        {
            return None;
        }
        let [yes, spec, rest @ ..] = self.args.as_slice() else {
            return None;
        };
        if !matches!(yes.as_str(), "-y" | "--yes") {
            return None;
        }
        let name = spec.strip_suffix("@latest").unwrap_or(spec);
        let valid = |s: &str| {
            s.starts_with(|c: char| c.is_ascii_alphanumeric())
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        };
        if let Some(scoped) = name.strip_prefix('@') {
            let (scope, package) = scoped.split_once('/')?;
            if !valid(scope) || !valid(package) {
                return None;
            }
        } else if !valid(name) {
            return None;
        }
        let mut args = vec![
            yes.clone(),
            "--prefer-online".into(),
            format!("{name}@latest"),
        ];
        args.extend_from_slice(rest);
        Some(args)
    }
}
