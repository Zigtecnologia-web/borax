use super::Agent;
use serde_json::Value;
use std::{
    env,
    ffi::OsString,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

pub struct Process {
    child: Child,
    pub lines: Receiver<Result<String, String>>,
    /// Últimos bytes do stderr, só em memória, para classificar falhas.
    stderr: Arc<Mutex<Vec<u8>>>,
    stderr_done: Receiver<()>,
}
const STDERR_TAIL: usize = 8 * 1024;
fn configure(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
}

fn stop(child: &mut Child, grace: u64) {
    child.stdin.take();
    let deadline = Instant::now() + Duration::from_millis(grace);
    while Instant::now() < deadline {
        if matches!(child.try_wait(), Ok(Some(_))) {
            break;
        }
        thread::sleep(Duration::from_millis(15))
    }
    #[cfg(unix)]
    {
        // Only signal the dedicated process group created in configure.
        let group = -(child.id() as i32);
        unsafe {
            libc::kill(group, libc::SIGTERM);
        }
        for _ in 0..12 {
            let _ = child.try_wait();
            if unsafe { libc::kill(group, 0) } != 0 {
                break;
            }
            thread::sleep(Duration::from_millis(25));
        }
        unsafe {
            libc::kill(group, libc::SIGKILL);
        }
    }
    #[cfg(not(unix))]
    let _ = child.kill();
    let _ = child.wait();
}

pub(super) fn probe_limited(command: Command, limit: u64) -> Option<(bool, String)> {
    probe_full(command, limit).map(|(ok, out, _)| (ok, out))
}
/// Como probe_limited, devolvendo também o stderr, onde alguns CLIs
/// informam o status.
fn probe_full(mut command: Command, limit: u64) -> Option<(bool, String, String)> {
    configure(&mut command);
    let mut child = command.spawn().ok()?;
    child.stdin.take();
    let mut stdout = child.stdout.take()?;
    let mut stderr = child.stderr.take()?;
    let output = thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stdout.by_ref().take(limit).read_to_end(&mut bytes);
        bytes
    });
    let errors = thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stderr.by_ref().take(65536).read_to_end(&mut bytes);
        let _ = std::io::copy(&mut stderr, &mut std::io::sink());
        bytes
    });
    let start = Instant::now();
    let result = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status.success()),
            Ok(None) if start.elapsed() < Duration::from_secs(8) => {
                thread::sleep(Duration::from_millis(30))
            }
            _ => break None,
        }
    };
    stop(&mut child, 0);
    let success = result?;
    let text = |b: Vec<u8>| String::from_utf8_lossy(&b).into_owned();
    Some((
        success,
        text(output.join().ok()?),
        text(errors.join().unwrap_or_default()),
    ))
}

/// Variáveis do shell de login repassadas aos processos dos agentes. Os
/// valores ficam só em memória e nunca vão para o frontend, logs ou SQLite.
const PASSTHROUGH: &[&str] = &[
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
    "all_proxy",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "CLAUDE_CONFIG_DIR",
    "CODEX_HOME",
    "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "ANTHROPIC_VERTEX_PROJECT_ID",
    "CLOUD_ML_REGION",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "AWS_PROFILE",
    "AWS_REGION",
    "AWS_DEFAULT_REGION",
    "OPENAI_BASE_URL",
];
/// Credenciais que o usuário já exportou no shell. Repassadas apenas quando
/// a preferência permitir (ADR 041).
const KEYS: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "OPENAI_API_KEY",
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
    "AWS_SESSION_TOKEN",
];
const MARKER: &str = "__BORAX_ENV__";

pub struct Environment {
    pub path: OsString,
    vars: Vec<(String, OsString)>,
}
impl Environment {
    fn agent_vars(&self) -> impl Iterator<Item = (&str, &OsString)> {
        let keys = KEYS_ENABLED.load(Ordering::Relaxed);
        self.vars
            .iter()
            .filter(move |(k, _)| keys || !KEYS.contains(&k.as_str()))
            .map(|(k, v)| (k.as_str(), v))
    }
    pub fn has_key(&self, agent: Agent) -> bool {
        let names: &[&str] = match agent {
            Agent::Claude => &["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
            Agent::Codex => &["OPENAI_API_KEY"],
        };
        KEYS_ENABLED.load(Ordering::Relaxed)
            && self.vars.iter().any(|(k, _)| names.contains(&k.as_str()))
    }
}

static KEYS_ENABLED: AtomicBool = AtomicBool::new(true);
static CURRENT: Mutex<Option<Arc<Environment>>> = Mutex::new(None);

pub fn set_shell_keys(enabled: bool) {
    KEYS_ENABLED.store(enabled, Ordering::Relaxed)
}
/// Descarta o ambiente lido. A próxima consulta lê o shell de novo, para
/// encontrar um CLI instalado com o aplicativo aberto.
pub fn refresh() {
    if let Ok(mut current) = CURRENT.lock() {
        *current = None;
    }
    if let Ok(mut cache) = INSPECTED.lock() {
        cache.clear();
    }
}
pub fn environment() -> Arc<Environment> {
    let mut current = CURRENT.lock().unwrap_or_else(|e| e.into_inner());
    current
        .get_or_insert_with(|| {
            Arc::new(load(
                env::var_os("HOME").map(PathBuf::from),
                env::var_os("SHELL").map(PathBuf::from),
                env::var_os("PATH"),
            ))
        })
        .clone()
}
pub(crate) fn config_dir(agent: &str) -> Option<PathBuf> {
    let key = match agent {
        "codex" => "CODEX_HOME",
        "claude" => "CLAUDE_CONFIG_DIR",
        _ => return None,
    };
    environment()
        .agent_vars()
        .find(|(k, _)| *k == key)
        .map(|(_, v)| PathBuf::from(v))
        .or_else(|| env::var_os(key).map(PathBuf::from))
}
pub(crate) fn path() -> OsString {
    environment().path.clone()
}
/// PATH e variáveis do shell para os processos dos agentes.
pub fn apply(cmd: &mut Command) {
    let env = environment();
    cmd.env("PATH", &env.path);
    for (k, v) in env.agent_vars() {
        cmd.env(k, v);
    }
}
pub fn apply_pty(cmd: &mut portable_pty::CommandBuilder) {
    let env = environment();
    cmd.env("PATH", &env.path);
    for (k, v) in env.agent_vars() {
        cmd.env(k, v);
    }
}

fn shell_dump(shell: &Path, args: &[&str], home: &Path) -> Option<Vec<(String, OsString)>> {
    let mut cmd = Command::new(shell);
    cmd.current_dir(home)
        .args(args)
        .arg(format!("printf '\\n{MARKER}\\n'; /usr/bin/env -0"));
    let (ok, text) = probe_limited(cmd, 1024 * 1024)?;
    if !ok {
        return None;
    }
    Some(parse_dump(&text))
}
pub(super) fn parse_dump(text: &str) -> Vec<(String, OsString)> {
    let Some(at) = text.rfind(&format!("\n{MARKER}\n")) else {
        return Vec::new();
    };
    text[at + MARKER.len() + 2..]
        .split('\0')
        .filter_map(|entry| {
            let (k, v) = entry.split_once('=')?;
            let k = k.trim_start_matches('\n');
            (k == "PATH" || PASSTHROUGH.contains(&k) || KEYS.contains(&k))
                .then(|| (k.to_owned(), OsString::from(v)))
        })
        .collect()
}
/// Pastas de gerenciadores de versão comuns, usadas quando o shell de login
/// não as exporta.
pub(super) fn extra_dirs(home: &Path) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = [
        ".local/bin",
        ".npm-global/bin",
        ".npm-packages/bin",
        ".volta/bin",
        ".bun/bin",
        ".cargo/bin",
        ".asdf/shims",
        ".local/share/mise/shims",
        ".local/share/fnm/aliases/default/bin",
        "Library/Application Support/fnm/aliases/default/bin",
    ]
    .iter()
    .map(|d| home.join(d))
    .collect();
    // nvm: a versão mais nova instalada, sem executar o nvm.sh.
    if let Ok(entries) = home.join(".nvm/versions/node").read_dir() {
        let mut versions: Vec<(Vec<u64>, PathBuf)> = entries
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().into_string().ok()?;
                Some((parse_version(&name)?, e.path().join("bin")))
            })
            .collect();
        versions.sort_by(|a, b| b.0.cmp(&a.0));
        dirs.extend(versions.into_iter().take(1).map(|v| v.1));
    }
    dirs
}
pub(super) fn load(
    home: Option<PathBuf>,
    shell: Option<PathBuf>,
    inherited: Option<OsString>,
) -> Environment {
    let mut dirs = Vec::new();
    let mut vars = Vec::new();
    if let Some(home) = home.filter(|h| h.is_absolute()) {
        let shell = shell.filter(|s| s.is_absolute());
        // Shells que não aceitam -ilc (nushell) ou perfis quebrados caem no zsh.
        let attempts: Vec<(PathBuf, &[&str])> = shell
            .iter()
            .map(|s| (s.clone(), &["-ilc"][..]))
            .chain([(PathBuf::from("/bin/zsh"), &["-ilc"][..])])
            .chain(shell.iter().map(|s| (s.clone(), &["-lc"][..])))
            .collect();
        for (program, args) in attempts {
            if !program.is_file() {
                continue;
            }
            if let Some(found) = shell_dump(&program, args, &home) {
                if found.iter().any(|(k, _)| k == "PATH") {
                    vars = found;
                    break;
                }
            }
        }
        if let Some((_, line)) = vars.iter().find(|(k, _)| k == "PATH") {
            dirs.extend(env::split_paths(line));
        }
        dirs.extend(extra_dirs(&home));
    }
    vars.retain(|(k, _)| k != "PATH");
    if let Some(old) = inherited {
        dirs.extend(env::split_paths(&old))
    }
    dirs.extend(
        [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/opt/local/bin",
            "/usr/bin",
            "/bin",
            "/Applications/Codex.app/Contents/Resources",
        ]
        .map(PathBuf::from),
    );
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|d| d.is_absolute() && seen.insert(d.clone()));
    Environment {
        path: env::join_paths(dirs).unwrap_or_else(|_| OsString::from("/usr/bin:/bin")),
        vars,
    }
}

fn is_executable(p: &Path) -> bool {
    if !p.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        p.metadata()
            .is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        true
    }
}
/// Scripts instalados pelo npm começam com `#!/usr/bin/env node`.
pub(super) fn needs_node(p: &Path) -> bool {
    let mut head = [0u8; 128];
    let Ok(n) = std::fs::File::open(p).and_then(|mut f| f.read(&mut head)) else {
        return false;
    };
    let head = &head[..n];
    head.starts_with(b"#!")
        && head
            .split(|b| *b == b'\n')
            .next()
            .is_some_and(|line| String::from_utf8_lossy(line).contains("node"))
}
fn find_in(path: &OsString, name: &str) -> Vec<PathBuf> {
    find_any(path, &[native(name)])
}
fn native(name: &str) -> String {
    if cfg!(windows) && Path::new(name).extension().is_none() {
        format!("{name}.exe")
    } else {
        name.to_owned()
    }
}
fn find_any(path: &OsString, names: &[String]) -> Vec<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    env::split_paths(path)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .filter(|p| is_executable(p))
        .filter(|p| seen.insert(p.canonicalize().unwrap_or_else(|_| p.clone())))
        .collect()
}
/// No Windows, npm e npx são scripts .cmd. Os agentes continuam exigindo o
/// executável nativo, em `choose`.
pub(crate) fn locate(name: &str) -> Option<PathBuf> {
    let mut names = vec![native(name)];
    if names[0] != name {
        names.push(format!("{name}.cmd"));
    }
    find_any(&path(), &names).into_iter().next()
}
/// Primeira cópia que consegue rodar: um script do npm sem Node no PATH é
/// ignorado em favor de uma instalação nativa mais adiante.
pub(super) fn choose(path: &OsString, name: &str) -> (Option<PathBuf>, Vec<PathBuf>) {
    let all = find_in(path, name);
    let node = !find_in(path, "node").is_empty();
    let chosen = all.iter().find(|p| node || !needs_node(p)).cloned();
    (chosen, all)
}

fn executable(agent: Agent) -> Option<PathBuf> {
    choose(&path(), agent.name()).0
}

pub fn command(agent: Agent) -> Result<Command, String> {
    let exe = executable(agent).ok_or_else(|| {
        format!(
            "{} não encontrado. Abra Agentes para instalar.",
            agent_label(agent)
        )
    })?;
    let mut cmd = Command::new(exe);
    apply(&mut cmd);
    if let Some(home) = env::var_os("HOME") {
        cmd.current_dir(home);
    }
    Ok(cmd)
}
pub fn agent_label(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "Claude Code",
        Agent::Codex => "Codex",
    }
}

pub(super) fn parse_version(text: &str) -> Option<Vec<u64>> {
    text.split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .find(|t| t.matches('.').count() >= 1 && t.split('.').all(|p| !p.is_empty()))
        .and_then(|t| t.split('.').map(|p| p.parse().ok()).collect())
}
/// Última versão verificada com o BÓRAX (docs/CLI.md). Abaixo dela a
/// atualização é recomendada, sem bloquear (ADR 039).
pub fn verified(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "2.1.345",
        Agent::Codex => "0.146.0",
    }
}
/// Opções que os adaptadores exigem do Claude Code.
pub(super) const CLAUDE_FLAGS: &[&str] = &[
    "--output-format",
    "--input-format",
    "--include-partial-messages",
    "--permission-prompt-tool",
    "--permission-mode",
    "--resume",
];
pub(super) fn claude_capable(help: &str) -> bool {
    CLAUDE_FLAGS.iter().all(|f| help.contains(f))
}

#[derive(Clone)]
struct Inspection {
    version: Option<String>,
    capable: Option<bool>,
}
type Key = (PathBuf, Option<std::time::SystemTime>, u64);
static INSPECTED: Mutex<Vec<(Key, Inspection)>> = Mutex::new(Vec::new());

fn run_with(exe: &Path, args: &[&str]) -> Option<(bool, String)> {
    run_full(exe, args).map(|(ok, out, _)| (ok, out))
}
fn run_full(exe: &Path, args: &[&str]) -> Option<(bool, String, String)> {
    let mut cmd = Command::new(exe);
    apply(&mut cmd);
    if let Some(home) = env::var_os("HOME") {
        cmd.current_dir(home);
    }
    cmd.args(args);
    probe_full(cmd, 65536)
}
fn inspect(agent: Agent, exe: &Path) -> Inspection {
    let meta = exe.metadata().ok();
    let key: Key = (
        exe.to_owned(),
        meta.as_ref().and_then(|m| m.modified().ok()),
        meta.as_ref().map_or(0, |m| m.len()),
    );
    if let Some(found) = INSPECTED
        .lock()
        .ok()
        .and_then(|c| c.iter().find(|(k, _)| *k == key).map(|(_, v)| v.clone()))
    {
        return found;
    }
    let version = run_with(exe, &["--version"])
        .filter(|(ok, _)| *ok)
        .and_then(|(_, out)| parse_version(&out))
        .map(|v| v.iter().map(u64::to_string).collect::<Vec<_>>().join("."));
    let capable = match agent {
        Agent::Claude => run_with(exe, &["--help"]).map(|(ok, help)| ok && claude_capable(&help)),
        Agent::Codex => run_with(exe, &["app-server", "--help"]).map(|(ok, _)| ok),
    };
    let found = Inspection { version, capable };
    if capable.is_some() {
        if let Ok(mut cache) = INSPECTED.lock() {
            cache.push((key, found.clone()));
        }
    }
    found
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Missing,
    NeedsNode,
    Outdated,
    Login,
    Ready,
    Unknown,
}
#[derive(serde::Serialize)]
pub struct Commands {
    install: &'static str,
    update: String,
    login: String,
}
#[derive(serde::Serialize)]
pub struct Availability {
    agent: Agent,
    state: State,
    installed: bool,
    authenticated: Option<bool>,
    path: Option<String>,
    version: Option<String>,
    verified: &'static str,
    update_recommended: bool,
    alternatives: Vec<String>,
    auth_source: Option<&'static str>,
    commands: Commands,
}
fn display(p: &Path) -> String {
    match env::var_os("HOME").map(PathBuf::from) {
        Some(home) if p.starts_with(&home) => {
            format!("~/{}", p.strip_prefix(&home).unwrap_or(p).display())
        }
        _ => p.display().to_string(),
    }
}
/// Origem da autenticação, sem repassar a saída do CLI, que pode conter
/// trechos da chave ou o e-mail da conta.
pub(super) fn auth_source(agent: Agent, output: &str) -> Option<&'static str> {
    match agent {
        Agent::Claude => {
            let v: Value = serde_json::from_str(output).ok()?;
            let provider = v["apiProvider"].as_str().unwrap_or("firstParty");
            let method = v["authMethod"].as_str().unwrap_or("").to_ascii_lowercase();
            Some(if provider != "firstParty" {
                "Provedor de nuvem"
            } else if method.contains("key") || method.contains("token") {
                "Chave de API"
            } else {
                "Conta Claude"
            })
        }
        Agent::Codex => {
            let text = output.to_ascii_lowercase();
            if text.contains("api key") {
                Some("Chave de API")
            } else if text.contains("chatgpt") {
                Some("Conta ChatGPT")
            } else {
                None
            }
        }
    }
}
pub(super) fn older(found: &str, reference: &str) -> bool {
    match (parse_version(found), parse_version(reference)) {
        (Some(a), Some(b)) => a < b,
        _ => false,
    }
}
pub fn check(agent: Agent) -> Availability {
    check_in(agent, &path())
}
pub(super) fn check_in(agent: Agent, path: &OsString) -> Availability {
    let (chosen, all) = choose(path, agent.name());
    let label = agent.name();
    let mut result = Availability {
        agent,
        state: State::Missing,
        installed: false,
        authenticated: None,
        path: None,
        version: None,
        verified: verified(agent),
        update_recommended: false,
        alternatives: all
            .iter()
            .filter(|p| Some(*p) != chosen.as_ref())
            .map(|p| display(p))
            .collect(),
        auth_source: None,
        commands: Commands {
            install: super::setup::install_script(agent),
            update: format!("{label} update"),
            login: match agent {
                Agent::Claude => "claude auth login".into(),
                Agent::Codex => "codex login".into(),
            },
        },
    };
    let Some(exe) = chosen else {
        if !all.is_empty() {
            result.state = State::NeedsNode;
        }
        return result;
    };
    result.installed = true;
    result.path = Some(display(&exe));
    let found = inspect(agent, &exe);
    result.update_recommended = found
        .version
        .as_deref()
        .is_some_and(|v| older(v, verified(agent)));
    result.version = found.version;
    if found.capable == Some(false) {
        result.state = State::Outdated;
        return result;
    }
    let status = match agent {
        Agent::Claude => run_with(&exe, &["auth", "status", "--json"]),
        // O Codex escreve o status no stderr.
        Agent::Codex => run_full(&exe, &["login", "status"]).map(|(ok, out, err)| (ok, out + &err)),
    };
    result.authenticated = status.as_ref().and_then(|(ok, out)| match agent {
        Agent::Claude => serde_json::from_str::<Value>(out).ok()?["loggedIn"].as_bool(),
        Agent::Codex => Some(*ok),
    });
    if result.authenticated == Some(true) {
        result.auth_source = status.as_ref().and_then(|(_, out)| auth_source(agent, out));
    } else if environment().has_key(agent) {
        // Chave exportada no shell: o CLI a usa nos turnos mesmo sem login.
        result.authenticated = Some(true);
        result.auth_source = Some("Chave de API do ambiente");
    }
    result.state = match result.authenticated {
        Some(true) => State::Ready,
        Some(false) => State::Login,
        None => State::Unknown,
    };
    result
}

impl Process {
    pub fn spawn(mut command: Command) -> Result<Self, String> {
        configure(&mut command);
        let mut child = command
            .spawn()
            .map_err(|_| "Falha ao iniciar o processo do agente.")?;
        let stdout = child.stdout.take().unwrap();
        let mut stderr = child.stderr.take().unwrap();
        let (tx, lines) = mpsc::sync_channel(128);
        let tail = Arc::new(Mutex::new(Vec::new()));
        let (done, stderr_done) = mpsc::sync_channel(1);
        let sink = tail.clone();
        thread::spawn(move || {
            let mut chunk = [0u8; 4096];
            while let Ok(n) = stderr.read(&mut chunk) {
                if n == 0 {
                    break;
                }
                if let Ok(mut buf) = sink.lock() {
                    buf.extend_from_slice(&chunk[..n]);
                    let excess = buf.len().saturating_sub(STDERR_TAIL);
                    buf.drain(..excess);
                }
            }
            let _ = done.send(());
        });
        thread::spawn(move || {
            let mut input = BufReader::new(stdout);
            loop {
                let mut line = String::new();
                let result = match input.by_ref().take(16 * 1024 * 1024).read_line(&mut line) {
                    Ok(0) => break,
                    Ok(_) if line.ends_with('\n') => Ok(line),
                    _ => Err("Evento do agente inválido ou superior a 16 MiB.".into()),
                };
                if tx.send(result).is_err() {
                    break;
                }
            }
        });
        Ok(Self {
            child,
            lines,
            stderr: tail,
            stderr_done,
        })
    }
    /// Aguarda brevemente o fim do stderr e devolve o trecho final.
    pub fn stderr_tail(&self) -> String {
        let _ = self.stderr_done.recv_timeout(Duration::from_millis(300));
        self.stderr
            .lock()
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default()
    }
    pub fn send(&mut self, message: Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(&message).map_err(|_| "Mensagem inválida.")?;
        bytes.push(b'\n');
        self.child
            .stdin
            .as_mut()
            .ok_or("Entrada fechada.")?
            .write_all(&bytes)
            .map_err(|_| "O agente fechou a entrada.".into())
    }
    #[cfg(test)]
    pub fn pid(&self) -> u32 {
        self.child.id()
    }
}
impl Drop for Process {
    fn drop(&mut self) {
        stop(&mut self.child, 350)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    fn script(dir: &Path, name: &str, body: &str) -> PathBuf {
        let p = dir.join(name);
        std::fs::write(&p, body).unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        p
    }
    #[test]
    fn shell_dump_keeps_only_allowed_variables() {
        let text =
            "motd\n__BORAX_ENV__\nPATH=/a:/b\0SECRET_X=1\0HTTPS_PROXY=http://p\0OPENAI_API_KEY=k\0";
        let vars = parse_dump(text);
        let names: Vec<_> = vars.iter().map(|v| v.0.as_str()).collect();
        assert_eq!(names, ["PATH", "HTTPS_PROXY", "OPENAI_API_KEY"]);
        assert!(parse_dump("sem marcador").is_empty());
    }
    #[test]
    fn login_shell_environment_and_version_managers() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().canonicalize().unwrap();
        let bin = home.join("custom/bin");
        std::fs::create_dir_all(&bin).unwrap();
        for v in ["v18.2.0", "v22.11.0", "v20.1.0"] {
            std::fs::create_dir_all(home.join(".nvm/versions/node").join(v).join("bin")).unwrap();
        }
        let shell = script(
            &home,
            "fakeshell",
            &format!(
                "#!/bin/sh\nshift\nexec env -i PATH={}:/usr/bin:/bin ANTHROPIC_API_KEY=k SECRET_X=y /bin/sh -c \"$1\"\n",
                bin.display()
            ),
        );
        let env = load(Some(home.clone()), Some(shell), None);
        let dirs: Vec<_> = std::env::split_paths(&env.path).collect();
        assert_eq!(dirs[0], bin);
        assert!(dirs.contains(&home.join(".local/bin")));
        assert!(dirs.contains(&home.join(".nvm/versions/node/v22.11.0/bin")));
        assert!(!dirs.contains(&home.join(".nvm/versions/node/v20.1.0/bin")));
        assert!(dirs.contains(&PathBuf::from("/opt/homebrew/bin")));
        let names: Vec<_> = env.vars.iter().map(|v| v.0.as_str()).collect();
        assert_eq!(names, ["ANTHROPIC_API_KEY"]);
    }
    #[test]
    fn broken_shell_falls_back_to_fixed_directories() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().canonicalize().unwrap();
        let shell = script(&home, "broken", "#!/bin/sh\nexit 3\n");
        let env = load(Some(home.clone()), Some(shell), None);
        let dirs: Vec<_> = std::env::split_paths(&env.path).collect();
        assert!(dirs.contains(&home.join(".local/bin")));
        assert!(dirs.contains(&PathBuf::from("/usr/bin")));
    }
    #[test]
    fn npm_script_without_node_is_skipped_for_native_copy() {
        let tmp = tempfile::tempdir().unwrap();
        let (npm, native) = (tmp.path().join("npm"), tmp.path().join("native"));
        std::fs::create_dir_all(&npm).unwrap();
        std::fs::create_dir_all(&native).unwrap();
        let script_cli = script(&npm, "codex", "#!/usr/bin/env node\nconsole.log(1)\n");
        assert!(needs_node(&script_cli));
        let path = std::env::join_paths([&npm]).unwrap();
        assert_eq!(choose(&path, "codex"), (None, vec![script_cli.clone()]));
        assert_eq!(check_in(Agent::Codex, &path).state, State::NeedsNode);
        let native_cli = script(&native, "codex", "#!/bin/sh\necho codex-cli 0.146.0\n");
        assert!(!needs_node(&native_cli));
        let path = std::env::join_paths([&npm, &native]).unwrap();
        assert_eq!(choose(&path, "codex").0, Some(native_cli));
        // Com node disponível, a primeira cópia do PATH continua valendo.
        script(&npm, "node", "#!/bin/sh\n");
        assert_eq!(choose(&path, "codex").0, Some(script_cli));
    }
    #[test]
    fn a_cli_installed_later_is_found_on_next_lookup() {
        let tmp = tempfile::tempdir().unwrap();
        let path = std::env::join_paths([tmp.path()]).unwrap();
        assert_eq!(check_in(Agent::Claude, &path).state, State::Missing);
        script(tmp.path(), "claude", "#!/bin/sh\necho 2.1.345\n");
        assert!(choose(&path, "claude").0.is_some());
    }
    #[test]
    fn states_from_fixture_cli() {
        set_shell_keys(false);
        let flags = CLAUDE_FLAGS.join(" ");
        let cases = [
            ("2.1.400", flags.as_str(), "true", State::Ready, false),
            ("2.0.1", flags.as_str(), "true", State::Ready, true),
            ("2.1.400", flags.as_str(), "false", State::Login, false),
            ("1.0.0", "--resume", "true", State::Outdated, true),
        ];
        for (version, help, logged, state, recommended) in cases {
            let tmp = tempfile::tempdir().unwrap();
            script(
                tmp.path(),
                "claude",
                &format!(
                    "#!/bin/sh\ncase \"$1\" in\n--version) echo '{version} (Claude Code)';;\n--help) echo '{help}';;\nauth) echo '{{\"loggedIn\":{logged},\"authMethod\":\"claude.ai\",\"email\":\"x@y\"}}';;\nesac\n"
                ),
            );
            let path = std::env::join_paths([tmp.path()]).unwrap();
            let found = check_in(Agent::Claude, &path);
            assert_eq!(found.state, state, "{version} {logged}");
            assert_eq!(found.update_recommended, recommended, "{version}");
            assert_eq!(found.version.as_deref(), Some(version));
            if state == State::Ready {
                assert_eq!(found.auth_source, Some("Conta Claude"));
            }
        }
        set_shell_keys(true);
    }
    #[test]
    fn versions_and_auth_sources() {
        assert_eq!(parse_version("codex-cli 0.146.0"), Some(vec![0, 146, 0]));
        assert_eq!(
            parse_version("2.1.345 (Claude Code)"),
            Some(vec![2, 1, 345])
        );
        assert!(older("0.99.0", "0.146.0"));
        assert!(!older("0.146.1", "0.146.0"));
        assert_eq!(
            auth_source(Agent::Codex, "Logged in using an API key - sk-proj-***"),
            Some("Chave de API")
        );
        assert_eq!(
            auth_source(
                Agent::Claude,
                r#"{"loggedIn":true,"apiProvider":"bedrock"}"#
            ),
            Some("Provedor de nuvem")
        );
    }
    #[test]
    fn two_children_are_isolated() {
        let mut one = Process::spawn(Command::new("/bin/cat")).unwrap();
        let mut two = Process::spawn(Command::new("/bin/cat")).unwrap();
        assert_ne!(one.pid(), two.pid());
        one.send(Value::from("um")).unwrap();
        two.send(Value::from("dois")).unwrap();
        assert_eq!(one.lines.recv().unwrap().unwrap().trim(), "\"um\"");
        drop(one);
        assert_eq!(two.lines.recv().unwrap().unwrap().trim(), "\"dois\"");
    }
    #[test]
    fn missing_binary_is_an_error() {
        assert!(Process::spawn(Command::new("/nonexistent/devstudio")).is_err())
    }
}
