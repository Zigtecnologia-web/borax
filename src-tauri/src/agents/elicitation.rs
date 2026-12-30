//! Pedidos de servidores MCP: confirmação, formulário ou link (ADR 117).
use super::{
    card::{self, Card, Style},
    json,
    questions::{Choice, Field, Kind},
    Agent, Phase, Request, Step, Turn, Value,
};

pub(super) struct Ask<'a> {
    pub server: &'a str,
    pub message: &'a str,
    pub url: Option<&'a str>,
    pub schema: &'a Value,
}

pub(super) fn respond(agent: Agent, id: Value, accept: bool, content: Value) -> Value {
    let action = if accept { "accept" } else { "decline" };
    match agent {
        // Sem `_meta.persist`, a autorização vale só para esta chamada.
        Agent::Codex => {
            json!({"id":id,"result":{"action":action,"content":content,"_meta":null}})
        }
        Agent::Claude => {
            let mut result = json!({"action":action});
            if !content.is_null() {
                result["content"] = content;
            }
            json!({"type":"control_response","response":{"subtype":"success","request_id":id,"response":result}})
        }
    }
}

fn secret(text: &str) -> bool {
    let text = text.to_lowercase();
    let compact: String = text.chars().filter(|c| c.is_alphanumeric()).collect();
    [
        "password",
        "passwd",
        "passphrase",
        "senha",
        "secret",
        "segredo",
        "apikey",
        "chavedeapi",
        "accesstoken",
        "credential",
        "credencia",
        "privatekey",
    ]
    .iter()
    .any(|w| compact.contains(w))
        || text
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| matches!(w, "token" | "pin" | "otp" | "cvv" | "cvc"))
}

/// Opções na forma (valor enviado, rótulo exibido).
fn choices(schema: &Value) -> Option<Vec<(String, String)>> {
    if let Some(list) = schema["oneOf"].as_array().or(schema["anyOf"].as_array()) {
        return list
            .iter()
            .map(|o| {
                let value = o["const"].as_str()?;
                Some((value.into(), o["title"].as_str().unwrap_or(value).into()))
            })
            .collect();
    }
    let names = schema["enumNames"].as_array();
    schema["enum"]
        .as_array()?
        .iter()
        .enumerate()
        .map(|(i, v)| {
            let value = v.as_str()?;
            let label = names.and_then(|n| n.get(i)?.as_str()).unwrap_or(value);
            Some((value.into(), label.into()))
        })
        .collect()
}

fn field(id: &str, schema: &Value, required: bool) -> Result<Field, &'static str> {
    const UNKNOWN: &str = "O formulário usa campos que o BÓRAX não reconhece.";
    let title = schema["title"].as_str().unwrap_or(id);
    let hint = schema["description"].as_str().unwrap_or_default();
    if [id, title, hint].iter().any(|t| secret(t)) {
        return Err("O formulário pede senha, chave ou outro segredo.");
    }
    let kind = schema["type"].as_str().ok_or(UNKNOWN)?;
    let multiple = kind == "array";
    let source = if multiple { &schema["items"] } else { schema };
    let has_choices = ["enum", "oneOf", "anyOf"]
        .iter()
        .any(|k| !source[*k].is_null());
    let pairs = match kind {
        "boolean" => vec![
            ("true".into(), "Sim".into()),
            ("false".into(), "Não".into()),
        ],
        "string" if has_choices => choices(source).ok_or(UNKNOWN)?,
        "array" => choices(source).ok_or(UNKNOWN)?,
        "string" | "number" | "integer" => vec![],
        _ => return Err(UNKNOWN),
    };
    let custom = pairs.is_empty() && matches!(kind, "string" | "number" | "integer");
    let mut label = title.to_owned();
    if !hint.is_empty() && hint != title {
        label.push_str(&format!(" · {hint}"));
    }
    let raw = |v: &Value| match v {
        Value::String(s) => Some(s.clone()),
        Value::Bool(_) | Value::Number(_) => Some(v.to_string()),
        _ => None,
    };
    let initial: Vec<String> = match &schema["default"] {
        Value::Array(list) => list.iter().filter_map(raw).collect(),
        other => raw(other).into_iter().collect(),
    };
    let initial = if custom {
        initial
    } else {
        pairs
            .iter()
            .filter(|(value, _)| initial.contains(value))
            .map(|(_, label)| label.clone())
            .collect()
    };
    let (min, max) = match kind {
        "array" => ("minItems", "maxItems"),
        "string" => ("minLength", "maxLength"),
        _ => ("minimum", "maximum"),
    };
    let (values, labels): (Vec<String>, Vec<String>) = pairs.into_iter().unzip();
    let options = labels.into_iter().map(Choice::plain).collect();
    let mut field = Field::new(id.into(), label, options, multiple, custom);
    field.optional = !required;
    field.initial = initial;
    field.values = values;
    field.min = schema[min].as_f64();
    field.max = schema[max].as_f64();
    field.kind = match (kind, schema["format"].as_str()) {
        ("boolean", _) => Kind::Boolean,
        ("number", _) => Kind::Number,
        ("integer", _) => Kind::Integer,
        ("string", Some("email")) if custom => Kind::Email,
        ("string", Some("uri")) if custom => Kind::Uri,
        ("string", Some("date")) if custom => Kind::Date,
        ("string", Some("date-time")) if custom => Kind::DateTime,
        _ => Kind::Text,
    };
    Ok(field)
}

fn form(schema: &Value) -> Result<Vec<Field>, &'static str> {
    const INVALID: &str = "O formulário é inválido.";
    let fields = schema["properties"].as_object().ok_or(INVALID)?;
    let required: Vec<&str> = schema["required"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    if schema["type"] != "object" || required.iter().any(|r| !fields.contains_key(*r)) {
        return Err(INVALID);
    }
    fields
        .iter()
        .map(|(id, schema)| field(id, schema, required.contains(&id.as_str())))
        .collect()
}

pub(super) fn content(fields: &[Field], answers: &[Vec<String>]) -> Value {
    let map = fields
        .iter()
        .zip(answers)
        .filter(|(_, row)| !row.is_empty())
        .map(|(f, row)| (f.id.clone(), f.value(row)))
        .collect();
    Value::Object(map)
}

impl Turn {
    pub(super) fn elicit(&mut self, id: Value, ask: Ask) -> Result<Step, String> {
        let title = if ask.message.trim().is_empty() {
            "Confirmar este pedido?"
        } else {
            ask.message
        };
        let mut card = Card::new(card::Kind::Tool, title, "Confirmar");
        card.connection = ask.server.into();
        let mut req = Request::new(id, format!("{}\nConexão: {}", card.title, ask.server));
        req.elicitation = true;
        if let Some(address) = ask.url {
            let url = match crate::platform::web_url(address) {
                Ok(url) if url.scheme() == "https" => url,
                _ => return self.refuse(req, ask.server, "O link não é um endereço HTTPS válido."),
            };
            card.kind = card::Kind::Web;
            card.rows
                .push(card::row("Site", Style::Text, url.host_str().unwrap_or("")));
            card.details
                .push(card::row("Endereço", Style::Text, url.as_str()));
            req.detail.push_str(&format!("\n{url}"));
            card.confirm = "Abrir no navegador".into();
            card.link = Some(url.into());
        } else {
            match form(ask.schema) {
                Ok(fields) if fields.is_empty() => {}
                Ok(fields) if super::questions::valid(&fields) => req.fields = Some(fields),
                Ok(_) => {
                    return self.refuse(req, ask.server, "O formulário é inválido ou longo demais.")
                }
                Err(why) => return self.refuse(req, ask.server, why),
            }
        }
        req.card = Some(card);
        self.request(req)
    }
    /// Recusa só o pedido. O turno continua e a conversa explica o motivo.
    fn refuse(&mut self, req: Request, server: &str, why: &str) -> Result<Step, String> {
        self.activity(
            None,
            super::Action::Tool,
            Phase::Denied,
            format!("Pedido de {server} recusado\n{why}"),
        );
        Ok(Step::Write(respond(self.agent, req.id, false, Value::Null)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ask(turn: &mut Turn, url: Option<&str>, schema: Value) -> Step {
        turn.elicit(
            json!(1),
            Ask {
                server: "agenda",
                message: "Dados",
                url,
                schema: &schema,
            },
        )
        .unwrap()
    }
    fn turn(agent: Agent) -> Turn {
        Turn::new(agent, Default::default(), "".into(), None)
    }
    #[test]
    fn forms_keep_types_and_skip_empty_optional_fields() {
        let schema = json!({"type":"object","required":["nome","dias","ok","cor"],"properties":{
            "nome":{"type":"string","minLength":2},
            "dias":{"type":"integer","minimum":1,"maximum":5},
            "ok":{"type":"boolean","default":true},
            "cor":{"type":"string","oneOf":[{"const":"r","title":"Vermelho"},{"const":"b","title":"Azul"}]},
            "tags":{"type":"array","maxItems":1,"items":{"type":"string","enum":["x","y"]}},
            "nota":{"type":"string"}}});
        for agent in [Agent::Codex, Agent::Claude] {
            let mut t = turn(agent);
            ask(&mut t, None, schema.clone());
            let req = t.permission.clone().unwrap();
            let fields = req.fields.unwrap();
            assert!(t.answer(&req.key, true).is_none());
            // A ordem segue o mapa JSON.
            let row = |nome: &str, dias: &str, tags: &[&str]| -> Vec<Vec<String>> {
                fields
                    .iter()
                    .map(|f| match f.id.as_str() {
                        "nome" => vec![nome.to_owned()],
                        "dias" => vec![dias.to_owned()],
                        "ok" => f.initial.clone(),
                        "cor" => vec!["Azul".to_owned()],
                        "tags" => tags.iter().map(|t| t.to_string()).collect(),
                        _ => vec![],
                    })
                    .collect()
            };
            for bad in [
                row("A", "3", &[]),
                row("Ana", "9", &[]),
                row("Ana", "1.5", &[]),
                row("Ana", "3", &["x", "y"]),
            ] {
                assert!(t.reply(&req.key, Some(bad)).is_none());
            }
            let reply = t.reply(&req.key, Some(row("Ana", "3", &["x"]))).unwrap();
            let result = if agent == Agent::Codex {
                &reply["result"]
            } else {
                &reply["response"]["response"]
            };
            assert_eq!(result["action"], "accept");
            assert_eq!(
                result["content"],
                json!({"nome":"Ana","dias":3,"ok":true,"cor":"b","tags":["x"]})
            );
        }
    }
    #[test]
    fn unsafe_or_unknown_requests_are_declined_and_the_turn_continues() {
        let form = |field: Value| json!({"type":"object","properties":{"campo":field}});
        for (url, schema) in [
            (None, form(json!({"type":"string","title":"Senha"}))),
            (
                None,
                form(json!({"type":"string","description":"Your API key"})),
            ),
            (None, form(json!({"type":"object"}))),
            (
                None,
                json!({"type":"object","properties":{},"required":["x"]}),
            ),
            (None, Value::Null),
            (Some("http://example.com"), Value::Null),
            (Some("https://a:b@example.com"), Value::Null),
            (Some("file:///etc/passwd"), Value::Null),
        ] {
            let mut t = turn(Agent::Codex);
            let Step::Write(reply) = ask(&mut t, url, schema) else {
                panic!("Sem resposta ao pedido")
            };
            assert_eq!(reply["result"]["action"], "decline");
            assert!(t.permission.is_none());
            assert_eq!(t.blocks.len(), 1);
        }
    }
    #[test]
    fn links_show_the_address_and_wait() {
        let mut t = turn(Agent::Claude);
        ask(&mut t, Some("https://example.com/login?x=1"), Value::Null);
        let req = t.permission.clone().unwrap();
        let card = req.card.unwrap();
        assert_eq!(card.rows[0].items, ["example.com"]);
        assert_eq!(card.link.as_deref(), Some("https://example.com/login?x=1"));
        let reply = t.answer(&req.key, true).unwrap();
        assert_eq!(reply["response"]["response"], json!({"action":"accept"}));
    }
}
