use super::*;
pub(super) fn fixture(mode: &str) -> Config {
    Config {
        name: "Local".into(),
        description: String::new(),
        executable: "node".into(),
        args: vec![
            concat!(env!("CARGO_MANIFEST_DIR"), "/../tests/mcp-fixture.mjs").into(),
            mode.into(),
        ],
        timeout: 5,
        directory: None,
        url: String::new(),
        settings: Default::default(),
        retries: 0,
        execution: 5,
        cwd: false,
        auto: false,
    }
}
#[test]
fn registration() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("db");
    let db = Store::open(&file).unwrap();
    let mut c = fixture("normal");
    let id = config::save(&db, None, &c).unwrap();
    assert!(config::save(&db, None, &c).is_err());
    c.name = "Edited".into();
    config::save(&db, Some(id), &c).unwrap();
    drop(db);
    let db = Store::open(&file).unwrap();
    assert_eq!(config::get(&db, id).unwrap(), c);
    c.args.push("--token=private-marker".into());
    assert!(config::save(&db, Some(id), &c).is_err());
    c.args.clear();
    c.executable = "/missing-borax-fixture".into();
    assert!(c.validate().is_err());
    config::remove(&db, id).unwrap();
    assert!(config::list(&db).unwrap().is_empty());
}
async fn exercise(c: Config, mode: &str) {
    let live = Live::default();
    let refresh = Arc::new(Notify::new());
    let (tx, rx) = oneshot::channel();
    let path = c.validate().unwrap();
    let task = tokio::spawn(client::run(
        c,
        path,
        live.clone(),
        rx,
        refresh.clone(),
        || {},
    ));
    let mut refreshed = false;
    for _ in 0..450 {
        tokio::time::sleep(Duration::from_millis(50)).await;
        if task.is_finished() {
            break;
        }
        let Some(data) = live.lock().unwrap().catalog.clone() else {
            continue;
        };
        if mode == "modern" {
            assert_eq!(data.protocol, "2026-07-28");
            assert!(data.tools.is_empty() && data.resources.is_empty() && data.prompts.is_empty());
        } else {
            assert!(
                !data.tools.is_empty() && !data.resources.is_empty() && !data.prompts.is_empty()
            );
            if mode == "normal" {
                assert_eq!(data.protocol, "2025-11-25");
                if !refreshed {
                    live.lock().unwrap().start_refresh().unwrap();
                    assert!(live.lock().unwrap().start_refresh().is_err());
                    refresh.notify_one();
                    refreshed = true;
                    continue;
                }
                if data.tools[0].name != "test2" {
                    continue;
                }
                assert!(matches!(
                    live.lock().unwrap().refresh,
                    Some(Refresh::Done { changed: true, .. })
                ));
            }
            if mode == "notify" && data.tools[0].name != "test2" {
                continue;
            }
            if mode == "error" {
                let peer = live.lock().unwrap().peer.clone().unwrap();
                let result = peer
                    .call_tool(rmcp::model::CallToolRequestParams::new("test1"))
                    .await
                    .unwrap();
                assert_eq!(result.is_error, Some(true));
            }
            if mode == "exit" {
                continue;
            }
        }
        eprintln!(
            "MCP {} · {} tools · {} resources · {} prompts",
            data.protocol,
            data.tools.len(),
            data.resources.len(),
            data.prompts.len()
        );
        assert!(!serde_json::to_string(&*live.lock().unwrap())
            .unwrap()
            .contains("private-marker"));
        tx.send(()).unwrap();
        task.await.unwrap().unwrap();
        return;
    }
    assert!(task.is_finished(), "Tempo esgotado");
    let err = task.await.unwrap().unwrap_err();
    match mode {
        "timeout" => assert!(err.contains("Tempo limite")),
        "exit" => assert!(err.contains("inesperadamente")),
        _ => panic!("{err}"),
    }
}
#[tokio::test]
async fn controlled_stdio() {
    for mode in ["normal", "modern", "exit", "timeout", "error", "notify"] {
        let mut c = fixture(mode);
        if mode == "timeout" {
            c.timeout = 1;
        }
        exercise(c, mode).await;
    }
}
#[tokio::test]
#[ignore = "Usa servidor externo já instalado, sem invocar ferramentas"]
async fn external_stdio() {
    let mut c = fixture("");
    c.args = vec![std::env::var("BORAX_MCP_JS").unwrap()];
    c.timeout = 20;
    exercise(c, "external").await;
}

#[tokio::test]
#[ignore = "Exige o pacote de validação previamente instalado no cache npm"]
async fn external_npx_offline() {
    let mut c = fixture("");
    c.executable = "npx".into();
    c.args = vec![
        "--offline".into(),
        "--ignore-scripts".into(),
        "-y".into(),
        "@sistemas/mcp".into(),
    ];
    c.timeout = 20;
    exercise(c, "external").await;
}

#[test]
fn protects_references_and_scope() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("db")).unwrap();
    let a = store.register(dir.path(), Some("a")).unwrap();
    let b = store.register(dir.path(), Some("b")).unwrap();
    let mut c = fixture("normal");
    c.cwd = true;
    c.settings.credential = "qa".into();
    c.settings.variable = "MCP_KEY".into();
    let id = config::save(&store, None, &c).unwrap();
    assert!(resolve(&store, id, Some(b)).is_err());
    assert!(resolve(&store, id, None).is_err());
    access::set_enabled(&store, id, a, true).unwrap();
    assert!(resolve(&store, id, Some(a)).is_ok());
    let state = Snapshot {
        secret: Some("test-only-marker".into()),
        ..Default::default()
    };
    assert!(!serde_json::to_string(&state)
        .unwrap()
        .contains("test-only-marker"));
    assert!(contains_secret(
        &serde_json::json!({"nested":["a\"b"]}),
        "a\"b"
    ));
    c.settings
        .values
        .insert("DYLD_INSERT_LIBRARIES".into(), "unsafe".into());
    assert!(c.validate().is_err());
    store.forget(a).unwrap();
    assert_eq!(config::list(&store).unwrap().len(), 1);
    assert!(access::links(&store).unwrap().is_empty());
}

#[test]
fn retired_rules_do_not_grant_access_to_other_profiles() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("db")).unwrap();
    let project = store.register(dir.path(), Some("a")).unwrap();
    let id = config::save(&store, None, &fixture("normal")).unwrap();
    access::set_enabled(&store, id, project, true).unwrap();
    store
        .db()
        .unwrap()
        .execute(
            "INSERT INTO mcp_rules VALUES(?,?,'opencode','tools','*','allow')",
            [project, id],
        )
        .unwrap();
    let link = access::link(&store, project, id).unwrap();
    assert!(link.rules.is_empty());
    for agent in ["claude", "codex", "inspector", "opencode"] {
        assert_eq!(link.policy(agent, "tools", "example"), "deny");
        let rule = access::Rule {
            agent: agent.into(),
            kind: "tools".into(),
            identifier: "*".into(),
            policy: "ask".into(),
        };
        assert_eq!(
            access::grant(&store, id, project, &rule).is_ok(),
            agent != "opencode"
        );
    }
    assert_eq!(access::link(&store, project, id).unwrap().rules.len(), 3);
}

#[test]
fn project_rules_survive_edit_and_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let store = Store::open(&path).unwrap();
    let a = store.register(dir.path(), Some("a")).unwrap();
    let b = store.register(dir.path(), Some("b")).unwrap();
    let id = config::save(&store, None, &fixture("normal")).unwrap();
    for project in [a, b] {
        access::set_enabled(&store, id, project, true).unwrap();
    }
    access::grant(
        &store,
        id,
        a,
        &access::Rule {
            agent: "claude".into(),
            kind: "tools".into(),
            identifier: "*".into(),
            policy: "ask".into(),
        },
    )
    .unwrap();
    let mut settings = transport::Settings::default();
    settings.values.insert("COLOR".into(), "blue".into());
    access::configure(&store, id, a, settings).unwrap();
    access::set_enabled(&store, id, a, false).unwrap();
    assert!(resolve(&store, id, Some(a)).is_err());
    assert!(access::configure(&store, id, a, Default::default()).is_err());
    assert!(resolve(&store, id, Some(b)).is_ok());
    drop(store);
    let db = Store::open(&path).unwrap();
    assert!(access::link(&db, a, id).is_err());
    access::set_enabled(&db, id, a, true).unwrap();
    let mut edited = config::get(&db, id).unwrap();
    edited.name = "Renamed".into();
    config::save(&db, Some(id), &edited).unwrap();
    let link = access::link(&db, a, id).unwrap();
    assert_eq!(link.settings.values["COLOR"], "blue");
    assert_eq!(link.policy("claude", "tools", "read"), "ask");
    assert_eq!(
        access::link(&db, b, id)
            .unwrap()
            .policy("claude", "tools", "read"),
        "deny"
    );
}

#[test]
fn v7_exclusive_becomes_global_without_granting_other_projects() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("studio.sqlite3");
    let db = rusqlite::Connection::open(&path).unwrap();
    for sql in [
        include_str!("../../migrations/001.sql"),
        include_str!("../../migrations/002.sql"),
        include_str!("../../migrations/003.sql"),
        include_str!("../../migrations/004.sql"),
        include_str!("../../migrations/005.sql"),
        include_str!("../../migrations/006.sql"),
        include_str!("../../migrations/007.sql"),
    ] {
        db.execute_batch(sql).unwrap()
    }
    let mut old = serde_json::to_value(fixture("normal")).unwrap();
    old["scope"] = 1.into();
    old["settings"]["credential"] = "fixture-ref".into();
    old["settings"]["variable"] = "MCP_KEY".into();
    db.execute_batch("INSERT INTO projects(name,path) VALUES('a','/a'),('b','/b');")
        .unwrap();
    db.execute(
        "INSERT INTO mcp_servers(name,config) VALUES('Local',?)",
        [old.to_string()],
    )
    .unwrap();
    db.execute_batch("INSERT INTO mcp_links VALUES(1,1,'{}'); INSERT INTO mcp_rules VALUES(1,1,'codex','tools','*','ask');").unwrap();
    drop(db);
    let store = Store::open_desktop(&path).unwrap();
    assert!(path.with_extension("v7.sqlite3").exists());
    assert_eq!(
        access::link(&store, 1, 1)
            .unwrap()
            .policy("codex", "tools", "x"),
        "ask"
    );
    assert_eq!(
        resolve(&store, 1, Some(1)).unwrap().settings.credential,
        "fixture-ref"
    );
    assert!(resolve(&store, 1, Some(2)).is_err());
    access::set_enabled(&store, 1, 2, true).unwrap();
    assert!(resolve(&store, 1, Some(2))
        .unwrap()
        .settings
        .credential
        .is_empty());
    assert_eq!(
        access::link(&store, 2, 1)
            .unwrap()
            .policy("codex", "tools", "x"),
        "deny"
    );
    store.forget(1).unwrap();
    assert_eq!(config::list(&store).unwrap().len(), 1);
    assert!(access::link(&store, 2, 1).is_ok());
    let mut c = config::get(&store, 1).unwrap();
    c.args.push("changed".into());
    config::save(&store, Some(1), &c).unwrap();
    assert!(access::link(&store, 2, 1).is_err());
}

#[test]
fn refresh_distinguishes_same_catalog_failure_and_disconnect() {
    let mut live = Snapshot::default();
    assert!(live.start_refresh().is_err());
    let catalog = client::Catalog {
        protocol: "test".into(),
        version: None,
        discovered: 1,
        announced: vec![],
        templates: vec![],
        tools: vec![],
        resources: vec![],
        prompts: vec![],
    };
    live.connected(catalog.clone());
    assert!(live.refresh.is_none());
    live.start_refresh().unwrap();
    live.connected(catalog);
    assert!(matches!(live.refresh,Some(Refresh::Done{changed:false,at}) if at>1));
    live.start_refresh().unwrap();
    live.finish(Err("Tempo limite de descoberta."));
    assert_eq!(live.refresh, Some(Refresh::Failed));
    live.finish(Ok(()));
    assert!(live.refresh.is_none());
}

#[test]
fn latest_only_targets_unpinned_npx_packages() {
    let mut c = fixture("normal");
    c.args = vec!["-y".into(), "@sistemas/mcp".into(), "--stdio".into()];
    assert!(c.latest_args().is_none());
    c.executable = "Npx".into();
    assert_eq!(
        c.latest_args().unwrap(),
        ["-y", "--prefer-online", "@sistemas/mcp@latest", "--stdio"]
    );
    assert_eq!(c.args[1], "@sistemas/mcp");
    c.executable = "/usr/bin/npx".into();
    c.args[1] = "fixture@latest".into();
    assert_eq!(c.latest_args().unwrap()[2], "fixture@latest");
    for spec in [
        "@sistemas/mcp@0.1.4",
        "fixture@next",
        "user/repo",
        "./local",
        "--offline",
        "https://invalid.example",
        "@scope/../foo",
    ] {
        c.args[1] = spec.into();
        assert!(c.latest_args().is_none());
    }
    c.args = vec!["--offline".into(), "fixture".into()];
    assert!(c.latest_args().is_none());
}
