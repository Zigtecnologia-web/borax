//! MCP próprio dos agentes em Tarefas. Não inicia turnos nem exporta credenciais.
use super::{access::Operation, config, connected_in, origins, Manager, Store};
use crate::agents::{
    process::{self, Process},
    Agent,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager as _, WebviewWindow};

const OFF: &str = "Jira indisponível no agente. Confira Conexões e abra o Jira novamente.";
const BLOCK: &str = "A operação Jira não foi autorizada.";
const ASK: &str = "A consulta requer permissão. Atualize pelo botão da Central.";
const IDLE: Duration = Duration::from_secs(120);
const WRITE: [&str; 4] = [
    "addOrEditJiraIssueComment",
    "addCommentToJiraIssue",
    "transitionJiraIssue",
    "createJiraIssue",
];
const READ: [&str; 10] = [
    "atlassianUserInfo",
    "getAccessibleAtlassianResources",
    "searchJiraIssuesUsingJql",
    "getJiraIssue",
    "getTransitionsForJiraIssue",
    "listJiraIssueTransitions",
    "getPeopleInfo",
    "listJiraProjects",
    "getVisibleJiraProjects",
    "executeRead",
];
// Espaço negativo reservado, representável exatamente por Number.
const BASE: i64 = 1 << 52;
pub fn valid_id(id: i64) -> bool {
    id > 0 || (-2 * BASE + 1..=-BASE).contains(&id)
}
fn server_id(agent: &str, name: &str) -> i64 {
    let hash = Sha256::digest(format!("{agent}\0{name}"));
    -BASE - (i64::from_be_bytes(hash[..8].try_into().unwrap()) & (BASE - 1))
}
fn normalize(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect()
}
struct Source {
    name: String,
    tools: Vec<Value>,
}
fn catalog(agent: &str, rows: &[Value]) -> Vec<Source> {
    let claude = agent == "claude";
    let mut out = vec![];
    for row in rows {
        let Some(name) = row["name"].as_str().filter(|n| origins::valid(agent, n)) else {
            continue;
        };
        if claude {
            if row["status"] != "connected"
                || rows
                    .iter()
                    .filter_map(|r| r["name"].as_str())
                    .filter(|n| normalize(n) == normalize(name))
                    .count()
                    != 1
            {
                continue;
            }
        } else if row["serverInfo"].is_null() || row["authStatus"] == "notLoggedIn" {
            continue;
        }
        let id = server_id(agent, name);
        let label = if claude { "Claude Code" } else { "Codex" };
        let mut tools = vec![];
        for key in READ.iter().chain(&WRITE) {
            let tool = if claude {
                row["tools"]
                    .as_array()
                    .and_then(|a| a.iter().find(|t| t["name"] == *key))
            } else {
                row["tools"].get(*key)
            };
            if let Some(tool) = tool {
                let mut schema = tool["inputSchema"].clone();
                // mcp_status do Claude fornece nomes, sem inputSchema. A combinação
                // abaixo identifica o catálogo Atlassian v2 com busca compacta.
                if claude
                    && schema.is_null()
                    && matches!(*key, "searchJiraIssuesUsingJql" | "getJiraIssue")
                    && row["tools"]
                        .as_array()
                        .is_some_and(|a| a.iter().any(|t| t["name"] == "executeRead"))
                {
                    schema = json!({"properties":{"view":{}}});
                }
                tools.push(json!({"id":id,"server":format!("{label} · {name}"),"key":key,"kind":"tools","schema":schema,"agent":agent}));
            }
        }
        if READ[..3]
            .iter()
            .all(|k| tools.iter().any(|t| t["key"] == *k))
        {
            out.push(Source {
                name: name.into(),
                tools,
            });
        }
    }
    out
}
struct Client {
    child: Process,
    agent: Agent,
    thread: String,
    seq: i64,
}
impl Client {
    fn next(&mut self, end: Instant) -> Result<Value, String> {
        let line = self
            .child
            .lines
            .recv_timeout(end.saturating_duration_since(Instant::now()))
            .map_err(|_| OFF)??;
        serde_json::from_str(&line).map_err(|_| OFF.into())
    }
    fn codex(&mut self, method: &str, params: Value) -> Result<Value, String> {
        self.seq += 1;
        self.child
            .send(json!({"id":self.seq,"method":method,"params":params}))?;
        let end = Instant::now() + Duration::from_secs(60);
        loop {
            let mut msg = self.next(end)?;
            if msg.get("method").is_some() {
                if msg.get("id").is_some() {
                    return Err(BLOCK.into());
                }
                continue;
            }
            if msg["id"] == self.seq {
                return msg
                    .get_mut("result")
                    .map(Value::take)
                    .ok_or_else(|| OFF.into());
            }
        }
    }
    fn claude(
        &mut self,
        request: Value,
        mut approve: impl FnMut(&Value) -> bool,
    ) -> Result<Value, String> {
        self.seq += 1;
        let id = self.seq.to_string();
        self.child
            .send(json!({"type":"control_request","request_id":id,"request":request}))?;
        let mut end = Instant::now() + Duration::from_secs(60);
        loop {
            let mut msg = self.next(end)?;
            if msg["type"] == "control_request" {
                let q = &msg["request"];
                if q["subtype"] != "can_use_tool"
                    || q["tool_name"] != request["tool"]
                    || q["input"] != request["arguments"]
                    || q["tool_name"].is_null()
                    || !approve(q)
                {
                    return Err(BLOCK.into());
                }
                self.child.send(json!({"type":"control_response","response":{"subtype":"success","request_id":msg["request_id"],"response":{"behavior":"allow","updatedInput":q["input"]}}}))?;
                end = Instant::now() + Duration::from_secs(60);
            } else if msg["type"] == "control_response" && msg["response"]["request_id"] == id {
                if msg["response"]["subtype"] != "success" {
                    return Err("Claude recusou a operação ou perdeu a conexão Jira.".into());
                }
                return Ok(msg["response"]["response"].take());
            }
        }
    }
    fn start(agent: Agent, mut cmd: std::process::Command, cwd: &Path) -> Result<Self, String> {
        cmd.current_dir(cwd);
        if agent == Agent::Claude {
            cmd.args([
                "-p",
                "--verbose",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--permission-prompt-tool",
                "stdio",
                "--no-session-persistence",
            ]);
        } else {
            cmd.args(["app-server", "--listen", "stdio://"]);
        }
        let mut c = Self {
            child: Process::spawn(cmd)?,
            agent,
            thread: String::new(),
            seq: 0,
        };
        if agent == Agent::Claude {
            let init = c.claude(json!({"subtype":"initialize"}), |_| false)?;
            if !init["capabilities"]
                .as_array()
                .is_some_and(|a| a.iter().any(|k| k == "mcp_call_check_permissions_v1"))
            {
                return Err(
                    "Atualize o Claude Code para consultar o Jira com verificação de permissões."
                        .into(),
                );
            }
        } else {
            c.codex("initialize",json!({"clientInfo":{"name":"dev_studio","title":"BÓRAX","version":env!("CARGO_PKG_VERSION")},"capabilities":{"experimentalApi":true}}))?;
            c.child.send(json!({"method":"initialized","params":{}}))?;
            let r = c.codex(
                "thread/start",
                json!({"ephemeral":true,"approvalPolicy":"on-request","sandbox":"read-only"}),
            )?;
            c.thread = r["thread"]["id"].as_str().ok_or(OFF)?.into();
        }
        Ok(c)
    }
    fn list(&mut self) -> Result<Vec<Source>, String> {
        if self.agent == Agent::Claude {
            let start = Instant::now();
            loop {
                let r = self.claude(json!({"subtype":"mcp_status","liveReply":true}), |_| false)?;
                let rows = r["mcpServers"].as_array().ok_or(OFF)?;
                let sources = catalog("claude", rows);
                if start.elapsed() > Duration::from_secs(15)
                    || (start.elapsed() > Duration::from_millis(800)
                        && !rows.iter().any(|r| r["status"] == "pending"))
                {
                    return Ok(sources);
                }
                std::thread::sleep(Duration::from_millis(300));
            }
        }
        let mut rows = vec![];
        let mut cursor = Value::Null;
        for _ in 0..10 {
            let mut r = self.codex(
                "mcpServerStatus/list",
                json!({"threadId":self.thread,"cursor":cursor,"detail":"toolsAndAuthOnly"}),
            )?;
            rows.append(r["data"].as_array_mut().ok_or(OFF)?);
            cursor = r["nextCursor"].take();
            if cursor.is_null() {
                return Ok(catalog("codex", &rows));
            }
        }
        Err(OFF.into())
    }
    fn run(
        &mut self,
        name: &str,
        op: &Operation,
        approve: impl FnMut(&Value) -> bool,
    ) -> Result<Value, String> {
        let mut r = if self.agent == Agent::Claude {
            self.claude(json!({"subtype":"mcp_call","tool":format!("mcp__{}__{}",normalize(name),op.key),"arguments":op.args,"check_permissions":true,"result_not_for_model":true}),approve)?
        } else {
            self.codex(
                "mcpServer/tool/call",
                json!({"threadId":self.thread,"server":name,"tool":op.key,"arguments":op.args}),
            )?
        };
        if r.to_string().len() > 2 * 1024 * 1024 {
            return Err("Resposta Jira muito grande.".into());
        }
        Ok(
            json!({"structuredContent":r["structuredContent"].take(),"content":r["content"].take(),"isError":r["isError"]==true}),
        )
    }
}

struct Session {
    project: i64,
    cwd: PathBuf,
    client: Client,
    sources: Vec<Source>,
    allowed: HashSet<i64>,
    last: Instant,
}
type Slot = Arc<Mutex<Option<Session>>>;
#[derive(Default)]
pub struct Agents {
    claude: Slot,
    codex: Slot,
}
impl Agents {
    pub fn stop_all(&self) {
        for slot in [&self.claude, &self.codex] {
            if let Ok(mut session) = slot.try_lock() {
                *session = None;
            }
        }
    }
}
fn slot(app: &WebviewWindow, agent: &str) -> Result<(Agent, Slot), String> {
    if app.label() != "main" {
        return Err(BLOCK.into());
    }
    let agents = app.state::<Agents>();
    match agent {
        "claude" => Ok((Agent::Claude, agents.claude.clone())),
        "codex" => Ok((Agent::Codex, agents.codex.clone())),
        _ => Err(BLOCK.into()),
    }
}
#[derive(PartialEq)]
enum Access {
    Foreground,
    Background,
    Probe,
}
impl Access {
    fn operation(background: bool) -> Self {
        if background {
            Self::Background
        } else {
            Self::Foreground
        }
    }
}

fn with_session<T>(
    app: &WebviewWindow,
    agent: &str,
    project: i64,
    access: Access,
    action: impl FnOnce(&mut Session, &HashSet<String>) -> Result<T, String>,
) -> Result<T, String> {
    let (kind, slot) = slot(app, agent)?;
    let store = app.state::<Store>();
    let cwd = store.project_path(project)?;
    let mut guard = slot.lock().map_err(|_| OFF)?;
    let reuse = guard
        .as_ref()
        .is_some_and(|s| s.project == project && s.cwd == cwd && s.last.elapsed() < IDLE);
    if !reuse {
        if access == Access::Background {
            return Err(ASK.into());
        }
        *guard = None;
        let mut client = Client::start(kind, process::command(kind)?, &cwd)?;
        let sources = client.list()?;
        if sources.is_empty() {
            return Err(format!(
                "Nenhum Jira compatível em {}.",
                process::agent_label(kind)
            ));
        }
        *guard = Some(Session {
            project,
            cwd: cwd.clone(),
            client,
            sources,
            allowed: HashSet::new(),
            last: Instant::now(),
        });
        let weak = Arc::downgrade(&slot);
        std::thread::spawn(move || loop {
            std::thread::sleep(IDLE);
            let Some(slot) = weak.upgrade() else { break };
            let Ok(mut guard) = slot.lock() else { break };
            if guard.as_ref().is_none_or(|s| s.last.elapsed() >= IDLE) {
                *guard = None;
                break;
            }
        });
    }
    let manager = app.state::<Manager>();
    let blocked = origins::matches(&store, project, agent, &cwd)?
        .into_iter()
        .filter(|(_, id)| connected_in(&manager, project, *id))
        .map(|(name, _)| name)
        .collect();
    let s = guard.as_mut().ok_or(OFF)?;
    // A sondagem não renova a permissão temporária nem executa ferramentas.
    if access == Access::Probe && reuse {
        let sources = s.client.list()?;
        s.allowed
            .retain(|id| sources.iter().any(|v| server_id(agent, &v.name) == *id));
        s.sources = sources;
    }
    let result = action(s, &blocked);
    if access != Access::Probe {
        s.last = Instant::now();
    }
    if result.is_err() {
        *guard = None
    }
    result
}
#[tauri::command]
pub async fn jira_agent_tools(
    app: WebviewWindow,
    project: i64,
    agent: String,
    background: bool,
    probe: Option<bool>,
) -> Result<Vec<Value>, String> {
    let access = if probe == Some(true) {
        Access::Probe
    } else {
        Access::operation(background)
    };
    tauri::async_runtime::spawn_blocking(move || {
        with_session(&app, &agent, project, access, |s, blocked| {
            Ok(s.sources
                .iter()
                .filter(|v| !blocked.contains(&v.name))
                .flat_map(|v| v.tools.clone())
                .collect())
        })
    })
    .await
    .map_err(|_| OFF.to_owned())?
}
pub async fn call(
    app: WebviewWindow,
    op: Operation,
    background: bool,
    write: bool,
) -> Result<Value, String> {
    if op.kind != "tools"
        || !valid_id(op.id)
        || op.id >= 0
        || write != WRITE.contains(&op.key.as_str())
        || (background && write)
    {
        return Err(BLOCK.into());
    }
    let args = json!(op.args).to_string();
    if args.len() > 4096 || config::sensitive(&args) {
        return Err("Argumentos não podem ser revisados com segurança.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        with_session(&app, &op.agent, op.project, Access::operation(background), |s, blocked| {
            let source = s.sources.iter().find(|v| {
                server_id(&op.agent, &v.name) == op.id && !blocked.contains(&v.name)
                    && v.tools.iter().any(|t| t["key"] == op.key)
            }).ok_or(OFF)?;
            let name = &source.name;
            let authorized = s.allowed.contains(&op.id);
            let ask = |reads:bool| {
                if background {return false}
                let detail = if reads {
                    crate::i18n::pick("Permitir consultas de leitura do Jira nesta conexão até dois minutos de inatividade?","Allow read-only Jira queries on this connection until two minutes of inactivity?").to_owned()
                } else { format!("{}\n{}", op.key, args) };
                let message = crate::i18n::say!("Projeto {:?}\n{} · {}\n{detail}","Project {:?}\n{} · {}\n{detail}",s.cwd,op.agent,name);
                tauri::async_runtime::block_on(super::confirm(
                    &app,crate::i18n::pick("Autorizar operação Jira?","Authorize Jira operation?"),message,crate::i18n::pick("Autorizar","Authorize")
                )).unwrap_or(false)
            };
            if background && !authorized {return Err(ASK.into())}
            if (write || (!authorized && s.client.agent==Agent::Codex)) && !ask(!write){
                return Err(BLOCK.into())
            }
            if app.state::<Store>().project_path(op.project)? != s.cwd {return Err(BLOCK.into())}
            let result=s.client.run(name,&op,|q| {
                q["mcp_server"]["name"] == *name && q["requires_user_interaction"]!=true
                    && !background && (write || ask(false))
            });
            if result.is_ok() {s.allowed.insert(op.id);}
            if background && result.is_err() {return Err(ASK.into())}
            result
        })
    }).await.map_err(|_| OFF.to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn agent_ids_are_distinct_and_safe_in_javascript() {
        let a = server_id("claude", "jira");
        assert!(valid_id(a) && a < 0);
        assert_eq!((a as f64) as i64, a);
        assert_ne!(a, server_id("codex", "jira"));
        assert_ne!(a, server_id("claude", "jira2"));
        assert!(!valid_id(-1) && !valid_id(0) && !valid_id(i64::MIN));
    }
    #[test]
    fn catalog_requires_connected_tools_and_unambiguous_names() {
        let mut r = json!({"name":"claude.ai Atlassian Rovo","status":"connected","tools":READ[..3].iter().map(|k|json!({"name":k})).collect::<Vec<_>>()});
        assert_eq!(catalog("claude", &[r.clone()])[0].tools.len(), 3);
        let mut other = r.clone();
        other["name"] = json!("claude_ai_Atlassian_Rovo");
        assert!(catalog("claude", &[r.clone(), other]).is_empty());
        r["status"] = json!("pending");
        assert!(catalog("claude", &[r.clone()]).is_empty());
        r["status"] = json!("connected");
        r["tools"].as_array_mut().unwrap().pop();
        assert!(catalog("claude", &[r]).is_empty());
    }
    #[test]
    #[ignore = "CLIs oficiais e Node, HOME temporário sem credenciais"]
    fn jira_agent_fixture() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/mcp-fixture.mjs");
        let args = json!([fixture, "jira-fixture"]);
        let config = json!({"projects":{(root.to_str().unwrap()):{"hasTrustDialogAccepted":true}},"mcpServers":{"demo":{"type":"stdio","command":"node","args":args}}});
        std::fs::write(root.join(".claude.json"), config.to_string()).unwrap();
        std::fs::write(
            root.join("config.toml"),
            format!("[mcp_servers.demo]\ncommand='node'\nargs={args}\n"),
        )
        .unwrap();
        for (kind, bin) in [(Agent::Claude, "claude"), (Agent::Codex, "codex")] {
            let mut cmd = std::process::Command::new(bin);
            cmd.env_clear()
                .env("PATH", std::env::var_os("PATH").unwrap())
                .env("HOME", &root)
                .env("CODEX_HOME", &root)
                .env("CLAUDE_CONFIG_DIR", &root)
                .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1");
            let mut c = Client::start(kind, cmd, &root).unwrap();
            let list = c.list().unwrap();
            assert_eq!(list.len(), 1, "{bin}");
            assert_eq!(list[0].name, "demo");
            let op = Operation {
                id: server_id(bin, "demo"),
                project: 1,
                agent: bin.into(),
                key: READ[0].into(),
                kind: "tools".into(),
                args: Default::default(),
            };
            let result = c
                .run("demo", &op, |q| q["mcp_server"]["name"] == "demo")
                .unwrap();
            assert_eq!(result["content"][0]["text"], "tool response");
            let mut search = op.clone();
            search.key = READ[2].into();
            search.args = json!({
              "cloudId":"demo","view":"full","fields":["summary","description","status","updated"],
              "maxResults":25,"jql":"project = APP AND assignee = currentUser()"
            })
            .as_object()
            .unwrap()
            .clone();
            let page = c
                .run("demo", &search, |q| q["mcp_server"]["name"] == "demo")
                .unwrap();
            assert_eq!(page["isError"], false);
            let data: Value =
                serde_json::from_str(page["content"][0]["text"].as_str().unwrap()).unwrap();
            assert_eq!(data["data"]["issues"][0]["key"], "APP-11");
            if kind == Agent::Claude {
                assert!(c.run("demo", &op, |_| false).is_err());
            }
        }
    }
}
