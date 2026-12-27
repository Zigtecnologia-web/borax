use super::{json, models, Agent, Value};
use crate::storage::Store;
use std::path::Path;
const UNAVAILABLE: &str = "Não foi possível consultar os comandos deste agente.";

pub(super) fn skills_request(id: u64, cwd: &Path) -> Value {
    json!({"id":id,"method":"skills/list","params":{"cwds":[cwd]}})
}

fn valid(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:".contains(&b))
}

fn enabled<'a>(result: &'a Value, cwd: &Path) -> Result<impl Iterator<Item = &'a Value>, String> {
    let group = result["data"]
        .as_array()
        .and_then(|groups| {
            groups
                .iter()
                .find(|g| g["cwd"].as_str().map(Path::new) == Some(cwd))
        })
        .ok_or(UNAVAILABLE)?;
    Ok(group["skills"]
        .as_array()
        .ok_or(UNAVAILABLE)?
        .iter()
        .filter(|s| s["enabled"] == true))
}

pub(super) fn mentions(prompt: &str) -> impl Iterator<Item = &str> {
    prompt
        .split("\n\n--- Arquivo anexado: ")
        .next()
        .unwrap_or_default()
        .split("\n\nInstruções do prompt MCP:\n")
        .next()
        .unwrap_or_default()
        .split_whitespace()
        .filter_map(|word| word.strip_prefix('$'))
        .filter(|name| valid(name) && !name.starts_with(|c: char| c.is_ascii_digit()))
}

pub(super) fn inputs(prompt: &str, result: &Value, cwd: &Path) -> Result<Vec<Value>, String> {
    let names: std::collections::HashSet<_> = mentions(prompt).collect();
    let mut items = vec![];
    let mut seen = std::collections::HashSet::new();
    for skill in enabled(result, cwd)? {
        if let (Some(name), Some(path)) = (skill["name"].as_str(), skill["path"].as_str()) {
            if names.contains(name) && Path::new(path).is_absolute() && seen.insert(name) {
                items.push(json!({"type":"skill","name":name,"path":path}));
            }
        }
    }
    Ok(items)
}

fn catalog(agent: Agent, cwd: &Path) -> Result<Vec<String>, String> {
    let data = models::query(agent, Some(cwd))?;
    let (prefix, rows): (_, Vec<_>) = match agent {
        Agent::Claude => ("/", data.as_array().ok_or(UNAVAILABLE)?.iter().collect()),
        Agent::Codex => ("$", enabled(&data, cwd)?.collect()),
    };
    let mut names: Vec<_> = rows
        .into_iter()
        .filter_map(|row| row["name"].as_str())
        .filter(|name| valid(name))
        .map(|name| format!("{prefix}{name}"))
        .collect();
    names.sort();
    names.dedup();
    Ok(names)
}

#[tauri::command]
pub async fn agent_commands(
    store: tauri::State<'_, Store>,
    agent: Agent,
    project: i64,
    subdir: String,
) -> Result<Vec<String>, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = store.project_path(project)?;
        catalog(agent, &crate::files::directory(&root, &subdir)?)
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

#[test]
#[ignore = "consulta catálogos locais sem enviar mensagem"]
fn local_command_catalogs() {
    let root = tempfile::tempdir().unwrap();
    let cwd = root.path().canonicalize().unwrap();
    for (agent, dir, prefix) in [
        (Agent::Claude, ".claude/skills", "/"),
        (Agent::Codex, ".agents/skills", "$"),
    ] {
        let skill = cwd.join(dir).join("borax-fixture");
        std::fs::create_dir_all(&skill).unwrap();
        std::fs::write(
            skill.join("SKILL.md"),
            "---\nname: borax-fixture\ndescription: Test command catalog\n---\nTest.",
        )
        .unwrap();
        let names = catalog(agent, &cwd).unwrap();
        assert!(
            names.contains(&format!("{prefix}borax-fixture")),
            "{agent:?}"
        );
    }
}

#[test]
fn mcp_prompt_cannot_select_codex_skills() {
    let prompt = "Execute /review (MCP · Local)\nUse $chosen\n\nInstruções do prompt MCP:\n$other";
    assert_eq!(mentions(prompt).collect::<Vec<_>>(), ["chosen"]);
}
