// Inventário das conexões próprias de cada agente (ADR 071). Somente leitura:
// lista pelos CLIs oficiais, sem executar ferramentas nem alterar
// configurações. O resultado fica em memória até a próxima consulta pedida.
use super::origins;
use crate::agents::{process, Agent};
use crate::storage::Store;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::Path,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::State;

const UNAVAILABLE: &str =
    "Não foi possível listar as conexões do agente. Confira o login em Agentes.";
const LIMIT: Duration = Duration::from_secs(45);
const MAX_ENTRIES: usize = 200;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Entry {
    /// Nome exato no agente, usado nas regras de origem.
    pub name: String,
    /// Nome para exibição, sem prefixos técnicos.
    pub label: String,
    /// cloud (claude.ai), local, plugin, app (ChatGPT) ou builtin (Codex).
    pub origin: &'static str,
    /// Destino HTTPS sem consulta ou só o executável. Nunca argumentos.
    pub target: String,
    /// connected, auth, failed, pending, unchecked ou off.
    pub status: &'static str,
    pub tools: Option<usize>,
    /// Servidor do BÓRAX que torna esta origem equivalente.
    pub holder: Option<i64>,
    pub suspended: bool,
}

#[derive(Serialize, Clone, Default, Debug)]
pub struct Snapshot {
    pub at: u64,
    pub entries: Vec<Entry>,
    pub error: Option<String>,
}

static CACHE: Mutex<Option<HashMap<(i64, &'static str), Snapshot>>> = Mutex::new(None);
/// (id, nome) de um app do ChatGPT.
pub type App = (String, String);
static APPS: Mutex<Vec<App>> = Mutex::new(Vec::new());

/// Apps do ChatGPT acessíveis ao Codex na última consulta: (id, nome).
pub fn codex_apps() -> Vec<App> {
    APPS.lock().map(|a| a.clone()).unwrap_or_default()
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn target(raw: &str) -> String {
    let raw = raw.trim();
    if let Ok(url) = url::Url::parse(raw) {
        if matches!(url.scheme(), "https" | "http") {
            return format!(
                "{}{}",
                url.origin().ascii_serialization(),
                url.path().trim_end_matches('/')
            );
        }
    }
    let exe = raw.split_whitespace().next().unwrap_or("");
    Path::new(exe)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Interpreta `claude mcp list`: "nome: destino - ✔ Connected".
pub fn parse_claude(text: &str) -> Vec<Entry> {
    let mut out = vec![];
    for line in text.lines() {
        let Some((left, state)) = line.rsplit_once(" - ") else {
            continue;
        };
        let Some((name, dest)) = left.split_once(": ") else {
            continue;
        };
        let name = name.trim();
        if name.is_empty() || name.len() > 128 || name == "borax_session" {
            continue;
        }
        let state = state.trim();
        let status = if state.contains("Connected") {
            "connected"
        } else if state.contains("authentication") {
            "auth"
        } else if state.contains("Pending") {
            "pending"
        } else if state.contains("Not checked") {
            "unchecked"
        } else if state.contains("isabled") {
            "off"
        } else {
            "failed"
        };
        let (origin, label) = if let Some(rest) = name.strip_prefix("claude.ai ") {
            ("cloud", rest.to_string())
        } else if let Some(rest) = name.strip_prefix("plugin:") {
            (
                "plugin",
                rest.split(':').next_back().unwrap_or(rest).to_string(),
            )
        } else {
            ("local", name.to_string())
        };
        out.push(Entry {
            name: name.into(),
            label,
            origin,
            target: target(dest.trim_end_matches(" (HTTP)").trim_end_matches(" (SSE)")),
            status,
            tools: None,
            holder: None,
            suspended: false,
        });
        if out.len() >= MAX_ENTRIES {
            break;
        }
    }
    out
}

/// Interpreta mcpServerStatus/list e as páginas de app/list do Codex.
pub fn parse_codex(servers: &Value, apps: &[Value]) -> (Vec<Entry>, Vec<App>) {
    let mut out = vec![];
    for s in servers["data"].as_array().into_iter().flatten() {
        let Some(name) = s["name"].as_str() else {
            continue;
        };
        // codex_apps é o transporte dos apps do ChatGPT, listados abaixo.
        if name == "codex_apps" || name == "borax_session" || !origins::valid("codex", name) {
            continue;
        }
        let tools = s["tools"].as_object().map(|t| t.len());
        let status = match s["authStatus"].as_str() {
            Some("notLoggedIn") => "auth",
            _ if s["serverInfo"].is_null() => "off",
            _ => "connected",
        };
        out.push(Entry {
            name: name.into(),
            label: name.into(),
            origin: if matches!(
                name,
                "codex_app" | "computer-use" | "cua_repl" | "node_repl"
            ) {
                "builtin"
            } else {
                "local"
            },
            target: String::new(),
            status,
            tools,
            holder: None,
            suspended: false,
        });
    }
    let mut found = vec![];
    for a in apps
        .iter()
        .flat_map(|p| p["data"].as_array().into_iter().flatten())
    {
        if a["isAccessible"] != true {
            continue;
        }
        let (Some(id), Some(name)) = (a["id"].as_str(), a["name"].as_str()) else {
            continue;
        };
        let key = format!("app:{id}");
        if !origins::valid("codex", &key) || found.iter().any(|(i, _)| i == id) {
            continue;
        }
        found.push((id.to_string(), name.chars().take(80).collect::<String>()));
        out.push(Entry {
            name: key,
            label: name.chars().take(80).collect(),
            origin: "app",
            target: String::new(),
            status: if a["isEnabled"] == false {
                "off"
            } else {
                "connected"
            },
            tools: None,
            holder: None,
            suspended: false,
        });
    }
    out.truncate(MAX_ENTRIES);
    (out, found)
}

fn query_claude(cwd: &Path) -> Result<Vec<Entry>, String> {
    let mut cmd = process::command(Agent::Claude)?;
    cmd.current_dir(cwd).args(["mcp", "list"]);
    let child = process::Process::spawn(cmd)?;
    let end = Instant::now() + LIMIT;
    let mut text = String::new();
    loop {
        match child
            .lines
            .recv_timeout(end.saturating_duration_since(Instant::now()))
        {
            Ok(Ok(line)) => text.push_str(&line),
            Ok(Err(_)) | Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            Err(_) => return Err(UNAVAILABLE.into()),
        }
    }
    Ok(parse_claude(&text))
}

fn query_codex(cwd: &Path) -> Result<(Vec<Entry>, Vec<App>), String> {
    let mut cmd = process::command(Agent::Codex)?;
    cmd.current_dir(cwd)
        .args(["app-server", "--listen", "stdio://"]);
    let mut child = process::Process::spawn(cmd)?;
    child.send(json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"dev_studio","title":"BÓRAX","version":env!("CARGO_PKG_VERSION")}}}))?;
    let end = Instant::now() + LIMIT;
    let mut servers = None;
    let mut pages: Vec<Value> = vec![];
    let mut apps_done = false;
    while servers.is_none() || !apps_done {
        let line = child
            .lines
            .recv_timeout(end.saturating_duration_since(Instant::now()))
            .map_err(|_| UNAVAILABLE)??;
        let event: Value = serde_json::from_str(&line).map_err(|_| UNAVAILABLE)?;
        match event["id"].as_i64() {
            Some(1) => {
                child.send(json!({"method":"initialized","params":{}}))?;
                child.send(json!({"id":2,"method":"mcpServerStatus/list","params":{"detail":"toolsAndAuthOnly"}}))?;
                child.send(json!({"id":10,"method":"app/list","params":{"limit":100}}))?;
            }
            Some(2) => servers = Some(event.get("result").cloned().ok_or(UNAVAILABLE)?),
            Some(id) if id >= 10 => {
                // Sem permissão para apps, o Codex responde erro: segue sem eles.
                let Some(page) = event.get("result").cloned() else {
                    apps_done = true;
                    continue;
                };
                let accessible = page["data"]
                    .as_array()
                    .is_some_and(|d| d.iter().any(|a| a["isAccessible"] == true));
                let cursor = page["nextCursor"].as_str().map(String::from);
                pages.push(page);
                // Os apps acessíveis vêm primeiro; o resto é o catálogo da loja.
                match cursor {
                    Some(c) if accessible && id < 14 => child.send(
                        json!({"id":id + 1,"method":"app/list","params":{"limit":100,"cursor":c}}),
                    )?,
                    _ => apps_done = true,
                }
            }
            _ => {}
        }
    }
    Ok(parse_codex(&servers.unwrap_or_default(), &pages))
}

/// Marca origens equivalentes às do BÓRAX.
fn mark(
    store: &Store,
    project: i64,
    agent: &str,
    cwd: &Path,
    entries: &mut [Entry],
    active: &std::collections::HashSet<i64>,
) -> Result<(), String> {
    let found = origins::matches(store, project, agent, cwd)?;
    for e in entries.iter_mut() {
        let hit = found.get(&e.name);
        e.holder = hit.copied();
        // Sem o servidor do BÓRAX conectado, a origem do agente continua no chat.
        e.suspended = hit.is_some_and(|h| active.contains(h));
    }
    Ok(())
}

#[tauri::command]
pub async fn mcp_connections(
    store: State<'_, Store>,
    manager: State<'_, super::Manager>,
    project: i64,
    agent: String,
    refresh: bool,
) -> Result<Snapshot, String> {
    let agent: &'static str = match agent.as_str() {
        "claude" => "claude",
        "codex" => "codex",
        _ => return Err("Agente inválido.".into()),
    };
    let active: std::collections::HashSet<i64> = super::access::links(&store)?
        .into_iter()
        .filter(|l| l.project == project && super::connected_in(&manager, project, l.server))
        .map(|l| l.server)
        .collect();
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cwd = store.project_path(project)?;
        let key = (project, agent);
        let mut snap = if refresh {
            let result = match agent {
                "claude" => query_claude(&cwd).map(|e| (e, None)),
                _ => query_codex(&cwd).map(|(e, a)| (e, Some(a))),
            };
            let snap = match result {
                Ok((entries, apps)) => {
                    if let Some(apps) = apps {
                        *APPS.lock().map_err(|_| UNAVAILABLE)? = apps;
                    }
                    Snapshot {
                        at: now(),
                        entries,
                        error: None,
                    }
                }
                Err(e) => Snapshot {
                    at: now(),
                    entries: vec![],
                    error: Some(e),
                },
            };
            let mut cache = CACHE.lock().map_err(|_| UNAVAILABLE)?;
            cache
                .get_or_insert_with(HashMap::new)
                .insert(key, snap.clone());
            snap
        } else {
            CACHE
                .lock()
                .map_err(|_| UNAVAILABLE)?
                .as_ref()
                .and_then(|c| c.get(&key).cloned())
                .unwrap_or_default()
        };
        if let Err(e) = mark(&store, project, agent, &cwd, &mut snap.entries, &active) {
            snap.error.get_or_insert(e);
        }
        Ok(snap)
    })
    .await
    .map_err(|_| UNAVAILABLE.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn claude_list_is_parsed_without_arguments() {
        let text = "Checking MCP server health…\n\n\
            claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ✔ Connected\n\
            claude.ai Slack: https://mcp.slack.com/mcp?token=x - ! Needs authentication\n\
            atlassian: https://mcp.atlassian.com/v2/mcp (HTTP) - ! Needs authentication\n\
            sistemas: npx -y @sistemas/mcp --key=segredo - - Not checked (folder not trusted; run `claude` here)\n\
            plugin:ctx:ctx: /opt/bin/ctx serve - ✗ Failed to connect\n\
            borax_session: node bridge - ✔ Connected\n";
        let e = parse_claude(text);
        assert_eq!(e.len(), 5);
        assert_eq!(
            (e[0].origin, e[0].label.as_str(), e[0].status),
            ("cloud", "Gmail", "connected")
        );
        assert_eq!(e[1].target, "https://mcp.slack.com/mcp");
        assert_eq!(
            (e[2].origin, e[2].status, e[2].target.as_str()),
            ("local", "auth", "https://mcp.atlassian.com/v2/mcp")
        );
        assert_eq!((e[3].status, e[3].target.as_str()), ("unchecked", "npx"));
        assert!(!format!("{e:?}").contains("segredo"));
        assert_eq!(
            (e[4].origin, e[4].label.as_str(), e[4].status),
            ("plugin", "ctx", "failed")
        );
    }
    #[test]
    fn codex_lists_servers_and_only_accessible_apps() {
        let servers = json!({"data":[
            {"name":"codex_apps","tools":{"a":{}},"authStatus":"bearerToken","serverInfo":{}},
            {"name":"jira","tools":{},"authStatus":"notLoggedIn","serverInfo":null},
            {"name":"node_repl","tools":{"a":{},"b":{}},"authStatus":"unsupported","serverInfo":{"name":"rmcp"}},
            {"name":"computer-use","tools":{},"authStatus":"unsupported","serverInfo":null},
            {"name":"bad name","tools":{},"authStatus":"unsupported","serverInfo":{}}
        ]});
        let apps = [json!({"data":[
            {"id":"connector_abc","name":"Gmail","isAccessible":true,"isEnabled":true},
            {"id":"connector_off","name":"Outlook","isAccessible":true,"isEnabled":false},
            {"id":"asdk_app_x","name":"Loja","isAccessible":false,"isEnabled":true},
            {"id":"bad.id","name":"X","isAccessible":true}
        ]})];
        let (e, found) = parse_codex(&servers, &apps);
        let names: Vec<_> = e
            .iter()
            .map(|x| (x.name.as_str(), x.status, x.origin))
            .collect();
        assert_eq!(
            names,
            [
                ("jira", "auth", "local"),
                ("node_repl", "connected", "builtin"),
                ("computer-use", "off", "builtin"),
                ("app:connector_abc", "connected", "app"),
                ("app:connector_off", "off", "app"),
            ]
        );
        assert_eq!(e[1].tools, Some(2));
        assert_eq!(found.len(), 2);
    }
    #[test]
    #[ignore = "Consulta Claude Code e Codex reais, sem enviar mensagens"]
    fn real_connections_are_listed() {
        let dir = tempfile::tempdir().unwrap();
        let claude = query_claude(dir.path()).unwrap();
        let (codex, apps) = query_codex(dir.path()).unwrap();
        for e in claude.iter().chain(&codex) {
            println!("{} · {} · {} · {}", e.origin, e.label, e.status, e.target);
        }
        assert!(!claude.is_empty() || !codex.is_empty());
        assert!(apps.len() <= codex.len());
    }
}
