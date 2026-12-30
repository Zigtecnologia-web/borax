use super::questions::{Answers, Choice, Field};
use super::{json, pretty, Request, Step, Turn, Value};
use std::process::Command;

/// developerInstructions de thread/start e thread/resume tem precedência
/// sobre developer_instructions do config.toml. Para não descartar o valor do
/// usuário, ele vem primeiro e o texto do BÓRAX é acrescentado.
pub(super) fn developer_instructions(user: Option<&str>, extra: &str) -> String {
    match user.map(str::trim).filter(|u| !u.is_empty()) {
        Some(user) => format!("{user}\n\n{extra}"),
        None => extra.to_owned(),
    }
}

fn codex_home() -> Option<std::path::PathBuf> {
    std::env::var_os("CODEX_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| crate::os::home().map(|h| h.join(".codex")))
}
fn user_developer_instructions() -> Option<String> {
    let home = codex_home()?;
    let raw = std::fs::read_to_string(home.join("config.toml")).ok()?;
    let config: toml::Table = raw.parse().ok()?;
    config
        .get("developer_instructions")?
        .as_str()
        .map(str::to_owned)
}

use super::{activity, Action, Phase};
impl Turn {
    /// O Codex usa o mesmo método para aprovar ferramentas e para repassar
    /// pedidos dos servidores. `codex_approval_kind` identifica as aprovações.
    fn elicitation(&mut self, id: Value, p: &Value) -> Result<Step, String> {
        let server = p["serverName"].as_str().unwrap_or("MCP");
        let message = p["message"].as_str().unwrap_or_default();
        let meta = &p["_meta"];
        if meta["codex_approval_kind"] != "mcp_tool_call" {
            return self.elicit(
                id,
                super::elicitation::Ask {
                    server,
                    message,
                    url: (p["mode"] == "url").then(|| p["url"].as_str().unwrap_or_default()),
                    schema: &p["requestedSchema"],
                },
            );
        }
        let args = &meta["tool_params"];
        // O pedido não traz o nome da ferramenta. Ele vem da chamada em
        // andamento com os mesmos argumentos, se não houver ambiguidade.
        let same: Vec<_> = self
            .calls
            .iter()
            .filter(|(_, c)| c["server"] == server && c["arguments"] == *args)
            .collect();
        let tool = same
            .first()
            .filter(|(_, c)| same.iter().all(|(_, o)| o["tool"] == c["tool"]))
            .and_then(|(_, c)| c["tool"].as_str())
            .map(str::to_owned);
        let action = (same.len() == 1).then(|| same[0].0.clone());
        let mut req = Request::new(id, format!("{message}\nConexão: {server}"));
        if !args.is_null() {
            req.detail.push_str(&format!("\n{}", pretty(args)));
        }
        req.elicitation = true;
        req.action_id = action;
        req.card = Some(super::card::Card::tool(
            server,
            meta["connector_name"].as_str(),
            tool.as_deref(),
            args,
        ));
        req.tool = tool.map(|tool| (server.to_owned(), tool));
        self.request(req)
    }
    fn start_input(&self, id: &str, skills: Vec<Value>) -> Result<Step, String> {
        let mut input = vec![json!({"type":"text","text":self.prompt})];
        input.extend(skills);
        input.extend(self.images.iter().map(|image|json!({"type":"image","url":format!("data:{};base64,{}",image.mime,image.data)})));
        let mut params = json!({"threadId":id,"input":input});
        if let Some(model) = &self.selected_model {
            params["model"] = json!(model);
        }
        Ok(Step::Write(
            json!({"id":4,"method":"turn/start","params":params}),
        ))
    }
    pub(super) fn start_codex(&self, cmd: &mut Command) -> Value {
        cmd.args(["app-server", "--listen", "stdio://"]);
        json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"dev_studio","title":"BÓRAX","version":env!("CARGO_PKG_VERSION")}}})
    }
    fn codex_thread(&self, default: Option<&str>) -> Value {
        let sandbox = if self.mode == super::PermissionMode::WorkspaceWrite {
            "workspace-write"
        } else {
            "read-only"
        };
        // A planning turn never escalates: commands that need writes fail instead of asking.
        let approval = if self.mode == super::PermissionMode::Plan {
            "never"
        } else {
            "on-request"
        };
        let mut params = json!({"cwd":self.cwd,"sandbox":sandbox,"approvalPolicy":approval});
        if self.summary_only {
            params["ephemeral"] = json!(true);
            params["approvalPolicy"] = json!("never");
            params["config"] = json!({"features.shell_tool":false,"features.multi_agent":false,"web_search":"disabled"});
        }
        if let Some(model) = self.selected_model.as_deref().or(default) {
            params["model"] = json!(model);
        }
        if let Some(text) = &self.instructions {
            params["developerInstructions"] = json!(developer_instructions(
                user_developer_instructions().as_deref(),
                text
            ));
        }
        let action = if let Some(id) = &self.external {
            params["threadId"] = Value::from(id.as_str());
            "thread/resume"
        } else {
            "thread/start"
        };
        json!({"id":3,"method":action,"params":params})
    }
    pub(super) fn codex(&mut self, v: Value) -> Result<Step, String> {
        let p = &v["params"];
        let method = v["method"].as_str().unwrap_or_default();
        if method == "serverRequest/resolved" {
            self.withdraw(&p["requestId"]);
            return Ok(Step::Continue);
        }
        if v.get("id").is_some() && !method.is_empty() {
            if method == "item/tool/requestUserInput" {
                #[derive(serde::Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct Question {
                    id: String,
                    question: String,
                    options: Option<Vec<Choice>>,
                    #[serde(default)]
                    is_other: bool,
                    #[serde(default)]
                    is_secret: bool,
                }
                let items: Vec<Question> = serde_json::from_value(p["questions"].clone())
                    .map_err(|_| "Perguntas inválidas.")?;
                if items.iter().any(|q| q.is_secret) {
                    return Err("Campos secretos não são aceitos.".into());
                }
                let fields = items
                    .into_iter()
                    .map(|q| {
                        let options = q.options.unwrap_or_default();
                        let custom = options.is_empty() || q.is_other;
                        Field::new(q.id, q.question, options, false, custom)
                    })
                    .collect();
                return self.ask(v["id"].clone(), Value::Null, fields);
            }
            if matches!(
                method,
                "item/commandExecution/requestApproval" | "item/fileChange/requestApproval"
            ) {
                let mut req = Request::new(v["id"].clone(), format!("{}\n{}", method, pretty(p)));
                req.card = Some(super::card::Card::codex(method, p));
                req.action_id = p["itemId"].as_str().map(str::to_owned);
                return self.request(req);
            }
            if method == "mcpServer/elicitation/request" {
                return self.elicitation(v["id"].clone(), p);
            }
            return Err(format!("Interação não suportada pelo BÓRAX. Nenhuma autorização foi enviada para {method}."));
        }
        if let Some(err) = v.get("error") {
            return Err(pretty(&err["message"]));
        }
        if let Some(id) = v["id"].as_u64() {
            let result = &v["result"];
            match id {
                1 => {
                    let cached = super::models::codex_default();
                    let request = if self.selected_model.is_some() || cached.is_some() {
                        self.codex_thread(cached.as_deref())
                    } else {
                        // The configured CLI default may differ from the account catalog.
                        json!({"id":2,"method":"model/list","params":{}})
                    };
                    return Ok(Step::WritePair(
                        json!({"method":"initialized","params":{}}),
                        request,
                    ));
                }
                2 => {
                    let default = result["data"]
                        .as_array()
                        .and_then(|models| models.iter().find(|m| m["isDefault"] == true))
                        .and_then(|m| m["model"].as_str());
                    return Ok(Step::Write(self.codex_thread(default)));
                }
                3 => {
                    let id = result["thread"]["id"]
                        .as_str()
                        .ok_or("Codex não forneceu o identificador da conversa.")?;
                    self.external = Some(id.to_owned());
                    self.model = result["model"].as_str().map(str::to_owned);
                    if self.prompt == "/compact" {
                        return Ok(Step::Write(
                            json!({"id":4,"method":"thread/compact/start","params":{"threadId":id}}),
                        ));
                    }
                    if super::commands::mentions(&self.prompt).next().is_some() {
                        return Ok(Step::Write(super::commands::skills_request(5, &self.cwd)));
                    }
                    return self.start_input(id, vec![]);
                }
                5 => {
                    let id = self
                        .external
                        .as_deref()
                        .ok_or("Conversa do Codex indisponível.")?;
                    let skills = super::commands::inputs(&self.prompt, result, &self.cwd)?;
                    return self.start_input(id, skills);
                }
                4 => self.turn_id = result["turn"]["id"].as_str().map(str::to_owned),
                _ => {}
            }
        }
        if self.codex_workers(method, p) {
            return Ok(Step::Continue);
        }
        match method {
            "turn/started" => self.turn_id = p["turn"]["id"].as_str().map(str::to_owned),
            "thread/tokenUsage/updated" if p["threadId"].as_str() == self.external.as_deref() => {
                let usage = &p["tokenUsage"];
                if let (Some(used), Some(limit)) = (
                    usage["last"]["totalTokens"].as_u64(),
                    usage["modelContextWindow"].as_u64(),
                ) {
                    if limit > 0 && used > 0 {
                        self.pending_bytes = 0;
                        self.context = Some((used, limit))
                    }
                }
            }
            "item/agentMessage/delta" => {
                if let Some(text) = p["delta"].as_str() {
                    self.delta(text)
                }
            }
            "item/started" | "item/completed" => {
                let item = &p["item"];
                let done = method == "item/completed";
                if let (true, Some(id)) = (item["type"] == "mcpToolCall", item["id"].as_str()) {
                    if done {
                        self.calls.remove(id);
                    } else {
                        self.calls.insert(id.to_owned(), item.clone());
                    }
                }
                match item["type"].as_str().unwrap_or_default() {
                    "imageGeneration" if done && item["status"] != "failed" => {
                        if !self.outputs.encoded(&item["result"]) {
                            if let Some(path) = item["savedPath"].as_str() {
                                self.outputs.file(&self.cwd, path);
                                if std::path::Path::new(path).is_absolute() {
                                    if let (Some(home), Some(thread)) =
                                        (codex_home(), self.external.as_deref())
                                    {
                                        if !thread.is_empty()
                                            && thread
                                                .bytes()
                                                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                                        {
                                            self.outputs.file(
                                                &home.join("generated_images").join(thread),
                                                path,
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    }
                    "contextCompaction" if done => self.compacted = true,
                    "agentMessage" if done => {
                        self.complete(item["text"].as_str().unwrap_or_default())
                    }
                    "commandExecution"
                    | "fileChange"
                    | "mcpToolCall"
                    | "webSearch"
                    | "dynamicToolCall"
                    | "collabAgentToolCall" => {
                        let label = if done { "Resultado" } else { "Em execução" };
                        let phase = match item["status"].as_str() {
                            _ if !done => Phase::Start,
                            Some("declined") => Phase::Denied,
                            Some("cancelled" | "interrupted") => Phase::Cancelled,
                            Some("failed") => Phase::Failed,
                            _ if item["exitCode"].as_i64().is_some_and(|code| code != 0) => {
                                Phase::Failed
                            }
                            _ => Phase::Done,
                        };
                        let display = if item["type"] == "mcpToolCall" {
                            let mut sanitized = item.clone();
                            self.outputs
                                .content(&mut sanitized["result"], phase == Phase::Done);
                            pretty(&sanitized)
                        } else {
                            pretty(item)
                        };
                        if phase == Phase::Done && item["type"] == "fileChange" {
                            for change in item["changes"].as_array().into_iter().flatten() {
                                if let Some(path) = change["path"].as_str() {
                                    self.outputs.file(&self.cwd, path);
                                }
                            }
                        }
                        self.file_activity(
                            item,
                            activity::codex(item),
                            phase,
                            format!(
                                "{label} · {}\n{}",
                                item["type"].as_str().unwrap_or_default(),
                                display
                            ),
                        )
                    }
                    _ => {}
                }
            }
            "turn/completed" => {
                let turn = &p["turn"];
                return match turn["status"].as_str() {
                    Some("completed") => {
                        self.finish_compaction()?;
                        Ok(Step::Done)
                    }
                    Some("interrupted") => Err("Interrompida".into()),
                    _ => Err(turn["error"]["message"]
                        .as_str()
                        .unwrap_or("Falha na execução do Codex.")
                        .to_owned()),
                };
            }
            "error" if p["willRetry"] == true => self.activity(
                None,
                Action::Tool,
                Phase::Notice,
                format!("Nova tentativa · {}", pretty(&p["error"]["message"])),
            ),
            _ => {}
        }
        Ok(Step::Continue)
    }
}
pub(super) fn answer(req: Request, allow: bool) -> Value {
    json!({"id":req.id,"result":{"decision":if allow{"accept"}else{"decline"}}})
}

pub(super) fn reply(req: Request, fields: Vec<Field>, answers: Option<Answers>) -> Value {
    let map: serde_json::Map<_, _> = fields
        .into_iter()
        .zip(answers.unwrap_or_default())
        .map(|(f, v)| (f.id, json!({"answers":v})))
        .collect();
    json!({"id":req.id,"result":{"answers":map}})
}
