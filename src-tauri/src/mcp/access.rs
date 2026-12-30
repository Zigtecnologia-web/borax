use super::{
    client::Item, config, now, transport::Settings, Live, Manager, Snapshot, Status, Store,
};
use rmcp::model::{CallToolRequestParams, GetPromptRequestParams, ReadResourceRequestParams};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{Emitter, State, WebviewWindow};

const BLOCK: &str = "Sem autorização MCP neste projeto e agente.";
const OFF: &str = "Reconecte o servidor no projeto selecionado.";
const DB: &str = "Falha ao consultar permissões MCP.";
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Rule {
    pub agent: String,
    pub kind: String,
    pub identifier: String,
    pub policy: String,
}
#[derive(Serialize)]
pub struct Link {
    pub project: i64,
    pub server: i64,
    pub enabled: bool,
    pub settings: Settings,
    pub rules: Vec<Rule>,
}
pub fn links(store: &Store) -> Result<Vec<Link>, String> {
    list_links(store, false)
}
fn supported_profile(agent: &str) -> bool {
    matches!(agent, "claude" | "codex" | "inspector")
}
fn list_links(store: &Store, include_disabled: bool) -> Result<Vec<Link>, String> {
    let db = store.db()?;
    let mut stmt = db
        .prepare(
            "SELECT project,server,settings,enabled FROM mcp_links JOIN projects ON projects.id=project WHERE enabled=1 OR ?",
        )
        .map_err(|_| DB)?;
    let mut rules = db
        .prepare("SELECT agent,kind,identifier,policy FROM mcp_rules WHERE project=? AND server=?")
        .map_err(|_| DB)?;
    let rows = stmt
        .query_map([include_disabled], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, bool>(3)?,
            ))
        })
        .map_err(|_| DB)?;
    rows.map(|row| {
        let (project, server, raw, enabled) = row.map_err(|_| DB)?;
        let mut rules = rules
            .query_map([project, server], |r| {
                Ok(Rule {
                    agent: r.get(0)?,
                    kind: r.get(1)?,
                    identifier: r.get(2)?,
                    policy: r.get(3)?,
                })
            })
            .map_err(|_| DB)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| DB)?;
        rules.retain(|rule| supported_profile(&rule.agent));
        Ok(Link {
            enabled,
            project,
            server,
            settings: serde_json::from_str(&raw).map_err(|_| DB)?,
            rules,
        })
    })
    .collect()
}
pub fn link(store: &Store, project: i64, server: i64) -> Result<Link, String> {
    links(store)?
        .into_iter()
        .find(|l| l.project == project && l.server == server)
        .ok_or(BLOCK.into())
}
impl Link {
    pub fn policy(&self, agent: &str, kind: &str, key: &str) -> &str {
        self.rules
            .iter()
            .filter(|r| {
                r.agent == agent && r.kind == kind && (r.identifier == key || r.identifier == "*")
            })
            .max_by_key(|r| r.identifier != "*")
            .map(|r| r.policy.as_str())
            .unwrap_or("deny")
    }
}
#[tauri::command]
pub fn mcp_links(store: State<'_, Store>) -> Result<Vec<Link>, String> {
    list_links(&store, true)
}
pub fn set_enabled(store: &Store, id: i64, project: i64, enabled: bool) -> Result<(), String> {
    config::get(store, id)?;
    store.project_path(project)?;
    let db = store.db()?;
    if enabled {
        db.execute(
            "INSERT INTO mcp_links(project,server,settings,enabled)
                    SELECT ?,?,'{}',1 WHERE EXISTS(SELECT 1 FROM projects WHERE id=?)
                    ON CONFLICT(project,server) DO UPDATE SET enabled=1",
            [project, id, project],
        )
        .map_err(|_| DB)?;
    } else {
        db.execute(
            "UPDATE mcp_links SET enabled=0 WHERE project=? AND server=?",
            [project, id],
        )
        .map_err(|_| DB)?;
    }
    Ok(())
}
pub fn configure(store: &Store, id: i64, project: i64, settings: Settings) -> Result<(), String> {
    settings.validate(!config::get(store, id)?.url.is_empty())?;
    let count = store
        .db()?
        .execute(
            "UPDATE mcp_links SET settings=? WHERE project=? AND server=? AND enabled=1",
            params![json!(settings).to_string(), project, id],
        )
        .map_err(|_| DB)?;
    if count != 1 {
        return Err(BLOCK.into());
    }
    Ok(())
}
#[tauri::command]
pub fn mcp_link(
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    app: WebviewWindow,
    id: i64,
    project: i64,
    settings: Option<Settings>,
    enabled: Option<bool>,
) -> Result<(), String> {
    let mut entries = manager.0.lock().unwrap();
    match (enabled, settings) {
        (Some(on), None) => set_enabled(&store, id, project, on)?,
        (None, Some(options)) => configure(&store, id, project, options)?,
        _ => return Err("Escolha habilitar, desabilitar ou configurar o servidor.".into()),
    }
    if let Some(e) = entries.get_mut(&id) {
        let bound = e.live.lock().unwrap().project == Some(project);
        if bound && enabled != Some(true) {
            e.stop()
        }
    }
    drop(entries);
    let _ = app.emit("mcp-change", id);
    Ok(())
}
pub fn grant(store: &Store, id: i64, project: i64, r: &Rule) -> Result<(), String> {
    link(store, project, id)?;
    if !supported_profile(&r.agent)
        || !(matches!(r.kind.as_str(), "tools" | "resources" | "prompts")
            || (r.kind == "origin" && super::origins::valid(&r.agent, &r.identifier)))
        || !matches!(r.policy.as_str(), "allow" | "ask" | "deny")
        // Origens não aceitam exceção: o BÓRAX conectado sempre prevalece.
        || (r.kind == "origin" && r.policy == "allow")
        || r.identifier.is_empty()
        || r.identifier.len() > 2048
        || r.identifier.chars().any(char::is_control)
    {
        return Err(BLOCK.into());
    }
    store
        .db()?
        .execute(
            "INSERT OR REPLACE INTO mcp_rules VALUES(?,?,?,?,?,?)",
            params![project, id, r.agent, r.kind, r.identifier, r.policy],
        )
        .map_err(|_| DB)?;
    Ok(())
}
#[tauri::command]
pub async fn mcp_rule(
    store: State<'_, Store>,
    app: WebviewWindow,
    id: i64,
    project: i64,
    rule: Rule,
) -> Result<(), String> {
    if !supported_profile(&rule.agent) {
        return Err(BLOCK.into());
    }
    let c = config::get(&store, id)?;
    if rule.kind == "origin" {
        let path = store.project_path(project)?;
        super::origins::check_alias(&path, &rule)?;
        if rule.policy == "allow" {
            return Err(BLOCK.into());
        }
    }
    if rule.policy=="allow"&&rule.kind=="tools"&&!super::confirm(&app,crate::i18n::pick("Permitir execução sem nova pergunta?", "Allow running without asking again?"),crate::i18n::say!("Projeto {:?} · {} · {} · {}\nFerramenta: {:?}. A operação pode alterar dados externos.","Project {:?} · {} · {} · {}\nTool: {:?}. The operation may change external data.",store.project_path(project)?,c.name,rule.agent,rule.kind,rule.identifier),crate::i18n::pick("Autorizar","Authorize")).await?{return Err("Permissão cancelada.".into())}
    if config::get(&store, id)? != c {
        return Err(BLOCK.into());
    }
    grant(&store, id, project, &rule)?;
    let _ = app.emit("mcp-change", id);
    Ok(())
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Operation {
    pub id: i64,
    pub project: i64,
    pub agent: String,
    pub kind: String,
    pub key: String,
    pub args: serde_json::Map<String, Value>,
}
impl Snapshot {
    pub fn find(&self, op: &Operation) -> Result<&Item, String> {
        if self.status != Status::Connected
            || self.project != Some(op.project)
            || self.peer.as_ref().is_none_or(|p| p.is_transport_closed())
        {
            return Err(OFF.into());
        }
        let c = self.catalog.as_ref().ok_or(OFF)?;
        let items = match op.kind.as_str() {
            "tools" => &c.tools,
            "prompts" => &c.prompts,
            "resources" => &c.resources,
            _ => return Err(BLOCK.into()),
        };
        items
            .iter()
            .find(|v| v.uri.as_ref().unwrap_or(&v.name) == &op.key)
            .ok_or("Capacidade indisponível.".into())
    }
    pub fn record(&mut self, label: String) {
        if self.activity.len() >= 100 {
            self.activity.remove(0);
        }
        self.activity.push((now(), label))
    }
}
pub(super) fn live(manager: &Manager, id: i64) -> Result<Live, String> {
    manager
        .0
        .lock()
        .unwrap()
        .get(&id)
        .map(|e| e.live.clone())
        .ok_or(OFF.into())
}
fn policy(store: &Store, op: &Operation) -> Result<String, String> {
    let l = link(store, op.project, op.id)?;
    let p = l.policy(&op.agent, &op.kind, &op.key);
    if p == "deny" {
        return Err(BLOCK.into());
    }
    Ok(p.to_owned())
}
pub(super) async fn execute(
    app: Option<&WebviewWindow>,
    store: &Store,
    state: Live,
    op: Operation,
    inspector: bool,
) -> Result<Value, String> {
    let rule = policy(store, &op)?;
    let config = config::get(store, op.id)?;
    let info = state.lock().unwrap().find(&op)?.clone();
    let target = op.clone();
    let args = json!(op.args).to_string();
    if args.len() > 65536
        || (op.kind == "resources" && !op.args.is_empty())
        || (op.kind == "prompts" && op.args.values().any(|v| !v.is_string()))
    {
        return Err("Argumentos inválidos ou maiores que 64 KiB.".into());
    }
    if rule == "ask" || (op.kind == "tools" && (inspector || op.agent == "inspector")) {
        if args.len() > 4096 || super::config::sensitive(&args) {
            return Err("Argumentos não podem ser revisados com segurança.".into());
        }
        if !super::confirm(app.ok_or(BLOCK)?,crate::i18n::pick("Autorizar operação MCP?", "Authorize MCP operation?"),crate::i18n::say!("Projeto {:?}\n{} · {} · {} · {:?}\n{}\nA operação ocorre no servidor externo e pode modificar dados.","Project {:?}\n{} · {} · {} · {:?}\n{}\nThe operation runs on the external server and may modify data.",store.project_path(op.project)?,config.name,op.agent,op.kind,op.key,args),crate::i18n::pick("Executar","Run")).await?{return Err("Operação recusada.".into())}
    }
    if policy(store, &op)? != rule || config::get(store, op.id)? != config {
        return Err(BLOCK.into());
    }
    let (peer, secret) = {
        let s = state.lock().unwrap();
        if s.find(&op)? != &info {
            return Err(OFF.into());
        }
        (s.peer.clone().ok_or(OFF)?, s.secret.clone())
    };
    let label = format!("BÓRAX · {} · {} · {}", op.agent, op.kind, op.key);
    let call = async {
        let result = match op.kind.as_str() {
            "tools" => json!(
                peer.call_tool(CallToolRequestParams::new(op.key).with_arguments(op.args))
                    .await?
            ),
            "resources" => json!(
                peer.read_resource(ReadResourceRequestParams::new(op.key))
                    .await?
            ),
            _ => json!(
                peer.get_prompt(GetPromptRequestParams::new(op.key).with_arguments(op.args))
                    .await?
            ),
        };
        Ok::<_, rmcp::ServiceError>(result)
    };
    let result = tokio::time::timeout(
        std::time::Duration::from_secs(if config.execution == 0 {
            config.timeout
        } else {
            config.execution
        }),
        call,
    )
    .await
    .map_err(|_| "Tempo limite. A operação pode ter ocorrido no servidor.".to_string())
    .and_then(|v| v.map_err(|_| "Erro MCP na operação externa.".to_string()))
    .and_then(|v| {
        let text = v.to_string();
        if text.len() > 2 * 1024 * 1024 || secret.is_some_and(|k| super::contains_secret(&v, &k)) {
            Err("Resposta excede o limite ou contém a credencial.".into())
        } else {
            Ok(v)
        }
    });
    if policy(store, &target)? != rule || state.lock().unwrap().find(&target)? != &info {
        return Err(BLOCK.into());
    }
    let status = match &result {
        Ok(v) if v["isError"] != true => "Resposta recebida",
        Ok(_) => "Erro da ferramenta",
        Err(_) => "Falha ou timeout",
    };
    state.lock().unwrap().record(format!("{status} · {label}"));
    if let Some(app) = app {
        let _ = app.emit("mcp-change", op.id);
    }
    result
}
#[tauri::command]
pub async fn mcp_execute(
    app: WebviewWindow,
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    op: Operation,
) -> Result<Value, String> {
    if op.id < 0 {
        return super::jira::call(app, op, false, true).await;
    }
    execute(Some(&app), &store, live(&manager, op.id)?, op, true).await
}

#[tauri::command]
pub fn mcp_chat(
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    project: i64,
    agent: String,
) -> Result<Vec<Value>, String> {
    if !matches!(agent.as_str(), "codex" | "claude") {
        return Err(BLOCK.into());
    }
    store.project_path(project)?;
    let mut out = vec![];
    for l in links(&store)?.into_iter().filter(|l| l.project == project) {
        let Ok(state) = live(&manager, l.server) else {
            continue;
        };
        let name = config::get(&store, l.server)?.name;
        let s = state.lock().unwrap();
        if s.project != Some(project) || s.status != Status::Connected {
            continue;
        }
        let Some(c) = &s.catalog else { continue };
        for (kind, items) in [
            ("prompts", &c.prompts),
            ("resources", &c.resources),
            ("tools", &c.tools),
        ] {
            for item in items {
                let key = item.uri.as_ref().unwrap_or(&item.name);
                if l.policy(&agent, kind, key) != "deny" {
                    out.push(json!({"id":l.server,"server":name,"kind":kind,"key":key,"name":item.name,"schema":item.schema}))
                }
            }
        }
    }
    Ok(out)
}

// Only the task reader can reuse an existing allow rule. The inspector always asks.
fn jira_read_allowed(op: &Operation) -> bool {
    op.kind == "tools"
        && matches!(op.agent.as_str(), "claude" | "codex")
        && match op.key.as_str() {
            "atlassianUserInfo" | "getAccessibleAtlassianResources" => op.args.is_empty(),
            "getPeopleInfo" => {
                op.args.len() == 2
                    && op
                        .args
                        .get("cloudId")
                        .and_then(Value::as_str)
                        .is_some_and(|s| !s.is_empty() && s.len() <= 256)
                    && op
                        .args
                        .get("identifier")
                        .and_then(Value::as_array)
                        .is_some_and(|ids| {
                            (1..=10).contains(&ids.len())
                                && ids.iter().all(|id| {
                                    id.as_str().is_some_and(|s| {
                                        !s.is_empty()
                                            && s.len() <= 128
                                            && s.bytes().all(|b| {
                                                b.is_ascii_alphanumeric()
                                                    || matches!(b, b':' | b'-' | b'_')
                                            })
                                    })
                                })
                        })
            }
            "getJiraIssue"
            | "getTransitionsForJiraIssue"
            | "searchJiraIssuesUsingJql"
            | "getVisibleJiraProjects"
            | "listJiraIssueTransitions"
            | "listJiraProjects" => true,
            "executeRead" => {
                if op.args.get("name").and_then(Value::as_str) == Some("listJiraIssueTransitions") {
                    return op
                        .args
                        .keys()
                        .all(|k| matches!(k.as_str(), "name" | "cloudId" | "inputs"))
                        && op
                            .args
                            .get("inputs")
                            .and_then(Value::as_object)
                            .is_some_and(|m| {
                                m.len() == 1
                                    && m.get("issueIdOrKey").and_then(Value::as_str).is_some_and(
                                        |v| {
                                            !v.is_empty()
                                                && v.len() < 128
                                                && v.bytes().all(|c| {
                                                    c.is_ascii_alphanumeric()
                                                        || matches!(c, b'-' | b'_')
                                                })
                                        },
                                    )
                            });
                }
                op.args.get("name").and_then(Value::as_str) == Some("listJiraProjects")
                    && op
                        .args
                        .keys()
                        .all(|k| matches!(k.as_str(), "name" | "cloudId" | "inputs"))
                    && op
                        .args
                        .get("inputs")
                        .and_then(Value::as_object)
                        .is_some_and(|inputs| {
                            inputs.iter().all(|(k, v)| {
                                matches!(k.as_str(), "startAt" | "maxResults") && v.is_u64()
                            })
                        })
            }
            _ => false,
        }
}
#[tauri::command]
pub async fn jira_read(
    app: WebviewWindow,
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    op: Operation,
    background: bool,
) -> Result<Value, String> {
    if !jira_read_allowed(&op) {
        return Err(BLOCK.into());
    }
    if op.id < 0 {
        return super::jira::call(app, op, background, false).await;
    }
    let state = live(&manager, op.id)?;
    if background && policy(&store, &op)? != "allow" {
        return Err("A consulta requer permissão. Atualize pelo botão da Central.".into());
    }
    execute(
        if background { None } else { Some(&app) },
        &store,
        state,
        op,
        false,
    )
    .await
}
#[test]
fn jira_reader_rejects_writes_and_other_operations() {
    let mut op = Operation {
        id: 1,
        project: 1,
        agent: "claude".into(),
        kind: "tools".into(),
        key: "atlassianUserInfo".into(),
        args: Default::default(),
    };
    assert!(jira_read_allowed(&op));
    for k in [
        "executeWrite",
        "transitionJiraIssue",
        "addCommentToJiraIssue",
        "executeRead",
        "deleteJiraIssue",
    ] {
        op.key = k.into();
        assert!(!jira_read_allowed(&op));
    }
    op.key = "getPeopleInfo".into();
    op.args = json!({"cloudId":"site","identifier":["123:abc-def"]})
        .as_object()
        .unwrap()
        .clone();
    assert!(jira_read_allowed(&op));
    op.args.insert("manager".into(), json!(true));
    assert!(!jira_read_allowed(&op));
    op.key = "executeRead".into();
    op.args=json!({"name":"listJiraProjects","cloudId":"example","inputs":{"startAt":0,"maxResults":50}}).as_object().unwrap().clone();
    assert!(jira_read_allowed(&op));
    op.args.insert("name".into(), json!("anotherOperation"));
    assert!(!jira_read_allowed(&op));
}
