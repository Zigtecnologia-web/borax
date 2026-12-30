use crate::storage::Store;
use rusqlite::{params, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Link {
    pub id: i64,
    pub version: i64,
}
const STALE: &str = "Tarefa alterada ou indisponível. Atualize a lista antes de continuar.";
impl Link {
    pub fn attach(&self, tx: &Transaction<'_>, root: &str, session: i64) -> Result<(), String> {
        let count=tx.execute("UPDATE tasks SET version=version+1 WHERE root=? AND id=? AND version=? AND json_extract(body,'$.done')=0 AND EXISTS(SELECT 1 FROM sessions WHERE id=? AND working_directory=tasks.root)",params![root,self.id,self.version,session]).map_err(err)?;
        if count != 1 {
            return Err(STALE.into());
        }
        tx.execute(
            "INSERT INTO task_sessions(task,session) VALUES(?,?)",
            [self.id, session],
        )
        .map_err(err)?;
        Ok(())
    }
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Step {
    text: String,
    done: bool,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Jira {
    #[serde(default)]
    completed: bool,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    assignee: String,
    #[serde(default)]
    avatar: String,
    #[serde(default)]
    reporter: String,
    #[serde(default, rename = "reporterAvatar")]
    reporter_avatar: String,
    #[serde(default)]
    parent: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    epic: String,
    #[serde(default, rename = "epicName", skip_serializing_if = "String::is_empty")]
    epic_name: String,
    #[serde(default)]
    subtask: bool,
    #[serde(default)]
    children: Vec<String>,
    server: i64,
    account: String,
    cloud: String,
    issue: String,
    key: String,
    status: String,
    url: String,
    updated: String,
    synced: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Body {
    title: String,
    notes: String,
    planned: String,
    due: String,
    done: bool,
    steps: Vec<Step>,
    jira: Option<Jira>,
}
fn err(_: rusqlite::Error) -> String {
    "Não foi possível gravar ou consultar as tarefas. Confira se o item já foi importado.".into()
}
fn date(s: &str) -> bool {
    if s.is_empty() {
        return true;
    }
    if s.len() != 10
        || !s.is_ascii()
        || &s[4..5] != "-"
        || &s[7..8] != "-"
        || !s
            .bytes()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
    {
        return false;
    }
    let y = s[..4].parse::<usize>().unwrap_or(0);
    let m = s[5..7].parse::<usize>().unwrap_or(0);
    let d = s[8..].parse::<usize>().unwrap_or(0);
    let leap = y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
    y > 0
        && d > 0
        && d <= match m {
            2 => 28 + usize::from(leap),
            4 | 6 | 9 | 11 => 30,
            1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
            _ => 0,
        }
}
fn prepare(mut body: Body) -> Result<(String, String), String> {
    body.title = crate::redact::text(body.title.trim());
    body.notes = crate::redact::text(&body.notes);
    for item in &mut body.steps {
        item.text = crate::redact::text(&item.text);
    }
    if body.title.is_empty()
        || body.title.len() > 1024
        || body.title.contains(['\n', '\r'])
        || body.notes.len()
            > if body.jira.is_some() {
                256 * 1024
            } else {
                64 * 1024
            }
        || !date(&body.planned)
        || !date(&body.due)
        || body.steps.len() > 100
        || body
            .steps
            .iter()
            .any(|s| s.text.trim().is_empty() || s.text.len() > 1024)
    {
        return Err("Confira o título, as datas e os limites de tamanho da tarefa.".into());
    }
    let mut origin = String::new();
    if let Some(j) = &mut body.jira {
        if j.assignee.trim().is_empty() || !crate::jira_avatar::valid(&j.avatar) {
            j.avatar.clear();
        }
        if j.reporter.trim().is_empty() || !crate::jira_avatar::valid(&j.reporter_avatar) {
            j.reporter_avatar.clear();
        }
        body.done = j.completed;
        if j.kind.len() > 256
            || !matches!(j.category.as_str(), "" | "new" | "indeterminate" | "done")
            || j.assignee.len() > 512
            || j.reporter.len() > 512
            || j.parent.len() > 128
            || j.epic.len() > 128
            || j.epic_name.len() > 1024
            || j.epic_name.contains(char::is_control)
            || j.children.len() > 5000
            || j.children.iter().any(|v| v.len() > 128)
            || !crate::mcp::jira::valid_id(j.server)
            || [
                &j.account, &j.cloud, &j.issue, &j.key, &j.status, &j.url, &j.updated, &j.synced,
            ]
            .iter()
            .any(|s| s.trim().is_empty() || s.len() > 1024 || s.contains(char::is_control))
            || !j.url.starts_with("https://")
        {
            return Err("Origem Jira inválida.".into());
        }
        origin = serde_json::json!([j.server, j.cloud, j.account, j.issue]).to_string();
    }
    let data = serde_json::to_string(&body).map_err(|_| STALE)?;
    Ok((data, origin))
}
fn save(store: &Store, project: i64, link: Option<Link>, body: Body) -> Result<i64, String> {
    let (data, origin) = prepare(body)?;
    let db = store.db()?;
    if let Some(l) = link {
        let n=db.execute("UPDATE tasks SET body=?,version=version+1 WHERE id=? AND version=? AND origin=? AND root=(SELECT path FROM projects WHERE id=?)",params![data,l.id,l.version,origin,project]).map_err(err)?;
        if n == 1 {
            Ok(l.id)
        } else {
            Err(STALE.into())
        }
    } else {
        db.query_row("INSERT INTO tasks(root,body,origin) SELECT path,?,? FROM projects WHERE id=? RETURNING id",params![data,origin,project],|r|r.get(0)).map_err(err)
    }
}
#[tauri::command]
pub fn save_task(
    store: State<'_, Store>,
    project: i64,
    link: Option<Link>,
    body: Body,
) -> Result<i64, String> {
    save(&store, project, link, body)
}
fn list(store: &Store, project: i64) -> Result<Vec<serde_json::Value>, String> {
    let db = store.db()?;
    let mut q=db.prepare("SELECT t.id,t.version,t.body,(SELECT max(session) FROM task_sessions WHERE task=t.id),
        (SELECT json_group_array(json_object('day',day,'minutes',minutes,'note',note)) FROM task_time WHERE task=t.id) FROM tasks t JOIN projects p ON p.path=t.root WHERE p.id=? ORDER BY t.id DESC").map_err(err)?;
    let rows = q
        .query_map([project], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, String>(4)?,
            ))
        })
        .map_err(err)?;
    rows.map(|row| {
        let (id, version, data, session, logs) = row.map_err(err)?;
        let time: serde_json::Value = serde_json::from_str(&logs).map_err(|_| STALE)?;
        let body: Body = serde_json::from_str(&data).map_err(|_| STALE)?;
        Ok(serde_json::json!({"id":id,"version":version,"body":body,"session":session,"time":time}))
    })
    .collect()
}
#[tauri::command]
pub fn list_tasks(store: State<'_, Store>, project: i64) -> Result<Vec<serde_json::Value>, String> {
    list(&store, project)
}

#[test]
fn isolation_dates_and_retention() {
    assert!(date("2024-02-29") && !date("2026-02-29") && !date("2026-13-02"));
    let tmp = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let path = tmp.path().join("test.sqlite");
    let store = Store::open(&path).unwrap();
    let a = store.register(tmp.path(), None).unwrap();
    let b = store.register(other.path(), None).unwrap();
    let body = || Body {
        title: "Teste".into(),
        notes: String::new(),
        planned: String::new(),
        due: String::new(),
        done: false,
        steps: vec![],
        jira: None,
    };
    let id = save(&store, a, None, body()).unwrap();
    let link = || Some(Link { id, version: 1 });
    assert!(list(&store, b).unwrap().is_empty());
    assert!(save(&store, b, link(), body()).is_err());
    save(&store, a, link(), body()).unwrap();
    assert!(save(&store, a, link(), body()).is_err());
    store.forget(a).unwrap();
    drop(store);
    let store = Store::open(&path).unwrap();
    let a = store.register(tmp.path(), None).unwrap();
    assert_eq!(list(&store, a).unwrap()[0]["version"], 2);
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    server: i64,
    agent: String,
    cloud: String,
    url: String,
    account: String,
    code: String,
    name: String,
    synced: String,
}
#[tauri::command]
pub fn jira_binding(store: State<'_, Store>, project: i64) -> Result<Option<Binding>, String> {
    store.project_path(project)?;
    store
        .read_value(&format!("jira.{project}"))?
        .map(|raw| serde_json::from_str(&raw).map_err(|_| STALE.into()))
        .transpose()
}
#[tauri::command]
pub fn jira_unlink(store: State<'_, Store>, project: i64) -> Result<(), String> {
    store.project_path(project)?;
    store
        .db()?
        .execute(
            "DELETE FROM preferences WHERE key=?",
            [format!("jira.{project}")],
        )
        .map_err(err)?;
    Ok(())
}
#[tauri::command]
pub fn jira_apply(
    store: State<'_, Store>,
    project: i64,
    binding: Binding,
    previous: Option<Binding>,
    items: Vec<Body>,
) -> Result<Vec<String>, String> {
    apply(&store, project, binding, previous, items)
}
fn apply(
    store: &Store,
    project: i64,
    b: Binding,
    previous: Option<Binding>,
    items: Vec<Body>,
) -> Result<Vec<String>, String> {
    if !crate::mcp::jira::valid_id(b.server)
        || !matches!(b.agent.as_str(), "claude" | "codex")
        || !b.url.starts_with("https://")
        || [&b.code, &b.cloud, &b.account, &b.name, &b.url, &b.synced]
            .iter()
            .any(|s| s.is_empty() || s.len() > 1024 || s.contains(char::is_control))
        || b.code.len() > 50
        || !b
            .code
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_')
        || items.len() > 5000
    {
        return Err("Vínculo Jira inválido.".into());
    }
    let mut db = store.db()?;
    let tx = db.transaction().map_err(err)?;
    let root: String = tx
        .query_row("SELECT path FROM projects WHERE id=?", [project], |r| {
            r.get(0)
        })
        .map_err(err)?;
    let key = format!("jira.{project}");
    let prior: Option<String> = tx
        .query_row("SELECT value FROM preferences WHERE key=?", [&key], |r| {
            r.get(0)
        })
        .optional()
        .map_err(err)?;
    // Somente na troca explícita do conector para o mesmo projeto remoto.
    let replacing = previous.as_ref().filter(|old| {
        old.server != b.server
            && (old.server < 0 || b.server < 0)
            && old.cloud == b.cloud
            && old.account == b.account
            && old.url == b.url
            && old.code == b.code
    });
    let expected = previous
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|_| STALE)?;
    if prior != expected {
        return Err("Vínculo alterado. Atualize a lista.".into());
    }
    let raw = serde_json::to_string(&b).map_err(|_| STALE)?;
    // Um item inválido é ignorado e informado; os demais seguem na mesma transação.
    let received = items.len();
    let mut skipped = Vec::new();
    for body in items {
        let j = body.jira.as_ref().ok_or(STALE)?;
        if j.server != b.server
            || j.account != b.account
            || j.cloud != b.cloud
            || !j.key.starts_with(&format!("{}-", b.code))
            || j.url != format!("{}/browse/{}", b.url, j.key)
        {
            return Err("Demanda fora do projeto Jira vinculado.".into());
        }
        let key = j.key.clone();
        let prior_origin = replacing
            .map(|old| serde_json::json!([old.server, j.cloud, j.account, j.issue]).to_string());
        let Ok((data, origin)) = prepare(body) else {
            skipped.push(key);
            continue;
        };
        if let Some(old) = prior_origin {
            // Mantém o id da tarefa, horas e conversas. Se já existem as duas
            // origens, conserva ambas sem mesclar históricos distintos.
            tx.execute(
                "UPDATE OR IGNORE tasks SET origin=? WHERE root=? AND origin=?",
                params![origin, root, old],
            )
            .map_err(err)?;
        }
        // Merge only remote fields, retaining local state even if edited while the request ran.
        tx.execute("INSERT INTO tasks(root,origin,body) VALUES(?,?,?)
 ON CONFLICT(root,origin) WHERE origin<>'' DO UPDATE SET
 body=json_set(excluded.body,'$.planned',json_extract(tasks.body,'$.planned'),'$.steps',json(tasks.body->'$.steps')),
 version=tasks.version+1 WHERE tasks.body->>'$.jira.server' IS NOT excluded.body->>'$.jira.server' OR tasks.body->>'$.jira.updated' IS NOT excluded.body->>'$.jira.updated' OR tasks.body->>'$.jira.key' IS NOT excluded.body->>'$.jira.key' OR tasks.body->>'$.jira.completed' IS NOT excluded.body->>'$.jira.completed' OR tasks.body->>'$.jira.status' IS NOT excluded.body->>'$.jira.status' OR tasks.body->>'$.jira.category' IS NOT excluded.body->>'$.jira.category' OR tasks.body->>'$.jira.children' IS NOT excluded.body->>'$.jira.children' OR tasks.body->>'$.jira.parent' IS NOT excluded.body->>'$.jira.parent' OR tasks.body->>'$.jira.epic' IS NOT excluded.body->>'$.jira.epic' OR tasks.body->>'$.jira.epicName' IS NOT excluded.body->>'$.jira.epicName' OR tasks.body->>'$.jira.reporter' IS NOT excluded.body->>'$.jira.reporter' OR tasks.body->>'$.jira.reporterAvatar' IS NOT excluded.body->>'$.jira.reporterAvatar' OR tasks.body->>'$.jira.avatar' IS NOT excluded.body->>'$.jira.avatar' OR tasks.body->>'$.jira.assignee' IS NOT excluded.body->>'$.jira.assignee'",params![root,origin,data]).map_err(err)?;
    }
    if received > 0 && skipped.len() == received {
        return Err("Nenhuma tarefa passou na validação. Confira os campos e os limites de tamanho no Jira. O vínculo anterior foi mantido.".into());
    }
    tx.execute("INSERT INTO preferences(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,raw]).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(skipped)
}
#[test]
fn jira_batch_merges_and_rolls_back() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("sync.sqlite");
    let store = Store::open(&path).unwrap();
    let id = store.register(tmp.path(), None).unwrap();
    let binding = |time: &str| Binding {
        server: 8,
        agent: "claude".into(),
        cloud: "c".into(),
        url: "https://example.org".into(),
        account: "abc".into(),
        code: "ME".into(),
        name: "Mais".into(),
        synced: time.into(),
    };
    let item = |key: &str, time: &str| Body {
        title: time.into(),
        notes: String::new(),
        planned: String::new(),
        due: String::new(),
        done: false,
        steps: vec![],
        jira: Some(Jira {
            completed: false,
            kind: "Story".into(),
            category: "indeterminate".into(),
            assignee: String::new(),
            avatar: String::new(),
            reporter: String::new(),
            reporter_avatar: String::new(),
            parent: String::new(),
            epic: String::new(),
            epic_name: String::new(),
            subtask: false,
            children: vec![],
            server: 8,
            account: "abc".into(),
            cloud: "c".into(),
            issue: "1".into(),
            key: key.into(),
            status: "Em andamento".into(),
            url: format!("https://example.org/browse/{key}"),
            updated: time.into(),
            synced: time.into(),
        }),
    };
    let mut long = item("ME-472", "1");
    long.notes = "a".repeat(83_549);
    assert!(prepare(long).is_ok());
    let mut large = item("ME-472", "1");
    large.notes = "a".repeat(256 * 1024 + 1);
    assert!(prepare(large).is_err());
    let mut task = item("ME-1", "1");
    task.done = true;
    task.planned = "2026-12-23".into();
    task.steps.push(Step {
        text: "Ler".into(),
        done: true,
    });
    save(&store, id, None, task).unwrap();
    apply(&store, id, binding("2"), None, vec![item("ME-1", "2")]).unwrap();
    drop(store);
    let store = Store::open(&path).unwrap();
    assert!(apply(
        &store,
        id,
        binding("3"),
        Some(binding("2")),
        vec![item("ME-1", "3"), item("NO-1", "4")]
    )
    .is_err());
    let rows = list(&store, id).unwrap();
    assert_eq!(rows.len(), 1);
    let body = &rows[0]["body"];
    assert_eq!(body["title"], "2");
    assert_eq!(body["done"], false);
    assert_eq!(body["steps"][0]["done"], true);
    assert_eq!(body["planned"], "2026-12-23");
    assert!(apply(&store, id, binding("4"), None, vec![]).is_err());
    apply(&store, id, binding("5"), Some(binding("2")), vec![]).unwrap();
    let mut odd = item("ME-2", "6");
    odd.jira.as_mut().unwrap().category = "other".into();
    assert!(prepare(odd).is_err());
    let mut invalid = item("ME-3", "6");
    invalid.jira.as_mut().unwrap().status = String::new();
    assert!(
        apply(&store, id, binding("6"), Some(binding("5")), vec![invalid])
            .unwrap_err()
            .contains("Nenhuma tarefa")
    );
    let mut broken = item("ME-3", "6");
    broken.jira.as_mut().unwrap().status = String::new();
    let mut fresh = item("ME-4", "6");
    fresh.jira.as_mut().unwrap().issue = "4".into();
    fresh.jira.as_mut().unwrap().category = "new".into();
    let skipped = apply(
        &store,
        id,
        binding("6"),
        Some(binding("5")),
        vec![broken, fresh],
    )
    .unwrap();
    assert_eq!(skipped, vec!["ME-3".to_string()]);
    let rows = list(&store, id).unwrap();
    assert_eq!(rows.len(), 2);
    assert!(rows
        .iter()
        .any(|r| r["body"]["jira"]["key"] == "ME-4" && r["body"]["jira"]["category"] == "new"));
    let mut switched = binding("7");
    switched.server = -(1_i64 << 52);
    let mut same = item("ME-1", "2");
    same.jira.as_mut().unwrap().server = switched.server;
    apply(&store, id, switched, Some(binding("6")), vec![same]).unwrap();
    let after = list(&store, id).unwrap();
    assert_eq!(after.len(), 2);
    let original = rows
        .iter()
        .find(|r| r["body"]["jira"]["key"] == "ME-1")
        .unwrap();
    let kept = after.iter().find(|r| r["id"] == original["id"]).unwrap();
    assert_eq!(kept["body"]["jira"]["server"], -(1_i64 << 52));
    assert_eq!(kept["body"]["steps"][0]["done"], true);
    assert_eq!(kept["body"]["planned"], "2026-12-23");
}

#[tauri::command]
pub fn task_time(
    store: State<'_, Store>,
    project: i64,
    task: i64,
    day: String,
    minutes: u16,
    note: String,
) -> Result<(), String> {
    record_time(&store, project, task, &day, minutes, &note)
}
fn record_time(
    store: &Store,
    project: i64,
    task: i64,
    day: &str,
    minutes: u16,
    note: &str,
) -> Result<(), String> {
    if day.is_empty() || !date(day) || !(1..=1440).contains(&minutes) || note.len() > 1024 {
        return Err("Confira a data e informe entre 1 e 1440 minutos.".into());
    }
    let n=store.db()?.execute("INSERT INTO task_time(task,day,minutes,note) SELECT t.id,?,?,? FROM tasks t JOIN projects p ON p.path=t.root WHERE p.id=? AND t.id=? AND (SELECT coalesce(sum(minutes),0) FROM task_time WHERE task=t.id AND day=?)+?<=1440",params![day,minutes,crate::redact::text(note.trim()),project,task,day,minutes]).map_err(err)?;
    if n != 1 {
        return Err("Tarefa indisponível ou limite diário excedido.".into());
    }
    Ok(())
}

#[test]
fn old_jira_checkmarks_do_not_close_remote_work() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("tasks.db");
    let store = Store::open(&path).unwrap();
    let id = store.register(tmp.path(), None).unwrap();
    store.db().unwrap().execute_batch(r#"INSERT INTO tasks(root,body,origin) VALUES('p','{"done":true}','jira'),('p','{"done":true}','');PRAGMA user_version=14;"#).unwrap();
    drop(store);
    let store = Store::open_desktop(&path).unwrap();
    assert!(path.with_extension("v14.sqlite3").exists());
    let sum: i64 = store
        .db()
        .unwrap()
        .query_row("SELECT sum(body->>'$.done') FROM tasks", [], |r| r.get(0))
        .unwrap();
    assert_eq!(sum, 1);
    assert!(record_time(&store, id, 1, "2026-12-22", 60, "").is_err());
    let body = Body {
        title: "Teste".into(),
        notes: String::new(),
        planned: String::new(),
        due: String::new(),
        done: false,
        steps: vec![],
        jira: None,
    };
    let t = save(&store, id, None, body).unwrap();
    record_time(&store, id, t, "2026-12-22", 45, "Revisão").unwrap();
    assert!(record_time(&store, id, t, "2026-12-22", 1440, "").is_err());
    assert_eq!(list(&store, id).unwrap()[0]["time"][0]["minutes"], 45);
}
