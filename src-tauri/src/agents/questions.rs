use super::{claude, codex, Agent, Step, Turn, Value};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Choice {
    label: String,
    #[serde(default)]
    description: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Field {
    pub id: String,
    pub label: String,
    pub options: Vec<Choice>,
    pub multiple: bool,
    pub custom: bool,
}

pub type Answers = Vec<Vec<String>>;
const INVALID: &str = "Perguntas inválidas ou incompatíveis.";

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
        }
    }
    fn valid(&self) -> bool {
        let mut seen = HashSet::new();
        !self.id.trim().is_empty()
            && self.id.len() <= 4096
            && !self.label.trim().is_empty()
            && self.label.len() <= 4096
            && self.options.len() <= 32
            && (self.custom || !self.options.is_empty())
            && self.options.iter().all(|o| {
                !o.label.trim().is_empty()
                    && o.label.len() <= 2048
                    && o.description.len() <= 4096
                    && seen.insert(&o.label)
            })
    }
}

pub fn valid_answers(fields: &[Field], answers: &Answers) -> bool {
    !fields.is_empty()
        && fields.len() <= 16
        && answers.len() == fields.len()
        && fields.iter().zip(answers).all(|(field, values)| {
            let mut seen = HashSet::new();
            let mut custom = 0;
            !values.is_empty()
                && values.len() <= 33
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
        let mut seen = HashSet::new();
        if fields.is_empty()
            || fields.len() > 16
            || !fields.iter().all(|f| f.valid() && seen.insert(&f.id))
        {
            return Err(INVALID.into());
        }
        let step = self.request(id, "Perguntas".into(), input)?;
        self.permission.as_mut().unwrap().fields = Some(fields);
        Ok(step)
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
        Some(match self.agent {
            Agent::Claude => claude::reply(req, fields, answers),
            Agent::Codex => codex::reply(req, fields, answers),
        })
    }
}
