//! Fila de reprodução: prioridade, deduplicação e descarte. Não toca o sistema.

use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Priority {
    Normal,
    Medium,
    High,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Utterance {
    pub text: String,
    pub priority: Priority,
    /// Identifica o evento de origem para evitar repetição.
    pub key: String,
    pub at: Instant,
}

pub const CAPACITY: usize = 6;
/// Resumos e status perdem relevância depois deste intervalo.
pub const STALE: Duration = Duration::from_secs(120);
const REMEMBERED: usize = 64;

#[derive(Debug, PartialEq)]
pub enum Pushed {
    Queued,
    /// A mensagem nova tem prioridade alta e deve interromper a atual.
    Preempt,
    Dropped,
}

#[derive(Default)]
pub struct Queue {
    items: Vec<Utterance>,
    seen: VecDeque<String>,
}

impl Queue {
    pub fn len(&self) -> usize {
        self.items.len()
    }
    pub fn clear(&mut self) {
        self.items.clear();
    }
    /// Registra a chave mesmo quando a mensagem não for reproduzida.
    pub fn seen(&mut self, key: &str) -> bool {
        if self.seen.iter().any(|k| k == key) {
            return true;
        }
        if self.seen.len() == REMEMBERED {
            self.seen.pop_front();
        }
        self.seen.push_back(key.to_owned());
        false
    }
    pub fn push(&mut self, item: Utterance, speaking: Option<Priority>) -> Pushed {
        self.prune(item.at);
        if self.items.len() == CAPACITY {
            let lowest = self
                .items
                .iter()
                .enumerate()
                .min_by_key(|(_, u)| (u.priority, u.at))
                .map(|(i, u)| (i, u.priority));
            match lowest {
                Some((i, p)) if p < item.priority => {
                    self.items.remove(i);
                }
                _ => return Pushed::Dropped,
            }
        }
        let preempt = item.priority == Priority::High
            && speaking.is_some_and(|current| current < Priority::High);
        self.items.push(item);
        if preempt {
            Pushed::Preempt
        } else {
            Pushed::Queued
        }
    }
    /// Próxima fala: maior prioridade e, no empate, a mais antiga.
    pub fn next(&mut self, now: Instant) -> Option<Utterance> {
        self.prune(now);
        let i = self
            .items
            .iter()
            .enumerate()
            .max_by_key(|(i, u)| (u.priority, std::cmp::Reverse(*i)))
            .map(|(i, _)| i)?;
        Some(self.items.remove(i))
    }
    fn prune(&mut self, now: Instant) {
        self.items.retain(|u| {
            u.priority >= Priority::Medium || now.saturating_duration_since(u.at) < STALE
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(text: &str, priority: Priority, at: Instant) -> Utterance {
        Utterance {
            text: text.into(),
            priority,
            key: text.into(),
            at,
        }
    }

    #[test]
    fn orders_by_priority_then_arrival() {
        let now = Instant::now();
        let mut q = Queue::default();
        q.push(item("resumo", Priority::Normal, now), None);
        q.push(item("pergunta", Priority::Medium, now), None);
        q.push(item("aprovação", Priority::High, now), None);
        q.push(item("erro", Priority::High, now), None);
        let order: Vec<_> = std::iter::from_fn(|| q.next(now)).map(|u| u.text).collect();
        assert_eq!(order, ["aprovação", "erro", "pergunta", "resumo"]);
    }

    #[test]
    fn high_priority_preempts_only_lower_speech() {
        let now = Instant::now();
        let mut q = Queue::default();
        assert_eq!(
            q.push(item("a", Priority::High, now), Some(Priority::Normal)),
            Pushed::Preempt
        );
        assert_eq!(
            q.push(item("b", Priority::High, now), Some(Priority::High)),
            Pushed::Queued
        );
        assert_eq!(
            q.push(item("c", Priority::Medium, now), Some(Priority::Normal)),
            Pushed::Queued
        );
    }

    #[test]
    fn bounded_and_discards_stale_summaries() {
        let start = Instant::now();
        let mut q = Queue::default();
        for i in 0..CAPACITY {
            q.push(item(&format!("r{i}"), Priority::Normal, start), None);
        }
        assert_eq!(
            q.push(item("outro", Priority::Normal, start), None),
            Pushed::Dropped
        );
        assert_eq!(
            q.push(item("alta", Priority::High, start), None),
            Pushed::Queued
        );
        assert_eq!(q.len(), CAPACITY);
        let later = start + STALE;
        assert_eq!(q.next(later).unwrap().text, "alta");
        assert_eq!(q.next(later), None);
    }

    #[test]
    fn remembers_keys_to_avoid_duplicates() {
        let mut q = Queue::default();
        assert!(!q.seen("turn-1-approval"));
        assert!(q.seen("turn-1-approval"));
        for i in 0..REMEMBERED {
            q.seen(&i.to_string());
        }
        assert!(!q.seen("turn-1-approval"));
    }
}
