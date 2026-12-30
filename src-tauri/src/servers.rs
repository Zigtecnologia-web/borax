pub mod catalog;
use crate::{files, storage::Store};
use serde::Serialize;
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::{
    collections::{HashMap, VecDeque},
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{State, WebviewWindow};

const FAILED: &str = "Não foi possível consultar os servidores locais.";
const CHANGED: &str = "O servidor mudou. Atualize a lista.";
#[derive(Default, Clone)]
pub struct Servers(Arc<Mutex<HashMap<u32, Job>>>);
struct Job {
    child: Child,
    root: PathBuf,
    manager: String,
    preferred: Option<u16>,
    ended: bool,
    project: i64,
    name: String,
    port: u16,
    log: Log,
}
type Log = Arc<Mutex<VecDeque<u8>>>;
fn drain(mut pipe: impl Read + Send + 'static, log: Log) {
    std::thread::spawn(move || {
        let mut bytes = [0; 4096];
        while let Ok(n) = pipe.read(&mut bytes) {
            if n == 0 {
                break;
            }
            let Ok(mut buf) = log.lock() else { break };
            buf.extend(&bytes[..n]);
            let excess = buf.len().saturating_sub(16384);
            buf.drain(..excess);
        }
    });
}

impl Job {
    fn running(&mut self) -> bool {
        if !self.ended && matches!(self.child.try_wait(), Ok(Some(_))) {
            self.terminate();
        }
        !self.ended
    }
    fn terminate(&mut self) {
        if self.ended {
            return;
        }
        self.ended = true;

        #[cfg(windows)]
        let _ = self.child.kill();
        #[cfg(unix)]
        {
            let group = -(self.child.id() as i32);
            // Only our own dedicated groups are eligible for group signals.
            unsafe {
                libc::kill(group, libc::SIGTERM);
            }
            for _ in 0..20 {
                let _ = self.child.try_wait();
                if unsafe { libc::kill(group, 0) } != 0 {
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            unsafe {
                libc::kill(group, libc::SIGKILL);
            }
        }
        let _ = self.child.wait();
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        self.terminate()
    }
}
#[derive(Serialize, PartialEq, Clone, Debug)]
struct Listener {
    project: i64,
    pid: i32,
    port: u16,
    program: String,
    url: String,
    owner: Option<u32>,
}
#[derive(Serialize)]
struct Instance {
    directory: PathBuf,
    manager: String,
    preferred: Option<u16>,
    project: i64,
    name: String,
    pid: u32,
    port: u16,
    running: bool,
    conflict: bool,
}
#[derive(Serialize)]
pub struct Snapshot {
    listeners: Vec<Listener>,
    instances: Vec<Instance>,
}
fn lsof(args: &[&str]) -> Result<String, String> {
    let program = if cfg!(target_os = "macos") {
        "/usr/sbin/lsof"
    } else {
        "/usr/bin/lsof"
    };
    let out = Command::new(program)
        .args(["-nP", "-a", "-F0pcn"])
        .args(args)
        .output()
        .map_err(|_| FAILED)?;
    if !out.status.success() && out.stdout.is_empty() && !out.stderr.is_empty() {
        return Err(FAILED.into());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}
fn fields(data: &str) -> impl Iterator<Item = (i32, &str, &str)> {
    let mut pid = 0;
    let mut program = "";
    data.split('\0').filter_map(move |field| {
        let field = field.trim_start_matches('\n');
        if let Some(s) = field.strip_prefix('p') {
            pid = s.parse().unwrap_or(0);
            program = "";
        }
        if let Some(s) = field.strip_prefix('c') {
            program = s;
        }
        field
            .strip_prefix('n')
            .filter(|_| pid > 1)
            .map(|value| (pid, program, value))
    })
}
#[cfg(test)]
fn roots(store: &Store) -> Result<Vec<(i64, PathBuf)>, String> {
    let db = store.db()?;
    let mut stmt = db
        .prepare("SELECT id,path FROM projects ORDER BY length(path) DESC")
        .map_err(|_| FAILED)?;
    let rows = stmt
        .query_map([], |row| {
            Ok((row.get(0)?, PathBuf::from(row.get::<_, String>(1)?)))
        })
        .map_err(|_| FAILED)?;
    rows.collect::<Result<_, _>>().map_err(|_| FAILED.into())
}
#[cfg(windows)]
fn listeners(_: &[(i64, PathBuf)]) -> Result<Vec<Listener>, String> {
    Ok(vec![])
}
#[cfg(unix)]
fn listeners(roots: &[(i64, PathBuf)]) -> Result<Vec<Listener>, String> {
    if roots.is_empty() {
        return Ok(vec![]);
    }
    let uid = unsafe { libc::geteuid() }.to_string();
    let ports = lsof(&["-u", &uid, "-iTCP", "-sTCP:LISTEN"])?;
    let ids = fields(&ports)
        .map(|(pid, _, _)| pid.to_string())
        .collect::<Vec<_>>()
        .join(",");
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let dirs = lsof(&["-p", &ids, "-u", &uid, "-d", "cwd"])?;
    let mut found = vec![];
    for (pid, program, addr) in fields(&ports) {
        if !matches!(
            program.to_ascii_lowercase().as_str(),
            "node"
                | "bun"
                | "deno"
                | "php"
                | "python"
                | "python3"
                | "ruby"
                | "next-server"
                | "vite"
                | "http-server"
                | "java"
                | "dotnet"
                | "uvicorn"
                | "flask"
                | "go"
                | "server"
        ) {
            continue;
        }
        let Some((host, port)) = addr.rsplit_once(':') else {
            continue;
        };
        let Ok(port) = port.parse::<u16>() else {
            continue;
        };
        if !matches!(host, "*" | "127.0.0.1" | "[::1]" | "0.0.0.0" | "[::]") {
            continue;
        }
        let Some((_, _, cwd)) = fields(&dirs).find(|(id, _, _)| *id == pid) else {
            continue;
        };
        let Some((project, _)) = roots
            .iter()
            .find(|(_, root)| Path::new(cwd).starts_with(root))
        else {
            continue;
        };
        let row = Listener {
            pid,
            program: program.into(),
            project: *project,
            port,
            owner: None,
            url: format!(
                "http://{}:{port}",
                match host {
                    "127.0.0.1" => "127.0.0.1",
                    _ => "localhost",
                }
            ),
        };
        if !found.contains(&row) {
            found.push(row)
        }
    }
    found.sort_by_key(|l| l.port);
    Ok(found)
}
// Only direct framework commands accept extra arguments. Other scripts get PORT.
fn framework(script: &str) -> (u16, &'static [&'static str]) {
    if script.contains(['&', '|', ';', '>', '<', '\n', '#']) {
        return (3000, &[]);
    }
    let mut words = script.split_whitespace();
    let first = words.next();
    let second = words.next();
    match (first, second) {
        (Some("vite"), Some("preview")) => (4173, &["--port", "--strictPort"]),
        (Some("vite"), _) => (5173, &["--port", "--strictPort"]),
        (Some("next"), Some("dev" | "start")) => (3000, &["--port"]),
        (Some("astro"), Some("dev" | "preview")) => (4321, &["--port"]),
        (Some("ng"), Some("serve")) => (4200, &["--port"]),
        (Some("vue-cli-service"), Some("serve")) => (8080, &["--port"]),
        _ => (3000, &[]),
    }
}
fn free_port(base: u16, jobs: &HashMap<u32, Job>) -> Result<u16, String> {
    use std::net::TcpListener;
    (base..=base.saturating_add(1000))
        .find(|&port| {
            !jobs.values().any(|job| !job.ended && job.port == port)
                && TcpListener::bind(("127.0.0.1", port)).is_ok()
                && TcpListener::bind(("::1", port)).is_ok()
        })
        .ok_or_else(|| "Nenhuma porta local disponível.".into())
}
impl Servers {
    pub fn busy(&self) -> bool {
        self.0
            .lock()
            .is_ok_and(|mut jobs| jobs.values_mut().any(Job::running))
    }

    pub fn stop_all(&self) {
        self.0.lock().unwrap().clear()
    }
    #[cfg(test)]
    fn snapshot(&self, store: &Store) -> Result<Snapshot, String> {
        self.collect(&roots(store)?, None)
    }
    fn collect(&self, roots: &[(i64, PathBuf)], project: Option<i64>) -> Result<Snapshot, String> {
        let mut listeners = listeners(roots)?;
        let mut jobs = self.0.lock().map_err(|_| FAILED)?;
        let mut instances = vec![];
        for (&pid, job) in jobs.iter_mut() {
            if project.is_some_and(|p| p != job.project) {
                continue;
            }
            let running = job.running();
            let conflict = !running
                && job.log.lock().is_ok_and(|mut log| {
                    let text = String::from_utf8_lossy(log.make_contiguous());
                    text.contains("EADDRINUSE") || text.contains("already in use")
                });
            instances.push(Instance {
                directory: job.root.clone(),
                manager: job.manager.clone(),
                preferred: job.preferred,
                project: job.project,
                name: job.name.clone(),
                pid,
                port: job.port,
                running,
                conflict,
            });
        }
        instances.sort_by_key(|j| j.pid);
        #[cfg(unix)]
        for row in &mut listeners {
            let group = unsafe { libc::getpgid(row.pid) };
            if let Some(job) = jobs.get(&(group as u32)).filter(|j| !j.ended) {
                row.owner = Some(group as u32);
                row.project = job.project;
            }
        }
        listeners.retain(|row| project.is_none_or(|p| row.project == p));
        Ok(Snapshot {
            listeners,
            instances,
        })
    }
    fn remove(&self, project: i64, name: &str, pid: u32) -> Result<(), String> {
        let mut jobs = self.0.lock().map_err(|_| FAILED)?;
        if jobs
            .get(&pid)
            .is_none_or(|job| job.project != project || job.name != name)
        {
            return Err(CHANGED.into());
        }
        jobs.remove(&pid);
        Ok(())
    }
    #[cfg(windows)]
    fn launch(&self, _: catalog::Launch, _: i64, _: String, _: Option<u32>) -> Result<u32, String> {
        Err("Gerenciamento de grupos de processos indisponível no Windows.".into())
    }
    #[cfg(unix)]
    fn launch(
        &self,
        launch: catalog::Launch,
        project: i64,
        name: String,
        restart: Option<u32>,
    ) -> Result<u32, String> {
        let catalog::Launch {
            root,
            manager,
            script,
            port: preferred,
        } = launch;
        let executable = crate::agents::process::locate(&manager).ok_or_else(|| {
            format!(
                "{manager} não encontrado no PATH. Instale o gerenciador indicado pelo projeto."
            )
        })?;
        if let Some(pid) = restart {
            let jobs = self.0.lock().map_err(|_| FAILED)?;
            if jobs.get(&pid).is_none_or(|j| j.root != root) {
                return Err(CHANGED.into());
            }
            drop(jobs);
            self.remove(project, &name, pid)?;
        }
        let mut jobs = self.0.lock().map_err(|_| FAILED)?;
        jobs.retain(|_, j| j.running() || j.project != project || j.name != name || j.root != root);
        let (base, flags) = framework(&script);
        let port = free_port(preferred.unwrap_or(base), &jobs)?;
        let mut command = Command::new(executable);
        command.arg("run");
        if manager == "npm" {
            command.arg("--silent");
        }
        command
            .arg(&name)
            .env("PORT", port.to_string())
            .env("NO_COLOR", "1");
        if let Some((flag, extra)) = flags.split_first() {
            if manager == "npm" {
                command.arg("--");
            }
            command.args([*flag, &port.to_string()]).args(extra);
        }
        let mut child = command
            .env("PATH", crate::agents::process::path())
            .current_dir(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0)
            .spawn()
            .map_err(|_| format!("Não foi possível iniciar {manager}."))?;
        let pid = child.id();
        let log = Log::default();
        drain(child.stdout.take().unwrap(), log.clone());
        drain(child.stderr.take().unwrap(), log.clone());
        jobs.insert(
            pid,
            Job {
                child,
                root,
                manager,
                preferred,
                ended: false,
                project,
                name,
                port,
                log,
            },
        );
        Ok(pid)
    }
}
#[tauri::command]
pub fn dev_logs(servers: State<'_, Servers>, project: i64, pid: u32) -> Result<String, String> {
    let jobs = servers.0.lock().map_err(|_| FAILED)?;
    let job = jobs
        .get(&pid)
        .filter(|j| j.project == project)
        .ok_or(CHANGED)?;
    let mut buf = job.log.lock().map_err(|_| FAILED)?;
    Ok(crate::redact::text(&String::from_utf8_lossy(
        buf.make_contiguous(),
    )))
}
#[tauri::command]
pub async fn dev_servers(
    store: State<'_, Store>,
    servers: State<'_, Servers>,
    project: i64,
) -> Result<Snapshot, String> {
    let (store, servers) = (store.inner().clone(), servers.inner().clone());
    tauri::async_runtime::spawn_blocking(move || {
        let paths = catalog::bases(&store, project)?
            .into_iter()
            .map(|p| (project, p))
            .collect::<Vec<_>>();
        servers.collect(&paths, Some(project))
    })
    .await
    .map_err(|_| FAILED)?
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    project: i64,
    name: String,
    directory: PathBuf,
    port: Option<u16>,
    stop: Option<u32>,
    restart: Option<u32>,
}
#[tauri::command]
pub async fn dev_script(
    app: WebviewWindow,
    store: State<'_, Store>,
    servers: State<'_, Servers>,
    request: Request,
) -> Result<Option<u32>, String> {
    let Request {
        project,
        name,
        directory,
        port,
        stop,
        restart,
    } = request;
    if project <= 0 || !catalog::valid_name(&name) || (stop.is_some() && restart.is_some()) {
        return Err(CHANGED.into());
    }
    let servers = servers.inner().clone();
    if let Some(pid) = stop {
        return tauri::async_runtime::spawn_blocking(move || {
            servers.remove(project, &name, pid).map(|_| None)
        })
        .await
        .map_err(|_| FAILED)?;
    }
    let store = store.inner().clone();
    let approved = catalog::resolve(&store, project, &directory, &name, port)?;
    let action = if restart.is_some() {
        crate::i18n::pick("Reiniciar", "Restart")
    } else {
        crate::i18n::pick("Iniciar", "Start")
    };
    if !crate::platform::confirm(
        &app,
        crate::i18n::pick("Servidor de desenvolvimento", "Development server"),
        crate::i18n::say!(
            "{action} {} run {name} em {}? O script terá acesso à sua conta local.",
            "{action} {} run {name} in {}? The script will have access to your local account.",
            approved.manager,
            approved.root.display()
        ),
        action,
    )
    .await?
    {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(move || {
        if catalog::resolve(&store, project, &directory, &name, port)? != approved {
            return Err(CHANGED.into());
        }
        servers.launch(approved, project, name, restart).map(Some)
    })
    .await
    .map_err(|_| FAILED)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    #[test]
    #[ignore = "requer npm e o Vite instalado em node_modules"]
    fn vite_occupied_port() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::open(&tmp.path().join("db")).unwrap();
        let id = store.register(tmp.path(), Some("vite fixture")).unwrap();
        let root = store.project_path(id).unwrap();
        let bin = root.join("node_modules/.bin");
        std::fs::create_dir_all(&bin).unwrap();
        let vite = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../node_modules/.bin/vite")
            .canonicalize()
            .unwrap();
        std::os::unix::fs::symlink(vite, bin.join("vite")).unwrap();
        std::fs::write(root.join("package.json"), r#"{"scripts":{"dev":"vite"}}"#).unwrap();
        std::fs::write(root.join("index.html"), "isolated-vite").unwrap();
        // An existing listener on 5173 already exercises the collision.
        let occupied = std::net::TcpListener::bind(("127.0.0.1", 5173)).ok();
        let jobs = Servers::default();
        for _ in 0..2 {
            let pid = jobs
                .launch(
                    catalog::resolve(&store, id, &root, "dev", None).unwrap(),
                    id,
                    "dev".into(),
                    None,
                )
                .unwrap();
            let mut found = false;
            for _ in 0..100 {
                let snapshot = jobs.snapshot(&store).unwrap();
                if let Some(row) = snapshot.listeners.iter().find(|r| r.owner == Some(pid)) {
                    assert!(row.port > 5173);
                    assert_eq!(row.url, format!("http://localhost:{}", row.port));
                    assert_eq!(row.port, jobs.0.lock().unwrap()[&pid].port);
                    let mut stream = std::net::TcpStream::connect(("localhost", row.port)).unwrap();
                    stream
                        .set_read_timeout(Some(Duration::from_secs(5)))
                        .unwrap();
                    std::io::Write::write_all(
                        &mut stream,
                        b"GET / HTTP/1.0\r\nHost: localhost\r\nConnection: close\r\n\r\n",
                    )
                    .unwrap();
                    let mut body = String::new();
                    stream.read_to_string(&mut body).unwrap();
                    assert!(body.contains("isolated-vite"));
                    found = true;
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            assert!(found, "Vite did not start");
        }
        jobs.stop_all();
        assert!(jobs.snapshot(&store).unwrap().listeners.is_empty());
        drop(occupied);
    }
    #[test]
    fn separate_instances_skip_occupied_ports() {
        use std::net::TcpListener;
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("db")).unwrap();
        let id = store.register(dir.path(), Some("app")).unwrap();
        let root = store.project_path(id).unwrap();
        let jobs = Servers::default();
        let external = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let occupied = external.local_addr().unwrap().port();
        assert_ne!(free_port(occupied, &HashMap::new()).unwrap(), occupied);
        assert_eq!(framework("vite").0, 5173);
        assert_eq!(framework("vite preview").0, 4173);
        assert_eq!(framework("next dev").1, ["--port"]);
        std::fs::write(
            root.join("package.json"),
            r#"{"scripts":{"dev":"node fixture.cjs"}}"#,
        )
        .unwrap();
        std::fs::write(root.join("fixture.cjs"),r#"console.log('fixture');require('http').createServer().listen(+process.env.PORT,'127.0.0.1')"#).unwrap();
        let first = jobs
            .launch(
                catalog::resolve(&store, id, &root, "dev", None).unwrap(),
                id,
                "dev".into(),
                None,
            )
            .unwrap();
        let second = jobs
            .launch(
                catalog::resolve(&store, id, &root, "dev", None).unwrap(),
                id,
                "dev".into(),
                None,
            )
            .unwrap();
        let mut snapshot = jobs.snapshot(&store).unwrap();
        for _ in 0..50 {
            if snapshot.listeners.len() == 2 {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
            snapshot = jobs.snapshot(&store).unwrap();
        }
        assert_eq!(snapshot.listeners.len(), 2);
        assert_ne!(snapshot.listeners[0].port, snapshot.listeners[1].port);
        for job in &snapshot.instances {
            assert!(snapshot
                .listeners
                .iter()
                .any(|l| l.owner == Some(job.pid) && l.port == job.port));
        }
        assert!(jobs.remove(id, "dev", std::process::id()).is_err());
        jobs.remove(id, "dev", first).unwrap();
        assert!(jobs
            .snapshot(&store)
            .unwrap()
            .listeners
            .iter()
            .any(|l| l.owner == Some(second)));
        jobs.stop_all();
        assert!(TcpListener::bind(external.local_addr().unwrap()).is_err());
    }
    #[test]
    fn two_projects_with_ephemeral_ports_and_restart() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("db")).unwrap();
        let jobs = Servers::default();
        let start = |id| {
            let root = store.project_path(id).unwrap();
            std::fs::write(
                root.join("package.json"),
                r#"{"scripts":{"dev":"node fixture.cjs","build":"false"}}"#,
            )
            .unwrap();
            std::fs::write(
                root.join("fixture.cjs"),
                r#"require('http').createServer().listen(0,'127.0.0.1')"#,
            )
            .unwrap();
            assert!(catalog::resolve(&store, id, &root, "missing", None).is_err());
            jobs.launch(
                catalog::resolve(&store, id, &root, "dev", None).unwrap(),
                id,
                "dev".into(),
                None,
            )
            .unwrap()
        };
        let wait = |count| {
            for _ in 0..50 {
                let rows = jobs.snapshot(&store).unwrap().listeners;
                if rows.len() == count {
                    return rows;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            panic!("expected {count} listeners")
        };
        let a = store.register(dir.path(), Some("front a")).unwrap();
        let b = store.register(dir.path(), Some("front b")).unwrap();
        let first = start(a);
        start(b);
        let rows = wait(2);
        assert_ne!(rows[0].port, rows[1].port);
        assert!(rows.iter().all(|row| row.owner.is_some()));
        assert!(jobs.remove(b, "dev", first).is_err());
        jobs.remove(a, "dev", first).unwrap();
        assert_eq!(wait(1)[0].project, b);
        let pid = start(a);
        wait(2);
        let root = store.project_path(a).unwrap();
        assert!(jobs
            .launch(
                catalog::resolve(&store, a, &root, "dev", None).unwrap(),
                a,
                "dev".into(),
                Some(0)
            )
            .is_err());
        jobs.launch(
            catalog::resolve(&store, a, &root, "dev", None).unwrap(),
            a,
            "dev".into(),
            Some(pid),
        )
        .unwrap();
        wait(2);
        jobs.stop_all();
        wait(0);
    }
}

/// Node, npm e npx no PATH reconstruído, para avisar antes do clique.
#[derive(Serialize)]
pub struct NodeRuntime {
    node: bool,
    npm: bool,
    npx: bool,
}
#[tauri::command]
pub async fn node_runtime() -> NodeRuntime {
    tauri::async_runtime::spawn_blocking(|| {
        use crate::agents::process::locate;
        NodeRuntime {
            node: locate("node").is_some(),
            npm: locate("npm").is_some(),
            npx: locate("npx").is_some(),
        }
    })
    .await
    .unwrap_or(NodeRuntime {
        node: false,
        npm: false,
        npx: false,
    })
}
