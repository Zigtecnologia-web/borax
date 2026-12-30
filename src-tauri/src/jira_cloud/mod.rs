//! Jira Cloud sem MCP. Primeira etapa: autorização e prévia somente leitura.
mod oauth;
use crate::storage::Store;
use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, State};

const ERR: &str = "Não foi possível consultar o Jira Cloud.";
const EXPIRED: &str = "Conecte o Jira Cloud novamente para este projeto.";
const LIMIT: usize = 8 * 1024 * 1024;
const RESOURCES: &str = "https://api.atlassian.com/oauth/token/accessible-resources";

#[derive(Default)]
pub struct Connections(Mutex<HashMap<i64, Arc<Session>>>);
struct Session {
    client: Client,
    token: String,
    sites: Vec<Site>,
    expires: Instant,
    id: String,
}
#[derive(Deserialize, Serialize, Clone)]
struct Site {
    id: String,
    url: String,
    name: String,
}
#[derive(Serialize)]
pub struct Connected {
    session: String,
    sites: Vec<Site>,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Query {
    Account,
    Projects { offset: u32 },
    Assigned { code: String, token: Option<String> },
}

fn check(window: &tauri::Window, store: &Store, project: i64) -> Result<(), String> {
    if window.label() != "main" || project <= 0 {
        return Err("Projeto inválido.".into());
    }
    store.project_path(project)?;
    Ok(())
}
fn status(code: u16) -> &'static str {
    match code {
        401 => EXPIRED,
        403 => "A conta não tem permissão para esta consulta no Jira.",
        429 => "Limite do Jira atingido. Aguarde antes de consultar novamente.",
        _ => ERR,
    }
}
async fn response(request: RequestBuilder, limit: usize) -> Result<Value, String> {
    let mut result = request
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|_| ERR)?;
    if !result.status().is_success() {
        return Err(status(result.status().as_u16()).into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = result.chunk().await.map_err(|_| ERR)? {
        if bytes.len() + chunk.len() > limit {
            return Err("Resposta do Jira muito grande.".into());
        }
        bytes.extend_from_slice(&chunk)
    }
    serde_json::from_slice(&bytes).map_err(|_| ERR.into())
}
fn valid_cloud(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
fn sites(value: Value) -> Result<Vec<Site>, String> {
    let resources = value.as_array().ok_or(ERR)?;
    let mut result = vec![];
    for resource in resources {
        let Some(scopes) = resource["scopes"].as_array() else {
            continue;
        };
        if !["read:jira-work", "read:jira-user"]
            .iter()
            .all(|scope| scopes.iter().any(|s| s == scope))
        {
            continue;
        }
        let site: Site = serde_json::from_value(resource.clone()).map_err(|_| ERR)?;
        let url = url::Url::parse(&site.url).map_err(|_| ERR)?;
        if valid_cloud(&site.id)
            && url.scheme() == "https"
            && url.origin().ascii_serialization() == site.url.trim_end_matches('/')
            && url
                .host_str()
                .is_some_and(|h| h.ends_with(".atlassian.net"))
            && url.port().is_none()
            && !result.iter().any(|s: &Site| s.id == site.id)
        {
            result.push(Site {
                url: url.origin().ascii_serialization(),
                ..site
            });
        }
    }
    if result.is_empty() {
        return Err("Nenhum site Jira com as permissões de leitura necessárias.".into());
    }
    Ok(result)
}

impl Connections {
    fn get(&self, project: i64, id: &str) -> Result<Arc<Session>, String> {
        let mut all = self.0.lock().map_err(|_| ERR)?;
        all.retain(|_, s| s.expires > Instant::now());
        all.get(&project)
            .filter(|s| s.id == id)
            .cloned()
            .ok_or_else(|| EXPIRED.into())
    }
}

#[tauri::command]
pub fn jira_cloud_available() -> bool {
    oauth::configured().is_ok()
}

#[tauri::command]
pub async fn jira_cloud_connect(
    window: tauri::Window,
    store: State<'_, Store>,
    connections: State<'_, Connections>,
    project: i64,
) -> Result<Connected, String> {
    check(&window, &store, project)?;
    let client = Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| ERR)?;
    let grant = oauth::connect(&client).await?;
    let expires = Instant::now() + Duration::from_secs(grant.expires_in.min(3600) - 30);
    let sites = sites(
        response(
            client.get(RESOURCES).bearer_auth(&grant.access_token),
            512 * 1024,
        )
        .await?,
    )?;
    check(&window, &store, project)?;
    let session = crate::os::token::<16>().map_err(|_| ERR)?;
    let current = Arc::new(Session {
        client,
        expires,
        token: grant.access_token,
        sites: sites.clone(),
        id: session.clone(),
    });
    connections
        .0
        .lock()
        .map_err(|_| ERR)?
        .insert(project, current);
    let state = window.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep_until(expires.into()).await;
        let connections = state.state::<Connections>();
        if let Ok(mut all) = connections.0.lock() {
            all.retain(|_, s| s.expires > Instant::now());
        };
    });
    Ok(Connected { session, sites })
}
#[tauri::command]
pub fn jira_cloud_disconnect(
    window: tauri::Window,
    store: State<'_, Store>,
    connections: State<'_, Connections>,
    project: i64,
    session: String,
) -> Result<(), String> {
    check(&window, &store, project)?;
    let mut all = connections.0.lock().map_err(|_| ERR)?;
    if all.get(&project).is_some_and(|s| s.id == session) {
        all.remove(&project);
    }
    Ok(())
}

impl Session {
    fn request(&self, cloud: &str, query: Query) -> Result<RequestBuilder, String> {
        if !valid_cloud(cloud) || !self.sites.iter().any(|s| s.id == cloud) {
            return Err("Site Jira não autorizado.".into());
        }
        let base = format!("https://api.atlassian.com/ex/jira/{cloud}/rest/api/3");
        let req = match query {
            Query::Account => self.client.get(format!("{base}/myself")),
            Query::Projects { offset } if offset <= 100_000 => self.client.get(format!(
                "{base}/project/search?startAt={offset}&maxResults=50"
            )),
            Query::Assigned { code, token } => {
                if code.len() > 50
                    || !code.as_bytes().first().is_some_and(u8::is_ascii_uppercase)
                    || !code
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
                {
                    return Err("Sigla Jira inválida.".into());
                }
                let mut body = json!({
                    "jql":format!(r#"project = "{code}" AND (assignee = currentUser() OR reporter = currentUser()) AND statusCategory != Done ORDER BY updated DESC"#),
                    "fields":["summary","status"],
                    "maxResults":25
                });
                if let Some(t) = token {
                    if t.is_empty() || t.len() > 8192 || t.contains(char::is_control) {
                        return Err("Página Jira inválida.".into());
                    }
                    body["nextPageToken"] = Value::String(t)
                }
                self.client
                    .post(format!("{base}/search/jql"))
                    .header("Content-Type", "application/json")
                    .body(body.to_string())
            }
            _ => return Err("Consulta Jira inválida.".into()),
        };
        Ok(req.bearer_auth(&self.token))
    }
}
#[tauri::command]
pub async fn jira_cloud_read(
    window: tauri::Window,
    store: State<'_, Store>,
    connections: State<'_, Connections>,
    project: i64,
    session: String,
    cloud: String,
    query: Query,
) -> Result<Value, String> {
    check(&window, &store, project)?;
    let current = connections.get(project, &session)?;
    let request = current.request(&cloud, query)?;
    let data = response(request, LIMIT).await?;
    connections.get(project, &session)?;
    check(&window, &store, project)?;
    Ok(data)
}
#[cfg(test)]
mod tests;
