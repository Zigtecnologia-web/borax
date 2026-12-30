// Pages an agent shows in the chat with the show_page tool (ADR 091). The agent writes HTML on the page kit; the
// window draws it out of sight, the kit checks it, and only a page that passes (or that was already held back once)
// is shown. Pages are served from their own scheme, sandboxed, with a CSP that runs only the kit's script and
// allows no network: the agent's HTML is content, never code.
use crate::storage::Store;
use rmcp::model::{CallToolResult, ContentBlock, JsonObject, Tool};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
    time::Duration,
};
use tauri::{Emitter, Manager};
use tokio::sync::oneshot;

pub const TOOL: &str = "show_page";
pub const SCHEME: &str = "borax-page";
/// Large enough for a rich page, small enough to keep the history sane.
pub const MAX_HTML: usize = 200_000;
const MAX_TITLE: usize = 100;
/// Longest the window may take to draw and check a page; past it the page is shown unchecked.
const CHECK_TIMEOUT: Duration = Duration::from_secs(12);
/// Most lines one report may carry, and longest each line.
const MAX_REPORT: usize = 10;
const MAX_LINE: usize = 400;

pub const DESCRIPTION: &str = "Mostra uma página dentro da resposta no chat do BÓRAX: um diagrama, gráfico, sequência, comparação ou tabela que explica melhor que texto. Escreva só o corpo em HTML, sem <script> próprio (scripts da página não rodam). Use os blocos do kit, cada um num <script type=\"application/json\" data-kit=\"…\"> com um JSON: \"diagram\" {direction: \"TB\"|\"LR\", groups: [{id, label, nodes: [ids]}], nodes: [{id, label, note, path, kind}], edges: [{from, to, label, dashed}]} (kind: start, end, decision, io, store, new, bad; path abre o arquivo ao clicar); \"sequence\" {actors: [nomes], messages: [{from, to, label, reply}]}; \"chart\" {type: \"bar\"|\"line\"|\"hbar\"|\"donut\", labels: [...], series: [{name, values: [...]}], format: \"%\"|\"ms\"|\"\"}; \"mermaid\" {source: \"…\"}. Classes: .grid-2 e .grid-3 (colunas, por exemplo antes e depois), .card, .muted, .badge (.new .bad .warn), .finding (.ok .note), table. Cores só pelas variáveis do kit: var(--ink), var(--muted), var(--line), var(--fill), var(--accent), var(--danger); nunca cores fixas. Atributos data-open=\"caminho/arquivo.ts\" abrem o arquivo e data-ask=\"texto\" preenche a mensagem do usuário. A página tem cerca de 720px de largura, sem fundo próprio, sem rede. Antes de aparecer, ela é desenhada fora da vista e verificada; se tiver problemas visíveis (caixas demais, texto cortado ou pequeno, pouco contraste, cores fixas), a resposta diz o que corrigir: corrija e chame de novo com o mesmo group. Não repita na resposta o que a página mostra.";

/// Fixed and short: the tool's description carries the how-to.
pub const INSTRUCTIONS: &str = "O BÓRAX mostra páginas na resposta com show_page. Quando um desenho, gráfico ou comparação ensinar mais rápido que parágrafos, use show_page (ou um bloco ```mermaid para um diagrama simples) em vez de texto longo ou desenho em ASCII. Baseie cada caixa, seta e número no que você leu ou mediu; nunca invente dados.";
pub const INSTRUCTIONS_EN: &str = "BÓRAX shows pages in the response with show_page. When a drawing, chart or comparison teaches faster than paragraphs, use show_page (or a ```mermaid block for a simple diagram) instead of long text or ASCII art. Base every box, arrow and number on what you read or measured; never invent data. Write the page in the language of the conversation.";

pub fn tool() -> Tool {
    let schema = json!({
        "type": "object",
        "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": MAX_TITLE, "description": "Nome curto da página."},
            "group": {"type": "string", "maxLength": MAX_TITLE, "description": "Identifica uma exploração. Repita o mesmo group para mostrar uma versão revisada no lugar da anterior. Padrão: o título."},
            "html": {"type": "string", "minLength": 1, "maxLength": MAX_HTML, "description": "Corpo da página em HTML, com <style> se precisar e blocos JSON do kit."}
        },
        "required": ["title", "html"],
        "additionalProperties": false
    });
    let Value::Object(schema) = schema else {
        unreachable!()
    };
    Tool::new(TOOL, DESCRIPTION, schema)
}

/// What the window found when it drew a page.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Report {
    #[serde(default)]
    pub errors: Vec<String>,
    #[serde(default)]
    pub issues: Vec<String>,
}
impl Report {
    fn trimmed(mut self) -> Self {
        let cut = |v: &mut Vec<String>| {
            v.truncate(MAX_REPORT);
            for line in v.iter_mut() {
                if line.chars().count() > MAX_LINE {
                    *line = line.chars().take(MAX_LINE).collect::<String>() + "…";
                }
            }
        };
        cut(&mut self.errors);
        cut(&mut self.issues);
        self
    }
}

/// Pages waiting for the window's check, by page id.
#[derive(Default)]
pub struct Checks(Mutex<HashMap<i64, oneshot::Sender<Report>>>);

#[tauri::command]
pub fn page_report(
    window: tauri::Window,
    checks: tauri::State<'_, Checks>,
    id: i64,
    report: Report,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Janela inválida.".into());
    }
    let sender = checks.0.lock().map_err(|_| "Indisponível.")?.remove(&id);
    if let Some(sender) = sender {
        let _ = sender.send(report.trimmed());
    }
    Ok(())
}

/// One turn's page tool: which groups were already held back once.
pub struct Pages {
    app: tauri::AppHandle,
    store: Store,
    turn: i64,
    held: Mutex<HashSet<String>>,
}

#[derive(Debug, PartialEq)]
pub struct Input {
    pub title: String,
    pub group: String,
    pub html: String,
}

fn clean_line(raw: &str) -> String {
    raw.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .trim()
        .to_string()
}

pub fn parse(args: &JsonObject) -> Result<Input, String> {
    let text = |key: &str| args.get(key).and_then(Value::as_str);
    if let Some(extra) = args
        .keys()
        .find(|k| !matches!(k.as_str(), "title" | "group" | "html"))
    {
        return Err(format!("Campo desconhecido: {extra}."));
    }
    let title = clean_line(text("title").ok_or("Informe title.")?);
    if title.is_empty() || title.chars().count() > MAX_TITLE {
        return Err(format!("title precisa ter de 1 a {MAX_TITLE} caracteres."));
    }
    let group = match text("group").map(clean_line) {
        Some(g) if g.chars().count() > MAX_TITLE => {
            return Err(format!("group passa de {MAX_TITLE} caracteres."))
        }
        Some(g) if !g.is_empty() => g,
        _ => title.clone(),
    };
    let html = text("html").ok_or("Informe html.")?;
    if html.trim().is_empty() {
        return Err("html está vazio.".into());
    }
    if html.len() > MAX_HTML {
        return Err(format!("html passa de {MAX_HTML} bytes."));
    }
    Ok(Input {
        title,
        group,
        html: html.to_string(),
    })
}

/// Fixed colours in style values: they ignore the app's light or dark mode, where the page has no background.
pub fn raw_colours(html: &str) -> Vec<String> {
    let lower = html.to_ascii_lowercase();
    let mut values = String::new();
    let mut rest = lower.as_str();
    while let Some(start) = rest.find("<style") {
        let after = &rest[start..];
        let Some(open) = after.find('>') else { break };
        let body = &after[open + 1..];
        let end = body.find("</style").unwrap_or(body.len());
        // Only declaration values: selectors such as #bad or #add are not colours.
        for decl in body[..end].split(['{', '}', ';']) {
            if let Some((_, value)) = decl.split_once(':') {
                values.push_str(value);
                values.push(' ');
            }
        }
        rest = &body[end..];
    }
    for attr in ["style=\"", "style='", "fill=\"", "stroke=\"", "color=\""] {
        let quote = attr.chars().last().unwrap();
        let mut from = 0;
        while let Some(at) = lower[from..].find(attr) {
            let start = from + at + attr.len();
            let end = lower[start..]
                .find(quote)
                .map_or(lower.len(), |e| start + e);
            values.push_str(&lower[start..end]);
            values.push(' ');
            from = end;
        }
    }
    let mut found = vec![];
    let bytes = values.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'#' {
            let hex = bytes[i + 1..]
                .iter()
                .take_while(|b| b.is_ascii_hexdigit())
                .count();
            let next = bytes.get(i + 1 + hex);
            if matches!(hex, 3 | 4 | 6 | 8) && !next.is_some_and(|b| b.is_ascii_alphanumeric()) {
                found.push(values[i..i + 1 + hex].to_string());
            }
            i += 1 + hex;
            continue;
        }
        let tail = &values[i..];
        if let Some(name) = ["rgba(", "rgb(", "hsla(", "hsl(", "oklch("]
            .iter()
            .find(|f| tail.starts_with(**f))
        {
            let prev = i.checked_sub(1).map(|p| bytes[p]);
            if !prev.is_some_and(|b| b.is_ascii_alphanumeric() || b == b'-') {
                let end = tail.find(')').map_or(tail.len(), |e| e + 1);
                found.push(tail[..end].to_string());
                i += end;
                continue;
            }
            i += name.len();
            continue;
        }
        i += 1;
    }
    found.dedup();
    found
}

/// What the source shows wrong before drawing anything.
pub fn source_issues(html: &str) -> Vec<String> {
    let mut issues = vec![];
    let colours = raw_colours(html);
    if !colours.is_empty() {
        let shown: Vec<_> = colours.iter().take(4).cloned().collect();
        issues.push(format!(
            "Cores fixas ({}{}) não seguem o tema claro ou escuro do app, onde a página não tem fundo próprio; use as variáveis do kit, como var(--ink), var(--fill) ou var(--accent).",
            shown.join(", "),
            if colours.len() > 4 { ", …" } else { "" }
        ));
    }
    if html.to_ascii_lowercase().contains("<script")
        && html
            .to_ascii_lowercase()
            .match_indices("<script")
            .any(|(at, _)| {
                let tag = &html[at..html[at..].find('>').map_or(html.len(), |e| at + e)];
                !tag.to_ascii_lowercase().contains("application/json")
            })
    {
        issues.push("Scripts da página não rodam: use os blocos JSON do kit (data-kit=\"diagram\", \"chart\", \"sequence\" ou \"mermaid\").".into());
    }
    issues
}

fn hold(held: &mut HashSet<String>, group: &str, broken: bool) -> bool {
    if !broken && held.contains(group) {
        return false;
    }
    held.insert(group.to_string());
    true
}

fn text_result(text: String, error: bool) -> CallToolResult {
    let content = vec![ContentBlock::text(text)];
    if error {
        CallToolResult::error(content)
    } else {
        CallToolResult::success(content)
    }
}

impl Pages {
    pub fn new(app: &tauri::AppHandle, store: Store, turn: i64) -> Self {
        Self {
            app: app.clone(),
            store,
            turn,
            held: Mutex::new(HashSet::new()),
        }
    }

    /// Held back once for what the check found: a page with lesser problems shows on the next try, so a check that
    /// is wrong about a page can't keep it from the user. A page whose kit throws is always held back.
    fn hold(&self, group: &str, broken: bool) -> bool {
        hold(&mut self.held.lock().unwrap(), group, broken)
    }

    pub async fn show(&self, args: JsonObject) -> CallToolResult {
        let input = match parse(&args) {
            Ok(input) => input,
            Err(e) => return text_result(e, true),
        };
        let source = source_issues(&input.html);
        let (id, project, session) = match self.insert(&input) {
            Ok(v) => v,
            Err(e) => return text_result(e, true),
        };
        let (tx, rx) = oneshot::channel();
        if let Some(checks) = self.app.try_state::<Checks>() {
            checks.0.lock().unwrap().insert(id, tx);
        }
        let asked = self.app.emit_to("main", "page-check", id).is_ok();
        let report = if asked {
            tokio::time::timeout(CHECK_TIMEOUT, rx)
                .await
                .ok()
                .and_then(Result::ok)
        } else {
            None
        };
        if let Some(checks) = self.app.try_state::<Checks>() {
            checks.0.lock().unwrap().remove(&id);
        }
        let errors = report.as_ref().map_or(vec![], |r| r.errors.clone());
        let mut issues = source;
        issues.extend(report.as_ref().map_or(vec![], |r| r.issues.clone()));
        let broken = !errors.is_empty();
        let problems = broken || !issues.is_empty();
        let mut lines = vec![];
        if broken {
            lines.push(format!(
                "Erros ao desenhar:\n{}",
                errors
                    .iter()
                    .map(|e| format!("- {e}"))
                    .collect::<Vec<_>>()
                    .join("\n")
            ));
        }
        if !issues.is_empty() {
            lines.push(format!(
                "Problemas que o usuário veria:\n{}",
                issues
                    .iter()
                    .map(|e| format!("- {e}"))
                    .collect::<Vec<_>>()
                    .join("\n")
            ));
        }
        if problems && self.hold(&input.group, broken) {
            let _ = self.delete(id);
            let mut text = vec!["Não mostrada ao usuário: a página foi desenhada fora da vista e tem problemas visíveis.".to_string()];
            text.extend(lines);
            text.push(if broken {
                format!("Corrija e chame {TOOL} de novo.")
            } else {
                format!("Corrija e chame {TOOL} de novo com o mesmo group. Se a nova chamada só repetir estes pontos, ela será mostrada como está.")
            });
            return text_result(text.join("\n\n"), true);
        }
        if let Err(e) = self.publish(id, &input.group) {
            return text_result(e, true);
        }
        let _ = self.app.emit_to("main", "chat-change", (project, session));
        let mut text = vec![format!("Mostrando \"{}\" dentro da resposta.", input.title)];
        text.extend(lines);
        text.push(if problems {
            "Ela foi mostrada com esses pontos; corrija se importarem.".into()
        } else if report.is_none() {
            "Não foi possível verificá-la agora; pergunte ao usuário se ficou boa.".into()
        } else {
            "Ela foi desenhada e verificada: nenhum problema encontrado. Não repita na resposta o que ela mostra.".into()
        });
        text_result(text.join("\n\n"), false)
    }

    fn insert(&self, input: &Input) -> Result<(i64, i64, i64), String> {
        let db = self.store.db()?;
        let (project, session): (i64, i64) = db
            .query_row(
                "SELECT s.project_id,s.id FROM turns t JOIN sessions s ON s.id=t.session_id WHERE t.id=?",
                [self.turn],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| "Turno indisponível.")?;
        db.execute(
            "INSERT INTO turn_pages(turn_id,grp,title,html,shown,created_at) VALUES (?,?,?,?,0,unixepoch())",
            rusqlite::params![self.turn, input.group, input.title, input.html],
        )
        .map_err(|_| "Não foi possível guardar a página.")?;
        Ok((db.last_insert_rowid(), project, session))
    }

    fn delete(&self, id: i64) -> Result<(), String> {
        self.store
            .db()?
            .execute("DELETE FROM turn_pages WHERE id=?", [id])
            .map_err(|_| "Banco indisponível.".to_string())
            .map(|_| ())
    }

    /// Shows the page; an older version of the same group in this turn steps aside.
    fn publish(&self, id: i64, group: &str) -> Result<(), String> {
        let db = self.store.db()?;
        db.execute(
            "DELETE FROM turn_pages WHERE turn_id=? AND grp=? AND id<>?",
            rusqlite::params![self.turn, group, id],
        )
        .map_err(|_| "Banco indisponível.")?;
        db.execute("UPDATE turn_pages SET shown=1 WHERE id=?", [id])
            .map_err(|_| "Banco indisponível.")?;
        Ok(())
    }
}

/// A random token for the page's CSP nonce: the agent writes its HTML before it exists, so it can't guess it.
fn nonce() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut out = String::new();
    for _ in 0..2 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u128(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos(),
        );
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn csp(nonce: &str) -> String {
    format!("default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'")
}

/// The agent's HTML as a full page: the CSP first, the kit's script (the only one allowed to run), then the body.
pub fn document(title: &str, html: &str, nonce: &str) -> String {
    format!(
        "<!doctype html><html lang=\"{lang}\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"{csp}\"><meta name=\"referrer\" content=\"no-referrer\"><title>{title}</title><script nonce=\"{nonce}\" src=\"{SCHEME}://localhost/kit.js\"></script></head><body><main id=\"page\">{html}</main></body></html>",
        lang = crate::i18n::pick("pt-BR", "en"),
        csp = csp(nonce),
        title = escape(title),
    )
}

fn response(
    status: u16,
    mime: &str,
    body: Vec<u8>,
    csp: Option<String>,
) -> tauri::http::Response<Vec<u8>> {
    let mut builder = tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff");
    if let Some(csp) = csp {
        builder = builder.header("Content-Security-Policy", csp);
    }
    builder.body(body).unwrap_or_default()
}

fn kit(app: &tauri::AppHandle) -> Option<Vec<u8>> {
    if let Some(asset) = app.asset_resolver().get("pagekit.js".into()) {
        return Some(asset.bytes);
    }
    // In development the frontend comes from Vite; the kit is built beside it.
    #[cfg(debug_assertions)]
    {
        let built = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../dist/pagekit.js");
        if let Ok(bytes) = std::fs::read(built) {
            return Some(bytes);
        }
    }
    None
}

/// Serves `borax-page://localhost/<id>` (a page) and `/kit.js` (the kit). Nothing else.
pub fn serve(
    app: &tauri::AppHandle,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    if request.method() != tauri::http::Method::GET {
        return response(405, "text/plain", vec![], None);
    }
    let path = request.uri().path().trim_start_matches('/');
    if path == "kit.js" {
        return match kit(app) {
            Some(bytes) => response(200, "text/javascript; charset=utf-8", bytes, None),
            None => response(404, "text/plain", b"kit indisponivel".to_vec(), None),
        };
    }
    let Ok(id) = path.parse::<i64>() else {
        return response(404, "text/plain", vec![], None);
    };
    let Some(store) = app.try_state::<Store>() else {
        return response(503, "text/plain", vec![], None);
    };
    let page = store.db().ok().and_then(|db| {
        db.query_row("SELECT title,html FROM turn_pages WHERE id=?", [id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .ok()
    });
    let Some((title, html)) = page else {
        return response(404, "text/plain", vec![], None);
    };
    let nonce = nonce();
    response(
        200,
        "text/html; charset=utf-8",
        document(&title, &html, &nonce).into_bytes(),
        Some(csp(&nonce)),
    )
}

/// A turn's shown pages, oldest first.
#[derive(Debug, serde::Serialize, Deserialize, PartialEq)]
pub struct PageRef {
    pub id: i64,
    pub title: String,
}

pub fn list(db: &rusqlite::Connection, turn: i64) -> Result<Vec<PageRef>, rusqlite::Error> {
    let mut q = db.prepare_cached(
        "SELECT id,title FROM turn_pages WHERE turn_id=? AND shown=1 ORDER BY id",
    )?;
    let rows = q.query_map([turn], |r| {
        Ok(PageRef {
            id: r.get(0)?,
            title: r.get(1)?,
        })
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(v: Value) -> JsonObject {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn parses_and_bounds_the_input() {
        let ok = parse(&args(json!({"title": " Fluxo\n", "html": "<p>x</p>"}))).unwrap();
        assert_eq!(
            ok,
            Input {
                title: "Fluxo".into(),
                group: "Fluxo".into(),
                html: "<p>x</p>".into()
            }
        );
        let grouped = parse(&args(json!({"title": "A", "group": "auth", "html": "x"}))).unwrap();
        assert_eq!(grouped.group, "auth");
        for bad in [
            json!({"html": "x"}),
            json!({"title": "", "html": "x"}),
            json!({"title": "A", "html": "  "}),
            json!({"title": "A".repeat(101), "html": "x"}),
            json!({"title": "A", "html": "x".repeat(MAX_HTML + 1)}),
            json!({"title": "A", "html": "x", "dir": "/tmp"}),
            json!({"title": 3, "html": "x"}),
        ] {
            assert!(parse(&args(bad.clone())).is_err(), "{bad}");
        }
    }

    #[test]
    fn finds_fixed_colours_in_values_only() {
        let html = "<style>#bad{color:#ff0000} .a{background: rgb(1,2,3)} .b{color:var(--ink)}</style><div style=\"border-color:#abc\" id=\"fff\">#123456 em texto</div><svg><rect fill=\"oklch(50% 0.1 20)\"/></svg>";
        assert_eq!(
            raw_colours(html),
            vec!["#ff0000", "rgb(1,2,3)", "#abc", "oklch(50% 0.1 20)"]
        );
        assert!(raw_colours(
            "<style>.x{color:var(--accent)}</style><p style=\"margin:4px\">#fff</p>"
        )
        .is_empty());
    }

    #[test]
    fn flags_scripts_but_not_kit_blocks() {
        assert!(
            source_issues("<script type=\"application/json\" data-kit=\"chart\">{}</script>")
                .is_empty()
        );
        assert!(source_issues("<script>alert(1)</script>")[0].contains("não rodam"));
    }

    #[test]
    fn document_runs_only_the_kit() {
        let doc = document("A <b>", "<script>alert(1)</script>", "abc");
        let head = &doc[..doc.find("<body>").unwrap()];
        assert!(head.contains("script-src 'nonce-abc'"));
        assert!(head.contains("connect-src 'none'"));
        assert!(head.contains("<script nonce=\"abc\" src=\"borax-page://localhost/kit.js\">"));
        assert!(head.contains("<title>A &lt;b&gt;</title>"));
        assert!(head.find("Content-Security-Policy").unwrap() < head.find("<script").unwrap());
        assert_ne!(nonce(), nonce());
        assert_eq!(nonce().len(), 32);
    }

    #[test]
    fn report_is_bounded() {
        let r = Report {
            errors: vec!["e".repeat(1000); 30],
            issues: vec![],
        }
        .trimmed();
        assert_eq!(r.errors.len(), MAX_REPORT);
        assert_eq!(r.errors[0].chars().count(), MAX_LINE + 1);
    }

    #[test]
    fn pages_are_listed_per_turn_and_hold_back_once() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("db")).unwrap();
        let db = store.db().unwrap();
        db.execute_batch(
            "INSERT INTO projects(id,name,path) VALUES (1,'p','/p');
             INSERT INTO sessions(id,project_id,working_directory,agent,title) VALUES (1,1,'/p','claude','t');
             INSERT INTO turns(id,session_id,prompt,blocks,status) VALUES (7,1,'x','[]','running');
             INSERT INTO turn_pages(turn_id,grp,title,html,shown,created_at) VALUES (7,'g','Oculta','<p>',0,0),(7,'g','Vista','<p>',1,0);",
        )
        .unwrap();
        assert_eq!(
            list(&db, 7).unwrap(),
            vec![PageRef {
                id: 2,
                title: "Vista".into()
            }]
        );
        assert!(list(&db, 8).unwrap().is_empty());
    }

    #[test]
    fn a_page_with_lesser_problems_is_held_back_only_once() {
        let mut held = HashSet::new();
        assert!(hold(&mut held, "g", false));
        assert!(!hold(&mut held, "g", false));
        assert!(
            hold(&mut held, "g", true),
            "a broken page is always held back"
        );
        assert!(hold(&mut held, "outro", false));
    }
}
