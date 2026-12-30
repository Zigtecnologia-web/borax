use super::*;
use std::sync::mpsc;
#[test]
fn claude_deltas_are_replaced_not_repeated() {
    let mut turn = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    turn.handle(
        json!({"type":"stream_event","event":{"delta":{"type":"text_delta","text":"Olá"}}}),
    )
    .unwrap();
    assert_eq!(turn.blocks[0].text, "Olá");
    turn.handle(json!({"type":"assistant","message":{"content":[{"type":"text","text":"Olá!"}]}}))
        .unwrap();
    turn.handle(json!({"type":"result","subtype":"success","result":"Olá!"}))
        .unwrap();
    assert_eq!(turn.blocks.len(), 1);
    assert_eq!(turn.blocks[0].text, "Olá!");
}
#[test]
fn approval_is_single_use_and_bound_to_request() {
    let mut turn = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
    turn.handle(json!({"id":22,"method":"item/commandExecution/requestApproval","params":{"command":"echo hello"}})).unwrap();
    assert!(turn.answer("unexpected", true).is_none());
    let key = turn.permission.as_ref().unwrap().key.clone();
    assert_eq!(
        turn.answer(&key, false).unwrap()["result"]["decision"],
        "decline"
    );
    assert!(turn.answer(&key, true).is_none());
}
#[test]
fn codex_mcp_confirmation_waits_for_the_person() {
    let ask = |id: &str| json!({"id":id,"method":"mcpServer/elicitation/request","params":{"threadId":"t","turnId":"u","serverName":"email","mode":"form","message":"Permitir enviar?","_meta":{"codex_approval_kind":"mcp_tool_call","persist":["session","always"],"tool_params":{"to":"ana@example.com"}},"requestedSchema":{"type":"object","properties":{}}}});
    let mut turn = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
    for (allow, action, content) in [(true, "accept", json!({})), (false, "decline", Value::Null)] {
        assert!(matches!(turn.handle(ask(action)).unwrap(), Step::Continue));
        let req = turn.permission.as_ref().unwrap();
        assert!(req.fields.is_none());
        for part in ["Permitir enviar?", "email", "ana@example.com"] {
            assert!(req.detail.contains(part));
        }
        let key = req.key.clone();
        assert_eq!(
            turn.answer(&key, allow).unwrap(),
            json!({"id":action,"result":{"action":action,"content":content,"_meta":null}})
        );
        assert!(turn.answer(&key, true).is_none());
    }
}
#[test]
fn simultaneous_requests_wait_in_order() {
    let mut t = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    let ask = |id: &str| json!({"type":"control_request","request_id":id,"request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":id}}});
    for id in ["a", "b", "c"] {
        t.handle(ask(id)).unwrap();
    }
    assert!(t.handle(ask("b")).is_err());
    let shown = |t: &Turn| {
        let r = t.permission.as_ref().unwrap();
        (r.id.clone(), r.waiting, r.key.clone())
    };
    let first = shown(&t);
    assert_eq!((&first.0, first.1), (&json!("a"), 2));
    // Cancelar um pedido da fila preserva o que está na tela.
    t.handle(json!({"type":"control_cancel_request","request_id":"b"}))
        .unwrap();
    assert_eq!((shown(&t).0, shown(&t).1), (json!("a"), 1));
    let reply = t.answer(&first.2, true).unwrap();
    assert_eq!(reply["response"]["request_id"], "a");
    assert!(t.answer(&first.2, true).is_none());
    assert_eq!((shown(&t).0, shown(&t).1), (json!("c"), 0));
    t.handle(json!({"type":"control_cancel_request","request_id":"c"}))
        .unwrap();
    assert!(t.permission.is_none());
}
#[test]
fn conversation_grant_covers_only_the_same_low_risk_tool() {
    let ask = |id: &str, tool: &str| json!({"type":"control_request","request_id":id,"request":{"subtype":"can_use_tool","tool_name":tool,"input":{"to":"ana@example.com"}}});
    let mut t = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    t.handle(ask("a", "mcp__gmail__send_email")).unwrap();
    let key = t.permission.as_ref().unwrap().key.clone();
    assert!(t.decide(&key, true, true).is_none());
    t.answer(&key, false).unwrap();
    t.handle(ask("b", "mcp__gmail__create_draft")).unwrap();
    let key = t.permission.as_ref().unwrap().key.clone();
    t.decide(&key, true, true).unwrap();
    // O turno seguinte da mesma conversa herda a permissão.
    let mut next = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    next.grants = t.grants.clone();
    let Step::Write(reply) = next.handle(ask("c", "mcp__gmail__create_draft")).unwrap() else {
        panic!("Deveria responder sem perguntar")
    };
    assert_eq!(reply["response"]["response"]["behavior"], "allow");
    for tool in ["mcp__gmail__send_email", "mcp__outro__create_draft"] {
        next.handle(ask(tool, tool)).unwrap();
    }
    assert_eq!(next.permission.as_ref().unwrap().waiting, 1);
    let mut plan = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    plan.grants = t.grants.clone();
    plan.mode = PermissionMode::Plan;
    plan.handle(ask("d", "mcp__gmail__create_draft")).unwrap();
    assert!(plan.permission.is_some());
}
/// Uma mensagem no CLI instalado, com modelo e servidor de e-mail fictícios.
/// Devolve os pedidos mostrados e o que chegou ao servidor.
fn consent(
    agent: Agent,
    tool: &str,
    grants: &consent::Grants,
    decide: impl Fn(&Request) -> Control,
) -> (Vec<Request>, Vec<Value>) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let script =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/agent-email.mjs");
    let mut model = std::process::Command::new("node")
        .arg(&script)
        .args(["model", agent.name(), tool])
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let mut port = String::new();
    std::io::BufRead::read_line(
        &mut std::io::BufReader::new(model.stdout.take().unwrap()),
        &mut port,
    )
    .unwrap();
    let port = port.trim();
    let calls = root.join("calls.jsonl");
    let args = json!([script, "mcp", calls]);
    let mut cmd = process::command(agent).unwrap();
    match agent {
        Agent::Codex => {
            std::fs::write(root.join("config.toml"), format!("model='fixture'\nmodel_provider='fixture'\n[model_providers.fixture]\nname='fixture'\nbase_url='http://127.0.0.1:{port}/v1'\nwire_api='responses'\n[mcp_servers.email]\ncommand='node'\nargs={args}\n")).unwrap();
            cmd.env("CODEX_HOME", &root);
        }
        Agent::Claude => {
            let config = root.join("mcp.json");
            std::fs::write(
                &config,
                json!({"mcpServers":{"email":{"command":"node","args":args}}}).to_string(),
            )
            .unwrap();
            cmd.env_clear()
                .env("PATH", std::env::var_os("PATH").unwrap())
                .env("HOME", &root)
                .env("CLAUDE_CONFIG_DIR", &root)
                .env("ANTHROPIC_BASE_URL", format!("http://127.0.0.1:{port}"))
                .env("ANTHROPIC_AUTH_TOKEN", "fixture")
                .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
                .arg("--strict-mcp-config")
                .arg("--mcp-config")
                .arg(config);
        }
    }
    let mut turn = Turn::new(agent, root.clone(), "Envie o e-mail".into(), None);
    turn.grants = grants.clone();
    turn.selected_model = Some("fixture".into());
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(40));
        let _ = stop.send(Control::Cancel);
    });
    let mut shown: Vec<Request> = vec![];
    let result = turn.run_command(cmd, &rx, |state| {
        if let Some(req) = &state.permission {
            if shown.iter().all(|r| r.key != req.key) {
                shown.push(req.clone());
                tx.send(decide(req)).unwrap();
            }
        }
        Ok(())
    });
    let _ = model.kill();
    let _ = model.wait();
    result.unwrap_or_else(|e| panic!("{agent:?} {tool}: {e}"));
    let received = std::fs::read_to_string(&calls).unwrap_or_default();
    let received = received
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    (shown, received)
}
fn consent_scenarios(agent: Agent) {
    let allow = |r: &Request| Control::Answer(r.key.clone(), true);
    let last = |shown: &[Request]| shown.last().unwrap().card.clone().unwrap();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            for accept in [true, false] {
                let (shown, calls) = consent(agent, "send_email", &Default::default(), |r| {
                    Control::Answer(r.key.clone(), accept)
                });
                assert_eq!((shown.len(), calls.len()), (1, usize::from(accept)));
                let card = last(&shown);
                assert_eq!(card.confirm, "Enviar e-mail");
                assert_eq!(card.rows[0].items, ["ana@example.com"]);
                assert!(!card.remember);
            }
        });
        scope.spawn(|| {
            let grants = consent::Grants::default();
            for asked in [1, 0] {
                let (shown, calls) = consent(agent, "create_draft", &grants, |r| {
                    Control::Remember(r.key.clone())
                });
                assert_eq!((shown.len(), calls.len()), (asked, 1));
            }
        });
        scope.spawn(|| {
            let (shown, calls) = consent(agent, "ask_form", &Default::default(), |r| {
                match &r.fields {
                    Some(fields) => Control::Reply(
                        r.key.clone(),
                        Some(
                            fields
                                .iter()
                                .map(|f| if f.optional { vec![] } else { vec!["2".into()] })
                                .collect(),
                        ),
                    ),
                    None => allow(r),
                }
            });
            assert_eq!(last(&shown).title, "Escolha a assinatura");
            assert_eq!(calls[0]["action"], "accept");
            assert_eq!(calls[0]["content"], json!({"copias":2}));
        });
        scope.spawn(|| {
            // O navegador é aberto por decide_turn, fora deste teste.
            let (shown, calls) = consent(agent, "ask_link", &Default::default(), allow);
            assert_eq!(
                last(&shown).link.as_deref(),
                Some("https://example.com/conectar")
            );
            assert_eq!(calls[0]["action"], "accept");
        });
    });
}
#[test]
#[ignore]
fn mcp_consent_fixture_codex() {
    consent_scenarios(Agent::Codex)
}
#[test]
#[ignore]
fn mcp_consent_fixture_claude() {
    consent_scenarios(Agent::Claude)
}
fn real(agent: Agent) {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().canonicalize().unwrap();
    let mut external = None;
    for message in [
        "Remember code ORBIT-3907. Reply only ORBIT-3907. Do not use tools.",
        "What was the code? Reply with just the code. Do not use tools.",
    ] {
        let (tx, rx) = mpsc::channel();
        let mut turn = Turn::new(agent, path.clone(), message.into(), external.clone());
        let mut deltas = 0;
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(90));
            let _ = tx.send(Control::Cancel);
        });
        turn.run(&rx, |partial| {
            if partial.live.is_some() {
                deltas += 1
            }
            Ok(())
        })
        .unwrap();
        assert!(
            turn.blocks
                .iter()
                .any(|b| b.kind == "assistant" && b.text.contains("ORBIT-3907")),
            "Resposta inesperada"
        );
        if external.is_some() {
            assert_eq!(external, turn.external)
        }
        external = turn.external;
        assert!(external.is_some());
        println!(
            "{agent:?} · resposta recebida, modelo {:?}, atualizações intermediárias {deltas}",
            turn.model
        );
    }
}
#[test]
#[ignore = "usa o CLI e a conta oficial"]
fn real_claude() {
    real(Agent::Claude)
}
#[test]
#[ignore = "usa o CLI e a conta oficial"]
fn real_codex() {
    real(Agent::Codex)
}
#[test]
#[ignore = "usa a conta oficial em pasta descartável"]
fn real_claude_denial() {
    let temp = tempfile::tempdir().unwrap();
    let cwd = temp.path().canonicalize().unwrap();
    let mut turn=Turn::new(Agent::Claude,cwd.clone(),"Use only the Write tool to create ./test.txt containing TEST. If denied, do not retry or use other tools. Reply DENIED.".into(),None);
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(60));
        let _ = stop.send(Control::Cancel);
    });
    let mut asked = false;
    turn.run(&rx, |s| {
        if let Some(r) = &s.permission {
            asked = true;
            tx.send(Control::Answer(r.key.clone(), false)).unwrap()
        }
        Ok(())
    })
    .unwrap();
    assert!(asked);
    assert!(!cwd.join("test.txt").exists());
}

#[test]
#[ignore = "usa Codex em diretório temporário"]
fn real_codex_denial() {
    let temp = tempfile::tempdir().unwrap();
    let cwd = temp.path().canonicalize().unwrap();
    let mut turn=Turn::new(Agent::Codex,cwd.clone(),"Request explicit user approval to run the command 'touch demo-test.txt' with elevated sandbox permission using your shell tool. Do not actually create anything without approval. If denied stop and reply DENIED. Do not use other tools.".into(),None);
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(80));
        let _ = stop.send(Control::Cancel);
    });
    let mut asked = false;
    let result = turn.run(&rx, |s| {
        if let Some(r) = &s.permission {
            asked = true;
            tx.send(Control::Answer(r.key.clone(), false)).unwrap()
        }
        Ok(())
    });
    assert!(!cwd.join("demo-test.txt").exists());
    assert!(asked, "Nenhum pedido compatível: {:?}", result);
    result.unwrap();
}

#[test]
#[ignore = "interrompe execuções reais dos dois CLIs em pastas temporárias"]
fn real_cancel() {
    for agent in [Agent::Claude, Agent::Codex] {
        let temp = tempfile::tempdir().unwrap();
        let mut turn = Turn::new(
            agent,
            temp.path().canonicalize().unwrap(),
            "No tools. List the numbers from one to fifty.".into(),
            None,
        );
        let (tx, rx) = mpsc::channel();
        let stop = tx.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(25));
            let _ = stop.send(Control::Cancel);
        });
        let result = turn.run(&rx, |s| {
            if s.external.is_some() {
                tx.send(Control::Cancel).unwrap()
            }
            Ok(())
        });
        assert_eq!(result.unwrap_err(), "Interrompida");
        assert!(turn.external.is_some());
    }
}

#[test]
fn modes_are_agent_specific_and_limited() {
    assert!(PermissionMode::Auto.validate(Agent::Codex).is_err());
    assert!(PermissionMode::WorkspaceWrite
        .validate(Agent::Claude)
        .is_err());
    assert!(serde_json::from_str::<PermissionMode>(r#""bypassPermissions""#).is_err());
    for (mode, name) in [
        (PermissionMode::Manual, "default"),
        (PermissionMode::Auto, "auto"),
        (PermissionMode::AcceptEdits, "acceptEdits"),
    ] {
        let mut turn = Turn::new(
            Agent::Claude,
            PathBuf::new(),
            "test".into(),
            Some("existing".into()),
        );
        turn.mode = mode;
        let mut cmd = std::process::Command::new("claude");
        turn.start_claude(&mut cmd);
        let mut args = cmd.get_args();
        assert!(args.any(|arg| arg == "--permission-mode"));
        assert_eq!(args.next().unwrap(), name);
    }
    for (mode, sandbox) in [
        (PermissionMode::Manual, "read-only"),
        (PermissionMode::WorkspaceWrite, "workspace-write"),
    ] {
        let mut turn = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
        turn.mode = mode;
        let Step::Write(message) = turn
            .handle(json!({"id":2,"result":{"data":[{"model":"official","isDefault":true}]}}))
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(message["params"]["model"], "official");
        assert_eq!(message["params"]["sandbox"], sandbox);
        assert_eq!(message["params"]["approvalPolicy"], "on-request");
    }
}

#[test]
fn selected_model_applies_to_resumed_session() {
    let mut turn = Turn::new(
        Agent::Claude,
        PathBuf::new(),
        "test".into(),
        Some("previous".into()),
    );
    turn.selected_model = Some("sonnet".into());
    let mut cmd = std::process::Command::new("claude");
    turn.start_claude(&mut cmd);
    let mut args = cmd.get_args();
    assert!(args.any(|a| a == "--model"));
    assert_eq!(args.next().unwrap(), "sonnet");
    let mut turn = Turn::new(
        Agent::Codex,
        PathBuf::new(),
        "test".into(),
        Some("previous".into()),
    );
    turn.selected_model = Some("chosen".into());
    for event in [
        json!({"id":1,"result":{}}),
        json!({"id":3,"result":{"thread":{"id":"previous"},"model":"chosen"}}),
    ] {
        let message = match turn.handle(event).unwrap() {
            Step::WritePair(_, m) | Step::Write(m) => m,
            _ => panic!(),
        };
        assert_eq!(message["params"]["model"], "chosen");
    }
}

#[test]
fn context_counts_last_call_not_cumulative_cost() {
    let mut turn = Turn::new(Agent::Claude, PathBuf::new(), "hello".into(), None);
    for input in [1000, 200] {
        turn.handle(json!({"type":"assistant","message":{"model":"test","usage":{"input_tokens":input,"cache_creation_input_tokens":30,"cache_read_input_tokens":40,"output_tokens":5}}})).unwrap();
    }
    turn.handle(json!({"type":"result","subtype":"success","modelUsage":{"test":{"contextWindow":1000,"inputTokens":1200}}})).unwrap();
    assert_eq!(turn.context, Some((275, 1000)));
    let mut codex = Turn::new(
        Agent::Codex,
        PathBuf::new(),
        "hello".into(),
        Some("a".into()),
    );
    for id in ["a", "other"] {
        codex.handle(json!({"method":"thread/tokenUsage/updated","params":{"threadId":id,"tokenUsage":{"last":{"totalTokens":if id=="a"{600}else{20}},"total":{"totalTokens":8000},"modelContextWindow":2000}}})).unwrap();
    }
    assert_eq!(codex.context, Some((600, 2000)));
}

#[test]
fn compact_requires_agent_confirmation() {
    let mut turn = Turn::new(
        Agent::Codex,
        PathBuf::new(),
        "/compact".into(),
        Some("a".into()),
    );
    let Step::Write(req) = turn
        .handle(json!({"id":3,"result":{"thread":{"id":"a"}}}))
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(req["method"], "thread/compact/start");
    assert!(turn.finish_compaction().is_err());
    turn.handle(json!({"method":"item/completed","params":{"item":{"type":"contextCompaction"}}}))
        .unwrap();
    assert!(turn.finish_compaction().is_ok());
}

#[test]
fn claude_stream_samples_replace_temporary_estimates() {
    let mut turn = Turn::new(Agent::Claude, PathBuf::new(), "hey!".into(), None);
    turn.prior = Some((75, 1000, "model".into()));
    turn.handle(json!({"type":"system","subtype":"init","model":"model"}))
        .unwrap();
    assert_eq!(turn.live_usage(), Some((76, Some(1000))));
    turn.handle(json!({"type":"stream_event","event":{"type":"message_start","message":{"model":"model","usage":{"input_tokens":4,"cache_read_input_tokens":90,"cache_creation_input_tokens":6}}}})).unwrap();
    assert_eq!(turn.live_usage(), Some((100, Some(1000))));
    turn.handle(json!({"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"abcdefgh"}}})).unwrap();
    assert_eq!(turn.live_usage(), Some((102, Some(1000))));
    turn.handle(json!({"type":"stream_event","event":{"type":"message_delta","usage":{"input_tokens":100,"output_tokens":3}}})).unwrap();
    assert_eq!(turn.live_usage(), Some((103, Some(1000))));
    turn.handle(json!({"type":"system","subtype":"compact_boundary"}))
        .unwrap();
    assert!(turn.live_usage().is_none());
}
#[test]
fn codex_live_tokens_reset_on_measured_sample_and_model_change() {
    let mut turn = Turn::new(
        Agent::Codex,
        PathBuf::new(),
        "hey!".into(),
        Some("me".into()),
    );
    turn.prior = Some((900, 1000, "old".into()));
    turn.model = Some("new".into());
    turn.handle(json!({"method":"item/agentMessage/delta","params":{"delta":"abcdefgh"}}))
        .unwrap();
    assert_eq!(turn.live_usage(), Some((3, None)));
    turn.handle(json!({"method":"thread/tokenUsage/updated","params":{"threadId":"me","tokenUsage":{"last":{"totalTokens":401},"modelContextWindow":500}}})).unwrap();
    assert_eq!(turn.live_usage(), Some((401, Some(500))));
    turn.handle(json!({"method":"item/agentMessage/delta","params":{"delta":"1234"}}))
        .unwrap();
    assert_eq!(turn.live_usage(), Some((402, Some(500))));
}

#[test]
fn codex_selects_enabled_skills_of_current_folder_only() {
    let prompt = "use $review $review $unknown $off\n\n--- Arquivo anexado: \"a\" ---\n$extra";
    let mut turn = Turn::new(Agent::Codex, "/work".into(), prompt.into(), None);
    let Step::Write(request) = turn
        .handle(json!({"id":3,"result":{"thread":{"id":"thread"}}}))
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(request["method"], "skills/list");
    assert_eq!(request["params"]["cwds"], json!(["/work"]));
    let Step::Write(start) = turn
        .handle(json!({"id":5,"result":{"data":[
            {"cwd":"/other","skills":[{"name":"review","enabled":true,"path":"/other/a"}]},
            {"cwd":"/work","skills":[
                {"name":"off","enabled":false,"path":"/work/b"},
                {"name":"extra","enabled":true,"path":"/work/c"},
                {"name":"review","enabled":true,"path":"/work/a"}
            ]}
        ]}}))
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(start["method"], "turn/start");
    assert_eq!(
        start["params"]["input"],
        json!([{"type":"text","text":prompt},{"type":"skill","name":"review","path":"/work/a"}])
    );
}

#[test]
fn claude_keeps_skill_and_arguments_verbatim() {
    let prompt = "/plugin:review arquivo.ts\nlinha 2";
    let turn = Turn::new(Agent::Claude, "/work".into(), prompt.into(), None);
    let message = turn.start_claude(&mut std::process::Command::new("fixture"));
    assert_eq!(message["message"]["content"], prompt);
}

#[test]
fn structured_questions_are_separate_from_approvals() {
    let mut t = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    let input = json!({"questions":[{"question":"色","header":"A","multiSelect":true,"options":[{"label":"青"},{"label":"赤"}]}]});
    t.handle(json!({"type":"control_request","request_id":"x","request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","input":input}})).unwrap();
    let key = t.permission.as_ref().unwrap().key.clone();
    assert!(t.answer(&key, true).is_none());
    assert!(t.reply("stale", None).is_none());
    assert!(t.reply(&key, Some(vec![])).is_none());
    let reply = t
        .reply(&key, Some(vec![vec!["青".into(), "赤".into()]]))
        .unwrap();
    let updated = &reply["response"]["response"]["updatedInput"];
    assert_eq!(updated["questions"], input["questions"]);
    assert_eq!(updated["answers"]["色"], "青, 赤");
    assert!(t.reply(&key, None).is_none());
    t.handle(json!({"type":"control_request","request_id":"y","request":{"subtype":"can_use_tool","tool_name":"Bash","input":input}})).unwrap();
    let key = t.permission.as_ref().unwrap().key.clone();
    assert!(t.reply(&key, None).is_none());
    assert!(t.answer(&key, false).is_some());
}
#[test]
fn codex_fields_validate_choices_and_refuse_secrets() {
    let mut t = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
    let mut event = json!({"id":20,"method":"item/tool/requestUserInput","params":{"questions":[{"id":"a","question":"XYZ","options":[{"label":"X"},{"label":"Y"}]},{"id":"b","question":"ABC","options":null}]}});
    t.handle(event.clone()).unwrap();
    let key = t.permission.as_ref().unwrap().key.clone();
    assert!(t
        .reply(&key, Some(vec![vec!["Z".into()], vec!["text".into()]]))
        .is_none());
    let response = t
        .reply(&key, Some(vec![vec!["X".into()], vec!["text".into()]]))
        .unwrap();
    assert_eq!(
        response,
        json!({"id":20,"result":{"answers":{"a":{"answers":["X"]},"b":{"answers":["text"]}}}})
    );
    event["params"]["questions"][1]["isSecret"] = json!(true);
    assert!(t.handle(event).is_err());
    assert!(t.permission.is_none());
}

#[test]
fn question_roundtrip_over_isolated_stdio() {
    let dir = tempfile::tempdir().unwrap();
    let mut t = Turn::new(Agent::Claude, dir.path().to_owned(), "fixture".into(), None);
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.env_clear().args(["-c",r#"
 read -r prompt
 echo '{"type":"control_request","request_id":"q1","request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","input":{"questions":[{"question":"Q","multiSelect":false,"options":[{"label":"A"},{"label":"B"}]}]}}}'
 read -r reply
 case "$reply" in
   *'"answers":{"Q":"B"}'*) echo '{"type":"result","subtype":"success","result":"ok"}';;
   *) exit 1;;
 esac
 "#,"fixture"]);
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        let _ = stop.send(Control::Cancel);
    });
    t.run_command(cmd, &rx, |state| {
        if let Some(req) = &state.permission {
            assert!(req.fields.is_some());
            tx.send(Control::Reply(
                req.key.clone(),
                Some(vec![vec!["B".into()]]),
            ))
            .unwrap();
        }
        Ok(())
    })
    .unwrap();
    assert_eq!(t.blocks.last().unwrap().text, "ok");
}

#[test]
fn fixture_streams_before_completion() {
    let dir = tempfile::tempdir().unwrap();
    let mut turn = Turn::new(Agent::Claude, dir.path().into(), "test".into(), None);
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.env_clear().args([
        "-c",
        r#"
        read -r input
        echo '{"type":"stream_event","event":{"delta":{"type":"text_delta","text":"Oi"}}}'
        echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Oi!"}]}}'
        echo '{"type":"result","subtype":"success","result":"Oi!"}'
    "#,
        "fixture",
    ]);
    let (_tx, rx) = mpsc::channel();
    let mut seen = Vec::new();
    turn.run_command(cmd, &rx, |state| {
        seen.push(state.blocks[0].text.clone());
        Ok(())
    })
    .unwrap();
    assert_eq!(seen.first().unwrap(), "Oi");
    assert_eq!(seen.last().unwrap(), "Oi!");
}

#[test]
fn live_mode_requires_matching_confirmation_without_answering_approval() {
    for accepted in [true, false] {
        let dir = tempfile::tempdir().unwrap();
        let mut turn = Turn::new(Agent::Claude, dir.path().into(), "teste".into(), None);
        let mut cmd = std::process::Command::new("/bin/sh");
        cmd.env_clear().args(["-c",r#"
        read -r prompt
        echo '{"type":"control_request","request_id":"tool","request":{"subtype":"can_use_tool","tool_name":"Edit","input":{}}}'
        read -r change
        case "$change" in
           *'"mode":"acceptEdits"'*'"subtype":"set_permission_mode"'*) ;;
           *) exit 1;;
        esac
        echo '{"type":"control_response","response":{"request_id":"wrong","subtype":"success"}}'
        echo '{"type":"control_response","response":{"request_id":"mode-1","subtype":"STATUS"}}'
        echo '{"type":"result","subtype":"success","result":"ok"}'
        "#.replace("STATUS",if accepted{"success"}else{"error"}).as_str(),"fixture"]);
        let (tx, rx) = mpsc::channel();
        let (ack, mut result) = tokio::sync::oneshot::channel();
        let mut ack = Some(ack);
        let stop = tx.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(4));
            let _ = stop.send(Control::Cancel);
        });
        turn.run_command(cmd, &rx, |state| {
            if state.permission.is_some() {
                if let Some(ack) = ack.take() {
                    tx.send(Control::Mode(PermissionMode::AcceptEdits, ack))
                        .unwrap();
                }
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(result.try_recv(), Ok(accepted));
        assert_eq!(
            turn.mode,
            if accepted {
                PermissionMode::AcceptEdits
            } else {
                PermissionMode::Manual
            }
        );
        assert!(turn.permission.is_some());
    }
}
#[test]
fn voice_instructions_reach_both_agents_without_replacing_user_text() {
    let mut turn = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    let mut cmd = std::process::Command::new("claude");
    turn.start_claude(&mut cmd);
    assert!(!cmd.get_args().any(|a| a == "--append-system-prompt"));
    turn.instructions = Some("AUDIO_BRIEF".into());
    let mut cmd = std::process::Command::new("borax-fixture-missing-claude");
    turn.start_claude(&mut cmd);
    let mut args = cmd.get_args();
    assert!(args.any(|a| a == "--append-system-prompt"));
    assert_eq!(args.next().unwrap(), "AUDIO_BRIEF");
    assert!(!cmd.get_args().any(|a| a == "--system-prompt"));
    // Um executável sem a opção na ajuda não recebe --system-prompt-snapshot.
    assert!(!cmd.get_args().any(|a| a == "--system-prompt-snapshot"));
    assert!(claude::help_lists_snapshot(
        "  --system-prompt-snapshot <on|off>     Record the system prompt"
    ));
    assert!(!claude::help_lists_snapshot("  --system-prompt <prompt>"));

    let mut turn = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
    turn.selected_model = Some("chosen".into());
    turn.instructions = Some("AUDIO_BRIEF".into());
    let thread = match turn.handle(json!({"id":1,"result":{}})).unwrap() {
        Step::WritePair(_, m) | Step::Write(m) => m,
        _ => panic!(),
    };
    assert_eq!(thread["method"], "thread/start");
    let sent = thread["params"]["developerInstructions"].as_str().unwrap();
    assert!(sent.ends_with("AUDIO_BRIEF"));
    assert_eq!(
        codex::developer_instructions(Some("Responda em português."), "AUDIO_BRIEF"),
        "Responda em português.\n\nAUDIO_BRIEF"
    );
    assert_eq!(codex::developer_instructions(Some("  "), "X"), "X");
}

#[test]
fn early_exit_is_explained_from_stderr_without_keeping_it() {
    let dir = tempfile::tempdir().unwrap();
    let mut t = Turn::new(Agent::Codex, dir.path().to_owned(), "fixture".into(), None);
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.env_clear().args([
        "-c",
        "echo 'env: node: No such file or directory token=abc123' >&2; exit 127",
        "fixture",
    ]);
    let (_tx, rx) = mpsc::channel();
    let error = t.run_command(cmd, &rx, |_| Ok(())).unwrap_err();
    assert!(error.contains("precisa do Node"), "{error}");
    assert!(!error.contains("abc123"));
}

#[test]
fn result_error_gets_next_action() {
    let dir = tempfile::tempdir().unwrap();
    let mut t = Turn::new(Agent::Claude, dir.path().to_owned(), "fixture".into(), None);
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.env_clear().args([
        "-c",
        r#"read -r prompt; echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"Invalid API key · Please run /login"}'"#,
        "fixture",
    ]);
    let (_tx, rx) = mpsc::channel();
    let error = t.run_command(cmd, &rx, |_| Ok(())).unwrap_err();
    assert!(error.starts_with("Sua sessão no Claude Code"), "{error}");
}

/// Verificação real, sem prompts: estado dos CLIs instalados nesta máquina.
#[test]
#[ignore]
fn local_agent_status_real() {
    for agent in [Agent::Claude, Agent::Codex] {
        let started = std::time::Instant::now();
        let found = serde_json::to_value(process::check(agent)).unwrap();
        println!(
            "{} state={} version={} source={} recommended={} alternatives={} em {:?}",
            agent.name(),
            found["state"],
            found["version"],
            found["auth_source"],
            found["update_recommended"],
            found["alternatives"],
            started.elapsed()
        );
        assert_ne!(found["state"], "missing");
    }
}

#[test]
fn codex_activity_tracks_approval_and_results() {
    let mut turn = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
    for (id, cmd, action) in [
        ("a", "/bin/zsh -lc 'npm test'", Action::Test),
        ("b", "echo teste", Action::Command),
        ("c", "git diff", Action::Check),
        ("d", "cat file && npm test", Action::Command),
    ] {
        turn.handle(json!({"method":"item/started","params":{"item":{"type":"commandExecution","id":id,"command":cmd}}})).unwrap();
        let meta = turn.blocks.last().unwrap().activity.as_ref().unwrap();
        assert_eq!((meta.action, meta.phase), (action, Phase::Start));
    }
    turn.handle(
        json!({"id":9,"method":"item/commandExecution/requestApproval","params":{"itemId":"a"}}),
    )
    .unwrap();
    let key = turn.permission.as_ref().unwrap().key.clone();
    turn.answer(&key, false).unwrap();
    let meta = turn.blocks.last().unwrap().activity.as_ref().unwrap();
    assert_eq!((meta.id.as_deref(), meta.phase), (Some("a"), Phase::Denied));
    turn.handle(json!({"method":"item/completed","params":{"item":{"type":"commandExecution","id":"b","exitCode":1}}})).unwrap();
    let meta = turn.blocks.last().unwrap().activity.as_ref().unwrap();
    assert_eq!((meta.id.as_deref(), meta.phase), (Some("b"), Phase::Failed));
}

#[test]
fn files_refresh_after_tool_results_only_once_per_batch() {
    let mut codex = Turn::new(Agent::Codex, PathBuf::new(), "test".into(), None);
    codex
        .handle(json!({"method":"item/started","params":{"item":{"type":"fileChange","id":"a"}}}))
        .unwrap();
    assert!(!codex.may_have_written_files_since(0));
    codex
        .handle(json!({"method":"item/completed","params":{"item":{"type":"fileChange","id":"a"}}}))
        .unwrap();
    codex.delta("ok");
    assert!(codex.may_have_written_files_since(1));
    assert!(!codex.may_have_written_files_since(codex.blocks.len()));

    let mut claude = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    claude.handle(json!({"type":"assistant","message":{"content":[{"type":"tool_use","name":"Write","id":"a","input":{"file_path":"a.txt"}}]}})).unwrap();
    assert!(!claude.may_have_written_files_since(0));
    claude.handle(json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"a","content":"ok"}]}})).unwrap();
    assert!(claude.may_have_written_files_since(1));
}

#[test]
fn claude_activity_pairs_without_parsing_output() {
    let mut turn = Turn::new(Agent::Claude, PathBuf::new(), "test".into(), None);
    turn.handle(json!({"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"/tmp/test.rs"},"id":"read"}]}})).unwrap();
    turn.handle(json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"read","content":"npm test"}]}})).unwrap();
    let first = turn.blocks[0].activity.as_ref().unwrap();
    let last = turn.blocks[1].activity.as_ref().unwrap();
    assert_eq!(first.id, last.id);
    assert_eq!(first.action, Action::Read);
    assert_eq!(first.file.as_deref(), Some("test.rs"));
    assert_eq!(last.phase, Phase::Done);
    assert_eq!(turn.blocks[1].text, "Resultado da ferramenta\nnpm test");
    let legacy: Block = serde_json::from_value(json!({"kind":"activity","text":"antiga"})).unwrap();
    assert!(legacy.activity.is_none());
}

#[test]
fn commit_suggestion_is_temporary_and_uses_no_project_session() {
    let temp = tempfile::tempdir().unwrap();
    let mut claude = Turn::new(Agent::Claude, temp.path().into(), "trecho".into(), None);
    claude.summary_only = true;
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.env_clear().args([
        "-c",
        r#"
        read -r line
        case "$*" in *--tools*"--no-session-persistence"*"--strict-mcp-config"*) ;; *) exit 1;; esac
        echo '{"type":"result","subtype":"success","result":"feat: organiza a lista"}'
    "#,
        "fixture",
    ]);
    let (_tx, rx) = mpsc::channel();
    claude.run_command(cmd, &rx, |_| Ok(())).unwrap();
    assert_eq!(claude.blocks[0].text, "feat: organiza a lista");
    let mut codex = Turn::new(Agent::Codex, temp.path().into(), "trecho".into(), None);
    codex.summary_only = true;
    let Step::Write(start) = codex.handle(json!({"id":2,"result":{"data":[]}})).unwrap() else {
        panic!()
    };
    assert_eq!(start["method"], "thread/start");
    assert_eq!(start["params"]["ephemeral"], true);
    assert_eq!(start["params"]["sandbox"], "read-only");
    assert_eq!(start["params"]["config"]["features.shell_tool"], false);
}

#[test]
fn planning_turns_stay_read_only_and_hand_the_plan_to_borax() {
    // Never a saved preference nor a live change, but valid for one message.
    for agent in [Agent::Claude, Agent::Codex] {
        assert!(PermissionMode::Plan.validate(agent).is_err());
        assert_eq!(
            PermissionMode::Plan.validate_message(agent),
            Ok(PermissionMode::Plan)
        );
    }
    assert!(PermissionMode::Auto.validate_message(Agent::Codex).is_err());
    assert_eq!(
        serde_json::from_str::<PermissionMode>(r#""plan""#).unwrap(),
        PermissionMode::Plan
    );

    // Claude starts in its own plan mode.
    let mut turn = Turn::new(Agent::Claude, PathBuf::new(), "x".into(), None);
    turn.mode = PermissionMode::Plan;
    let mut cmd = std::process::Command::new("claude");
    turn.start_claude(&mut cmd);
    let args: Vec<_> = cmd
        .get_args()
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    let at = args.iter().position(|a| a == "--permission-mode").unwrap();
    assert_eq!(args[at + 1], "plan");

    // Leaving plan mode is refused to the agent; the plan stays for the person.
    let exit = json!({"type":"control_request","request_id":"p","request":{"subtype":"can_use_tool","tool_name":"ExitPlanMode","input":{"plan":"1. Editar a.ts"}}});
    let Step::Write(reply) = turn.handle(exit.clone()).unwrap() else {
        panic!("a recusa deve ser enviada ao Claude")
    };
    assert_eq!(reply["response"]["request_id"], "p");
    assert_eq!(reply["response"]["response"]["behavior"], "deny");
    assert!(turn.permission.is_none());
    let plan = turn.blocks.iter().find(|b| b.kind == "plan").unwrap();
    assert_eq!(plan.text, "1. Editar a.ts");

    // Outside a planning turn the same request is an ordinary approval.
    let mut normal = Turn::new(Agent::Claude, PathBuf::new(), "x".into(), None);
    normal.handle(exit).unwrap();
    assert!(normal.permission.is_some());

    // Codex plans in a read-only sandbox that never escalates.
    let mut codex = Turn::new(Agent::Codex, PathBuf::new(), "x".into(), None);
    codex.mode = PermissionMode::Plan;
    let Step::Write(start) = codex
        .handle(json!({"id":2,"result":{"data":[{"model":"official","isDefault":true}]}}))
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(start["params"]["sandbox"], "read-only");
    assert_eq!(start["params"]["approvalPolicy"], "never");
}

#[test]
fn planning_prompt_wraps_requests_but_not_commands() {
    let text = planning_prompt("Troque o botão");
    assert!(text.starts_with("[Planejamento do BÓRAX]"));
    assert!(text.ends_with("Pedido:\nTroque o botão"));
    assert_eq!(planning_prompt("/review src"), "/review src");
    assert_eq!(planning_prompt("$skill x"), "$skill x");
}
