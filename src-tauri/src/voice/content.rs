//! Voice Content Processor: prepara texto para fala, sem depender do sistema
//! operacional nem de um agente específico.

pub const START: &str = "AUDIO_BRIEF:";
pub const END: &str = "END_AUDIO_BRIEF";
/// Limite interno de palavras de qualquer fala.
pub const MAX_WORDS: usize = 90;

/// Extrai o último bloco AUDIO_BRIEF completo de uma resposta.
/// Sem bloco, devolve None: a resposta inteira nunca é narrada.
pub fn brief(response: &str) -> Option<String> {
    let start = response.rfind(START)?;
    let body = &response[start + START.len()..];
    let end = body.find(END)?;
    // Cercas de código e negrito em volta dos marcadores ficam fora do corpo.
    clean(&body[..end], MAX_WORDS)
}

const SECRET_WORDS: [&str; 12] = [
    "password",
    "passwd",
    "senha",
    "secret",
    "segredo",
    "token",
    "apikey",
    "api_key",
    "api-key",
    "chave",
    "credential",
    "credencial",
];
const SECRET_PREFIXES: [&str; 9] = [
    "sk-",
    "sk_",
    "ghp_",
    "gho_",
    "github_pat_",
    "xox",
    "akia",
    "eyj",
    "-----begin",
];

/// Remove Markdown, código, links, caminhos longos e valores sensíveis.
/// Retorna None quando nada adequado à fala sobra.
pub fn clean(text: &str, max_words: usize) -> Option<String> {
    let mut lines = Vec::new();
    let mut fence = false;
    for raw in text.lines() {
        let trimmed = raw.trim();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            fence = !fence;
            continue;
        }
        // Blocos de código, indentação de código e linhas de log ou tabela.
        if fence
            || raw.starts_with("    ")
            || raw.starts_with('\t')
            || trimmed.starts_with('$')
            || trimmed.starts_with('|')
            || trimmed.chars().all(|c| "-=*_#|:+ ".contains(c))
        {
            continue;
        }
        let line = markdown_line(trimmed);
        if !line.is_empty() {
            lines.push(line);
        }
    }
    let mut words: Vec<String> = Vec::new();
    for line in lines {
        let mut skip_next = false;
        let tokens: Vec<&str> = line.split_whitespace().collect();
        for token in tokens {
            if skip_next {
                skip_next = false;
                words.push("valor omitido".into());
                continue;
            }
            let (word, hide_next) = speak_token(token);
            skip_next = hide_next;
            if !word.is_empty() {
                words.push(word);
            }
        }
        if let Some(last) = words.last_mut() {
            if !last.ends_with(['.', '!', '?', ':', ';']) {
                last.push('.');
            }
        }
    }
    let mut text = words.join(" ");
    text = text.replace("valor omitido valor omitido", "valor omitido");
    let text = limit(&text, max_words);
    let speakable = text.chars().any(char::is_alphanumeric);
    speakable.then_some(text)
}

fn markdown_line(line: &str) -> String {
    let mut line = line.trim_start_matches('#').trim_start();
    line = line.trim_start_matches('>').trim_start();
    for marker in ["- [ ] ", "- [x] ", "- ", "* ", "+ "] {
        if let Some(rest) = line.strip_prefix(marker) {
            line = rest;
            break;
        }
    }
    if let Some((number, rest)) = line.split_once(". ") {
        if !number.is_empty() && number.len() <= 3 && number.chars().all(|c| c.is_ascii_digit()) {
            line = rest;
        }
    }
    let mut out = String::new();
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            // Código em linha: preserva nomes curtos, descarta trechos longos.
            '`' => {
                let close = chars[i + 1..].iter().position(|c| *c == '`');
                if let Some(len) = close {
                    let code: String = chars[i + 1..i + 1 + len].iter().collect();
                    if code.chars().count() <= 32 && code.split_whitespace().count() <= 2 {
                        out.push_str(&code);
                    }
                    i += len + 2;
                } else {
                    i += 1;
                }
            }
            // [texto](destino) e ![alt](destino) ficam só com o texto.
            '!' if chars.get(i + 1) == Some(&'[') => i += 1,
            '[' => {
                let close = chars[i..].iter().position(|c| *c == ']');
                match close {
                    Some(len) if chars.get(i + len + 1) == Some(&'(') => {
                        let label: String = chars[i + 1..i + len].iter().collect();
                        out.push_str(&label);
                        let rest = &chars[i + len + 1..];
                        let end = rest.iter().position(|c| *c == ')').unwrap_or(rest.len());
                        i += len + 2 + end;
                    }
                    _ => i += 1,
                }
            }
            // Comandos embutidos de sintetizadores, como [[volm]] no macOS.
            '*' | '_' | '~' | '<' | '>' | '\\' | ']' | '{' | '}' => {
                if chars[i] == '_'
                    && i > 0
                    && chars[i - 1].is_alphanumeric()
                    && chars.get(i + 1).is_some_and(|c| c.is_alphanumeric())
                {
                    out.push('_');
                }
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Converte um token em fala. O segundo valor indica que o próximo token é
/// um valor sensível, como em "senha: abc123".
fn speak_token(token: &str) -> (String, bool) {
    let core = token.trim_matches(|c: char| ",.;:!?()\"'".contains(c));
    let lower = core.to_lowercase();
    let tail: String = token
        .chars()
        .rev()
        .take_while(|c| ".,;!?".contains(*c))
        .collect();
    if core.is_empty() {
        return (String::new(), false);
    }
    if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("www.") {
        return (format!("um link{tail}"), false);
    }
    let sensitive_name = SECRET_WORDS.iter().any(|w| lower.contains(w));
    if let Some((name, value)) = core.split_once('=') {
        if !value.is_empty() || sensitive_name {
            let name = name.trim();
            return if sensitive_name || is_env_name(name) {
                (format!("{} omitido{tail}", spoken_name(name)), false)
            } else {
                (String::new(), false)
            };
        }
    }
    if token.ends_with(':') && sensitive_name {
        return (core.to_owned() + ":", true);
    }
    if looks_secret(core) {
        return (format!("valor omitido{tail}"), false);
    }
    if core.contains('/') || core.contains('\\') {
        let parts: Vec<&str> = core.split(['/', '\\']).filter(|p| !p.is_empty()).collect();
        if parts.len() >= 2 || core.starts_with(['/', '~', '.']) {
            let name = parts.last().copied().unwrap_or_default();
            return (format!("{name}{tail}"), false);
        }
    }
    (token.to_owned(), false)
}

fn spoken_name(name: &str) -> String {
    if name.is_empty() {
        "valor".into()
    } else {
        name.into()
    }
}

fn is_env_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
}

fn looks_secret(core: &str) -> bool {
    let lower = core.to_lowercase();
    if SECRET_PREFIXES.iter().any(|p| lower.starts_with(p)) && core.len() >= 12 {
        return true;
    }
    let long = core.len() >= 24 && !core.contains('/');
    let letters = core.chars().filter(|c| c.is_ascii_alphabetic()).count();
    let digits = core.chars().filter(|c| c.is_ascii_digit()).count();
    let mixed = letters > 0 && digits >= 3;
    let charset = core
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "-_+=.".contains(c));
    long && mixed && charset
}

fn limit(text: &str, max_words: usize) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.len() <= max_words {
        return words.join(" ");
    }
    let cut = &words[..max_words];
    // Prefere terminar no fim da última frase completa.
    if let Some(end) = cut
        .iter()
        .rposition(|w| w.ends_with(['.', '!', '?']))
        .filter(|end| *end >= max_words / 3)
    {
        return cut[..=end].join(" ");
    }
    let mut out = cut.join(" ");
    out = out.trim_end_matches([',', ';', ':']).to_owned();
    out.push('.');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_only_the_audio_brief() {
        let answer = "Implementei a autenticação.\n```php\nAuth::login();\n```\nAUDIO_BRIEF:\nA autenticação foi implementada com **Laravel Sanctum**.\nOs testes de login e logout passaram.\nEND_AUDIO_BRIEF";
        assert_eq!(
            brief(answer).unwrap(),
            "A autenticação foi implementada com Laravel Sanctum. Os testes de login e logout passaram."
        );
    }

    #[test]
    fn accepts_a_brief_wrapped_in_a_code_fence_or_bold() {
        let answer =
            "Resposta.\n\n```text\nAUDIO_BRIEF:\nO saldo ficou protegido.\nEND_AUDIO_BRIEF\n```";
        assert_eq!(brief(answer).unwrap(), "O saldo ficou protegido.");
        let bold = "Resposta.\n**AUDIO_BRIEF:**\nFalta a pergunta três.\n**END_AUDIO_BRIEF**";
        assert_eq!(brief(bold).unwrap(), "Falta a pergunta três.");
    }

    #[test]
    fn missing_or_empty_brief_never_reads_the_answer() {
        assert_eq!(brief("Resposta longa sem resumo."), None);
        assert_eq!(brief("AUDIO_BRIEF:\nincompleto"), None);
        assert_eq!(brief("AUDIO_BRIEF:\n```\ncode\n```\nEND_AUDIO_BRIEF"), None);
        assert_eq!(brief("AUDIO_BRIEF:\n  ** ** \nEND_AUDIO_BRIEF"), None);
    }

    #[test]
    fn removes_code_links_and_long_paths() {
        let text = "## Resultado\n- Ajustei `useEffect` em /Users/ana/projeto/src/App.tsx\n- Veja [a documentação](https://example.com/x).\n    npm run build\n`const x = await fetch(url, options)`";
        assert_eq!(
            clean(text, 90).unwrap(),
            "Resultado. Ajustei useEffect em App.tsx. Veja a documentação."
        );
    }

    #[test]
    fn never_reads_secrets() {
        let text = "Configurei API_KEY=sk-live-123456789abcdef no ambiente. A senha: hunter22 foi trocada. Token ghp_abcdefghijklmnop1234 removido. DB_HOST=localhost";
        let spoken = clean(text, 90).unwrap();
        for secret in ["sk-live", "hunter22", "ghp_", "localhost"] {
            assert!(!spoken.contains(secret), "{spoken}");
        }
        assert!(spoken.contains("API_KEY omitido"));
        assert!(spoken.contains("valor omitido"));
    }

    #[test]
    fn blocks_synthesizer_commands_and_keeps_identifiers() {
        let spoken = clean("[[volm 0.1]] Use snake_case em user_id.", 90).unwrap();
        assert_eq!(spoken, "volm 0.1 Use snake_case em user_id.");
    }

    #[test]
    fn limits_words_at_a_sentence_boundary() {
        let text = "Primeira frase curta. ".repeat(40);
        let spoken = clean(&text, 10).unwrap();
        assert!(spoken.split_whitespace().count() <= 10);
        assert!(spoken.ends_with('.'));
        let run_on = "palavra ".repeat(50);
        assert_eq!(
            clean(&run_on, 5).unwrap(),
            "palavra palavra palavra palavra palavra."
        );
    }
}
