use super::{json, process, Agent, Value};
use serde::Serialize;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

#[derive(Clone, Debug, Serialize)]
pub struct Model {
    id: String,
    label: String,
    default: bool,
    unverified: bool,
}

static CATALOG: Mutex<[Vec<Model>; 2]> = Mutex::new([vec![], vec![]]);
fn slot(agent: Agent) -> usize {
    match agent {
        Agent::Claude => 0,
        Agent::Codex => 1,
    }
}
const UNAVAILABLE: &str = "Não foi possível consultar os modelos deste agente.";
pub(crate) fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id != "default"
        && !id.starts_with('-')
        && id.len() <= 200
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:/[]".contains(&b))
}
fn parse(agent: Agent, items: &Value) -> Vec<Model> {
    let mut out = vec![];
    for row in items.as_array().into_iter().flatten() {
        let key = if agent == Agent::Claude {
            "value"
        } else {
            "model"
        };
        let Some(id) = row[key].as_str() else {
            continue;
        };
        if !valid_id(id) || out.iter().any(|m: &Model| m.id == id) {
            continue;
        }
        let label = row["displayName"]
            .as_str()
            .filter(|s| !s.is_empty())
            .unwrap_or(id);
        let default = if agent == Agent::Claude {
            row["resolvedModel"].is_string()
                && items[0]["value"] == "default"
                && row["resolvedModel"] == items[0]["resolvedModel"]
                && !out.iter().any(|m| m.default)
        } else {
            row["isDefault"] == true
        };
        out.push(Model {
            id: id.into(),
            label: label.into(),
            default,
            unverified: false,
        });
    }
    out
}
pub(super) fn codex_default() -> Option<String> {
    CATALOG.lock().ok()?[slot(Agent::Codex)]
        .iter()
        .find(|m| m.default)
        .map(|m| m.id.clone())
}
pub fn validate(agent: Agent, id: Option<String>) -> Result<Option<String>, String> {
    if let Some(value) = id.as_ref() {
        if !CATALOG.lock().map_err(|_| UNAVAILABLE)?[slot(agent)]
            .iter()
            .any(|m| &m.id == value)
        {
            return Err("Modelo indisponível. Atualize a lista e selecione outro modelo.".into());
        }
    }
    Ok(id)
}

pub(super) fn query(agent: Agent, cwd: Option<&std::path::Path>) -> Result<Value, String> {
    let mut cmd = process::command(agent)?;
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    let first = match agent {
        Agent::Claude => {
            cmd.args([
                "-p",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--verbose",
            ]);
            json!({"type":"control_request","request_id":"models","request":{"subtype":"initialize"}})
        }
        Agent::Codex => {
            cmd.args(["app-server", "--listen", "stdio://"]);
            json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"dev_studio","title":"BÓRAX","version":env!("CARGO_PKG_VERSION")}}})
        }
    };
    let mut child = process::Process::spawn(cmd)?;
    child.send(first)?;
    let end = Instant::now() + Duration::from_secs(12);
    let mut models = vec![];
    for _ in 0..128 {
        let line = child
            .lines
            .recv_timeout(end.saturating_duration_since(Instant::now()))
            .map_err(|_| UNAVAILABLE)??;
        let event: Value = serde_json::from_str(&line).map_err(|_| UNAVAILABLE)?;
        match agent {
            Agent::Claude
                if event["type"] == "control_response"
                    && event["response"]["request_id"] == "models" =>
            {
                let key = if cwd.is_some() { "commands" } else { "models" };
                return event["response"]["response"]
                    .get(key)
                    .cloned()
                    .ok_or_else(|| UNAVAILABLE.into());
            }
            Agent::Codex if event["id"] == 1 => {
                child.send(json!({"method":"initialized","params":{}}))?;
                child.send(match cwd {
                    Some(dir) => super::commands::skills_request(2, dir),
                    None => json!({"id":2,"method":"model/list","params":{}}),
                })?;
            }
            Agent::Codex if event["id"] == 2 => {
                let result = event.get("result").ok_or(UNAVAILABLE)?;
                if cwd.is_some() {
                    return Ok(result.clone());
                }
                models.extend(
                    result["data"]
                        .as_array()
                        .ok_or(UNAVAILABLE)?
                        .iter()
                        .cloned(),
                );
                if let Some(cursor) = event["result"]["nextCursor"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                {
                    child.send(json!({"id":2,"method":"model/list","params":{"cursor":cursor}}))?;
                } else {
                    return Ok(Value::Array(models));
                }
            }
            _ => {}
        }
    }
    Err(UNAVAILABLE.into())
}
fn bundled_codex() -> Option<Value> {
    let mut cmd = process::command(Agent::Codex).ok()?;
    cmd.args(["debug", "models", "--bundled"]);
    let (true, output) = process::probe_limited(cmd, 4 * 1024 * 1024)? else {
        return None;
    };
    serde_json::from_str(&output).ok()
}

fn catalog(agent: Agent, rows: &Value, bundled: impl FnOnce() -> Option<Value>) -> Vec<Model> {
    let mut models = parse(agent, rows);
    if agent != Agent::Codex || models.is_empty() {
        return models;
    }
    if let Some(data) = bundled() {
        let extra: Vec<_> = data["models"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|row| {
                row["slug"]
                    .as_str()
                    .is_some_and(|id| id.starts_with("gpt-"))
            })
            .map(|row| json!({"model":row["slug"],"displayName":row["display_name"]}))
            .collect();
        for mut item in parse(agent, &Value::Array(extra)) {
            if !models.iter().any(|m| m.id == item.id) {
                item.unverified = true;
                models.push(item);
            }
        }
    }
    models
}

#[tauri::command]
pub async fn agent_models(agent: Agent) -> Result<Vec<Model>, String> {
    let models = tauri::async_runtime::spawn_blocking(move || {
        query(agent, None).map(|rows| catalog(agent, &rows, bundled_codex))
    })
    .await
    .map_err(|_| UNAVAILABLE)??;
    if models.is_empty() {
        return Err(UNAVAILABLE.into());
    }
    CATALOG.lock().map_err(|_| UNAVAILABLE)?[slot(agent)] = models.clone();
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn catalog_rejects_invalid_names_and_other_agent() {
        let rows = json!([{"value":"default","resolvedModel":"a"},{"value":"alpha","displayName":"Alpha","resolvedModel":"a"},{"value":"--invalid"},{"value":"alpha"},{"model":"beta","isDefault":true}]);
        let models = parse(Agent::Claude, &rows);
        assert_eq!(models.len(), 1);
        assert!(models[0].default);
        assert_eq!(parse(Agent::Codex, &rows)[0].id, "beta");
        assert!(validate(Agent::Claude, Some("--other".into())).is_err());
    }

    #[test]
    fn only_codex_adds_optional_gpts_without_changing_defaults() {
        let live = json!([{"model":"gpt-a","displayName":"A","isDefault":true}]);
        let list = catalog(Agent::Codex, &live, || {
            Some(json!({"models":[
                {"slug":"gpt-a","display_name":"Duplicate"},
                {"slug":"gpt-b","display_name":"B","visibility":"hide","isDefault":true},
                {"slug":"codex-auto-review"},{"slug":"gpt-invalid name"}
            ]}))
        });
        assert_eq!(list.len(), 2);
        assert!(list[0].default && !list[0].unverified && list[0].label == "A");
        assert!(!list[1].default && list[1].unverified && list[1].label == "B");
        assert_eq!(catalog(Agent::Codex, &live, || None).len(), 1);
        let claude = catalog(Agent::Claude, &json!([{"value":"sonnet"}]), || panic!());
        assert_eq!(claude.len(), 1);
        assert!(!claude[0].unverified && claude[0].id == "sonnet");
    }

    #[test]
    #[ignore = "consulta os catálogos locais sem enviar mensagens"]
    fn local_codex_models() {
        let rows = query(Agent::Codex, None).unwrap();
        let list = catalog(Agent::Codex, &rows, || Some(bundled_codex().unwrap()));
        assert!(!list.is_empty());
        for m in list {
            println!("{} default={} unverified={}", m.id, m.default, m.unverified);
        }
    }
}
