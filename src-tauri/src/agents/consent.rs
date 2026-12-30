//! Fila de pedidos e permissões por conversa (ADR 117).
use super::{card::words, claude, codex, elicitation, Agent, Phase, Request, Step, Turn, Value};
use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
};

/// Pares conexão e ferramenta liberados em uma conversa. Só em memória.
pub type Grants = Arc<Mutex<HashSet<(String, String)>>>;
pub(super) const MAX_WAITING: usize = 32;

/// Rascunhos, marcadores e leitura. Qualquer palavra fora da lista, como
/// enviar ou apagar, mantém a confirmação a cada chamada.
pub(super) fn low_risk(tool: &str) -> bool {
    const ACTION: &[&str] = &[
        "draft", "drafts", "label", "labels", "read", "unread", "star", "unstar", "list", "search",
        "get", "view",
    ];
    const NEUTRAL: &[&str] = &[
        "gmail", "outlook", "mail", "mails", "email", "emails", "message", "messages", "thread",
        "threads", "inbox", "event", "events", "calendar", "issue", "issues", "create", "add",
        "apply", "mark", "as", "to", "a", "the",
    ];
    let words = words(tool);
    words.iter().any(|w| ACTION.contains(&w.as_str()))
        && words.iter().all(|w| {
            ACTION.contains(&w.as_str())
                || NEUTRAL.contains(&w.as_str())
                || w.trim_start_matches(|c: char| c.is_ascii_alphabetic())
                    .parse::<u64>()
                    .is_ok()
                    && w.chars().filter(|c| c.is_alphabetic()).count() <= 1
        })
}

impl Turn {
    /// Mostra um pedido por vez. Os demais esperam na ordem de chegada.
    pub(super) fn request(&mut self, mut req: Request) -> Result<Step, String> {
        let repeated = self
            .permission
            .iter()
            .chain(&self.waiting)
            .any(|r| r.id == req.id);
        if req.id.is_null() || repeated || self.waiting.len() >= MAX_WAITING {
            return Err("Pedido de autorização inválido. Operação interrompida.".into());
        }
        if self.granted(&req) {
            self.decided(&req, Phase::Approved, "Autorizado nesta conversa");
            return Ok(Step::Write(self.respond(req, true)));
        }
        self.request_no += 1;
        req.key = format!("{}-{}", self.request_no, req.id);
        self.waiting.push_back(req);
        self.next_request();
        Ok(Step::Continue)
    }
    pub(super) fn next_request(&mut self) {
        if self.permission.is_none() {
            self.permission = self.waiting.pop_front();
        }
        if let Some(req) = &mut self.permission {
            req.waiting = self.waiting.len();
        }
    }
    /// O CLI desistiu de um pedido, que pode estar na tela ou na fila.
    pub(super) fn withdraw(&mut self, id: &Value) {
        self.waiting.retain(|r| r.id != *id);
        if self.permission.as_ref().is_some_and(|r| r.id == *id) {
            self.permission = None;
        }
        self.next_request();
    }
    /// Muda quando a tela precisa ser atualizada.
    pub(super) fn request_state(&self) -> Option<(String, usize)> {
        self.permission.as_ref().map(|r| (r.key.clone(), r.waiting))
    }
    fn granted(&self, req: &Request) -> bool {
        self.mode != super::PermissionMode::Plan
            && !self.summary_only
            && req.card.as_ref().is_some_and(|c| c.remember)
            && req
                .tool
                .as_ref()
                .is_some_and(|tool| self.grants.lock().is_ok_and(|g| g.contains(tool)))
    }
    fn decided(&mut self, req: &Request, phase: Phase, text: &str) {
        self.activity(
            req.action_id.as_deref(),
            super::Action::Tool,
            phase,
            format!("{text}\n{}", req.detail),
        );
    }
    fn respond(&self, req: Request, allow: bool) -> Value {
        if req.elicitation {
            let content = if allow && req.card.as_ref().is_none_or(|c| c.link.is_none()) {
                serde_json::json!({})
            } else {
                Value::Null
            };
            return elicitation::respond(self.agent, req.id, allow, content);
        }
        match self.agent {
            Agent::Claude => claude::answer(req, allow),
            Agent::Codex => codex::answer(req, allow),
        }
    }
    pub(super) fn answer(&mut self, key: &str, allow: bool) -> Option<Value> {
        self.decide(key, allow, false)
    }
    /// `remember` só vale para ferramentas de baixo risco do cartão atual.
    pub(super) fn decide(&mut self, key: &str, allow: bool, remember: bool) -> Option<Value> {
        let current = self.permission.as_ref()?;
        if current.key != key || current.fields.is_some() {
            return None;
        }
        if remember {
            let tool = current.tool.clone()?;
            if !allow || !current.card.as_ref()?.remember {
                return None;
            }
            self.grants.lock().ok()?.insert(tool);
        }
        let req = self.permission.take()?;
        let (phase, text) = match (allow, remember) {
            (true, true) => (Phase::Approved, "Autorizado nesta conversa"),
            (true, false) => (Phase::Approved, "Autorizado uma vez"),
            _ => (Phase::Denied, "Recusado"),
        };
        self.decided(&req, phase, text);
        let reply = self.respond(req, allow);
        // Pedidos iguais que já esperavam continuam exigindo decisão própria.
        self.next_request();
        Some(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_low_risk_tools_can_be_remembered() {
        for tool in [
            "create_draft",
            "gmail_createDraft",
            "mark_as_read",
            "m12_add_label",
            "search_threads",
        ] {
            assert!(low_risk(tool), "{tool}");
        }
        for tool in [
            "send_email",
            "send_draft",
            "delete_draft",
            "read_and_forward",
            "get_or_execute",
            "create_event",
            "get_page",
            "",
        ] {
            assert!(!low_risk(tool), "{tool}");
        }
    }
}
