//! Notificações nativas do sistema para eventos das conversas (ADR 107).
//!
//! A decisão (avisar ou não, contagem do selo, conversa a abrir no retorno)
//! fica em `Inner`, sem acesso ao sistema, para ser testada com fixtures.
//! O envio usa o plugin oficial e roda só no Rust: o frontend não recebe
//! permissão de notificação.

use crate::storage::{Notifications, Store};
use serde::Serialize;
use std::collections::HashSet;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    Approval,
    Question,
    Done,
    Failed,
}

/// Conversa que a notificação aponta; o frontend a abre no retorno.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Target {
    pub project: i64,
    pub session: i64,
    pub agent: &'static str,
}

/// Título curto, sem quebras nem controles, para caber no banner.
const TITLE_CHARS: usize = 60;

fn clean(title: &str) -> String {
    let plain: String = title
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let plain = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    if plain.chars().count() <= TITLE_CHARS {
        return plain;
    }
    let cut: String = plain.chars().take(TITLE_CHARS - 1).collect();
    format!("{}…", cut.trim_end())
}

/// Texto da notificação. Só o nome da conversa e o tipo do evento: nunca
/// comandos, respostas ou caminhos, porque o banner aparece na tela bloqueada.
pub fn message(kind: Kind, agent: &str, session: &str) -> (String, String) {
    use crate::i18n::say;
    let session = clean(session);
    let place = if session.is_empty() {
        crate::i18n::pick("na conversa", "in the conversation").to_string()
    } else {
        say!("em “{session}”", "in “{session}”")
    };
    match kind {
        Kind::Approval => (
            crate::i18n::pick("Aprovação pendente", "Approval pending").into(),
            say!(
                "{agent} aguarda sua decisão {place}.",
                "{agent} is waiting for your decision {place}."
            ),
        ),
        Kind::Question => (
            say!("Pergunta do {agent}", "Question from {agent}"),
            say!("Responda {place}.", "Answer {place}."),
        ),
        Kind::Done => (
            crate::i18n::pick("Resposta concluída", "Response finished").into(),
            say!("{agent} terminou {place}.", "{agent} finished {place}."),
        ),
        Kind::Failed => (
            crate::i18n::pick("Execução falhou", "Run failed").into(),
            say!(
                "{agent} parou com erro {place}.",
                "{agent} stopped with an error {place}."
            ),
        ),
    }
}

fn allowed(kind: Kind, prefs: Notifications) -> bool {
    match kind {
        Kind::Approval | Kind::Question => prefs.approvals,
        Kind::Done => prefs.done,
        Kind::Failed => prefs.failed,
    }
}

/// O que fazer depois de um evento.
#[derive(Debug, PartialEq)]
pub struct Decision {
    /// Mostrar a notificação deste tipo.
    pub notify: Option<Kind>,
    /// Novo valor do selo, quando mudou.
    pub badge: Option<usize>,
}

#[derive(Default)]
struct Inner {
    /// Turnos aguardando aprovação ou resposta: viram o número do selo.
    waiting: HashSet<i64>,
    /// Última conversa avisada com a janela fora de foco, e o turno dela.
    target: Option<(i64, Target)>,
}

impl Inner {
    fn badge_after(&mut self, before: usize) -> Option<usize> {
        (self.waiting.len() != before).then_some(self.waiting.len())
    }

    /// Atualização de um turno em andamento. `fresh` marca um pedido novo,
    /// para não repetir o aviso a cada progresso do mesmo pedido.
    fn progress(
        &mut self,
        turn: i64,
        target: Target,
        pending: Option<Kind>,
        fresh: bool,
        focused: bool,
        prefs: Notifications,
    ) -> Decision {
        let before = self.waiting.len();
        let Some(kind) = pending else {
            self.waiting.remove(&turn);
            self.forget(turn);
            return Decision {
                notify: None,
                badge: self.badge_after(before),
            };
        };
        self.waiting.insert(turn);
        let notify = (fresh && !focused && allowed(kind, prefs)).then_some(kind);
        if notify.is_some() {
            self.target = Some((turn, target));
        }
        Decision {
            notify,
            badge: self.badge_after(before),
        }
    }

    /// Fim do turno. Interrupções pela pessoa não avisam.
    fn finish(
        &mut self,
        turn: i64,
        target: Target,
        status: &str,
        focused: bool,
        prefs: Notifications,
    ) -> Decision {
        let before = self.waiting.len();
        self.waiting.remove(&turn);
        self.forget(turn);
        let kind = match status {
            "done" => Some(Kind::Done),
            "failed" => Some(Kind::Failed),
            _ => None,
        };
        let notify = kind.filter(|k| !focused && allowed(*k, prefs));
        if notify.is_some() {
            self.target = Some((turn, target));
        }
        Decision {
            notify,
            badge: self.badge_after(before),
        }
    }

    /// Um pedido já respondido não deve abrir a conversa no retorno.
    fn forget(&mut self, turn: i64) {
        if matches!(&self.target, Some((t, _)) if *t == turn) {
            self.target = None;
        }
    }

    fn focused(&mut self) -> Option<Target> {
        self.target.take().map(|(_, target)| target)
    }
}

#[derive(Default)]
pub struct Alerts(Mutex<Inner>);

fn main_focused(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_focused().ok())
        .unwrap_or(true)
}

fn prefs(app: &AppHandle) -> Notifications {
    app.state::<Store>()
        .load()
        .map(|p| p.notifications)
        .unwrap_or_default()
}

fn session_title(app: &AppHandle, session: i64) -> String {
    app.state::<Store>()
        .db()
        .ok()
        .and_then(|db| {
            db.query_row("SELECT title FROM sessions WHERE id=?", [session], |r| {
                r.get::<_, String>(0)
            })
            .ok()
        })
        .unwrap_or_default()
}

impl Alerts {
    pub fn progress(
        &self,
        app: &AppHandle,
        turn: i64,
        target: Target,
        pending: Option<Kind>,
        fresh: bool,
    ) {
        // Só consulta janela e preferências quando há algo a decidir.
        let decision = {
            let Ok(mut inner) = self.0.lock() else {
                return;
            };
            if pending.is_none() && !inner.waiting.contains(&turn) {
                return;
            }
            let (focused, prefs) = if fresh {
                (main_focused(app), prefs(app))
            } else {
                (true, Notifications::default())
            };
            inner.progress(turn, target.clone(), pending, fresh, focused, prefs)
        };
        apply(app, &target, decision);
    }

    pub fn finish(&self, app: &AppHandle, turn: i64, target: Target, status: &str) {
        let (focused, prefs) = (main_focused(app), prefs(app));
        let decision = {
            let Ok(mut inner) = self.0.lock() else {
                return;
            };
            inner.finish(turn, target.clone(), status, focused, prefs)
        };
        apply(app, &target, decision);
    }

    /// A janela voltou ao foco, em geral pelo clique na notificação: o
    /// frontend abre a conversa avisada.
    pub fn focused(&self, app: &AppHandle) {
        let target = self.0.lock().ok().and_then(|mut inner| inner.focused());
        if let Some(target) = target {
            let _ = app.emit_to("main", "notification-open", target);
        }
    }
}

fn apply(app: &AppHandle, target: &Target, decision: Decision) {
    let window = app.get_webview_window("main");
    if let (Some(count), Some(window)) = (decision.badge, &window) {
        // macOS mostra no Dock e Linux em alguns ambientes; o Windows não tem
        // selo e devolve erro, que é ignorado.
        let _ = window.set_badge_count((count > 0).then_some(count as i64));
    }
    let Some(kind) = decision.notify else {
        return;
    };
    let label = match target.agent {
        "codex" => "Codex",
        _ => "Claude",
    };
    let (title, body) = message(kind, label, &session_title(app, target.session));
    use tauri_plugin_notification::NotificationExt;
    let shown = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .is_ok();
    // Sem servidor de notificação ou com o envio negado, o ícone ainda chama
    // atenção: o Dock pula uma vez e a barra de tarefas pisca.
    if matches!(kind, Kind::Approval | Kind::Question) || !shown {
        if let Some(window) = window {
            let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(session: i64) -> Target {
        Target {
            project: 1,
            session,
            agent: "claude",
        }
    }
    const ALL: Notifications = Notifications {
        approvals: true,
        done: true,
        failed: true,
    };

    #[test]
    fn messages_name_only_the_session_and_never_exceed_the_banner() {
        let (title, body) = message(Kind::Approval, "Claude", "API pagamentos");
        assert_eq!(title, "Aprovação pendente");
        assert_eq!(body, "Claude aguarda sua decisão em “API pagamentos”.");
        let (_, body) = message(Kind::Done, "Codex", "");
        assert_eq!(body, "Codex terminou na conversa.");
        let long = format!("linha\n{}\u{7}", "a".repeat(200));
        let (_, body) = message(Kind::Failed, "Claude", &long);
        assert!(!body.contains('\n') && !body.contains('\u{7}'));
        assert!(body.contains('…'));
        assert!(clean(&long).chars().count() <= TITLE_CHARS);
        assert_eq!(message(Kind::Question, "Codex", "x").0, "Pergunta do Codex");
    }

    #[test]
    fn notifies_a_new_request_only_once_and_only_out_of_focus() {
        let mut inner = Inner::default();
        let first = inner.progress(7, target(3), Some(Kind::Approval), true, false, ALL);
        assert_eq!(first.notify, Some(Kind::Approval));
        assert_eq!(first.badge, Some(1));
        // Progresso do mesmo pedido: sem novo aviso nem mudança no selo.
        let again = inner.progress(7, target(3), Some(Kind::Approval), false, false, ALL);
        assert_eq!(
            again,
            Decision {
                notify: None,
                badge: None
            }
        );
        // Com a janela em foco, só o selo muda.
        let seen = inner.progress(8, target(4), Some(Kind::Question), true, true, ALL);
        assert_eq!(
            seen,
            Decision {
                notify: None,
                badge: Some(2)
            }
        );
    }

    #[test]
    fn answering_clears_the_badge_and_the_return_target() {
        let mut inner = Inner::default();
        inner.progress(7, target(3), Some(Kind::Approval), true, false, ALL);
        let answered = inner.progress(7, target(3), None, false, true, ALL);
        assert_eq!(answered.badge, Some(0));
        assert_eq!(inner.focused(), None);
    }

    #[test]
    fn the_return_opens_the_last_notified_conversation_once() {
        let mut inner = Inner::default();
        inner.progress(7, target(3), Some(Kind::Approval), true, false, ALL);
        let end = inner.finish(9, target(5), "done", false, ALL);
        assert_eq!(end.notify, Some(Kind::Done));
        assert_eq!(inner.focused(), Some(target(5)));
        assert_eq!(inner.focused(), None);
        assert_eq!(inner.waiting.len(), 1);
    }

    #[test]
    fn preferences_and_stops_silence_the_end_of_a_turn() {
        let mut inner = Inner::default();
        let quiet = Notifications { done: false, ..ALL };
        assert_eq!(
            inner.finish(1, target(1), "done", false, quiet).notify,
            None
        );
        assert_eq!(
            inner.finish(2, target(1), "stopped", false, ALL).notify,
            None
        );
        assert_eq!(inner.finish(3, target(1), "failed", true, ALL).notify, None);
        assert_eq!(
            inner.finish(4, target(1), "failed", false, quiet).notify,
            Some(Kind::Failed)
        );
        let muted = Notifications {
            approvals: false,
            ..ALL
        };
        let request = inner.progress(5, target(1), Some(Kind::Approval), true, false, muted);
        assert_eq!(
            request,
            Decision {
                notify: None,
                badge: Some(1)
            }
        );
    }
}
