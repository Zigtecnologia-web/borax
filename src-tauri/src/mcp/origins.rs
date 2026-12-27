// Native MCP names are scoped to a CLI. Matching is evidence of overlap,
// never proof of an OAuth identity. No exception lifts a hold (ADR 075).
use super::{access, config, Config, Store};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    process::Command,
};
use tauri::State;

const ERROR: &str =
    "Não foi possível verificar as origens MCP. Confira os arquivos de configuração do agente.";
const ROVO: &str = "claude.ai Atlassian Rovo";

pub fn valid(agent: &str, name: &str) -> bool {
    // Apps do ChatGPT no Codex: "app:" + identificador do conector.
    if let Some(id) = name.strip_prefix("app:").filter(|_| agent == "codex") {
        return !id.is_empty()
            && id.len() <= 96
            && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
    }
    matches!(agent, "claude" | "codex")
        && !name.is_empty()
        && name.len() <= 128
        && name.trim() == name
        && name != "borax_session"
        && !config::sensitive(name)
        && name.bytes().all(|b| {
            b.is_ascii_alphanumeric()
                || b"_-".contains(&b)
                || (agent == "claude" && b" .:".contains(&b))
        })
}

fn endpoint(raw: &str) -> Option<String> {
    let url = url::Url::parse(raw).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?;
    if host == "mcp.atlassian.com" && url.port().is_none() {
        return Some(host.into());
    }
    Some(format!(
        "{}{}",
        url.origin().ascii_serialization(),
        url.path().trim_end_matches('/')
    ))
}
fn target(url: &str, args: &[String]) -> Option<String> {
    endpoint(url).or_else(|| args.iter().find_map(|s| endpoint(s)))
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Native {
    url: String,
    command: String,
    args: Vec<String>,
}
#[derive(Default)]
struct Inventory(Vec<(String, Native)>, Vec<(String, String)>);
impl Inventory {
    fn add(&mut self, map: &Value) -> Result<(), String> {
        if map.is_null() {
            return Ok(());
        }
        for (name, entry) in map.as_object().ok_or(ERROR)? {
            let native = Native::deserialize(entry).map_err(|_| ERROR)?;
            self.0.push((name.clone(), native));
        }
        Ok(())
    }
    fn load(agent: &str, cwd: &Path) -> Result<Self, String> {
        let home = PathBuf::from(std::env::var_os("HOME").ok_or(ERROR)?);
        let mut result = Self::default();
        let mut paths = vec![];
        match agent {
            "claude" => {
                paths.push(
                    crate::agents::process::config_dir("claude")
                        .unwrap_or_else(|| home.clone())
                        .join(".claude.json"),
                );
                paths.extend(cwd.ancestors().map(|p| p.join(".mcp.json")));
            }
            "codex" => {
                result.1 = super::inventory::codex_apps();
                paths.push(
                    crate::agents::process::config_dir("codex")
                        .unwrap_or_else(|| home.join(".codex"))
                        .join("config.toml"),
                );
                paths.extend(cwd.ancestors().map(|p| p.join(".codex/config.toml")));
            }
            _ => return Err(ERROR.into()),
        }
        for path in paths {
            match std::fs::symlink_metadata(&path) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Ok(m) if m.is_file() && m.len() <= 4_194_304 => {}
                _ => return Err(ERROR.into()),
            }
            let raw = std::fs::read_to_string(path).map_err(|_| ERROR)?;
            if agent == "codex" {
                let table: toml::Table = raw.parse().map_err(|_| ERROR)?;
                if let Some(map) = table.get("mcp_servers") {
                    result.add(&serde_json::to_value(map).map_err(|_| ERROR)?)?;
                }
            } else {
                let data: Value = serde_json::from_str(&raw).map_err(|_| ERROR)?;
                result.add(&data["mcpServers"])?;
                for dir in cwd.ancestors() {
                    result.add(&data["projects"][dir.to_string_lossy().as_ref()]["mcpServers"])?;
                }
            }
        }
        Ok(result)
    }
    fn candidates(
        &self,
        agent: &str,
        c: &Config,
        l: &access::Link,
    ) -> Result<BTreeSet<String>, String> {
        let remote = target(&c.url, &c.args);
        let atlassian = remote.as_deref() == Some("mcp.atlassian.com");
        let mut names = BTreeSet::new();
        for (name, n) in &self.0 {
            let same_url = remote.is_some() && target(&n.url, &n.args) == remote;
            let same_stdio = !c.executable.is_empty()
                && !c.args.is_empty()
                && c.executable == n.command
                && c.args == n.args;
            let alias = atlassian
                && matches!(
                    name.to_ascii_lowercase().as_str(),
                    "jira" | "atlassian" | "atlassian-rovo" | "rovo"
                );
            if same_url || same_stdio || alias || name.eq_ignore_ascii_case(&c.name) {
                names.insert(name.clone());
            }
        }
        if agent == "claude" && atlassian {
            names.insert(ROVO.into());
        }
        if agent == "codex" {
            for (id, label) in &self.1 {
                let lower = label.to_ascii_lowercase();
                let alias = atlassian
                    && ["atlassian", "jira", "rovo"]
                        .iter()
                        .any(|k| lower.contains(k));
                if alias || label.eq_ignore_ascii_case(&c.name) {
                    names.insert(format!("app:{id}"));
                }
            }
        }
        for r in &l.rules {
            if r.kind == "origin"
                && r.agent == agent
                && r.policy == "deny"
                && (agent == "claude"
                    || self.0.iter().any(|(n, _)| n == &r.identifier)
                    || self
                        .1
                        .iter()
                        .any(|(id, _)| r.identifier == format!("app:{id}")))
            {
                names.insert(r.identifier.clone());
            }
        }
        if names.iter().any(|n| !valid(agent, n)) {
            return Err(
                "Nome de origem MCP incompatível. Confira as configurações do agente.".into(),
            );
        }
        Ok(names)
    }
}

pub fn check_alias(cwd: &Path, rule: &access::Rule) -> Result<(), String> {
    if !valid(&rule.agent, &rule.identifier) {
        return Err("Nome de origem MCP inválido.".into());
    }
    if rule.agent == "codex" {
        let inv = Inventory::load("codex", cwd)?;
        let known = inv.0.iter().any(|(n, _)| n == &rule.identifier)
            || inv
                .1
                .iter()
                .any(|(id, _)| rule.identifier == format!("app:{id}"));
        if !known {
            return Err(
                "Servidor ausente do config.toml do Codex. Atualize as conexões do agente ou confira o nome."
                    .into(),
            );
        }
    }
    Ok(())
}

#[tauri::command]
pub fn mcp_origins(
    store: State<'_, Store>,
    project: i64,
    id: i64,
    agent: String,
) -> Result<BTreeSet<String>, String> {
    let link = access::link(&store, project, id)?;
    Inventory::load(&agent, &store.project_path(project)?)?.candidates(
        &agent,
        &config::get(&store, id)?,
        &link,
    )
}

/// Origens do agente equivalentes a cada vínculo do projeto:
/// nome → servidor do BÓRAX. Exceções antigas ("allow") são ignoradas.
pub fn matches(
    store: &Store,
    project: i64,
    agent: &str,
    cwd: &Path,
) -> Result<std::collections::BTreeMap<String, i64>, String> {
    let mut found = std::collections::BTreeMap::new();
    let mut inventory = None;
    for l in access::links(store)?
        .into_iter()
        .filter(|l| l.project == project)
    {
        if inventory.is_none() {
            inventory = Some(Inventory::load(agent, cwd)?)
        }
        let candidates =
            inventory
                .as_ref()
                .unwrap()
                .candidates(agent, &config::get(store, l.server)?, &l)?;
        for name in candidates {
            found.entry(name).or_insert(l.server);
        }
    }
    Ok(found)
}

#[derive(Default)]
pub struct Plan(BTreeSet<String>);
impl Plan {
    /// Suspende só as origens cujo servidor do BÓRAX está ativo.
    pub fn new(
        store: &Store,
        project: i64,
        agent: &str,
        cwd: &Path,
        active: &dyn Fn(i64) -> bool,
    ) -> Result<Self, String> {
        Ok(Self::held(matches(store, project, agent, cwd)?, active))
    }
    fn held(found: std::collections::BTreeMap<String, i64>, active: &dyn Fn(i64) -> bool) -> Self {
        Self(
            found
                .into_iter()
                .filter(|(_, server)| active(*server))
                .map(|(name, _)| name)
                .collect(),
        )
    }
    #[cfg(test)]
    fn include(&mut self, names: BTreeSet<String>) {
        self.0.extend(names);
    }
    pub fn apply(&self, cmd: &mut Command, agent: &str) {
        if self.0.is_empty() {
            return;
        }
        if agent == "claude" {
            let denied: Vec<_> = self
                .0
                .iter()
                .map(|name| json!({"serverName":name}))
                .collect();
            cmd.arg("--settings")
                .arg(json!({"deniedMcpServers":denied}).to_string());
        } else {
            for name in &self.0 {
                cmd.arg("-c").arg(match name.strip_prefix("app:") {
                    Some(id) => format!("apps.{id}.enabled=false"),
                    None => format!("mcp_servers.{name}.enabled=false"),
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::tests::fixture;
    fn local() -> access::Link {
        access::Link {
            project: 1,
            server: 2,
            enabled: true,
            settings: Default::default(),
            rules: vec![],
        }
    }
    #[test]
    fn aliases_and_cloud_are_held_before_connection() {
        let mut inventory = Inventory::default();
        inventory
            .add(&json!({
                "atlassian":{"url":"https://mcp.atlassian.com/v2/mcp"},
                "old":{"url":"https://mcp.atlassian.com/v1/mcp/authv2"},
                "unrelated":{"url":"https://mcp.atlassian.com.example.org/v2/mcp"}
            }))
            .unwrap();
        let mut c = fixture("normal");
        c.args = vec![
            "-y".into(),
            "mcp-remote".into(),
            "https://mcp.atlassian.com/v2/mcp".into(),
        ];
        let mut l = local();
        let names = inventory.candidates("claude", &c, &l).unwrap();
        assert_eq!(
            names,
            BTreeSet::from(["atlassian".into(), ROVO.into(), "old".into()])
        );
        let mut plan = Plan::default();
        plan.include(names.clone());
        let mut cmd = Command::new("claude");
        plan.apply(&mut cmd, "claude");
        assert_eq!(cmd.get_args().next().unwrap(), "--settings");
        let settings: Value =
            serde_json::from_str(cmd.get_args().nth(1).unwrap().to_str().unwrap()).unwrap();
        assert_eq!(settings["deniedMcpServers"].as_array().unwrap().len(), 3);
        l.rules.push(access::Rule {
            agent: "claude".into(),
            kind: "origin".into(),
            identifier: "old".into(),
            policy: "allow".into(),
        });
        // Exceções antigas não liberam mais a origem.
        let mut next = Plan::default();
        next.include(inventory.candidates("claude", &c, &l).unwrap());
        assert!(next.0.contains("old"));
        assert_eq!(l.policy("claude", "tools", "old"), "deny");
        let mut codex = Plan::default();
        codex.include(inventory.candidates("codex", &c, &l).unwrap());
        let mut cmd = Command::new("codex");
        codex.apply(&mut cmd, "codex");
        assert_eq!(
            cmd.get_args().collect::<Vec<_>>(),
            [
                "-c",
                "mcp_servers.atlassian.enabled=false",
                "-c",
                "mcp_servers.old.enabled=false"
            ]
        );
    }
    #[test]
    fn agent_origin_stays_while_borax_server_is_offline() {
        let found = std::collections::BTreeMap::from([
            (ROVO.to_string(), 2),
            ("other".to_string(), 3),
            ("same".to_string(), 2),
        ]);
        let plan = Plan::held(found.clone(), &|id| id == 2);
        assert_eq!(
            plan.0,
            BTreeSet::from([ROVO.to_string(), "same".to_string()])
        );
        assert!(Plan::held(found, &|_| false).0.is_empty());
    }
    #[test]
    fn codex_apps_are_held_by_alias_and_disabled_per_process() {
        let inv = Inventory(
            vec![],
            vec![
                ("connector_jira".into(), "Atlassian Rovo".into()),
                ("connector_mail".into(), "Gmail".into()),
            ],
        );
        let mut c = fixture("normal");
        c.url = "https://mcp.atlassian.com/v2/mcp".into();
        let mut l = local();
        let names = inv.candidates("codex", &c, &l).unwrap();
        assert_eq!(names, BTreeSet::from(["app:connector_jira".into()]));
        assert!(inv
            .candidates("claude", &c, &l)
            .unwrap()
            .iter()
            .all(|n| !n.starts_with("app:")));
        let mut plan = Plan::default();
        plan.include(names.clone());
        let mut cmd = Command::new("codex");
        plan.apply(&mut cmd, "codex");
        assert_eq!(
            cmd.get_args().collect::<Vec<_>>(),
            ["-c", "apps.connector_jira.enabled=false"]
        );
        l.rules.push(access::Rule {
            agent: "codex".into(),
            kind: "origin".into(),
            identifier: "app:connector_mail".into(),
            policy: "deny".into(),
        });
        assert!(inv
            .candidates("codex", &c, &l)
            .unwrap()
            .contains("app:connector_mail"));
        for bad in ["app:", "app:a.b", "app:a=b", "app:x y"] {
            assert!(!valid("codex", bad));
        }
    }
    #[test]
    fn stdio_and_explicit_aliases_preserve_exclusive_servers() {
        let mut inv = Inventory::default();
        let c = fixture("normal");
        inv.add(&json!({"shared":{"command":"node","args":c.args},"other":{"command":"node","args":["different"]}})).unwrap();
        let mut l = local();
        assert_eq!(
            inv.candidates("codex", &c, &l).unwrap(),
            BTreeSet::from(["shared".into()])
        );
        l.rules.push(access::Rule {
            agent: "claude".into(),
            kind: "origin".into(),
            identifier: "plugin:extra".into(),
            policy: "deny".into(),
        });
        assert!(inv
            .candidates("claude", &c, &l)
            .unwrap()
            .contains("plugin:extra"));
        for bad in ["", "*", "borax_session", "a.b", "a=b", "agent\n", "a\""] {
            assert!(!valid("codex", bad))
        }
        assert!(!valid("inspector", "shared"));
    }
    #[test]
    fn origin_exceptions_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("db")).unwrap();
        let p = store.register(dir.path(), Some("one")).unwrap();
        let id = config::save(&store, None, &fixture("normal")).unwrap();
        access::set_enabled(&store, id, p, true).unwrap();
        let mut rule = access::Rule {
            agent: "claude".into(),
            kind: "origin".into(),
            identifier: "*".into(),
            policy: "allow".into(),
        };
        assert!(access::grant(&store, id, p, &rule).is_err());
        rule.identifier = "remote".into();
        assert!(access::grant(&store, id, p, &rule).is_err());
        rule.policy = "deny".into();
        access::grant(&store, id, p, &rule).unwrap();
        let link = access::link(&store, p, id).unwrap();
        assert_eq!(link.policy("claude", "origin", "remote"), "deny");
        assert_eq!(link.policy("claude", "tools", "remote"), "deny");
        access::set_enabled(&store, id, p, false).unwrap();
        assert!(access::links(&store).unwrap().is_empty());
    }
}
