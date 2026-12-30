//! Traduz um pedido para linguagem comum (ADR 117). O que é técnico fica em
//! `details`, recolhido na tela, para que nada seja autorizado às escondidas.
use super::{pretty, Value};
use serde::Serialize;

#[derive(Debug, Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Mail,
    Draft,
    Command,
    File,
    Web,
    Tool,
}
#[derive(Debug, Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Style {
    Text,
    People,
    Subject,
    Body,
    Html,
    Files,
    Code,
}
#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Row {
    pub label: String,
    pub style: Style,
    pub items: Vec<String>,
}
#[derive(Debug, Serialize, Clone)]
pub struct Card {
    pub kind: Kind,
    pub title: String,
    /// Serviço que receberá o pedido. Vazio para ações do próprio agente.
    pub connection: String,
    pub confirm: String,
    pub remember: bool,
    pub rows: Vec<Row>,
    pub details: Vec<Row>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
}
pub(super) fn row(label: &str, style: Style, value: impl Into<String>) -> Row {
    Row {
        label: label.into(),
        style,
        items: vec![value.into()],
    }
}

/// Separa `gmail_createDraft` em gmail, create e draft.
pub(super) fn words(name: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut lower = false;
    for c in name.chars() {
        if !c.is_alphanumeric() || (c.is_uppercase() && lower) {
            out.push(String::new());
        }
        lower = c.is_lowercase();
        if c.is_alphanumeric() {
            out.last_mut().unwrap().extend(c.to_lowercase());
        }
    }
    out.retain(|w| !w.is_empty());
    out
}
fn mail(words: &[String]) -> bool {
    words.iter().any(|w| w.contains("mail") || w == "outlook")
}
fn capital(text: &str) -> String {
    let mut chars = text.chars();
    chars
        .next()
        .map(|c| c.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}

/// Rótulo de um argumento em linguagem comum.
fn label(key: &str) -> String {
    let words = words(key);
    match words.concat().as_str() {
        "title" => "Título",
        "name" => "Nome",
        "description" | "summary" => "Descrição",
        "query" | "search" => "Pesquisa",
        "to" => "Para",
        "subject" => "Assunto",
        "body" | "message" | "text" | "content" => "Texto",
        "date" => "Data",
        "start" | "starttime" | "startdate" => "Início",
        "end" | "endtime" | "enddate" => "Fim",
        "location" => "Local",
        "attendees" => "Convidados",
        "url" | "link" => "Endereço",
        "path" | "file" | "filepath" | "filename" => "Arquivo",
        "comment" => "Comentário",
        "status" => "Situação",
        "priority" => "Prioridade",
        "project" => "Projeto",
        "importance" => "Importância",
        "savetosentitems" => "Guardar em Enviados",
        _ => return capital(&words.join(" ")),
    }
    .into()
}
/// Valor simples em linguagem comum. Estruturas ficam para os detalhes.
fn plain(value: &Value) -> Option<Vec<String>> {
    Some(match value {
        Value::String(text) => vec![text.clone()],
        Value::Bool(yes) => vec![if *yes { "Sim" } else { "Não" }.into()],
        Value::Number(n) => vec![n.to_string()],
        Value::Array(list) if list.iter().all(|v| v.is_string() || v.is_number()) => {
            list.iter().map(pretty).collect()
        }
        _ => return None,
    })
}
fn empty(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::String(text) => text.trim().is_empty(),
        Value::Array(list) => list.is_empty(),
        Value::Object(map) => map.is_empty(),
        _ => false,
    }
}
fn detail(key: &str, value: &Value) -> Row {
    Row {
        label: label(key),
        style: if plain(value).is_some() {
            Style::Text
        } else {
            Style::Code
        },
        items: plain(value).unwrap_or_else(|| vec![pretty(value)]),
    }
}

/// Uma pessoa como texto, objeto simples ou no formato do Microsoft Graph.
fn person(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str() {
        return Some(text.trim().to_owned());
    }
    let map = value.as_object()?;
    let inner = map.get("emailAddress").unwrap_or(value);
    let address = ["email", "address", "emailAddress", "email_address"]
        .iter()
        .find_map(|k| inner[*k].as_str())?;
    // O endereço aparece sempre, porque o nome pode enganar.
    match ["name", "displayName", "display_name"]
        .iter()
        .find_map(|k| inner[*k].as_str())
        .filter(|n| !n.trim().is_empty() && *n != address)
    {
        Some(name) => Some(format!("{name} <{address}>")),
        None => Some(address.to_owned()),
    }
}
fn people(value: &Value) -> Option<Vec<String>> {
    match value {
        Value::Array(list) => list.iter().map(person).collect(),
        other => person(other).map(|p| vec![p]),
    }
}
fn files(value: &Value) -> Vec<String> {
    let name = |v: &Value| {
        ["name", "filename", "fileName", "file_name", "path"]
            .iter()
            .find_map(|k| v[*k].as_str())
            .or(v.as_str())
            .filter(|n| n.len() <= 300)
            .map(|n| n.rsplit(['/', '\\']).next().unwrap_or(n).to_owned())
            .unwrap_or_else(|| "Arquivo sem nome".into())
    };
    match value {
        Value::Array(list) => list.iter().map(name).collect(),
        other => vec![name(other)],
    }
}
/// Texto da mensagem, direto ou como objeto com `content`.
fn text(key: &str, value: &Value) -> Option<Row> {
    let content = value
        .as_str()
        .or_else(|| value["content"].as_str())
        .or_else(|| value["text"].as_str())?;
    let kind = value["contentType"].as_str().unwrap_or_default();
    let html = key.contains("html")
        || kind.eq_ignore_ascii_case("html")
        || ["</p>", "</div>", "<br", "</html>", "</a>", "</span>"]
            .iter()
            .any(|tag| content.to_lowercase().contains(tag));
    let style = if html { Style::Html } else { Style::Body };
    Some(row("Mensagem", style, content))
}

/// Separa o que a pessoa precisa conferir em um e-mail do que é técnico.
fn mail_rows(args: &serde_json::Map<String, Value>) -> (Vec<Row>, Vec<Row>) {
    let mut rows: Vec<(usize, Row)> = vec![];
    let mut details = vec![];
    for (key, value) in args.iter().filter(|(_, v)| !empty(v)) {
        let name = words(key).concat();
        // O Microsoft Graph coloca o e-mail inteiro dentro de `message`.
        if let Some(inner) = value.as_object().filter(|m| {
            name == "message" && (m.contains_key("toRecipients") || m.contains_key("subject"))
        }) {
            let (more, rest) = mail_rows(inner);
            rows.extend(more.into_iter().map(|r| (order(&r.label), r)));
            details.extend(rest);
            continue;
        }
        let who = match name.as_str() {
            "to" | "recipient" | "recipients" | "torecipients" => Some("Para"),
            "cc" | "ccrecipients" => Some("Cópia"),
            "bcc" | "bccrecipients" => Some("Cópia oculta"),
            "from" | "sender" => Some("De"),
            "replyto" => Some("Responder para"),
            _ => None,
        };
        let known = match name.as_str() {
            _ if who.is_some() => people(value).map(|items| Row {
                label: who.unwrap_or_default().into(),
                style: Style::People,
                items,
            }),
            "subject" => value.as_str().map(|s| row("Assunto", Style::Subject, s)),
            "body" | "message" | "text" | "content" | "comment" | "textcontent" | "textbody"
            | "bodytext" | "htmlcontent" | "htmlbody" | "bodyhtml" | "html" | "bodycontent" => {
                text(&name, value)
            }
            "attachments" | "attachment" | "files" => Some(Row {
                label: "Anexos".into(),
                style: Style::Files,
                items: files(value),
            }),
            // Só o comportamento esperado some da tela.
            "savetosentitems" if *value == true => continue,
            "contenttype" | "bodytype" | "mimetype" => continue,
            _ => None,
        };
        match known {
            Some(row) => rows.push((order(&row.label), row)),
            None if who.is_some() => rows.push((
                0,
                Row {
                    label: who.unwrap_or_default().into(),
                    ..detail(key, value)
                },
            )),
            None => details.push(detail(key, value)),
        }
    }
    rows.sort_by_key(|(order, _)| *order);
    (rows.into_iter().map(|(_, row)| row).collect(), details)
}
fn order(label: &str) -> usize {
    [
        "De",
        "Para",
        "Cópia",
        "Cópia oculta",
        "Responder para",
        "Assunto",
        "Mensagem",
        "Anexos",
    ]
    .iter()
    .position(|l| *l == label)
    .unwrap_or(9)
}

/// Argumentos simples na tela. Identificadores e estruturas nos detalhes.
fn plain_rows(args: &Value) -> (Vec<Row>, Vec<Row>) {
    let Some(map) = args.as_object() else {
        let rest = if empty(args) {
            vec![]
        } else {
            vec![detail("dados", args)]
        };
        return (vec![], rest);
    };
    map.iter()
        .filter(|(_, v)| !empty(v))
        .map(|(key, value)| (key, detail(key, value)))
        .partition::<Vec<_>, _>(|(key, row)| {
            row.style == Style::Text
                && !words(key)
                    .last()
                    .is_some_and(|w| matches!(w.as_str(), "id" | "ids" | "token" | "cursor"))
        })
        .map_rows()
}
trait MapRows {
    fn map_rows(self) -> (Vec<Row>, Vec<Row>);
}
impl MapRows for (Vec<(&String, Row)>, Vec<(&String, Row)>) {
    fn map_rows(self) -> (Vec<Row>, Vec<Row>) {
        let rows = |list: Vec<(&String, Row)>| list.into_iter().map(|(_, row)| row).collect();
        (rows(self.0), rows(self.1))
    }
}

/// `create_event` vira "Criar evento". Sem tradução completa, mantém o nome.
fn action(tool: &str, server: &str) -> String {
    let service = words(server);
    let mut words = words(tool);
    while words.len() > 1 && service.contains(&words[0]) {
        words.remove(0);
    }
    let translated: Option<Vec<&str>> = words
        .iter()
        .map(|w| {
            Some(match w.as_str() {
                "create" => "criar",
                "add" => "adicionar",
                "update" | "edit" => "alterar",
                "delete" | "remove" => "excluir",
                "send" => "enviar",
                "reply" => "responder",
                "forward" => "encaminhar",
                "move" => "mover",
                "search" | "find" => "pesquisar",
                "get" | "read" | "list" | "view" => "consultar",
                "event" => "evento",
                "events" => "eventos",
                "calendar" => "agenda",
                "email" | "mail" => "e-mail",
                "emails" | "mails" => "e-mails",
                "message" => "mensagem",
                "messages" => "mensagens",
                "draft" => "rascunho",
                "drafts" => "rascunhos",
                "label" => "marcador",
                "labels" => "marcadores",
                "comment" => "comentário",
                "file" => "arquivo",
                "files" => "arquivos",
                "page" => "página",
                "pages" => "páginas",
                "issue" | "task" => "tarefa",
                "issues" | "tasks" => "tarefas",
                _ => return None,
            })
        })
        .collect();
    match translated {
        Some(list) if !list.is_empty() => format!("{}?", capital(&list.join(" "))),
        _ => format!("Usar “{}”?", capital(&words.join(" "))),
    }
}

fn service(server: &str, label: Option<&str>) -> String {
    let name = label.unwrap_or(match server {
        "borax_session" => "BÓRAX",
        other => other.strip_prefix("claude_ai_").unwrap_or(other),
    });
    let name = name.replace('_', " ");
    let name = name.trim();
    capital(
        name.strip_suffix(" Email")
            .or(name.strip_suffix(" Mail"))
            .unwrap_or(name),
    )
}

impl Card {
    pub(super) fn new(kind: Kind, title: impl Into<String>, confirm: &str) -> Self {
        Self {
            kind,
            title: title.into(),
            connection: String::new(),
            confirm: confirm.into(),
            remember: false,
            rows: vec![],
            details: vec![],
            link: None,
        }
    }
    /// Ferramenta de uma conexão MCP.
    pub(super) fn tool(server: &str, name: Option<&str>, tool: Option<&str>, args: &Value) -> Self {
        let actions = words(tool.unwrap_or_default());
        let draft = actions.iter().any(|w| w.starts_with("draft"));
        let sends = !draft
            && actions
                .iter()
                .any(|w| w.starts_with("send") || w == "reply" || w == "forward");
        let creates = draft && actions.iter().any(|w| w == "create");
        let about_mail = mail(&actions) || mail(&words(server)) || mail(&words(name.unwrap_or("")));
        let mut card = match args.as_object() {
            Some(map) if about_mail && (sends || creates) => {
                let (rows, details) = mail_rows(map);
                let mut card = if creates {
                    Self::new(Kind::Draft, "Criar este rascunho?", "Criar rascunho")
                } else {
                    Self::new(Kind::Mail, "Enviar este e-mail?", "Enviar e-mail")
                };
                // Sem destinatário legível, a tela não finge conhecer o envio.
                if sends && !rows.iter().any(|r| r.label == "Para") {
                    card.title = action(tool.unwrap_or_default(), server);
                    card.confirm = "Permitir uma vez".into();
                }
                (card.rows, card.details) = (rows, details);
                card
            }
            _ => {
                let title = tool.map_or("Permitir esta ação?".into(), |t| action(t, server));
                let mut card = Self::new(Kind::Tool, title, "Permitir uma vez");
                (card.rows, card.details) = plain_rows(args);
                card
            }
        };
        card.connection = service(server, name);
        card.remember = tool.is_some_and(super::consent::low_risk);
        card
    }
    /// Ferramentas próprias do Claude Code.
    pub(super) fn claude(name: &str, request: &Value) -> Self {
        let input = &request["input"];
        let (kind, title, confirm, shown): (_, _, _, &[(&str, &str, Style)]) = match name {
            "Bash" | "PowerShell" => (
                Kind::Command,
                "Executar este comando?".into(),
                "Executar",
                &[("command", "Comando", Style::Code)],
            ),
            "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => (
                Kind::File,
                "Alterar este arquivo?".into(),
                "Permitir alteração",
                &[
                    ("file_path", "Arquivo", Style::Text),
                    ("notebook_path", "Arquivo", Style::Text),
                ],
            ),
            "Read" => (
                Kind::File,
                "Ler este arquivo?".into(),
                "Permitir leitura",
                &[("file_path", "Arquivo", Style::Text)],
            ),
            "WebFetch" => (
                Kind::Web,
                "Consultar esta página?".into(),
                "Permitir consulta",
                &[("url", "Endereço", Style::Text)],
            ),
            "WebSearch" => (
                Kind::Web,
                "Pesquisar na internet?".into(),
                "Permitir pesquisa",
                &[("query", "Pesquisa", Style::Text)],
            ),
            _ => (Kind::Tool, action(name, ""), "Permitir uma vez", &[]),
        };
        let mut card = Self::new(kind, title, confirm);
        for (key, label, style) in shown {
            if let Some(value) = input[*key].as_str() {
                card.rows.push(row(label, *style, value));
            }
        }
        let known = |key: &str| {
            shown
                .iter()
                .any(|(k, ..)| *k == key && input[*k].is_string())
        };
        if shown.is_empty() {
            (card.rows, card.details) = plain_rows(input);
        } else if let Some(map) = input.as_object() {
            card.details = map
                .iter()
                .filter(|(k, v)| !known(k) && !empty(v))
                .map(|(k, v)| detail(k, v))
                .collect();
        }
        for (key, label) in [("blocked_path", "Local"), ("decision_reason", "Motivo")] {
            if let Some(value) = request[key].as_str().filter(|v| !v.is_empty()) {
                card.details.push(row(label, Style::Text, value));
            }
        }
        card
    }
    /// Comandos e alterações de arquivo do Codex.
    pub(super) fn codex(method: &str, p: &Value) -> Self {
        let network = &p["networkApprovalContext"]["host"];
        let mut card = if method.contains("fileChange") {
            Self::new(
                Kind::File,
                "Alterar arquivos do projeto?",
                "Permitir alteração",
            )
        } else if network.is_string() {
            Self::new(Kind::Web, "Permitir acesso à internet?", "Permitir uma vez")
        } else {
            Self::new(Kind::Command, "Executar este comando?", "Executar")
        };
        for (value, label, style) in [
            (network, "Site", Style::Text),
            (&p["command"], "Comando", Style::Code),
            (&p["grantRoot"], "Acesso a toda a pasta", Style::Text),
            (&p["reason"], "Motivo", Style::Text),
        ] {
            if let Some(value) = value.as_str().filter(|v| !v.is_empty()) {
                card.rows.push(row(label, style, value));
            }
        }
        if let Some(cwd) = p["cwd"].as_str() {
            card.details.push(row("Pasta", Style::Text, cwd));
        }
        card
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn labels(rows: &[Row]) -> Vec<&str> {
        rows.iter().map(|r| r.label.as_str()).collect()
    }
    #[test]
    fn outlook_mail_has_no_technical_text() {
        let args = json!({"to":[{"email":"ana@example.com"},{"email":"bia@example.com","name":"Bia"}],"cc":[],"subject":"Oi","text_content":"Olá","save_to_sent_items":true});
        let card = Card::tool(
            "codex_apps",
            Some("Microsoft Outlook Email"),
            Some("microsoft_outlook_email_send_email"),
            &args,
        );
        assert_eq!(card.kind, Kind::Mail);
        assert_eq!(card.connection, "Microsoft Outlook");
        assert_eq!(labels(&card.rows), ["Para", "Assunto", "Mensagem"]);
        assert_eq!(
            card.rows[0].items,
            ["ana@example.com", "Bia <bia@example.com>"]
        );
        assert!(card.details.is_empty());
        assert!(!card.remember);
    }
    #[test]
    fn graph_mail_and_unusual_options_are_not_lost() {
        let args = json!({"message":{"subject":"Oi","body":{"contentType":"HTML","content":"<p>Olá</p>"},"toRecipients":[{"emailAddress":{"address":"ana@example.com"}}],"bccRecipients":[{"emailAddress":{"address":"x@example.com"}}],"attachments":[{"name":"a.pdf","contentBytes":"AAAA"}]},"saveToSentItems":false,"trackingId":"t"});
        let card = Card::tool("outlook", None, Some("send_mail"), &args);
        assert_eq!(
            labels(&card.rows),
            ["Para", "Cópia oculta", "Assunto", "Mensagem", "Anexos"]
        );
        assert_eq!(card.rows[3].style, Style::Html);
        assert_eq!(card.rows[4].items, ["a.pdf"]);
        assert_eq!(
            labels(&card.details),
            ["Guardar em Enviados", "Tracking id"]
        );
        assert_eq!(card.details[0].items, ["Não"]);
        // Um destinatário em formato desconhecido continua visível.
        let odd = Card::tool("mail", None, Some("send_email"), &json!({"to":{"group":7}}));
        assert_eq!(labels(&odd.rows), ["Para"]);
        assert!(odd.rows[0].items[0].contains('7'));
    }
    #[test]
    fn other_requests_use_plain_language() {
        let draft = Card::tool(
            "gmail",
            None,
            Some("create_draft"),
            &json!({"subject":"Oi"}),
        );
        assert_eq!((draft.kind, draft.remember), (Kind::Draft, true));
        let event = json!({"title":"Reunião","notify":true,"calendar_id":"c1","rule":{"a":1}});
        let card = Card::tool("agenda", None, Some("create_event"), &event);
        assert_eq!(
            (card.title.as_str(), card.connection.as_str()),
            ("Criar evento?", "Agenda")
        );
        assert_eq!(labels(&card.rows), ["Notify", "Título"]);
        assert_eq!(card.rows[0].items, ["Sim"]);
        assert_eq!(card.details.len(), 2);
        let order = Card::tool("loja", None, Some("send_order"), &json!({"to":"x"}));
        assert_eq!(
            (order.title.as_str(), order.confirm.as_str()),
            ("Usar “Send order”?", "Permitir uma vez")
        );
        let bash = Card::claude("Bash", &json!({"input":{"command":"ls","timeout":5}}));
        assert_eq!(
            (bash.kind, bash.rows[0].items[0].as_str()),
            (Kind::Command, "ls")
        );
        assert_eq!(bash.details.len(), 1);
        let codex = Card::codex(
            "item/commandExecution/requestApproval",
            &json!({"command":"curl x","networkApprovalContext":{"host":"example.com"},"cwd":"/p"}),
        );
        assert_eq!(labels(&codex.rows), ["Site", "Comando"]);
    }
}
