mod activity;
mod outputs;
mod workers;
use activity::{Action, Phase};
mod claude;
mod codex;
pub mod commands;
pub mod diagnosis;
pub mod models;
pub mod process;
pub mod questions;
pub mod setup;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::mpsc::{Receiver, RecvTimeoutError, TryRecvError},
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Claude,
    Codex,
}
impl Agent {
    pub fn name(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }
}
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Block {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worker: Option<workers::Worker>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub activity: Option<activity::Activity>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub streaming: bool,
    pub kind: String,
    pub text: String,
}
#[derive(Debug, Serialize, Clone)]
pub struct Request {
    #[serde(skip)]
    action_id: Option<String>,
    pub key: String,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fields: Option<Vec<questions::Field>>,
    #[serde(skip)]
    id: Value,
    #[serde(skip)]
    input: Value,
}
pub enum Control {
    Mode(PermissionMode, tokio::sync::oneshot::Sender<bool>),
    Cancel,
    Answer(String, bool),
    Reply(String, Option<questions::Answers>),
}
#[derive(Debug, Default, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PermissionMode {
    #[default]
    Manual,
    AcceptEdits,
    Auto,
    WorkspaceWrite,
    /// Read-only planning turn (ADR 050). Never a saved preference nor a live change.
    Plan,
}
impl PermissionMode {
    /// Modes valid as a preference or as a change during a turn.
    pub fn validate(self, agent: Agent) -> Result<Self, String> {
        match (agent, self) {
            (_, Self::Manual)
            | (Agent::Claude, Self::AcceptEdits | Self::Auto)
            | (Agent::Codex, Self::WorkspaceWrite) => Ok(self),
            _ => Err("Modo de permissão incompatível com este agente.".into()),
        }
    }
    /// Modes valid for one message, which may also ask for a plan first.
    pub fn validate_message(self, agent: Agent) -> Result<Self, String> {
        if self == Self::Plan {
            Ok(self)
        } else {
            self.validate(agent)
        }
    }
}

/// What the agent receives in a planning turn. Commands keep their syntax,
/// since a prefix would stop the CLI from recognising them.
pub fn planning_prompt(prompt: &str) -> String {
    if prompt.starts_with(['/', '$']) {
        return prompt.to_owned();
    }
    format!(
        "[Planejamento do BÓRAX] Não altere arquivos nem execute comandos que modifiquem o sistema. \
Investigue o necessário e responda só com um plano: etapas numeradas, arquivos que pretende \
alterar e critérios de aceite. A execução só começa depois que a pessoa aprovar, em outra mensagem.\n\n\
Pedido:\n{prompt}"
    )
}
pub struct Turn {
    pub summary_only: bool,
    pub origins: crate::mcp::origins::Plan,
    pub bridge: Option<crate::mcp::runtime::Bridge>,
    pub mode: PermissionMode,
    pub selected_model: Option<String>,
    /// Texto adicional de sistema, como o pedido de AUDIO_BRIEF da voz.
    pub instructions: Option<String>,
    pub agent: Agent,
    pub cwd: PathBuf,
    pub prompt: String,
    pub(crate) outputs: outputs::Outputs,
    pub images: Vec<crate::attachments::Image>,
    pub external: Option<String>,
    pub blocks: Vec<Block>,
    delegations: std::collections::HashMap<String, workers::Delegation>,
    pub permission: Option<Request>,
    pub model: Option<String>,
    pub context: Option<(u64, u64)>,
    claude_usage: Option<(String, u64)>,
    pub prior: Option<(u64, u64, String)>,
    pending_bytes: u64,
    compacted: bool,
    live: Option<usize>,
    request_no: usize,
    turn_id: Option<String>,
}
pub enum Step {
    Continue,
    Write(Value),
    WritePair(Value, Value),
    Done,
}

pub fn pretty(v: &Value) -> String {
    v.as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| serde_json::to_string_pretty(v).unwrap_or_default())
}
impl Turn {
    pub fn new(agent: Agent, cwd: PathBuf, prompt: String, external: Option<String>) -> Self {
        Self {
            agent,
            origins: Default::default(),
            bridge: None,
            summary_only: false,
            mode: PermissionMode::Manual,
            selected_model: None,
            instructions: None,
            cwd,
            prior: None,
            pending_bytes: prompt.len() as u64,
            prompt,
            outputs: Default::default(),
            images: Vec::new(),
            external,
            blocks: vec![],
            delegations: Default::default(),
            permission: None,
            model: None,
            context: None,
            claude_usage: None,
            compacted: false,
            live: None,
            request_no: 0,
            turn_id: None,
        }
    }
    // The latest agent sample replaces all earlier estimates, including tool calls.
    pub fn live_usage(&self) -> Option<(u64, Option<u64>)> {
        if self.prompt == "/compact" {
            return None;
        }
        let prior = self
            .prior
            .as_ref()
            .filter(|(_, _, model)| !self.compacted && self.model.as_ref() == Some(model));
        let base = self
            .context
            .map(|v| v.0)
            .or_else(|| self.claude_usage.as_ref().map(|v| v.1))
            .or_else(|| prior.map(|v| v.0))
            .unwrap_or(0);
        let limit = self.context.map(|v| v.1).or_else(|| prior.map(|v| v.1));
        let used = base.saturating_add(self.pending_bytes.div_ceil(4));
        (used > 0).then_some((used, limit))
    }
    fn finish_compaction(&mut self) -> Result<(), String> {
        if self.prompt == "/compact" {
            if !self.compacted {
                return Err("O agente não confirmou a compactação.".into());
            }
            self.complete("Contexto compactado. O histórico local foi preservado.");
        }
        Ok(())
    }
    fn add(&mut self, kind: &str, text: String) {
        self.blocks.push(Block {
            worker: None,
            activity: None,
            streaming: false,
            kind: kind.into(),
            text,
        })
    }
    fn delta(&mut self, part: &str) {
        if part.is_empty() {
            return;
        }
        self.pending_bytes += part.len() as u64;
        if let Some(i) = self.live {
            self.blocks[i].text.push_str(part)
        } else {
            self.live = Some(self.blocks.len());
            self.add("assistant", part.to_owned());
            self.blocks.last_mut().unwrap().streaming = true;
        }
    }
    fn complete(&mut self, text: &str) {
        if let Some(i) = self.live.take() {
            self.blocks[i].streaming = false;
            if !text.is_empty() {
                self.blocks[i].text = text.to_owned()
            }
        } else if !text.is_empty() {
            self.add("assistant", text.to_owned())
        }
    }
    fn request(&mut self, id: Value, detail: String, input: Value) -> Result<Step, String> {
        if id.is_null() || self.permission.is_some() {
            return Err(
                "Pedido de autorização simultâneo ou inválido. Operação interrompida.".into(),
            );
        }
        self.request_no += 1;
        self.permission = Some(Request {
            action_id: None,
            key: format!("{}-{}", self.request_no, id),
            detail,
            fields: None,
            id,
            input,
        });
        Ok(Step::Continue)
    }
    fn answer(&mut self, key: &str, allow: bool) -> Option<Value> {
        if self.permission.as_ref()?.key != key || self.permission.as_ref()?.fields.is_some() {
            return None;
        }
        let req = self.permission.take()?;
        self.activity(
            req.action_id.as_deref(),
            Action::Tool,
            if allow {
                Phase::Approved
            } else {
                Phase::Denied
            },
            format!(
                "{}\n{}",
                if allow {
                    "Autorizado uma vez"
                } else {
                    "Recusado"
                },
                req.detail
            ),
        );
        Some(match self.agent {
            Agent::Claude => claude::answer(req, allow),
            Agent::Codex => codex::answer(req, allow),
        })
    }
    fn handle(&mut self, event: Value) -> Result<Step, String> {
        match self.agent {
            Agent::Claude => self.claude(event),
            Agent::Codex => self.codex(event),
        }
    }
    pub fn run(
        &mut self,
        rx: &Receiver<Control>,
        publish: impl FnMut(&Self) -> Result<(), String>,
    ) -> Result<(), String> {
        self.run_command(process::command(self.agent)?, rx, publish)
    }
    fn run_command(
        &mut self,
        mut cmd: std::process::Command,
        rx: &Receiver<Control>,
        mut publish: impl FnMut(&Self) -> Result<(), String>,
    ) -> Result<(), String> {
        cmd.current_dir(&self.cwd);
        let first = match self.agent {
            Agent::Claude => self.start_claude(&mut cmd),
            Agent::Codex => self.start_codex(&mut cmd),
        };
        self.origins.apply(&mut cmd, self.agent.name());
        if let Some(bridge) = &self.bridge {
            bridge.apply(&mut cmd, self.agent.name())
        }
        let mut initial = match rx.try_recv() {
            Ok(Control::Cancel) | Err(TryRecvError::Disconnected) => {
                return Err("Interrompida".into())
            }
            other => other.ok(),
        };
        let mut sequence = 0u64;
        let mut pending = std::collections::HashMap::new();
        let mut confirmed = 0;
        let mut child = process::Process::spawn(cmd)?;
        let mut last = Instant::now();
        let mut dirty = false;
        let agent = self.agent;
        let result = (|| -> Result<(), String> {
            child.send(first)?;
            loop {
                match initial.take().map(Ok).unwrap_or_else(|| rx.try_recv()) {
                    Ok(Control::Mode(mode, ack)) => {
                        // A planning turn stays read-only until it ends.
                        if self.agent != Agent::Claude
                            || self.mode == PermissionMode::Plan
                            || mode.validate(self.agent).is_err()
                            || pending.len() >= 8
                            || ack.is_closed()
                        {
                            let _ = ack.send(false);
                            continue;
                        }
                        sequence += 1;
                        let id = format!("mode-{sequence}");
                        if child.send(claude::change_mode(&id, mode)).is_ok() {
                            pending.insert(id, (sequence, mode, ack));
                        } else {
                            let _ = ack.send(false);
                        }
                    }
                    Ok(Control::Cancel) | Err(TryRecvError::Disconnected) => {
                        let interrupt = match self.agent {
                        Agent::Claude => Some(json!({
                            "type":"control_request","request_id":"stop","request":{"subtype":"interrupt"}
                        })),
                        Agent::Codex => self.turn_id.as_ref().map(|id| json!({
                            "id":9,"method":"turn/interrupt","params":{"threadId":self.external,"turnId":id}
                        })),
                    };
                        if let Some(msg) = interrupt {
                            let _ = child.send(msg);
                        }
                        return Err("Interrompida".into());
                    }
                    Ok(Control::Reply(key, answers)) => {
                        if let Some(msg) = self.reply(&key, answers) {
                            child.send(msg)?;
                            publish(self)?;
                        }
                    }
                    Ok(Control::Answer(key, allow)) => {
                        if let Some(msg) = self.answer(&key, allow) {
                            child.send(msg)?;
                            publish(self)?;
                        }
                    }
                    Err(TryRecvError::Empty) => {}
                }
                if dirty && last.elapsed() >= Duration::from_millis(100) {
                    publish(self)?;
                    dirty = false;
                    last = Instant::now()
                }
                let line = match child.lines.recv_timeout(Duration::from_millis(50)) {
                Ok(line) => line?,
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => {
                    return Err("O CLI encerrou antes da conclusão. Confira a autenticação e a versão em Agentes.".into())
                }
            };
                if line.trim().is_empty() {
                    continue;
                }
                let value: Value = serde_json::from_str(&line)
                    .map_err(|_| "O agente retornou um evento incompatível.")?;
                if value["type"] == "control_response" {
                    let reply = &value["response"];
                    if let Some((number, mode, ack)) = reply["request_id"]
                        .as_str()
                        .and_then(|key| pending.remove(key))
                    {
                        let accepted = reply["subtype"] == "success" && number > confirmed;
                        if accepted {
                            confirmed = number;
                            self.mode = mode;
                            publish(self)?;
                        }
                        let _ = ack.send(accepted);
                        continue;
                    }
                }
                let before = self.context;
                let had_usage = self.claude_usage.is_some();
                let streaming = self.live.is_some();
                let had_request = self.permission.is_some();
                let had_id = self.external.is_some();
                match self.handle(value)? {
                    Step::WritePair(first, second) => {
                        child.send(first)?;
                        child.send(second)?;
                    }
                    Step::Write(message) => child.send(message)?,
                    Step::Continue => {}
                    Step::Done => {
                        // Deliver short replies before waiting for the CLI to exit.
                        if dirty || !self.blocks.is_empty() {
                            publish(self)?;
                        }
                        return Ok(());
                    }
                }
                dirty = true;
                if before != self.context
                    || had_usage != self.claude_usage.is_some()
                    || (!streaming && self.live.is_some())
                    || had_request != self.permission.is_some()
                    || had_id != self.external.is_some()
                {
                    publish(self)?;
                    dirty = false;
                    last = Instant::now()
                }
            }
        })();
        match result {
            Err(e) if e != "Interrompida" => {
                Err(diagnosis::explain(agent, &e, &child.stderr_tail()))
            }
            other => other,
        }
    }
}

#[tauri::command]
pub async fn agent_status(refresh: Option<bool>) -> Result<Vec<process::Availability>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if refresh.unwrap_or(false) {
            process::refresh();
        }
        let claude = std::thread::spawn(|| process::check(Agent::Claude));
        let codex = process::check(Agent::Codex);
        Ok(vec![
            claude
                .join()
                .map_err(|_| "Falha na detecção do Claude Code.")?,
            codex,
        ])
    })
    .await
    .map_err(|_| "Não foi possível verificar os agentes.")?
}

#[cfg(test)]
mod tests;
