//! Traduz falhas dos CLIs em mensagens com a próxima ação. O stderr só é
//! usado para classificar e nunca entra na mensagem gravada.
use super::{process::agent_label, Agent};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Category {
    Node,
    Incompatible,
    Auth,
    Revoked,
    Restricted,
    Limit,
    Plan,
    Network,
}

const NODE: &[&str] = &["env: node", "node: command not found", "node: no such file"];
const INCOMPATIBLE: &[&str] = &[
    "unknown option",
    "unexpected argument",
    "unrecognized option",
    "method not found",
    "unknown variant",
    "-32601",
];
const AUTH: &[&str] = &[
    "not logged in",
    "expirou ou não foi iniciada",
    "please log in again",
    "please run /login",
    "/login",
    "invalid api key",
    "authentication_error",
    "unauthorized",
    "oauth token has expired",
    "token has expired",
    "login required",
    "run codex login",
    "refresh token",
    "invalid x-api-key",
];
const LIMIT: &[&str] = &[
    "atingiu o limite de uso",
    "usage limit",
    "rate limit",
    "rate_limit",
    "limit reached",
    "too many requests",
    "quota",
];
const PLAN: &[&str] = &[
    "subscription",
    "not available on your plan",
    "upgrade your plan",
    "does not have access",
    "not included in your plan",
];
const NETWORK: &[&str] = &[
    "não foi possível falar com o serviço",
    "enotfound",
    "econnrefused",
    "econnreset",
    "etimedout",
    "getaddrinfo",
    "network error",
    "unable to connect",
    "connection refused",
    "error sending request",
    "dns error",
    "certificate",
    "self signed",
    "self-signed",
    "unable_to_get_issuer",
];

fn has_code(text: &str, code: &str) -> bool {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .any(|t| t == code)
}

pub fn classify(text: &str) -> Option<Category> {
    let t = text.to_lowercase();
    let any = |list: &[&str]| list.iter().any(|p| t.contains(p));
    if any(&[
        "oauth token revoked",
        "oauth token has been revoked",
        "oauth token was revoked",
        "refresh token revoked",
        "acesso ao agente foi revogado",
    ]) {
        Some(Category::Revoked)
    } else if any(&[
        "blocked by your organization",
        "disabled by your organization",
        "disabled by your administrator",
    ]) {
        Some(Category::Restricted)
    } else if any(NODE) {
        Some(Category::Node)
    } else if any(INCOMPATIBLE) {
        Some(Category::Incompatible)
    } else if any(AUTH) || has_code(&t, "401") {
        Some(Category::Auth)
    } else if any(LIMIT) || has_code(&t, "429") {
        Some(Category::Limit)
    } else if any(PLAN) || has_code(&t, "403") {
        Some(Category::Plan)
    } else if any(NETWORK) {
        Some(Category::Network)
    } else {
        None
    }
}

pub fn message(agent: Agent, category: Category) -> String {
    let l = agent_label(agent);
    match category {
        Category::Node => format!("O {l} instalado precisa do Node, que não foi encontrado. Abra Agentes e instale a versão oficial sem Node."),
        Category::Incompatible => format!("Esta versão do {l} não é compatível com o BÓRAX. Abra Agentes e clique em Atualizar."),
        Category::Revoked => format!("O acesso ao agente foi revogado. Entre novamente no {l}."),
        Category::Restricted => format!("Sua organização restringiu o acesso ao {l}. Fale com o administrador."),
        Category::Auth => format!("Sua sessão no {l} expirou ou não foi iniciada. Abra Agentes e clique em Entrar."),
        Category::Limit => format!("Você atingiu o limite de uso do plano no {l}. Aguarde a renovação ou troque de agente."),
        Category::Plan => format!("Sua conta não tem acesso ao {l}. Confira o plano da conta em Agentes."),
        Category::Network => format!("Não foi possível falar com o serviço do {l}. Confira a internet, a VPN ou o proxy e tente de novo."),
    }
}

/// `error` é a mensagem do adaptador, já exibida antes desta versão. `stderr`
/// só ajuda a classificar.
pub fn explain(agent: Agent, error: &str, stderr: &str) -> String {
    let Some(category) = classify(error).or_else(|| classify(stderr)) else {
        return error.to_owned();
    };
    let friendly = message(agent, category);
    if error.starts_with("O CLI encerrou") || error.trim().is_empty() {
        friendly
    } else {
        let detail: String = error.chars().take(400).collect();
        format!("{friendly}\n\nDetalhes: {detail}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn categories_from_real_messages() {
        for (text, expected) in [
            ("Failed to authenticate: OAuth token revoked. Please log in again or contact your administrator.", Category::Revoked),
            ("403 access disabled by your administrator", Category::Restricted),
            ("Invalid API key · Please run /login", Category::Auth),
            (
                "OAuth token has expired. Please obtain a new token",
                Category::Auth,
            ),
            ("unexpected status 401 Unauthorized", Category::Auth),
            ("Claude AI usage limit reached|1734620400", Category::Limit),
            ("stream error: 429 Too Many Requests", Category::Limit),
            ("env: node: No such file or directory", Category::Node),
            (
                "error: unknown option '--include-partial-messages'",
                Category::Incompatible,
            ),
            ("Method not found (-32601)", Category::Incompatible),
            ("getaddrinfo ENOTFOUND api.anthropic.com", Category::Network),
            (
                "Your plan does not have access to Codex. Upgrade your plan",
                Category::Plan,
            ),
        ] {
            assert_eq!(classify(text), Some(expected), "{text}");
        }
        assert_eq!(classify("model returned 4012 tokens"), None);
        assert_eq!(classify("arquivo não encontrado"), None);
    }
    #[test]
    fn recovery_survives_storage_without_stderr() {
        for kind in [
            Category::Revoked,
            Category::Auth,
            Category::Network,
            Category::Limit,
        ] {
            for agent in [Agent::Claude, Agent::Codex] {
                assert_eq!(classify(&message(agent, kind)), Some(kind));
            }
        }
    }
    #[test]
    fn stderr_classifies_but_is_not_kept() {
        let secret = "env: node: No such file or directory /Users/x/.npm/sk-123";
        let out = explain(
            Agent::Codex,
            "O CLI encerrou antes da conclusão. Confira a autenticação e a versão em Agentes.",
            secret,
        );
        assert!(out.contains("precisa do Node"));
        assert!(!out.contains("sk-123"));
        let out = explain(Agent::Claude, "Invalid API key · Please run /login", "");
        assert!(out.starts_with("Sua sessão no Claude Code"));
        assert!(out.ends_with("Detalhes: Invalid API key · Please run /login"));
        assert_eq!(explain(Agent::Claude, "Interrompida", ""), "Interrompida");
    }
}
