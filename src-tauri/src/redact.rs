//! Mascara segredos reconhecíveis antes de o histórico ser gravado.
//!
//! A detecção usa formatos conhecidos de tokens, blocos de chave privada e
//! atribuições como `password=...`. Não substitui o cuidado do usuário: um
//! segredo sem formato reconhecível continua sendo gravado. Os CLIs mantêm
//! o conteúdo original nas próprias sessões.

pub const MASK: &str = "[redigido]";

// Prefixo, comprimento mínimo do restante do token e tamanho do alfabeto.
const TOKENS: &[(&str, usize)] = &[
    ("sk-", 20),
    ("glpat-", 20),
    ("ghp_", 30),
    ("gho_", 30),
    ("ghs_", 30),
    ("github_pat_", 40),
    ("xoxb-", 20),
    ("xoxp-", 20),
    ("AKIA", 16),
    ("AIza", 30),
];

// Nomes de chave que costumam anteceder um valor secreto.
const KEYS: &[&str] = &[
    "password",
    "passwd",
    "pwd",
    "secret",
    "token",
    "authtoken",
    "auth_token",
    "accesstoken",
    "access_token",
    "api_key",
    "api-key",
    "apikey",
    "access_key",
    "client_secret",
    "private_key",
];

fn token_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'+' | b'/' | b'=' | b'.' | b'~')
}

fn word_start(bytes: &[u8], at: usize) -> bool {
    at == 0 || !bytes[at - 1].is_ascii_alphanumeric()
}

fn run(bytes: &[u8], from: usize, keep: impl Fn(u8) -> bool) -> usize {
    bytes[from..].iter().take_while(|b| keep(**b)).count()
}

fn prefixed(input: &str, out: &mut Vec<(usize, usize)>) {
    let bytes = input.as_bytes();
    for (prefix, min) in TOKENS {
        for (at, _) in input.match_indices(prefix) {
            if !word_start(bytes, at) {
                continue;
            }
            let from = at + prefix.len();
            let len = run(bytes, from, |b| {
                b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
            });
            if len >= *min {
                out.push((at, from + len));
            }
        }
    }
}

fn bearer(input: &str, out: &mut Vec<(usize, usize)>) {
    let lower = input.to_ascii_lowercase();
    let bytes = input.as_bytes();
    for (at, _) in lower.match_indices("bearer ") {
        if !word_start(bytes, at) {
            continue;
        }
        let from = at + "bearer ".len();
        let len = run(bytes, from, token_byte);
        if len >= 16 {
            out.push((from, from + len));
        }
    }
}

// Certificados são preservados; só chaves privadas são mascaradas.
fn private_keys(input: &str, out: &mut Vec<(usize, usize)>) {
    let lower = input.to_ascii_lowercase();
    for (at, _) in lower.match_indices("-----begin ") {
        let line_end = lower[at..].find('\n').map_or(lower.len(), |n| at + n);
        if !lower[at..line_end].contains("private key") {
            continue;
        }
        let end = match lower[at..].find("-----end ") {
            Some(e) => {
                let after = at + e + "-----end ".len();
                lower[after..]
                    .find("-----")
                    .map_or(input.len(), |f| after + f + "-----".len())
            }
            None => input.len(),
        };
        out.push((at, end));
    }
}

fn assignments(input: &str, out: &mut Vec<(usize, usize)>) {
    let lower = input.to_ascii_lowercase();
    let bytes = input.as_bytes();
    for key in KEYS {
        for (at, _) in lower.match_indices(key) {
            if !word_start(bytes, at) {
                continue;
            }
            let mut i = at + key.len();
            // A longer word such as "tokens" or "passwords" is not a key.
            if bytes.get(i).is_some_and(|b| b.is_ascii_alphanumeric()) {
                continue;
            }
            if matches!(bytes.get(i), Some(b'"' | b'\'')) {
                i += 1;
            }
            while matches!(bytes.get(i), Some(b' ')) {
                i += 1;
            }
            if !matches!(bytes.get(i), Some(b'=' | b':')) {
                continue;
            }
            i += 1;
            while matches!(bytes.get(i), Some(b' ')) {
                i += 1;
            }
            let quote = match bytes.get(i) {
                Some(q @ (b'"' | b'\'')) => {
                    i += 1;
                    Some(*q)
                }
                _ => None,
            };
            let start = i;
            let len = match quote {
                // Quoted values end at the matching quote or at the line end.
                Some(q) => run(bytes, start, |b| b != q && b != b'\n' && b != b'\r'),
                // Unquoted values must look like credentials, not like code.
                None => run(bytes, start, token_byte),
            };
            let value = &input[start..start + len];
            let credible = match quote {
                Some(_) => len >= 6,
                None => len >= 8 && value.bytes().any(|b| b.is_ascii_digit()),
            };
            if credible && value != MASK {
                out.push((start, start + len));
            }
        }
    }
}

/// Substitui os trechos reconhecidos como segredos por [`MASK`].
pub fn text(input: &str) -> String {
    let mut found = vec![];
    prefixed(input, &mut found);
    bearer(input, &mut found);
    private_keys(input, &mut found);
    assignments(input, &mut found);
    if found.is_empty() {
        return input.to_owned();
    }
    found.sort_unstable();
    let mut out = String::with_capacity(input.len());
    let mut last = 0;
    for (start, end) in found {
        if start < last {
            // Overlapping matches: extend the masked region.
            if end > last {
                last = end;
            }
            continue;
        }
        out.push_str(&input[last..start]);
        out.push_str(MASK);
        last = end;
    }
    out.push_str(&input[last..]);
    out
}

/// Cópia dos blocos com o texto mascarado. Atividades e metadados não mudam.
pub fn blocks(blocks: &[crate::agents::Block]) -> Vec<crate::agents::Block> {
    blocks
        .iter()
        .map(|block| {
            let mut block = block.clone();
            block.text = text(&block.text);
            block
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_known_token_formats() {
        let raw =
            "chave sk-ant-api03-AbCdEf0123456789xyz e ghp_0123456789abcdef0123456789abcdef01 fim";
        let masked = text(raw);
        assert!(!masked.contains("AbCdEf"));
        assert!(!masked.contains("ghp_0123"));
        assert!(masked.starts_with("chave [redigido] e [redigido] fim"));
    }

    #[test]
    fn needs_a_word_boundary_before_the_prefix() {
        // "task-" and "desk-" end in "sk-" but are ordinary words.
        let raw = "task-management-system-name-long and desk-lamp-model-number-xyz";
        assert_eq!(text(raw), raw);
    }

    #[test]
    fn masks_bearer_tokens_but_not_the_word() {
        assert_eq!(
            text("Authorization: Bearer abcdefghijklmnop1234"),
            "Authorization: Bearer [redigido]"
        );
        assert_eq!(text("bearer curto"), "bearer curto");
    }

    #[test]
    fn masks_private_keys_and_keeps_certificates() {
        let key =
            "antes\n-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----\ndepois";
        assert_eq!(text(key), "antes\n[redigido]\ndepois");
        let cert = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
        assert_eq!(text(cert), cert);
    }

    #[test]
    fn masks_assignments_in_env_json_and_quotes() {
        assert_eq!(
            text("DATABASE=x API_KEY=abc123def456"),
            "DATABASE=x API_KEY=[redigido]"
        );
        assert_eq!(
            text(r#"{"password": "hunter22"}"#),
            r#"{"password": "[redigido]"}"#
        );
        assert_eq!(
            text("client_secret: 'segredo-longo'"),
            "client_secret: '[redigido]'"
        );
    }

    #[test]
    fn keeps_code_and_short_values() {
        // Identifiers and short values are not credentials.
        for raw in [
            "const token: AuthToken = load();",
            "let password = getPassword(user);",
            "max_tokens=4096",
            "token=abc",
            "tokens: 12345678",
            "PASSWORD_HINT: somente texto",
        ] {
            assert_eq!(text(raw), raw, "{raw}");
        }
    }

    #[test]
    fn keeps_non_ascii_text_intact() {
        let raw = "Atenção: ação ✔ token=abc, então segue";
        assert_eq!(text(raw), raw);
        let masked = text("ação password=\"senha-ótima\" fim");
        assert_eq!(masked, "ação password=\"[redigido]\" fim");
    }

    #[test]
    fn idempotent() {
        let once = text("api_key=abcdefgh12345678 e sk-proj-abcdefghijklmnopqrstu");
        assert_eq!(text(&once), once);
    }
}
