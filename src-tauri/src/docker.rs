use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

const INVALID: &str = "Resposta inválida do Docker.";
const OFFLINE: &str =
    "Verifique se o Docker ou o Colima está iniciado e se o contexto está acessível.";
const MISSING: &str = "Docker CLI indisponível. Verifique a instalação e as permissões.";
const TIMEOUT: &str = "O Docker não respondeu a tempo.";
type Result<T> = std::result::Result<T, &'static str>;
#[derive(Default, PartialEq)]
struct Target {
    context: String,
    host: String,
}
static LOCK: Mutex<Target> = Mutex::new(Target {
    context: String::new(),
    host: String::new(),
});

// Only request selected fields. Never capture raw inspect, environment or labels.
const LIST: &str = r#"{"id":{{json .ID}},"name":{{json .Names}},"image":{{json .Image}},"ports":{{json .Ports}},"status":{{json .Status}},"project":{{json (.Label "com.docker.compose.project")}},"service":{{json (.Label "com.docker.compose.service")}},"number":{{json (.Label "com.docker.compose.container-number")}}}"#;
const DETAIL: &str = r#"{"id":{{json .Id}},"created":{{json .Created}},"started":{{json .State.StartedAt}},"finished":{{json .State.FinishedAt}},"state":{{json .State.Status}},"restarting":{{.State.Restarting}},"exit":{{.State.ExitCode}},"policy":{{json .HostConfig.RestartPolicy.Name}},"limit":{{.HostConfig.Memory}}}"#;
const STATS: &str = r#"{"id":{{json .ID}},"cpu":{{json .CPUPerc}},"memory":{{json .MemUsage}},"percent":{{json .MemPerc}},"pids":{{json .PIDs}}}"#;

#[derive(Deserialize, Serialize)]
struct Item {
    id: String,
    name: String,
    image: String,
    ports: String,
    status: String,
    project: String,
    service: String,
    number: String,
}
#[derive(Deserialize, Serialize)]
struct Detail {
    #[serde(skip_serializing)]
    id: String,
    created: String,
    started: String,
    finished: String,
    state: String,
    restarting: bool,
    exit: i32,
    policy: String,
    limit: u64,
}
#[derive(Deserialize)]
struct Sample {
    id: String,
    cpu: String,
    memory: String,
    percent: String,
    pids: String,
}
#[derive(Serialize)]
struct Usage {
    cpu: f64,
    bytes: f64,
    percent: Option<f64>,
    pids: Option<u64>,
}
#[derive(Serialize)]
struct Container {
    #[serde(flatten)]
    item: Item,
    #[serde(flatten)]
    detail: Detail,
    usage: Option<Usage>,
}
#[derive(Serialize)]
pub struct Snapshot {
    context: String,
    containers: Vec<Container>,
}
#[derive(Debug, Serialize)]
pub struct Failure {
    context: String,
    message: &'static str,
    offline: bool,
    runtime: Option<Runtime>,
}

fn executable(name: &str) -> Result<PathBuf> {
    let mut paths = vec![
        PathBuf::from("/usr/local/bin"),
        "/opt/homebrew/bin".into(),
        "/Applications/Docker.app/Contents/Resources/bin".into(),
        "/usr/bin".into(),
    ];
    if let Some(home) = std::env::var_os("HOME") {
        paths.push(PathBuf::from(home).join(".docker/bin"));
    }
    paths.extend(
        std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
            .filter(|p| p.is_absolute()),
    );
    paths
        .into_iter()
        .map(|p| p.join(name))
        .find(|p| p.is_file())
        .ok_or(MISSING)
}

fn run(bin: &Path, args: &[&str], deadline: Instant) -> Result<String> {
    if Instant::now() >= deadline {
        return Err(TIMEOUT);
    }
    let mut cmd = Command::new(bin);
    if args.first() == Some(&"--host") {
        cmd.env_remove("DOCKER_CONTEXT");
    }
    if bin.file_name().is_some_and(|n| n == "colima") {
        // Finder may omit the Homebrew directories needed by Lima.
        let mut paths = vec![
            bin.parent().ok_or(MISSING)?.to_owned(),
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
            PathBuf::from("/Applications/Docker.app/Contents/Resources/bin"),
        ];
        paths.extend(
            std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
                .filter(|p| p.is_absolute()),
        );
        cmd.env("PATH", std::env::join_paths(paths).map_err(|_| MISSING)?);
    }
    let discard = args.contains(&"start") || args.contains(&"stop");
    let mut child = cmd
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(if discard {
            Stdio::null()
        } else {
            Stdio::piped()
        })
        .spawn()
        .map_err(|_| MISSING)?;

    const MAX: u64 = 4 * 1024 * 1024;
    let reader = child.stdout.take().map(|out| {
        thread::spawn(move || {
            let mut buf = String::new();
            out.take(MAX + 1)
                .read_to_string(&mut buf)
                .map_err(|_| INVALID)?;
            if buf.len() as u64 > MAX {
                return Err("A consulta Docker excedeu 4 MiB.");
            }
            Ok(buf)
        })
    });
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let data = match reader {
                    Some(reader) => reader.join().map_err(|_| INVALID)??,
                    None => String::new(),
                };
                return if status.success() {
                    Ok(data)
                } else {
                    Err(OFFLINE)
                };
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(TIMEOUT);
            }
        }
    }
}

fn rows<T: serde::de::DeserializeOwned>(data: String) -> Result<Vec<T>> {
    data.lines()
        .map(|line| serde_json::from_str(line).map_err(|_| INVALID))
        .collect()
}
fn percent(value: &str) -> Option<f64> {
    value
        .strip_suffix('%')?
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite() && *n >= 0.)
}
fn usage(sample: &Sample) -> Option<Usage> {
    let used = sample.memory.split('/').next()?.trim();
    let (value, unit) = used.split_at(used.find(|c: char| c.is_ascii_alphabetic())?);
    let power = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"]
        .iter()
        .position(|u| *u == unit)?;
    let bytes = value.trim().parse::<f64>().ok()? * 1024f64.powi(power as i32);
    if !bytes.is_finite() || bytes < 0. {
        return None;
    }
    Some(Usage {
        cpu: percent(&sample.cpu)?,
        bytes,
        percent: percent(&sample.percent),
        pids: sample.pids.parse().ok(),
    })
}
fn resolve(bin: &Path, target: &mut Target, deadline: Instant) -> Result<()> {
    let info = run(
        bin,
        &[
            "context",
            "inspect",
            "--format",
            "{{.Name}}\t{{.Endpoints.docker.Host}}",
        ],
        deadline,
    )?;
    let (name, host) = info.trim().split_once('\t').ok_or(INVALID)?;
    target.context = name.to_owned();
    if !host.starts_with("unix:///") || host.contains(['\r', '\n']) {
        return Err("Selecione um contexto Docker local com socket Unix.");
    }
    target.host = host.to_owned();
    Ok(())
}
fn collect(bin: &Path, target: &mut Target) -> Result<Snapshot> {
    let deadline = Instant::now() + Duration::from_secs(10);
    resolve(bin, target, deadline)?;
    let host = target.host.as_str();
    let query = |args: Vec<&str>| {
        let mut full = vec!["--host", host];
        full.extend(args);
        run(bin, &full, deadline)
    };
    let items: Vec<Item> = rows(query(vec!["ps", "-a", "--no-trunc", "--format", LIST])?)?;
    if items.iter().any(|i| !valid_id(&i.id)) {
        return Err(INVALID);
    }
    let mut containers = Vec::new();
    for batch in items.chunks(256) {
        let mut args = vec!["container", "inspect", "--format", DETAIL];
        args.extend(batch.iter().map(|i| i.id.as_str()));
        let details: Vec<Detail> = rows(query(args).map_err(|e| {
            if e == OFFLINE {
                "Falha na inspeção. Atualize a lista."
            } else {
                e
            }
        })?)?;
        containers.extend(details);
    }
    let mut details: HashMap<_, _> = containers.into_iter().map(|d| (d.id.clone(), d)).collect();
    let mut containers: Vec<Container> = items
        .into_iter()
        .map(|item| {
            let mut detail = details.remove(&item.id).ok_or(INVALID)?;
            if detail.restarting {
                detail.state = "restarting".into()
            }
            Ok(Container {
                item,
                detail,
                usage: None,
            })
        })
        .collect::<Result<_>>()?;
    let mut args = vec!["stats", "--no-stream", "--no-trunc", "--format", STATS];
    args.extend(
        containers
            .iter()
            .filter(|c| c.detail.state == "running")
            .map(|c| c.item.id.as_str()),
    );
    if args.len() > 5 {
        let samples: Vec<Sample> = query(args).and_then(rows).unwrap_or_default();
        let samples: HashMap<_, _> = samples.iter().map(|s| (&s.id, s)).collect();
        for c in &mut containers {
            if c.detail.state == "running" {
                c.usage = samples.get(&c.item.id).and_then(|s| usage(s));
            }
        }
    }
    Ok(Snapshot {
        context: target.context.clone(),
        containers,
    })
}
#[derive(Debug, Copy, Clone, PartialEq, Deserialize, Serialize)]
pub enum Runtime {
    Colima,
    #[serde(rename = "Docker Desktop")]
    Desktop,
}

fn identify(target: &Target, home: &Path) -> Option<Runtime> {
    let socket = target.host.strip_prefix("unix://")?;
    if target.context == "desktop-linux"
        && Path::new(socket) == home.join(".docker/run/docker.sock")
    {
        return Some(Runtime::Desktop);
    }
    let profile = match target.context.as_str() {
        "colima" => "default",
        name => name.strip_prefix("colima-")?,
    };
    if profile.is_empty()
        || profile.starts_with('-')
        || !profile
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return None;
    }
    let dir = home.join(".colima").join(profile);
    (Path::new(socket) == dir.join("docker.sock") && dir.join("colima.yaml").is_file())
        .then_some(Runtime::Colima)
}

fn runtime(target: &Target) -> Option<Runtime> {
    let home = PathBuf::from(std::env::var_os("HOME")?);
    match identify(target, &home)? {
        Runtime::Colima
            if executable("colima").is_ok() && std::env::var_os("COLIMA_HOME").is_none() =>
        {
            Some(Runtime::Colima)
        }
        Runtime::Desktop if Path::new("/Applications/Docker.app").is_dir() => {
            Some(Runtime::Desktop)
        }
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    StartEngine { runtime: Runtime },
    Start { id: String },
    Stop { id: String },
}

const CHANGED: &str = "O contexto Docker mudou. Atualize e tente novamente.";
fn execute(bin: &Path, previous: &Target, context: &str, action: Action) -> Result<()> {
    let mut target = Target::default();
    resolve(bin, &mut target, Instant::now() + Duration::from_secs(10))?;
    if target != *previous || target.context != context {
        return Err(CHANGED);
    }
    let host = target.host.as_str();
    let stopping = matches!(action, Action::Stop { .. });
    match action {
        Action::StartEngine { runtime: expected } => {
            if runtime(&target) != Some(expected) {
                return Err(CHANGED);
            }
            let deadline = Instant::now() + Duration::from_secs(120);
            match expected {
                Runtime::Colima => {
                    let profile = context.strip_prefix("colima-").unwrap_or("default");
                    launch_colima(&executable("colima")?, profile, deadline)?;
                }
                Runtime::Desktop => {
                    run(bin, &["desktop", "start", "--timeout", "110"], deadline)
                        .map_err(|_| "Não foi possível iniciar o Docker Desktop. Verifique o aplicativo e a CLI.")?;
                }
            }
        }
        Action::Start { id } | Action::Stop { id } => {
            if !valid_id(&id) {
                return Err(INVALID);
            }
            let deadline = Instant::now() + Duration::from_secs(45);
            let info = run(
                bin,
                &[
                    "--host",
                    host,
                    "container",
                    "inspect",
                    "--format",
                    "{{.Id}} {{.State.Status}}",
                    &id,
                ],
                deadline,
            )
            .map_err(|_| "Não foi possível verificar o container. Atualize a lista.")?;
            let (actual, state) = info.trim().split_once(' ').ok_or(INVALID)?;
            if actual != id {
                return Err(INVALID);
            }
            let (command, failure) = match (stopping, state) {
                (true, "running") => ("stop", "Não foi possível confirmar a parada do container. Confira o estado na lista."),
                (false, "created" | "exited") => ("start", "Não foi possível iniciar o container. Verifique o Docker e as portas disponíveis."),
                _ => return Err("O container mudou de estado. Confira a lista."),
            };
            run(bin, &["--host", host, "container", command, &id], deadline)
                .map_err(|_| failure)?;
        }
    }
    Ok(())
}

fn launch_colima(bin: &Path, profile: &str, deadline: Instant) -> Result<()> {
    run(
        bin,
        &["start", "--profile", profile, "--activate=false"],
        deadline,
    )
    .map(|_| ())
    .map_err(|_| "Não foi possível iniciar o Colima. Confira o perfil com colima status.")
}

fn valid_id(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

#[tauri::command]
pub async fn docker_action(context: String, action: Action) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = LOCK
            .try_lock()
            .map_err(|_| "Operação Docker em andamento.")?;
        execute(&executable("docker")?, &target, &context, action)
    })
    .await
    .map_err(|_| "Falha na operação Docker.")?
}

#[tauri::command]
pub async fn docker_snapshot() -> std::result::Result<Snapshot, Failure> {
    let fail = |message| Failure {
        context: String::new(),
        message,
        offline: false,
        runtime: None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut target = LOCK.try_lock().map_err(|_| fail("Coleta em andamento."))?;
        *target = Target::default();
        executable("docker")
            .and_then(|bin| collect(&bin, &mut target))
            .map_err(|message| Failure {
                context: target.context.clone(),
                runtime: if matches!(message, OFFLINE | TIMEOUT) {
                    runtime(&target)
                } else {
                    None
                },
                message,
                offline: matches!(message, OFFLINE | MISSING),
            })
    })
    .await
    .map_err(|_| fail("Falha na consulta Docker."))?
}

#[test]
#[ignore = "Apenas detecta o ambiente local sem iniciar serviços"]
fn docker_detect_local() {
    let mut target = Target::default();
    resolve(
        &executable("docker").unwrap(),
        &mut target,
        Instant::now() + Duration::from_secs(10),
    )
    .unwrap();
    let detected = runtime(&target);
    println!("{}: {detected:?}", target.context);
    assert!(detected.is_some());
}

#[test]
#[ignore = "Consulta somente leitura do contexto Docker local"]
fn docker_local() {
    let snapshot = collect(&executable("docker").unwrap(), &mut Target::default()).unwrap();
    let running = snapshot
        .containers
        .iter()
        .filter(|c| c.detail.state == "running")
        .count();
    let metrics = snapshot
        .containers
        .iter()
        .filter(|c| c.usage.is_some())
        .count();
    println!(
        "{}: {} containers, {running} ativos, {metrics} métricas",
        snapshot.context,
        snapshot.containers.len()
    );
    assert_eq!(running, metrics);
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt};
    #[test]
    fn identifies_only_matching_local_runtimes() {
        let dir = fixture(r#"echo "$@" > "$0.args""#);
        let home = dir.path();
        let mut target = Target {
            context: "colima".into(),
            host: format!("unix://{}/.colima/default/docker.sock", home.display()),
        };
        assert_eq!(identify(&target, home), None);
        fs::create_dir_all(home.join(".colima/default")).unwrap();
        fs::write(home.join(".colima/default/colima.yaml"), "").unwrap();
        assert_eq!(identify(&target, home), Some(Runtime::Colima));
        target.context = "desktop-linux".into();
        assert_eq!(identify(&target, home), None);
        target.host = format!("unix://{}/.docker/run/docker.sock", home.display());
        assert_eq!(identify(&target, home), Some(Runtime::Desktop));
        launch_colima(
            &home.join("docker"),
            "dev",
            Instant::now() + Duration::from_secs(2),
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(home.join("docker.args")).unwrap().trim(),
            "start --profile dev --activate=false"
        );
    }

    #[test]
    fn starts_and_stops_only_verified_container_on_same_socket() {
        let dir = fixture(
            r#"case "$1" in
        context) printf 'local\tunix:///fixture\n';;
        --host) case "$4" in
        inspect) echo "$7 $(cat "$0.state")";;
        start|stop) echo "$@" > "$0.args";;
        *) exit 1;;
        esac;;
        esac"#,
        );
        let bin = dir.path().join("docker");
        let args = bin.with_extension("args");
        let id = "b".repeat(64);
        let mut target = Target {
            context: "local".into(),
            host: "unix:///other".into(),
        };
        let action = || Action::Start { id: id.clone() };
        assert_eq!(execute(&bin, &target, "local", action()), Err(CHANGED));
        target.host = "unix:///fixture".into();
        assert_eq!(execute(&bin, &target, "old", action()), Err(CHANGED));
        assert_eq!(
            execute(
                &bin,
                &target,
                "local",
                Action::Start {
                    id: "--help".into()
                }
            ),
            Err(INVALID)
        );
        fs::write(bin.with_extension("state"), "running").unwrap();
        assert!(execute(&bin, &target, "local", action()).is_err());
        assert!(!args.exists());
        fs::write(bin.with_extension("state"), "exited").unwrap();
        execute(&bin, &target, "local", action()).unwrap();
        assert_eq!(
            fs::read_to_string(&args).unwrap().trim(),
            format!("--host unix:///fixture container start {id}")
        );
        let stop = || Action::Stop { id: id.clone() };
        fs::remove_file(&args).unwrap();
        assert!(execute(&bin, &target, "local", stop()).is_err());
        fs::write(bin.with_extension("state"), "running").unwrap();
        assert_eq!(execute(&bin, &target, "other", stop()), Err(CHANGED));
        assert!(!args.exists());
        execute(&bin, &target, "local", stop()).unwrap();
        assert_eq!(
            fs::read_to_string(args).unwrap().trim(),
            format!("--host unix:///fixture container stop {id}")
        );
    }
    #[test]
    fn rejects_unrecognized_docker_actions() {
        assert!(serde_json::from_str::<Action>(r#"{"kind":"stop","id":"abc"}"#).is_ok());
        assert!(serde_json::from_str::<Action>(r#"{"kind":"kill","id":"abc"}"#).is_err());
        assert!(
            serde_json::from_str::<Action>(r#"{"kind":"stop","id":"abc","force":true}"#).is_err()
        );
    }
    fn fixture(script: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("docker");
        fs::write(&file, format!("#!/bin/sh\n{script}\n")).unwrap();
        fs::set_permissions(file, fs::Permissions::from_mode(0o700)).unwrap();
        dir
    }
    #[test]
    fn rejects_remote_and_invalid_ids() {
        for (host, error) in [
            (
                "ssh://test",
                "Selecione um contexto Docker local com socket Unix.",
            ),
            ("unix:///fixture", INVALID),
        ] {
            let dir = fixture(&format!(
                r#"case "$1" in
 context) printf 'test\t%s\n' '{host}';;
 *) echo '{{"id":"--bad","name":"test","image":"db","status":"","project":"","service":"","number":"","ports":""}}';;
 esac"#
            ));
            assert_eq!(
                collect(&dir.path().join("docker"), &mut Target::default()).err(),
                Some(error)
            );
        }
    }
    #[test]
    fn stopped_only_skips_stats() {
        let dir=fixture(r#"case "$1" in
 context) printf 'local\tunix:///fixture\n';;
 --host) case "$3" in
 ps) echo '{"id":"ID64","name":"test","image":"db","status":"Exited","project":"","service":"","number":"","ports":""}';;
 container) echo '{"id":"ID64","created":"2026","started":"2026","finished":"2026","state":"exited","restarting":false,"exit":0,"policy":"no","limit":0}';;
 *) touch "$0.unexpected";exit 1;;
 esac;;
 esac"#.replace("ID64",&"a".repeat(64)).as_str());
        let result = collect(&dir.path().join("docker"), &mut Target::default()).unwrap();
        assert_eq!(result.containers.len(), 1);
        assert!(!dir.path().join("docker.unexpected").exists());
        assert_eq!(
            serde_json::to_value(result).unwrap()["containers"][0]["state"],
            "exited"
        );
    }
    #[test]
    fn bounds_process_and_converts_units() {
        let dir = fixture("exec /bin/sleep 5");
        assert_eq!(
            run(
                &dir.path().join("docker"),
                &[],
                Instant::now() + Duration::from_millis(100)
            ),
            Err(TIMEOUT)
        );
        let sample = Sample {
            id: String::new(),
            cpu: "123.5%".into(),
            memory: "1.5GiB / 2GiB".into(),
            percent: "75%".into(),
            pids: "5".into(),
        };
        let u = usage(&sample).unwrap();
        assert_eq!(u.bytes, 1610612736.);
        assert_eq!(u.cpu, 123.5);
        assert_eq!(u.pids, Some(5));
    }
}
