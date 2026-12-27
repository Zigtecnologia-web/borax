//! Mensagens do console e erros de rede da página, com limite de volume para
//! não afogar a interface.
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

/// Mensagens por segundo antes de resumir o excesso.
const RATE: u32 = 60;
const TEXT: usize = 2000;

pub struct Logs {
    window: Instant,
    count: u32,
    dropped: u32,
    /// URL de cada requisição, para nomear as falhas.
    urls: HashMap<String, String>,
}
impl Default for Logs {
    fn default() -> Self {
        Self {
            window: Instant::now(),
            count: 0,
            dropped: 0,
            urls: HashMap::new(),
        }
    }
}
fn clip(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_owned();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}
/// Nível normalizado: error, warning, info, log ou debug.
pub fn level(raw: &str) -> &'static str {
    match raw {
        "error" | "assert" => "error",
        "warning" | "warn" => "warning",
        "info" => "info",
        "debug" | "verbose" | "trace" => "debug",
        _ => "log",
    }
}
impl Logs {
    /// Envia uma mensagem. Devolve false quando a interface fechou.
    pub fn push(
        &mut self,
        emit: &impl Fn(Value) -> bool,
        level: &str,
        text: &str,
        source: &str,
    ) -> bool {
        let now = Instant::now();
        if now.duration_since(self.window) >= Duration::from_secs(1) {
            self.window = now;
            self.count = 0;
            if self.dropped > 0 {
                let dropped = std::mem::take(&mut self.dropped);
                if !emit(
                    json!({"kind":"log","level":"warning","text":format!("{dropped} mensagens omitidas por excesso de volume."),"source":""}),
                ) {
                    return false;
                }
            }
        }
        if self.count >= RATE {
            self.dropped += 1;
            return true;
        }
        self.count += 1;
        emit(json!({"kind":"log","level":level,"text":clip(text, TEXT),"source":clip(source, 300)}))
    }
    pub fn request(&mut self, id: &str, url: &str) {
        if self.urls.len() > 5000 {
            self.urls.clear();
        }
        self.urls.insert(id.to_owned(), clip(url, 500));
    }
    pub fn url(&mut self, id: &str) -> String {
        self.urls.remove(id).unwrap_or_default()
    }
}

/// Texto de uma chamada de console do Chromium: valores simples e descrições.
pub fn arguments(args: &Value) -> String {
    args.as_array()
        .map(|list| {
            list.iter()
                .map(|a| match &a["value"] {
                    Value::String(s) => s.clone(),
                    Value::Null => a["description"]
                        .as_str()
                        .or(a["unserializableValue"].as_str())
                        .or(a["type"].as_str())
                        .unwrap_or_default()
                        .to_owned(),
                    other => other.to_string(),
                })
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default()
}

/// Evento do agente instalado na página: foco em campo ou fração rolada.
pub fn agent(payload: &str) -> Option<Value> {
    match payload.split_at_checked(1)? {
        ("f", v @ ("0" | "1")) => Some(json!({"kind":"focus","value":v == "1"})),
        ("s", v) => v
            .parse::<f64>()
            .ok()
            .filter(|f| (0.0..=1.0).contains(f))
            .map(|f| json!({"kind":"scroll","value":f})),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn limits_volume_and_reports_the_excess() {
        let sent = RefCell::new(Vec::new());
        let emit = |v: Value| {
            sent.borrow_mut().push(v);
            true
        };
        let mut logs = Logs::default();
        for i in 0..100 {
            logs.push(&emit, "log", &format!("m{i}"), "");
        }
        assert_eq!(sent.borrow().len(), RATE as usize);
        logs.window -= Duration::from_secs(2);
        logs.push(&emit, "error", &"x".repeat(5000), "a.js:1");
        let sent = sent.borrow();
        assert_eq!(
            sent[RATE as usize]["text"],
            "40 mensagens omitidas por excesso de volume."
        );
        let last = &sent[RATE as usize + 1];
        assert_eq!(last["level"], "error");
        assert!(last["text"].as_str().unwrap().len() <= TEXT + 3);
    }

    #[test]
    fn reads_agent_messages_and_console_arguments() {
        assert_eq!(agent("f1"), Some(json!({"kind":"focus","value":true})));
        assert_eq!(agent("s0.25"), Some(json!({"kind":"scroll","value":0.25})));
        assert_eq!(agent("s7"), None);
        assert_eq!(agent("f2"), None);
        assert_eq!(agent("é"), None);
        assert_eq!(agent(""), None);
        let args = json!([{"type":"string","value":"oi"},{"type":"number","value":2},{"type":"object","description":"Object"}]);
        assert_eq!(arguments(&args), "oi 2 Object");
        assert_eq!(level("warn"), "warning");
        assert_eq!(level("assert"), "error");
    }
}
