// The CLI sees only this turn's filtered SDK server, never the upstream command or credentials.
use super::{
    access::{self, Operation},
    Live, Manager, Status, Store,
};
use rmcp::{model::*, service::RequestContext, RoleServer, ServerHandler, ServiceExt};
use serde_json::{json, Value};
#[cfg(unix)]
use std::{io, os::unix::net::UnixStream};
use std::{path::Path, process::Command};
use tauri::{Emitter, Manager as _};
use tokio::sync::watch;

const FLAG: &str = "--borax-mcp-stdio";
const NAME: &str = "borax_session";
pub fn relay() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(FLAG)) {
        return false;
    }
    #[cfg(unix)]
    if let Some(path) = args.next() {
        if let Ok(mut socket) = UnixStream::connect(path) {
            if let Ok(mut writer) = socket.try_clone() {
                std::thread::spawn(move || {
                    let _ = io::copy(&mut io::stdin().lock(), &mut writer);
                    let _ = writer.shutdown(std::net::Shutdown::Write);
                });
                let _ = io::copy(&mut socket, &mut io::stdout().lock());
            }
        }
    }
    true
}
struct Route {
    id: i64,
    name: String,
    live: Live,
    tool: Tool,
}
struct Broker {
    store: Store,
    app: Option<tauri::WebviewWindow>,
    project: i64,
    agent: String,
    routes: Vec<Route>,
    pages: Option<crate::pages::Pages>,
    closed: watch::Receiver<bool>,
}
impl Broker {
    fn enabled(&self, r: &Route) -> bool {
        if *self.closed.borrow() {
            return false;
        }
        let Ok(l) = access::link(&self.store, self.project, r.id) else {
            return false;
        };
        if l.policy(&self.agent, "tools", &r.name) == "deny" {
            return false;
        }
        let s = r.live.lock().unwrap();
        s.status == Status::Connected
            && s.project == Some(self.project)
            && s.catalog.as_ref().is_some_and(|c| {
                c.tools
                    .iter()
                    .any(|t| t.name == r.name && t.schema == json!(r.tool.input_schema))
            })
    }
}
impl ServerHandler for Broker {
    fn get_info(&self) -> ServerConfig {
        let config = ServerConfig::new(ServerCapabilities::builder().enable_tools().build());
        if self.pages.is_some() {
            config.with_instructions(crate::pages::INSTRUCTIONS)
        } else {
            config
        }
    }
    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let mut tools: Vec<Tool> = self
            .routes
            .iter()
            .filter(|r| self.enabled(r))
            .map(|r| {
                let mut s = r.live.lock().unwrap();
                s.listed.insert(self.agent.clone(), super::now());
                s.record(format!(
                    "Disponibilizada · BÓRAX · {} · {}",
                    self.agent, r.name
                ));
                r.tool.clone()
            })
            .collect();
        if self.pages.is_some() && !*self.closed.borrow() {
            tools.push(crate::pages::tool());
        }
        if let Some(app) = &self.app {
            let _ = app.emit("mcp-change", self.project);
        }
        Ok(ListToolsResult::with_all_items(tools))
    }
    async fn call_tool(
        &self,
        p: CallToolRequestParams,
        ctx: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if let (Some(pages), true) = (&self.pages, p.name == crate::pages::TOOL) {
            let mut closed = self.closed.clone();
            let result = tokio::select! {
                biased;
                _=closed.changed()=>return Err(ErrorData::internal_error("Sessão encerrada.",None)),
                _=ctx.ct.cancelled()=>return Err(ErrorData::internal_error("Operação cancelada.",None)),
                v=pages.show(p.arguments.unwrap_or_default())=>v,
            };
            return Ok(CallToolResponse::Complete(result));
        }
        let r = self
            .routes
            .iter()
            .find(|r| r.tool.name == p.name && self.enabled(r))
            .ok_or_else(|| ErrorData::invalid_params("Ferramenta indisponível.", None))?;
        let request = Operation {
            id: r.id,
            agent: self.agent.clone(),
            project: self.project,
            kind: "tools".into(),
            key: r.name.clone(),
            args: p.arguments.unwrap_or_default(),
        };

        let mut closed = self.closed.clone();
        let result = tokio::select! {
        biased;
        _=closed.changed()=>return Err(ErrorData::internal_error("Sessão encerrada.",None)),
        _=ctx.ct.cancelled()=>return Err(ErrorData::internal_error("Operação cancelada.",None)),
        v=access::execute(self.app.as_ref(),&self.store,r.live.clone(),request,false)=>v.map_err(|e|ErrorData::internal_error(e,None))?
        };
        let value: CallToolResult = serde_json::from_value(result)
            .map_err(|_| ErrorData::internal_error("Resposta inválida.", None))?;
        Ok(CallToolResponse::Complete(value))
    }
}
pub struct Bridge {
    _dir: tempfile::TempDir,
    end: watch::Sender<bool>,
    command: String,
    args: Vec<String>,
    pages: bool,
}
impl Drop for Bridge {
    fn drop(&mut self) {
        let _ = self.end.send(true);
    }
}
fn conflict(agent: &str, cwd: &Path) -> Result<(), String> {
    let home = std::env::var_os("HOME")
        .map(std::path::PathBuf::from)
        .ok_or("Pasta pessoal indisponível.")?;
    let paths = match agent {
        "claude" => vec![
            crate::agents::process::config_dir("claude")
                .unwrap_or(home)
                .join(".claude.json"),
            cwd.join(".mcp.json"),
        ],
        "codex" => vec![
            crate::agents::process::config_dir("codex")
                .unwrap_or(home.join(".codex"))
                .join("config.toml"),
            cwd.join(".codex/config.toml"),
        ],
        _ => return Err("Runtime inválido.".into()),
    };
    for path in paths {
        match std::fs::symlink_metadata(&path) {
            Ok(m) if m.is_file() && m.len() <= 4_194_304 => {
                let raw =
                    std::fs::read_to_string(&path).map_err(|_| "Configuração indisponível.")?;
                if collision(agent, &raw) {
                    return Err("Conflito com borax_session na configuração existente. Nenhum arquivo foi alterado.".into());
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            _ => return Err("Não foi possível verificar conflitos de configuração.".into()),
        }
    }
    Ok(())
}
fn collision(agent: &str, raw: &str) -> bool {
    if agent == "codex" {
        return toml::from_str::<toml::Value>(raw).map_or_else(
            |_| raw.contains(NAME),
            |v| v.get("mcp_servers").and_then(|v| v.get(NAME)).is_some(),
        );
    }
    if let Ok(v) = serde_json::from_str::<Value>(raw) {
        return v["mcpServers"].get(NAME).is_some()
            || v["projects"].as_object().is_some_and(|map| {
                map.values()
                    .any(|project| project["mcpServers"].get(NAME).is_some())
            });
    }
    raw.contains(NAME)
}
impl Bridge {
    /// `turn` enables show_page for that turn (ADR 091): the bridge then starts even without MCP tools, unless the
    /// user's own configuration already names borax_session, in which case the turn simply runs without pages.
    pub fn start(
        app: &tauri::AppHandle,
        project: i64,
        agent: &str,
        cwd: &Path,
        turn: Option<i64>,
    ) -> Result<Option<Self>, String> {
        let store = app.state::<Store>();
        let manager = app.state::<Manager>();
        let mut routes = vec![];
        for l in access::links(&store)?
            .into_iter()
            .filter(|l| l.project == project)
        {
            let Ok(live) = access::live(&manager, l.server) else {
                continue;
            };
            let s = live.lock().unwrap();
            if s.project != Some(project) || s.status != Status::Connected {
                continue;
            }
            let Some(c) = &s.catalog else { continue };
            for item in &c.tools {
                if l.policy(agent, "tools", &item.name) == "deny" {
                    continue;
                }
                let Some(schema) = item.schema.as_object() else {
                    continue;
                };
                let tool = Tool::new(
                    format!("s{}_{}", l.server, item.name),
                    item.description.clone(),
                    schema.clone(),
                );
                routes.push(Route {
                    id: l.server,
                    live: live.clone(),
                    name: item.name.clone(),
                    tool,
                });
            }
        }
        if routes.is_empty() {
            if turn.is_none() || conflict(agent, cwd).is_err() {
                return Ok(None);
            }
        } else {
            conflict(agent, cwd)?;
        }
        #[cfg(windows)]
        return if routes.is_empty() {
            Ok(None)
        } else {
            Err("Ponte MCP indisponível no Windows.".into())
        };
        #[cfg(unix)]
        {
            let Some(window) = app.get_webview_window("main") else {
                return if routes.is_empty() {
                    Ok(None)
                } else {
                    Err("Janela indisponível.".into())
                };
            };
            let dir = tempfile::Builder::new()
                .prefix("borax-")
                .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
                .tempdir_in("/tmp")
                .map_err(|_| "Falha ao isolar a sessão MCP.")?;
            let path = dir.path().join("session");
            let socket = std::os::unix::net::UnixListener::bind(&path)
                .map_err(|_| "Falha ao abrir canal MCP.")?;
            socket
                .set_nonblocking(true)
                .map_err(|_| "Canal indisponível.")?;
            let (end, mut closed) = watch::channel(false);
            let broker = Broker {
                store: store.inner().clone(),
                app: Some(window),
                project,
                agent: agent.into(),
                pages: turn.map(|t| crate::pages::Pages::new(app, store.inner().clone(), t)),
                routes,
                closed: closed.clone(),
            };
            let command = std::env::current_exe()
                .map_err(|_| "Executável indisponível.")?
                .to_string_lossy()
                .into_owned();
            tauri::async_runtime::spawn(async move {
                let Ok(listener) = tokio::net::UnixListener::from_std(socket) else {
                    return;
                };
                let serve = async move {
                    let Ok((stream, _)) = listener.accept().await else {
                        return;
                    };
                    drop(listener);
                    if let Ok(service) = broker.serve(stream.into_split()).await {
                        let _ = service.waiting().await;
                    }
                };
                tokio::select! {_=closed.changed()=>{},_=serve=>{}}
            });
            Ok(Some(Self {
                _dir: dir,
                end,
                command,
                args: vec![FLAG.into(), path.to_string_lossy().into_owned()],
                pages: turn.is_some(),
            }))
        }
    }
    pub fn apply(&self, cmd: &mut Command, agent: &str) {
        if agent == "claude" {
            cmd.arg("--mcp-config").arg(
                json!({"mcpServers":{(NAME):{"command":self.command,"args":self.args}}})
                    .to_string(),
            );
            // Showing a sandboxed page reads and changes nothing, so it needs no approval card.
            if self.pages {
                cmd.arg("--allowedTools")
                    .arg(format!("mcp__{NAME}__{}", crate::pages::TOOL));
            }
        } else {
            cmd.arg("-c").arg(format!(
                "mcp_servers.{NAME}={{command={},args={}}}",
                toml::Value::String(self.command.clone()),
                toml::Value::Array(self.args.iter().cloned().map(toml::Value::String).collect())
            ));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_conflict() {
        assert!(collision("codex", "[mcp_servers.borax_session]"));
        assert!(!collision("codex", "[mcp_servers.other]"));
    }
}

#[cfg(test)]
mod integration {
    use super::*;
    use crate::mcp::{client, config, tests::fixture};
    use std::sync::Arc;
    use tokio::sync::{oneshot, Notify};
    #[tokio::test]
    async fn filtered_session_and_revocation() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("db")).unwrap();
        let project = store.register(dir.path(), Some("one")).unwrap();
        let other = store.register(dir.path(), Some("two")).unwrap();
        let c = fixture("normal");
        let id = config::save(&store, None, &c).unwrap();
        let live = Live::default();
        live.lock().unwrap().project = Some(project);
        let (tx, rx) = oneshot::channel();
        let ready = Arc::new(Notify::new());
        let event = ready.clone();
        let task = tokio::spawn(client::run(
            c.clone(),
            c.validate().unwrap(),
            live.clone(),
            rx,
            Arc::default(),
            move || event.notify_one(),
        ));
        tokio::time::timeout(std::time::Duration::from_secs(8), ready.notified())
            .await
            .unwrap();
        let op = |project, agent: &str, kind: &str, key: &str| Operation {
            id,
            project,
            agent: agent.into(),
            kind: kind.into(),
            key: key.into(),
            args: Default::default(),
        };
        let run = |req| access::execute(None, &store, live.clone(), req, false);
        assert!(run(op(project, "codex", "tools", "test1")).await.is_err());
        for p in [project, other] {
            access::set_enabled(&store, id, p, true).unwrap();
            assert!(run(op(p, "codex", "tools", "test1")).await.is_err());
            for kind in ["tools", "prompts", "resources"] {
                access::grant(
                    &store,
                    id,
                    p,
                    &access::Rule {
                        agent: "codex".into(),
                        kind: kind.into(),
                        identifier: "*".into(),
                        policy: "allow".into(),
                    },
                )
                .unwrap();
            }
        }
        assert!(run(op(other, "codex", "resources", "fixture://file"))
            .await
            .is_err());
        assert!(run(op(project, "claude", "tools", "test1")).await.is_err());
        assert!(run(op(project, "codex", "tools", "gone")).await.is_err());
        assert_eq!(
            run(op(project, "codex", "resources", "fixture://file"))
                .await
                .unwrap()["contents"][0]["text"],
            "fixture text"
        );
        assert_eq!(
            run(op(project, "codex", "prompts", "hello")).await.unwrap()["messages"][0]["content"]
                ["text"],
            "fixture prompt"
        );
        let (_end, closed) = watch::channel(false);
        let tool = Tool::new(
            "s1_test1",
            "example",
            json!({"type":"object"}).as_object().unwrap().clone(),
        );
        let broker = Broker {
            app: None,
            store: store.clone(),
            agent: "codex".into(),
            project,
            routes: vec![Route {
                id,
                name: "test1".into(),
                tool,
                live: live.clone(),
            }],
            pages: None,
            closed,
        };
        let (a, b) = tokio::net::UnixStream::pair().unwrap();
        let server =
            tokio::spawn(
                async move { broker.serve(a.into_split()).await.unwrap().waiting().await },
            );
        let client = ().serve(b.into_split()).await.unwrap();
        assert_eq!(client.list_all_tools().await.unwrap().len(), 1);
        assert!(live.lock().unwrap().listed.contains_key("codex"));
        let result = client
            .call_tool(CallToolRequestParams::new("s1_test1"))
            .await
            .unwrap();
        assert_eq!(json!(result)["content"][0]["text"], "tool response");
        for mode in ["ask", "deny"] {
            access::grant(
                &store,
                id,
                project,
                &access::Rule {
                    agent: "codex".into(),
                    kind: "tools".into(),
                    identifier: "test1".into(),
                    policy: mode.into(),
                },
            )
            .unwrap();
            assert!(client
                .call_tool(CallToolRequestParams::new("s1_test1"))
                .await
                .is_err());
        }
        access::set_enabled(&store, id, project, false).unwrap();
        assert!(run(op(project, "codex", "prompts", "hello")).await.is_err());
        assert!(config::get(&store, id).is_ok());
        assert!(access::link(&store, other, id).is_ok());
        store.forget(other).unwrap();
        assert!(access::links(&store).unwrap().is_empty());
        client.cancel().await.unwrap();
        server.await.unwrap().unwrap();
        tx.send(()).unwrap();
        task.await.unwrap().unwrap();
    }
}
