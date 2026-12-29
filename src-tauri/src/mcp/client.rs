use super::{config::Config, Live};
use crate::agents::process;
use rmcp::{
    model::ProtocolVersion,
    service::RunningService,
    transport::child_process::{process_wrap::tokio::CommandWrap, TokioChildProcess},
    ClientLifecycleMode, ClientServiceExt, RoleClient,
};
use serde::Serialize;
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::AsyncReadExt,
    sync::{oneshot, Notify},
    time::timeout,
};

use rmcp::{model::SubscriptionFilter, service::NotificationContext, ClientHandler};
use serde_json::{json, Value};
struct Handler(Arc<Notify>);
impl ClientHandler for Handler {
    async fn on_tool_list_changed(&self, _: NotificationContext<RoleClient>) {
        self.0.notify_one()
    }
    async fn on_resource_list_changed(&self, _: NotificationContext<RoleClient>) {
        self.0.notify_one()
    }
    async fn on_prompt_list_changed(&self, _: NotificationContext<RoleClient>) {
        self.0.notify_one()
    }
}
type Session = RunningService<RoleClient, Handler>;
type Result<T> = std::result::Result<T, &'static str>;
#[derive(Serialize, Clone, PartialEq)]
pub struct Catalog {
    pub protocol: String,
    pub version: Option<String>,
    pub discovered: u64,
    pub announced: Vec<String>,
    pub templates: Vec<Item>,
    pub tools: Vec<Item>,
    pub resources: Vec<Item>,
    pub prompts: Vec<Item>,
}
#[derive(Serialize, Clone, PartialEq)]
pub struct Item {
    pub name: String,
    pub description: String,
    pub uri: Option<String>,
    pub schema: Value,
    pub mime: Option<String>,
}
fn public_text(value: &str, limit: usize) -> String {
    if super::config::sensitive(value) {
        return "[conteúdo oculto]".into();
    }
    value.chars().take(limit).collect()
}
fn item(name: &str, description: Option<&str>, uri: Option<&str>) -> Item {
    Item {
        name: public_text(name, 512),
        schema: Value::Null,
        mime: None,
        description: public_text(description.unwrap_or_default(), 1024),
        uri: uri.map(|u| public_text(u, 2048)),
    }
}
async fn discover(client: &Session) -> Result<Catalog> {
    let info = client
        .peer_info()
        .ok_or("Servidor sem identificação MCP.")?;
    let caps = &info.capabilities;
    let mut catalog = Catalog {
        protocol: info.protocol_version.to_string(),
        version: info
            .server_info
            .as_ref()
            .map(|s| public_text(&s.version, 80)),
        discovered: super::now(),
        templates: vec![],
        announced: json!(caps).as_object().unwrap().keys().cloned().collect(),
        tools: vec![],
        resources: vec![],
        prompts: vec![],
    };
    if caps.tools.is_some() {
        catalog.tools = client
            .list_all_tools_with_max_pages(32)
            .await
            .map_err(|_| "Erro MCP ao listar tools.")?
            .items
            .iter()
            .map(|v| Item {
                schema: json!(v.input_schema),
                ..item(&v.name, v.description.as_deref(), None)
            })
            .collect();
    }
    if caps.resources.is_some() {
        catalog.resources = client
            .list_all_resources_with_max_pages(32)
            .await
            .map_err(|_| "Erro MCP ao listar resources.")?
            .items
            .iter()
            .map(|v| Item {
                mime: v.mime_type.clone(),
                ..item(&v.name, v.description.as_deref(), Some(&v.uri))
            })
            .collect();
    }
    if caps.resources.is_some() {
        match client.list_all_resource_templates_with_max_pages(32).await {
            Ok(list) => {
                catalog.templates = list
                    .items
                    .iter()
                    .map(|v| Item {
                        mime: v.mime_type.clone(),
                        ..item(&v.name, v.description.as_deref(), Some(&v.uri_template))
                    })
                    .collect()
            }
            Err(rmcp::ServiceError::McpError(e)) if e.code.0 == -32601 => {}
            Err(_) => return Err("Erro ao listar modelos de recursos."),
        }
    }
    if caps.prompts.is_some() {
        catalog.prompts = client
            .list_all_prompts_with_max_pages(32)
            .await
            .map_err(|_| "Erro MCP ao listar prompts.")?
            .items
            .iter()
            .map(|v| Item {
                schema: json!(v.arguments),
                ..item(&v.name, v.description.as_deref(), None)
            })
            .collect();
    }
    if catalog.templates.len()
        + catalog.tools.len()
        + catalog.resources.len()
        + catalog.prompts.len()
        > 4096
    {
        return Err("Catálogo excede 4096 entradas.");
    }
    if serde_json::to_vec(&catalog).map_or(true, |b| b.len() > 8 * 1024 * 1024) {
        return Err("Catálogo excede 8 MiB.");
    }
    // Never send a truncated or redacted identifier back to an upstream server.
    for list in [
        &mut catalog.tools,
        &mut catalog.prompts,
        &mut catalog.resources,
        &mut catalog.templates,
    ] {
        list.retain(|item| {
            let key = item.uri.as_ref().unwrap_or(&item.name);
            !key.is_empty()
                && key != "*"
                && key != "[conteúdo oculto]"
                && key.len() < if item.uri.is_some() { 2048 } else { 512 }
                && !key.chars().any(char::is_control)
        })
    }
    Ok(catalog)
}

// Only recognize fixed public status messages. Never forward or persist stderr.
fn authentication(line: &[u8]) -> Option<&'static str> {
    let line = std::str::from_utf8(line).ok()?.trim();
    let text = line.split_once("] ").map_or(line, |(_, s)| s);
    match text {
        "Authentication required. Waiting for authorization..."
        | "Authentication required. Initializing auth..."
        | "Completing authorization..."
        | "Browser opened automatically." => Some("pending"),
        "Authorized."
        | "Re-authorized with the remote server"
        | "Recursively reconnecting for reason: authentication-needed"
        | "Signed in with the client_credentials grant"
        | "Refreshed the access token before it expired"
        | "Signed in without a browser - reconnecting with the tokens it produced"
        | "Authentication was completed by another instance - reconnecting with the tokens it wrote" => Some("completed"),
        s if s.starts_with("Authorization error:") || s.starts_with("Authorization failed:") => Some("failed"),
        _=>None,
    }
}

pub async fn run(
    c: Config,
    path: PathBuf,
    live: Live,
    mut stop: oneshot::Receiver<()>,
    refresh: Arc<Notify>,
    changed: impl Fn() + Send,
) -> Result<()> {
    let dir = tempfile::tempdir().map_err(|_| "Pasta temporária indisponível.")?;
    let limit = Duration::from_secs(c.timeout);
    let settings = c.settings.clone();
    let secret = tokio::task::spawn_blocking(move || settings.secret())
        .await
        .map_err(|_| "Falha ao acessar o Chaves.")??;
    let handler = Handler(refresh.clone());
    let mode = ClientLifecycleMode::Auto {
        preferred_versions: vec![ProtocolVersion::V_2026_07_28],
        legacy_version: None,
    };
    let auth_changed = Arc::new(Notify::new());
    let startup = async {
        if !c.url.is_empty() {
            let io = super::transport::http(&c, secret.clone()).await?;
            return handler
                .serve_with_lifecycle(io, mode)
                .await
                .map_err(|_| "Falha HTTP, autenticação ou negociação MCP.");
        }
        let remote = c
            .args
            .iter()
            .any(|s| s == "mcp-remote" || s.starts_with("mcp-remote@"))
            || path.ends_with("mcp-remote");
        let mut cmd = CommandWrap::with_new(path, |cmd| {
            cmd.args(c.args)
                .env_clear()
                .env("PATH", process::path())
                .current_dir(c.directory.as_deref().unwrap_or(dir.path()))
                .envs(&c.settings.values);
            if let Some(value) = &secret {
                cmd.env(&c.settings.variable, value);
            }
            if let Some(home) = std::env::var_os("HOME") {
                cmd.env("HOME", home);
            }
            // npx e Node precisam das pastas do usuário no Windows. As escolhas
            // do cadastro continuam valendo sobre elas.
            if cfg!(windows) {
                let user = ["USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]
                    .into_iter()
                    .filter_map(|key| Some((key, std::env::var_os(key)?)));
                for (key, value) in crate::os::system_env().into_iter().chain(user) {
                    if !c.settings.values.contains_key(key) {
                        cmd.env(key, value);
                    }
                }
            }
        });
        #[cfg(unix)]
        cmd.wrap(rmcp::transport::child_process::process_wrap::tokio::ProcessGroup::leader());
        #[cfg(windows)]
        cmd.wrap(rmcp::transport::child_process::process_wrap::tokio::JobObject);
        let (io, stderr) = TokioChildProcess::builder(cmd)
            .stderr(Stdio::piped())
            .max_line_length(2 * 1024 * 1024)
            .spawn()
            .map_err(|_| "Não foi possível iniciar o processo.")?;
        if let Some(mut pipe) = stderr {
            let state = live.clone();
            let notify = auth_changed.clone();
            tokio::spawn(async move {
                let mut buf = [0; 4096];
                let mut first = true;
                let mut line = Vec::new();
                while let Ok(n @ 1..) = pipe.read(&mut buf).await {
                    if first {
                        state
                            .lock()
                            .unwrap()
                            .log("Saída de diagnóstico recebida (conteúdo omitido).");
                        first = false;
                    }
                    if !remote {
                        continue;
                    }
                    for &b in &buf[..n] {
                        if b == b'\n' {
                            if let Some(status) = authentication(&line) {
                                let mut snapshot = state.lock().unwrap();
                                if snapshot.authentication != Some(status)
                                    && snapshot.status == super::Status::Connecting
                                {
                                    snapshot.authentication = Some(status);
                                    notify.notify_one();
                                }
                            }
                            line.clear();
                        } else if line.len() < 192 {
                            line.push(b)
                        }
                    }
                }
            });
        }
        handler
            .serve_with_lifecycle(io, mode)
            .await
            .map_err(|_| "Falha na negociação MCP.")
    };
    let startup = timeout(limit, startup);
    tokio::pin!(startup);
    let mut session = loop {
        tokio::select! {
            _=&mut stop=>return Ok(()),
            _=auth_changed.notified()=>changed(),
            result=&mut startup=>break result.map_err(|_|"Tempo limite de conexão.")??
        }
    };
    let mut subscription = None;
    if session.peer_info().is_some_and(|v| {
        v.protocol_version == ProtocolVersion::V_2026_07_28
            && v.capabilities.extra.contains_key("events")
    }) {
        let filter = SubscriptionFilter::builder()
            .tools_list_changed()
            .resources_list_changed()
            .prompts_list_changed()
            .build();
        subscription = tokio::select! {
        _=&mut stop=>{let _=session.close().await;return Ok(())},
        result=timeout(limit,session.listen(filter))=>result.ok().and_then(|r|r.ok()),
        };
    }
    let work = async {
        loop {
            // Also report rediscovery triggered by a server notification.
            let started = {
                let mut s = live.lock().unwrap();
                s.catalog.is_some() && s.start_refresh().is_ok()
            };
            if started {
                changed();
            }
            let data = timeout(limit, discover(&session))
                .await
                .map_err(|_| "Tempo limite de descoberta.")??;
            if let Some(value) = &secret {
                if super::contains_secret(&json!(data), value) {
                    return Err("Servidor retornou dados confidenciais.");
                }
            }
            {
                let mut state = live.lock().unwrap();
                state.peer = Some(session.peer().clone());
                state.secret = secret.clone();
                state.connected(data);
            }
            changed();
            tokio::time::sleep(Duration::from_millis(150)).await;
            loop {
                tokio::select! {
                               _=refresh.notified()=>break,
                event=async{subscription.as_mut().unwrap().next().await},if subscription.is_some()=>{if matches!(event,Ok(Some(_))){break}else{subscription=None;}}
                               _=tokio::time::sleep(Duration::from_millis(300))=>if session.is_closed()||session.peer().is_transport_closed(){return Err("Servidor encerrou inesperadamente.")}
                               }
            }
        }
    };
    let result = tokio::select! {_=&mut stop=>Ok(()),r=work=>r};
    let _ = session.close().await;
    result
}

#[test]
fn auth_does_not_infer_login_from_transport_or_browser() {
    assert_eq!(
        authentication(b"[123] Browser opened automatically."),
        Some("pending")
    );
    assert_eq!(authentication(b"[123] Authorized."), Some("completed"));
    assert_eq!(
        authentication(b"Authorization failed: hidden"),
        Some("failed")
    );
    assert_eq!(authentication(b"Connected successfully!"), None);
}
