// Worker identities only live inside their owning Turn. Persist the display
// history, not the routing table or the instructions sent to a worker.
use super::{activity, pretty, Action, Deserialize, Serialize, Turn, Value};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum State {
    Starting,
    Running,
    Done,
    Failed,
    Stopped,
    Unknown,
}

impl State {
    fn terminal(self) -> bool {
        matches!(self, Self::Done | Self::Failed | Self::Stopped)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Update {
    at: u64,
    state: State,
    #[serde(skip_serializing_if = "Option::is_none")]
    action: Option<Action>,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Worker {
    title: Option<String>,
    events: Vec<Update>,
    #[serde(skip)]
    key: String,
    #[serde(skip)]
    call: Option<String>,
    #[serde(skip)]
    run: Option<String>,
    #[serde(skip)]
    background: bool,
}
pub(super) struct Delegation {
    title: Option<String>,
    background: bool,
}

fn short(v: &Value) -> Option<String> {
    let s = v.as_str()?.trim();
    (!s.is_empty()).then(|| s.chars().filter(|c| !c.is_control()).take(100).collect())
}
fn id(v: &Value) -> Option<&str> {
    v.as_str().filter(|s| !s.is_empty() && s.len() <= 512)
}
impl Worker {
    fn update(
        &mut self,
        state: State,
        action: Option<Action>,
        detail: Option<String>,
        restart: bool,
    ) {
        if let Some(last) = self.events.last() {
            if !restart
                && (last.state.terminal()
                    || state == State::Starting && last.state != State::Starting)
            {
                return;
            }
            if last.state == state
                && detail.is_none()
                && (action.is_none() || action == last.action)
            {
                return;
            }
        }
        self.events.push(Update {
            at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
            state,
            action,
            detail,
        });
    }
    fn status(&mut self, state: State) {
        self.update(state, None, None, false)
    }
}
impl Turn {
    fn worker_index(&self, key: &str) -> Option<usize> {
        self.blocks.iter().position(|b| {
            b.worker
                .as_ref()
                .is_some_and(|w| w.key == key || w.call.as_deref() == Some(key))
        })
    }
    fn worker(&mut self, key: &str, call: Option<&str>) -> &mut Worker {
        let index = self
            .worker_index(key)
            .or_else(|| call.and_then(|c| self.worker_index(c)))
            .unwrap_or_else(|| {
                self.add("activity", "Subagente".into());
                let index = self.blocks.len() - 1;
                self.blocks[index].worker = Some(Worker {
                    title: None,
                    events: Vec::new(),
                    key: key.into(),
                    call: None,
                    run: None,
                    background: false,
                });
                index
            });
        let w = self.blocks[index].worker.as_mut().unwrap();
        if let Some(c) = call {
            w.call = Some(c.into());
            w.key = key.into();
            if let Some(d) = self.delegations.get(c) {
                w.title = w.title.take().or_else(|| d.title.clone());
                if w.events.is_empty() {
                    w.background |= d.background;
                }
            }
        }
        w
    }

    // Only consume worker notifications. Approval requests are dispatched by
    // the existing request handler before this method.
    pub(super) fn codex_workers(&mut self, method: &str, p: &Value) -> bool {
        let Some(parent) = self.external.as_deref() else {
            return false;
        };
        if method == "thread/started" {
            let thread = &p["thread"];
            let source = &thread["source"]["subAgent"]["thread_spawn"];
            if source["parent_thread_id"] == parent {
                if let Some(key) = id(&thread["id"]).filter(|k| *k != parent) {
                    let w = self.worker(key, None);
                    w.title = short(&thread["agentNickname"])
                        .or_else(|| short(&source["agent_nickname"]))
                        .or_else(|| w.title.take());
                    w.status(State::Starting);
                }
            }
            return true;
        }
        let item = &p["item"];
        if let Some(child) = id(&p["threadId"]).filter(|k| *k != parent) {
            if self.worker_index(child).is_some() {
                let w = self.worker(child, None);
                match method {
                    "turn/started" => w.status(State::Running),
                    "turn/completed" => w.status(match p["turn"]["status"].as_str() {
                        Some("completed") => State::Done,
                        Some("failed") => State::Failed,
                        Some("interrupted") => State::Stopped,
                        _ => State::Unknown,
                    }),
                    "item/started"
                        if matches!(
                            item["type"].as_str(),
                            Some("commandExecution" | "fileChange" | "webSearch" | "mcpToolCall")
                        ) =>
                    {
                        w.update(State::Running, Some(activity::codex(item)), None, false)
                    }
                    _ => {}
                }
            }
            return true;
        }
        if !matches!(method, "item/started" | "item/completed") {
            return false;
        }
        if item["type"] == "subAgentActivity" {
            if let Some(key) = id(&item["agentThreadId"]).filter(|k| *k != parent) {
                let state = match item["kind"].as_str() {
                    Some("started") => State::Running,
                    Some("interrupted") => State::Stopped,
                    Some("interacted") => State::Unknown,
                    _ => return true,
                };
                let w = self.worker(key, None);
                if w.title.is_none() {
                    w.title = short(&item["agentPath"]).and_then(|s| {
                        s.rsplit('/')
                            .next()
                            .filter(|s| !s.is_empty())
                            .map(str::to_owned)
                    });
                }
                if state != State::Unknown || w.events.is_empty() {
                    w.status(state)
                }
            }
            return true;
        }
        if item["type"] != "collabAgentToolCall" {
            return false;
        }
        if id(&item["senderThreadId"]).is_some_and(|k| k != parent) {
            return true;
        }
        let root = parent.to_owned();
        let successful = method == "item/completed" && item["status"] == "completed";
        let states = item["agentsStates"].as_object();
        if item["tool"] == "spawnAgent" && item["status"] == "failed" {
            // A rejected launch can still contain a provisional receiver id.
            return false;
        }
        if successful && item["tool"] == "spawnAgent" {
            for key in item["receiverThreadIds"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(id)
            {
                if key != root && !states.is_some_and(|s| s.contains_key(key)) {
                    self.worker(key, None).status(State::Starting);
                }
            }
        }
        for (key, val) in states.into_iter().flatten() {
            if key == &root || key.is_empty() || key.len() > 512 {
                continue;
            }
            let state = match val["status"].as_str() {
                Some("running") => State::Running,
                Some("pendingInit") => State::Starting,
                Some("completed") => State::Done,
                Some("errored") => State::Failed,
                Some("interrupted" | "shutdown") => State::Stopped,
                Some("notFound") if self.worker_index(key).is_some() => State::Unknown,
                _ => continue,
            };
            let restart = successful
                && matches!(item["tool"].as_str(), Some("resumeAgent" | "sendInput"))
                && matches!(state, State::Running | State::Starting);
            self.worker(key, None).update(state, None, None, restart);
        }
        false
    }

    pub(super) fn claude_workers(&mut self, v: &Value) -> bool {
        let kind = v["type"].as_str().unwrap_or_default();
        let items = v["message"]["content"].as_array();
        if kind == "system" && v["ambient"] != true {
            let Some(task) = id(&v["task_id"]) else {
                return false;
            };
            let call = id(&v["tool_use_id"]);
            let run = id(&v["run_id"]);
            let subtype = v["subtype"].as_str().unwrap_or_default();
            if subtype == "task_started" {
                if !matches!(
                    v["task_type"].as_str(),
                    Some("local_agent" | "remote_agent")
                ) && !(v["task_type"].is_null()
                    && (call.is_some_and(|c| self.delegations.contains_key(c))
                        || v["subagent_type"].is_string()))
                {
                    return false;
                }
            } else if !matches!(
                subtype,
                "task_progress" | "task_updated" | "task_notification"
            ) {
                return false;
            }
            let known = self
                .worker_index(task)
                .or_else(|| call.and_then(|c| self.worker_index(c)));
            if known.is_none()
                && subtype != "task_started"
                && !(subtype == "task_progress"
                    && call.is_some_and(|c| self.delegations.contains_key(c)))
            {
                return false;
            }
            // Check the run before binding a new call id. A delayed notification
            // from a previous run must not change the current routing.
            let previous = known.and_then(|i| self.blocks[i].worker.as_ref()?.run.as_deref());
            if let (Some(previous), Some(next)) = (previous, run) {
                if previous > next || previous != next && subtype != "task_started" {
                    return true;
                }
            }
            let w = self.worker(task, call);
            match subtype {
                "task_started" => {
                    let restart = run.is_some() && w.run.is_some() && w.run.as_deref() != run;
                    if let Some(run) = run {
                        w.run = Some(run.to_owned());
                    }
                    w.background = v["is_backgrounded"].as_bool().unwrap_or(w.background);
                    w.title = short(&v["description"])
                        .or_else(|| w.title.take())
                        .or_else(|| short(&v["subagent_type"]));
                    w.update(State::Running, None, None, restart);
                }
                "task_updated" => {
                    if let Some(bg) = v["is_backgrounded"].as_bool() {
                        w.background = bg
                    }
                }
                "task_progress" => w.update(
                    State::Running,
                    v["last_tool_name"]
                        .as_str()
                        .map(|name| activity::claude(&serde_json::json!({"name":name}))),
                    None,
                    false,
                ),
                "task_notification" => w.status(match v["status"].as_str() {
                    Some("completed") => State::Done,
                    Some("failed") => State::Failed,
                    Some("stopped") => State::Stopped,
                    _ => State::Unknown,
                }),
                _ => {}
            }
            return true;
        }
        if let Some(parent) = id(&v["parent_tool_use_id"])
            .filter(|_| matches!(kind, "stream_event" | "assistant" | "user"))
        {
            // Parent tool calls can also be non-agent tools.
            if self.delegations.contains_key(parent) || self.worker_index(parent).is_some() {
                let w = if self.worker_index(parent).is_some() {
                    self.worker(parent, None)
                } else {
                    self.worker(parent, Some(parent))
                };
                w.status(State::Running);
                for item in items.into_iter().flatten() {
                    match item["type"].as_str() {
                        Some("tool_use" | "server_tool_use") => w.update(
                            State::Running,
                            Some(activity::claude(item)),
                            Some(format!(
                                "{}\n{}",
                                item["name"].as_str().unwrap_or("Ferramenta"),
                                pretty(&item["input"])
                            )),
                            false,
                        ),
                        Some("tool_result") => {
                            w.update(State::Running, None, Some(pretty(&item["content"])), false)
                        }
                        Some("text") if kind == "assistant" => w.update(
                            State::Running,
                            None,
                            item["text"].as_str().map(str::to_owned),
                            false,
                        ),
                        _ => {}
                    }
                }
                return true;
            }
        }
        for item in items.into_iter().flatten() {
            if item["type"] == "tool_use" && matches!(item["name"].as_str(), Some("Agent" | "Task"))
            {
                if let Some(call) = id(&item["id"]) {
                    self.delegations.insert(
                        call.into(),
                        Delegation {
                            title: short(&item["input"]["description"]),
                            background: item["input"]["run_in_background"] == true,
                        },
                    );
                }
            } else if item["type"] == "tool_result" {
                if let Some(call) =
                    id(&item["tool_use_id"]).filter(|c| self.worker_index(c).is_some())
                {
                    let w = self.worker(call, None);
                    if !w.background {
                        w.status(if item["is_error"] == true {
                            State::Failed
                        } else {
                            State::Done
                        })
                    }
                }
            }
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::{Agent, Block, Step};
    use serde_json::json;
    fn states(turn: &Turn) -> Vec<State> {
        turn.blocks
            .iter()
            .filter_map(|b| b.worker.as_ref())
            .map(|w| w.events.last().unwrap().state)
            .collect()
    }
    #[test]
    fn codex_workers_are_independent_from_tool_and_parent() {
        let mut t = Turn::new(
            Agent::Codex,
            Default::default(),
            "dois".into(),
            Some("main".into()),
        );
        let event = |tool: &str, status: &str, states: Value| json!({"method":"item/completed","params":{"threadId":"main","item":{"type":"collabAgentToolCall","tool":tool,"id":"call","status":status,"senderThreadId":"main","receiverThreadIds":["a"],"agentsStates":states}}});
        t.handle(event("spawnAgent", "failed", json!({}))).unwrap();
        assert!(states(&t).is_empty());
        t.handle(event("spawnAgent", "completed", json!({})))
            .unwrap();
        assert_eq!(states(&t), [State::Starting]);
        let both = event(
            "wait",
            "completed",
            json!({"a":{"status":"running"},"b":{"status":"running"},"main":{"status":"running"}}),
        );
        t.handle(both.clone()).unwrap();
        t.handle(both.clone()).unwrap();
        assert_eq!(states(&t), [State::Running, State::Running]);
        t.handle(
            json!({"method":"item/agentMessage/delta","params":{"threadId":"a","delta":"privado"}}),
        )
        .unwrap();
        assert!(matches!(t.handle(json!({"method":"turn/completed","params":{"threadId":"a","turn":{"status":"completed"}}})).unwrap(),Step::Continue));
        t.handle(both).unwrap();
        t.handle(event(
            "wait",
            "completed",
            json!({"b":{"status":"errored"}}),
        ))
        .unwrap();
        assert_eq!(states(&t), [State::Done, State::Failed]);
        assert!(!t.blocks.iter().any(|b| b.kind == "assistant"));
        let saved = serde_json::to_string(&t.blocks).unwrap();
        let copy: Vec<Block> = serde_json::from_str(&saved).unwrap();
        assert_eq!(copy.iter().filter(|b| b.worker.is_some()).count(), 2);
    }
    #[test]
    fn codex_only_counts_children_of_this_thread() {
        let mut t = Turn::new(
            Agent::Codex,
            Default::default(),
            "".into(),
            Some("main".into()),
        );
        for parent in ["other", "main"] {
            t.handle(json!({"method":"thread/started","params":{"thread":{"id":format!("child-{parent}"),"source":{"subAgent":{"thread_spawn":{"parent_thread_id":parent}}}}}})).unwrap();
        }
        t.handle(json!({"method":"item/completed","params":{"threadId":"main","item":{"type":"subAgentActivity","kind":"started","agentThreadId":"child-main","agentPath":"/root/inspect"}}})).unwrap();
        assert_eq!(states(&t), [State::Running]);
        t.handle(json!({"method":"item/commandExecution/requestApproval","id":8,"params":{"threadId":"child-main","itemId":"test"}})).unwrap();
        assert!(t.permission.is_some());
    }
    #[test]
    fn claude_progress_can_precede_start_without_doubling_the_count() {
        let mut t = Turn::new(Agent::Claude, Default::default(), "".into(), None);
        t.handle(json!({"type":"assistant","message":{"content":[{"type":"tool_use","id":"tool","name":"Task","input":{"description":"Testes"}}]}})).unwrap();
        for subtype in ["task_progress", "task_started", "task_notification"] {
            t.handle(json!({"type":"system","subtype":subtype,"task_id":"a","tool_use_id":"tool","last_tool_name":"Read","status":"completed"})).unwrap();
        }
        assert_eq!(states(&t), [State::Done]);
        let w = t.blocks.iter().find_map(|b| b.worker.as_ref()).unwrap();
        assert_eq!(w.events[0].action, Some(Action::Read));
        assert_eq!(w.title.as_deref(), Some("Testes"));
    }
    #[test]
    fn claude_background_launch_is_not_completion() {
        let mut t = Turn::new(Agent::Claude, Default::default(), "".into(), None);
        t.handle(json!({"type":"assistant","message":{"content":[{"type":"tool_use","id":"call","name":"Agent","input":{"description":"UI","run_in_background":true}}]}})).unwrap();
        t.handle(json!({"type":"system","subtype":"task_started","task_id":"sh","task_type":"local_bash"})).unwrap();
        t.handle(json!({"type":"system","subtype":"task_started","task_id":"internal","task_type":"local_agent","ambient":true})).unwrap();
        assert!(states(&t).is_empty());
        t.handle(json!({"type":"stream_event","parent_tool_use_id":"call","event":{"delta":{"type":"text_delta","text":"filho"}}})).unwrap();
        let started = json!({"type":"system","subtype":"task_started","task_id":"a","tool_use_id":"call","task_type":"local_agent","run_id":"1"});
        t.handle(started.clone()).unwrap();
        t.handle(json!({"type":"system","subtype":"task_started","task_id":"b","task_type":"local_agent"})).unwrap();
        t.handle(json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"call","content":"ok"}]}})).unwrap();
        assert_eq!(states(&t), [State::Running, State::Running]);
        assert!(!t.blocks.iter().any(|b| b.kind == "assistant"));
        let finished = json!({"type":"system","subtype":"task_notification","task_id":"a","run_id":"1","status":"completed"});
        t.handle(finished.clone()).unwrap();
        t.handle(started.clone()).unwrap();
        assert_eq!(states(&t), [State::Done, State::Running]);
        let mut resumed = started;
        resumed["run_id"] = json!("2");
        t.handle(resumed).unwrap();
        t.handle(finished).unwrap();
        t.handle(
            json!({"type":"system","subtype":"task_notification","task_id":"b","status":"failed"}),
        )
        .unwrap();
        assert_eq!(states(&t), [State::Running, State::Failed]);
    }
}
