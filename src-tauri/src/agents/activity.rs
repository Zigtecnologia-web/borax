use super::{Deserialize, Serialize, Turn, Value};
use std::{
    collections::BTreeSet,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Read,
    Search,
    Edit,
    Command,
    Test,
    Check,
    Web,
    Tool,
    Delegate,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Start,
    Done,
    Failed,
    Denied,
    Approved,
    Notice,
    Cancelled,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Activity {
    pub id: Option<String>,
    pub action: Action,
    pub phase: Phase,
    pub at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
}

impl Turn {
    /// Names of the files edited with the agent's own tools during this turn.
    /// `None` when an edit does not name its file, so no change can be judged.
    pub fn edited_files(&self) -> Option<BTreeSet<String>> {
        let mut names = BTreeSet::new();
        for activity in self
            .blocks
            .iter()
            .filter_map(|b| b.activity.as_ref())
            .filter(|a| a.action == Action::Edit)
        {
            names.insert(activity.file.clone()?);
        }
        Some(names)
    }
    pub fn may_have_written_files_since(&self, offset: usize) -> bool {
        self.blocks
            .iter()
            .skip(offset)
            .filter_map(|b| b.activity.as_ref())
            .any(|a| {
                // Claude reports a generic tool result even for Write and Edit.
                matches!(a.phase, Phase::Done | Phase::Failed | Phase::Cancelled)
                    && !matches!(
                        a.action,
                        Action::Read | Action::Search | Action::Web | Action::Check
                    )
            })
    }

    pub(super) fn file_activity(
        &mut self,
        item: &Value,
        action: Action,
        phase: Phase,
        text: String,
    ) {
        let source = if item["type"] == "mcpToolCall" {
            item["server"].as_str()
        } else if item["type"] == "tool_use" {
            item["name"]
                .as_str()
                .and_then(|name| name.strip_prefix("mcp__")?.split_once("__").map(|v| v.0))
        } else {
            None
        };
        let text = match source {
            Some("borax_session") if self.bridge.is_some() => format!("MCP · BÓRAX\n{text}"),
            Some(name) => format!("MCP · Agente · {name}\n{text}"),
            None => text,
        };
        self.activity(item["id"].as_str(), action, phase, text);
        if !matches!(action, Action::Edit | Action::Read) {
            return;
        }
        let path = item["input"]["file_path"].as_str().or_else(|| {
            let [single] = item["changes"].as_array()?.as_slice() else {
                return None;
            };
            single["path"].as_str()
        });
        if let Some(meta) = self.blocks.last_mut().and_then(|b| b.activity.as_mut()) {
            meta.file = path
                .and_then(|p| p.rsplit(['/', '\\']).next())
                .filter(|name| {
                    !name.is_empty() && name.len() <= 200 && !name.contains(char::is_control)
                })
                .map(str::to_owned);
        }
    }
    pub(super) fn activity(
        &mut self,
        id: Option<&str>,
        action: Action,
        phase: Phase,
        text: String,
    ) {
        self.add("activity", text);
        self.blocks.last_mut().unwrap().activity = Some(Activity {
            id: id.filter(|v| !v.is_empty()).map(str::to_owned),
            action,
            file: None,
            phase,
            at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
        });
    }
}

// Only classify simple invocations. Never execute or log arguments here.
fn command(raw: &str) -> Action {
    let raw = raw.trim();
    let raw = ["/bin/zsh -lc '", "/bin/bash -lc '", "/bin/sh -c '"]
        .iter()
        .find_map(|p| raw.strip_prefix(p)?.strip_suffix('\''))
        .unwrap_or(raw);
    if raw.contains([';', '|', '&', '\n', '`', '$', '>', '<']) {
        return Action::Command;
    }
    let args: Vec<_> = raw.split_whitespace().take(4).collect();
    match args.as_slice() {
        ["cargo" | "npm" | "yarn" | "pnpm" | "go", "test", ..]
        | ["npm" | "pnpm", "run", "test", ..]
        | ["pytest" | "jest" | "vitest", ..]
        | ["npx", "jest" | "vitest", ..]
        | ["python" | "python3", "-m", "pytest", ..] => Action::Test,
        ["git", "diff" | "status", ..] => Action::Check,
        ["rg" | "grep" | "find", ..] => Action::Search,
        ["cat" | "head" | "tail", ..] => Action::Read,
        _ => Action::Command,
    }
}

pub(super) fn claude(item: &Value) -> Action {
    match item["name"].as_str().unwrap_or_default() {
        "Agent" | "Task" => Action::Delegate,
        "Read" => Action::Read,
        "Glob" | "Grep" => Action::Search,
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => Action::Edit,
        "Bash" => command(item["input"]["command"].as_str().unwrap_or_default()),
        "WebSearch" | "WebFetch" => Action::Web,
        _ => Action::Tool,
    }
}
pub(super) fn codex(item: &Value) -> Action {
    match item["type"].as_str().unwrap_or_default() {
        "collabAgentToolCall" => Action::Delegate,
        "fileChange" => Action::Edit,
        "webSearch" => Action::Web,
        "commandExecution" => command(item["command"].as_str().unwrap_or_default()),
        _ => Action::Tool,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::Agent;
    use std::path::PathBuf;

    fn edit(turn: &mut Turn, file: Option<&str>) {
        turn.activity(Some("1"), Action::Edit, Phase::Done, "Editou".into());
        turn.blocks
            .last_mut()
            .unwrap()
            .activity
            .as_mut()
            .unwrap()
            .file = file.map(str::to_owned);
    }

    #[test]
    fn edited_files_lists_names_and_gives_up_on_unnamed_edits() {
        let mut turn = Turn::new(Agent::Claude, PathBuf::from("."), "x".into(), None);
        assert_eq!(turn.edited_files(), Some(BTreeSet::new()));
        edit(&mut turn, Some("a.ts"));
        edit(&mut turn, Some("a.ts"));
        assert_eq!(
            turn.edited_files(),
            Some(BTreeSet::from(["a.ts".to_string()]))
        );
        edit(&mut turn, None);
        assert_eq!(turn.edited_files(), None);
    }
}
