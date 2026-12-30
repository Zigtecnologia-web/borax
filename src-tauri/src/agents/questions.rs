use super::{claude, codex, elicitation, Agent, Request, Step, Turn, Value};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Choice {
    label: String,
    #[serde(default)]
    description: String,
}

impl Choice {
    pub fn plain(label: String) -> Self {
        Self {
            label,
            description: String::new(),
        }
    }
}

/// Formato pedido por um formulário MCP. Perguntas dos agentes usam Text.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    #[default]
    Text,
    Email,
    Uri,
    Date,
    DateTime,
    Number,
    Integer,
    Boolean,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Field {
    pub id: String,
    pub label: String,
    pub options: Vec<Choice>,
    pub multiple: bool,
    pub custom: bool,
    #[serde(default)]
    pub optional: bool,
    #[serde(default)]
    pub kind: Kind,
    /// Sugestão do servidor, que a pessoa pode mudar.
    #[serde(default)]
    pub initial: Vec<String>,
    /// Limites do valor, do tamanho do texto ou da quantidade de opções.
    #[serde(default)]
    pub min: Option<f64>,
    #[serde(default)]
    pub max: Option<f64>,
    /// Valores enviados no lugar dos rótulos, na ordem das opções.
    #[serde(default)]
    pub values: Vec<String>,
}

pub type Answers = Vec<Vec<String>>;
const INVALID: &str = "Perguntas inválidas ou incompatíveis.";

/// Datas RFC 3339, no mesmo formato aceito pelo TOML.
fn date(text: &str) -> Option<toml::value::Datetime> {
    text.parse().ok()
}

impl Field {
    pub fn new(
        id: String,
        label: String,
        options: Vec<Choice>,
        multiple: bool,
        custom: bool,
    ) -> Self {
        Self {
            id,
            label,
            options,
            multiple,
            custom,
            optional: false,
            kind: Kind::Text,
            initial: vec![],
            min: None,
            max: None,
            values: vec![],
        }
    }
    fn within(&self, n: f64) -> bool {
        self.min.is_none_or(|min| n >= min) && self.max.is_none_or(|max| n <= max)
    }
    fn accepts(&self, row: &[String]) -> bool {
        if self.multiple {
            return self.within(row.len() as f64);
        }
        let Some(text) = row.first().filter(|_| self.custom) else {
            return true;
        };
        match self.kind {
            Kind::Number => text
                .parse::<f64>()
                .is_ok_and(|n| n.is_finite() && self.within(n)),
            Kind::Integer => text.parse::<i64>().is_ok_and(|n| self.within(n as f64)),
            kind => {
                self.within(text.chars().count() as f64)
                    && match kind {
                        Kind::Email => {
                            text.split_once('@').is_some_and(|(a, b)| {
                                !a.is_empty() && !b.is_empty() && !b.contains('@')
                            }) && !text.contains(char::is_whitespace)
                        }
                        Kind::Uri => url::Url::parse(text).is_ok(),
                        Kind::Date => {
                            date(text).is_some_and(|d| d.date.is_some() && d.time.is_none())
                        }
                        Kind::DateTime => {
                            date(text).is_some_and(|d| d.date.is_some() && d.offset.is_some())
                        }
                        _ => true,
                    }
            }
        }
    }
    /// Converte uma resposta já validada para o tipo pedido.
    pub(super) fn value(&self, row: &[String]) -> Value {
        let raw = |text: &String| {
            self.options
                .iter()
                .position(|o| o.label == *text)
                .and_then(|i| self.values.get(i))
                .unwrap_or(text)
                .clone()
        };
        if self.multiple {
            return row.iter().map(raw).collect();
        }
        let text = row.first().map(raw).unwrap_or_default();
        match self.kind {
            Kind::Boolean => Value::Bool(text == "true"),
            Kind::Integer => text.parse::<i64>().map_or(Value::Null, Value::from),
            Kind::Number => text.parse::<f64>().map_or(Value::Null, Value::from),
            _ => Value::String(text),
        }
    }
    fn valid(&self) -> bool {
        let mut seen = HashSet::new();
        !self.id.trim().is_empty()
            && self.id.len() <= 4096
            && !self.label.trim().is_empty()
            && self.label.len() <= 4096
            && self.options.len() <= 100
            && (self.custom || !self.options.is_empty())
            && self.options.iter().all(|o| {
                !o.label.trim().is_empty()
                    && o.label.len() <= 2048
                    && o.description.len() <= 4096
                    && seen.insert(&o.label)
            })
    }
}

pub(super) fn valid(fields: &[Field]) -> bool {
    let mut seen = HashSet::new();
    !fields.is_empty()
        && fields.len() <= 16
        && fields.iter().all(|f| f.valid() && seen.insert(&f.id))
}

pub fn valid_answers(fields: &[Field], answers: &Answers) -> bool {
    !fields.is_empty()
        && fields.len() <= 16
        && answers.len() == fields.len()
        && fields.iter().zip(answers).all(|(field, values)| {
            let mut seen = HashSet::new();
            let mut custom = 0;
            if values.is_empty() {
                return field.optional;
            }
            values.len() <= 101
                && field.accepts(values)
                && (field.multiple || values.len() == 1)
                && values.iter().all(|v| {
                    if !field.options.iter().any(|o| o.label == *v) {
                        custom += 1;
                    }
                    !v.trim().is_empty()
                        && v.len() <= 8192
                        && !v.contains('\0')
                        && seen.insert(v)
                        && custom <= usize::from(field.custom)
                })
        })
}

impl Turn {
    pub(super) fn ask(
        &mut self,
        id: Value,
        input: Value,
        fields: Vec<Field>,
    ) -> Result<Step, String> {
        if !valid(&fields) {
            return Err(INVALID.into());
        }
        let mut req = Request::new(id, "Perguntas".into());
        req.input = input;
        req.fields = Some(fields);
        self.request(req)
    }
    pub(super) fn reply(&mut self, key: &str, answers: Option<Answers>) -> Option<Value> {
        let pending = self.permission.as_ref()?;
        let fields = pending.fields.as_ref()?;
        if pending.key != key || answers.as_ref().is_some_and(|a| !valid_answers(fields, a)) {
            return None;
        }
        let mut req = self.permission.take()?;
        let fields = req.fields.take()?;
        self.activity(
            None,
            super::Action::Tool,
            super::Phase::Notice,
            if answers.is_some() {
                "Perguntas respondidas"
            } else {
                "Perguntas recusadas"
            }
            .into(),
        );
        self.next_request();
        if req.elicitation {
            let content = answers
                .as_ref()
                .map_or(Value::Null, |a| elicitation::content(&fields, a));
            return Some(elicitation::respond(
                self.agent,
                req.id,
                answers.is_some(),
                content,
            ));
        }
        Some(match self.agent {
            Agent::Claude => claude::reply(req, fields, answers),
            Agent::Codex => codex::reply(req, fields, answers),
        })
    }
}
