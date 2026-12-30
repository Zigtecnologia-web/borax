use super::questions::{Answers, Choice, Field};
use super::{json, pretty, Request, Step, Turn, Value};
use std::process::Command;

impl super::PermissionMode {
    pub(super) fn claude_name(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::AcceptEdits => "acceptEdits",
            Self::Plan => "plan",
            _ => "default",
        }
    }
}
pub(super) fn change_mode(id: &str, mode: super::PermissionMode) -> Value {
    json!({"type":"control_request","request_id":id,"request":{"subtype":"set_permission_mode","mode":mode.claude_name()}})
}
/// Versões antigas recusam opções desconhecidas: consulta a ajuda uma vez
/// por executável antes de usar --system-prompt-snapshot.
fn supports_snapshot_flag(program: &std::ffi::OsStr) -> bool {
    use std::{collections::HashMap, path::PathBuf, sync::Mutex};
    static CACHE: Mutex<Option<HashMap<PathBuf, bool>>> = Mutex::new(None);
    let key = PathBuf::from(program);
    if let Some(known) = CACHE
        .lock()
        .ok()
        .and_then(|c| c.as_ref()?.get(&key).copied())
    {
        return known;
    }
    let supported = Command::new(program)
        .arg("--help")
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()
        .filter(|out| out.status.success())
        .is_some_and(|out| help_lists_snapshot(&String::from_utf8_lossy(&out.stdout)));
    if let Ok(mut cache) = CACHE.lock() {
        cache
            .get_or_insert_with(HashMap::new)
            .insert(key, supported);
    }
    supported
}

pub(super) fn help_lists_snapshot(help: &str) -> bool {
    help.contains("--system-prompt-snapshot")
}

use super::{activity, Action, Phase};
impl Turn {
    pub(super) fn start_claude(&self, cmd: &mut Command) -> Value {
        cmd.args([
            "-p",
            "--verbose",
            "--output-format",
            "stream-json",
            "--input-format",
            "stream-json",
            "--include-partial-messages",
            "--permission-prompt-tool",
            "stdio",
            "--permission-mode",
            self.mode.claude_name(),
        ]);
        if self.summary_only {
            cmd.args([
                "--tools",
                "",
                "--no-session-persistence",
                "--strict-mcp-config",
                "--mcp-config",
                r#"{"mcpServers":{}}"#,
            ]);
        }
        if let Some(model) = &self.selected_model {
            cmd.arg("--model").arg(model);
        }
        // Acrescenta ao prompt de sistema padrão, sem substituir CLAUDE.md
        // nem configurações do usuário.
        if let Some(text) = &self.instructions {
            // O Claude Code grava o prompt de sistema na primeira mensagem e o
            // reutiliza ao retomar, ignorando texto novo. Sem o snapshot, o
            // pedido também vale em conversas iniciadas antes de ligar a voz.
            if supports_snapshot_flag(cmd.get_program()) {
                cmd.args(["--system-prompt-snapshot", "off"]);
            }
            cmd.arg("--append-system-prompt").arg(text);
        }
        if let Some(id) = &self.external {
            cmd.args(["--resume", id]);
        }
        let content = if self.images.is_empty() {
            json!(self.prompt)
        } else {
            let mut blocks:Vec<_>=self.images.iter().map(|image|json!({"type":"image","source":{"type":"base64","media_type":image.mime,"data":image.data}})).collect();
            blocks.push(json!({"type":"text","text":self.prompt}));
            Value::Array(blocks)
        };
        json!({"type":"user","message":{"role":"user","content":content}})
    }
    fn sample_claude(&mut self, usage: &Value, model: Option<&str>) {
        let Some(input) = usage["input_tokens"].as_u64() else {
            return;
        };
        let Some(model) = model.or(self.model.as_deref()) else {
            return;
        };
        let used = [
            "cache_creation_input_tokens",
            "cache_read_input_tokens",
            "output_tokens",
        ]
        .iter()
        .fold(input, |n, k| {
            n.saturating_add(usage[*k].as_u64().unwrap_or(0))
        });
        if used > 0 {
            self.claude_usage = Some((model.to_owned(), used));
            self.pending_bytes = 0;
        }
    }
    pub(super) fn claude(&mut self, v: Value) -> Result<Step, String> {
        if self.claude_workers(&v) {
            return Ok(Step::Continue);
        }
        match v["type"].as_str().unwrap_or_default() {
            "system" if v["subtype"] == "init" => {
                self.external = v["session_id"]
                    .as_str()
                    .map(str::to_owned)
                    .or_else(|| self.external.clone());
                self.model = v["model"].as_str().map(str::to_owned);
            }
            "system" if v["subtype"] == "compact_boundary" => {
                self.compacted = true;
                self.claude_usage = None;
                self.pending_bytes = 0;
                self.context = None;
            }
            "stream_event" => {
                let event = &v["event"];
                if v["parent_tool_use_id"].is_null() {
                    match event["type"].as_str() {
                        Some("message_start") => self.sample_claude(
                            &event["message"]["usage"],
                            event["message"]["model"].as_str(),
                        ),
                        Some("message_delta") => self.sample_claude(&event["usage"], None),
                        Some("content_block_delta") => {
                            if let Some(piece) = event["delta"]["partial_json"]
                                .as_str()
                                .or(event["delta"]["thinking"].as_str())
                            {
                                self.pending_bytes += piece.len() as u64;
                            }
                        }
                        _ => {}
                    }
                }
                let delta = &event["delta"];
                if delta["type"] == "text_delta" {
                    if let Some(part) = delta["text"].as_str() {
                        self.delta(part)
                    }
                }
            }
            "assistant" | "user" => {
                if v["type"] == "assistant" && v["parent_tool_use_id"].is_null() {
                    self.sample_claude(&v["message"]["usage"], v["message"]["model"].as_str());
                }
                if let Some(items) = v["message"]["content"].as_array() {
                    for item in items {
                        match item["type"].as_str().unwrap_or_default() {
                            "image" if v["type"] == "assistant" => {
                                self.outputs.encoded(&item["source"]["data"]);
                            }
                            "text" if v["type"] == "assistant" => {
                                self.complete(item["text"].as_str().unwrap_or_default())
                            }
                            "tool_use" | "server_tool_use" => self.file_activity(
                                item,
                                activity::claude(item),
                                Phase::Start,
                                format!(
                                    "{}\n{}",
                                    item["name"].as_str().unwrap_or("Ferramenta"),
                                    pretty(&item["input"])
                                ),
                            ),
                            "tool_result" | "web_search_tool_result" | "web_fetch_tool_result" => {
                                let mut content = item["content"].clone();
                                self.outputs.content(&mut content, item["is_error"] != true);
                                self.activity(
                                    item["tool_use_id"].as_str(),
                                    Action::Tool,
                                    if item["is_error"] == true {
                                        Phase::Failed
                                    } else {
                                        Phase::Done
                                    },
                                    format!("Resultado da ferramenta\n{}", pretty(&content)),
                                )
                            }
                            _ => {}
                        }
                    }
                }
            }
            "control_request" => {
                let r = &v["request"];
                if r["subtype"] == "elicitation" {
                    return self.elicit(
                        v["request_id"].clone(),
                        super::elicitation::Ask {
                            server: r["mcp_server_name"].as_str().unwrap_or("MCP"),
                            message: r["message"].as_str().unwrap_or_default(),
                            url: (r["mode"] == "url")
                                .then(|| r["url"].as_str().unwrap_or_default()),
                            schema: &r["requested_schema"],
                        },
                    );
                }
                if r["subtype"] != "can_use_tool" {
                    return Err(
                        "Interação do Claude não suportada. A solicitação não foi autorizada."
                            .into(),
                    );
                }
                // Leaving plan mode would run the plan in this same turn. The
                // person approves it in BÓRAX instead, as a new message (ADR 050).
                if self.mode == super::PermissionMode::Plan && r["tool_name"] == "ExitPlanMode" {
                    self.complete("");
                    if let Some(plan) = r["input"]["plan"].as_str().filter(|p| !p.trim().is_empty())
                    {
                        self.add("plan", plan.to_owned());
                    }
                    return Ok(Step::Write(json!({"type":"control_response","response":{
                    "subtype":"success","request_id":v["request_id"],"response":{
                        "behavior":"deny",
                        "message":"O BÓRAX vai mostrar este plano para a pessoa aprovar. Encerre o turno agora, sem executar nada e sem repetir o plano."
                    }}})));
                }
                if r["tool_name"] == "AskUserQuestion" {
                    #[derive(serde::Deserialize)]
                    #[serde(rename_all = "camelCase")]
                    struct Question {
                        question: String,
                        options: Vec<Choice>,
                        #[serde(default)]
                        multi_select: bool,
                        #[serde(default)]
                        is_secret: bool,
                    }
                    let items: Vec<Question> =
                        serde_json::from_value(r["input"]["questions"].clone())
                            .map_err(|_| "Perguntas inválidas.")?;
                    if items.iter().any(|q| q.is_secret) {
                        return Err("Campos secretos não são aceitos.".into());
                    }
                    let fields = items
                        .into_iter()
                        .map(|q| {
                            Field::new(
                                q.question.clone(),
                                q.question,
                                q.options,
                                q.multi_select,
                                true,
                            )
                        })
                        .collect();
                    return self.ask(v["request_id"].clone(), r["input"].clone(), fields);
                }
                let mut req = Request::new(v["request_id"].clone(), pretty(r));
                req.input = r["input"].clone();
                req.action_id = r["tool_use_id"].as_str().map(str::to_owned);
                if let Some((server, tool)) = r["tool_name"]
                    .as_str()
                    .and_then(|name| name.strip_prefix("mcp__")?.split_once("__"))
                {
                    req.card = Some(super::card::Card::tool(
                        server,
                        None,
                        Some(tool),
                        &r["input"],
                    ));
                    req.tool = Some((server.to_owned(), tool.to_owned()));
                } else if let Some(name) = r["tool_name"].as_str() {
                    req.card = Some(super::card::Card::claude(name, r));
                }
                return self.request(req);
            }
            "control_cancel_request" => {
                self.withdraw(&v["request_id"]);
            }
            "result" => {
                if v["is_error"] == true || v["subtype"] != "success" {
                    return Err(v["result"]
                        .as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| format!("Claude Code · {}", pretty(&v["errors"]))));
                }
                if let Some((model, used)) = &self.claude_usage {
                    let models = &v["modelUsage"];
                    let limit = models[model]["contextWindow"].as_u64().or_else(|| {
                        models
                            .as_object()?
                            .values()
                            .find(|m| m["canonicalModel"] == model.as_str())?["contextWindow"]
                            .as_u64()
                    });
                    if let Some(limit) = limit.filter(|n| *n > 0 && *used > 0) {
                        self.context = Some((*used, limit))
                    }
                }
                self.finish_compaction()?;
                if !self.blocks.iter().any(|b| b.kind == "assistant") {
                    self.complete(v["result"].as_str().unwrap_or_default())
                }
                return Ok(Step::Done);
            }
            _ => {}
        }
        Ok(Step::Continue)
    }
}
pub(super) fn answer(req: Request, allow: bool) -> Value {
    let response = if allow {
        json!({"behavior":"allow","updatedInput":req.input})
    } else {
        json!({"behavior":"deny","message":"O usuário recusou a operação."})
    };
    json!({"type":"control_response","response":{"subtype":"success","request_id":req.id,"response":response}})
}

pub(super) fn reply(mut req: Request, fields: Vec<Field>, answers: Option<Answers>) -> Value {
    let answered = answers.is_some();
    if let Some(values) = answers {
        req.input["answers"] = Value::Object(
            fields
                .into_iter()
                .zip(values)
                .map(|(f, v)| (f.id, Value::String(v.join(", "))))
                .collect(),
        );
    }
    answer(req, answered)
}
