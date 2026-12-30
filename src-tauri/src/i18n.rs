//! Idioma do que sai do Rust sem passar pela tela: diálogos nativos,
//! notificações, voz, páginas de erro da rede local e prompts dos agentes (ADR 118).
//!
//! Mensagens devolvidas à interface continuam em português. A tela as traduz na
//! exibição, pelo catálogo de src/i18n.
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    Pt,
    En,
}

static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn english() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}
pub fn pick<'a>(pt: &'a str, en: &'a str) -> &'a str {
    if english() {
        en
    } else {
        pt
    }
}
/// `format!` nos dois idiomas, com os mesmos argumentos.
macro_rules! say {
    ($pt:literal, $en:literal $(, $($args:tt)*)?) => {
        if $crate::i18n::english() {
            format!($en $(, $($args)*)?)
        } else {
            format!($pt $(, $($args)*)?)
        }
    };
}
pub(crate) use say;

/// A interface resolve "seguir o sistema" e informa o idioma em uso.
#[tauri::command]
pub fn set_language(language: Language) {
    ENGLISH.store(language == Language::En, Ordering::Relaxed);
}

#[test]
fn accepts_only_the_supported_languages() {
    assert_eq!(
        serde_json::from_str::<Language>("\"en\"").unwrap(),
        Language::En
    );
    assert!(serde_json::from_str::<Language>("\"fr\"").is_err());
    let port = 3;
    assert_eq!(say!("porta {port} {}", "port {port} {}", 1), "porta 3 1");
}
