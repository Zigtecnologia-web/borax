pub mod access;
mod channel;
mod client;
mod config;
pub mod inventory;
pub mod jira;
pub mod login;
pub mod origins;
pub mod resume;
pub mod runtime;
mod transport;
use crate::storage::Store;
use client::Catalog;
use config::Config;
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, State};
use tokio::sync::{oneshot, Notify};

fn contains_secret(value: &serde_json::Value, key: &str) -> bool {
    use serde_json::Value;
    match value {
        Value::String(s) => s.contains(key),
        Value::Object(map) => map
            .iter()
            .any(|(k, v)| k.contains(key) || contains_secret(v, key)),
        Value::Array(items) => items.iter().any(|v| contains_secret(v, key)),
        _ => false,
    }
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
#[derive(Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Status {
    #[default]
    Idle,
    Connecting,
    Connected,
    Stopping,
    Error,
}
#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "lowercase")]
enum Refresh {
    Running,
    Done { at: u64, changed: bool },
    Failed,
}
#[derive(Default, Clone, Serialize)]
struct Snapshot {
    #[serde(skip)]
    peer: Option<rmcp::Peer<rmcp::RoleClient>>,
    #[serde(skip)]
    secret: Option<String>,
    project: Option<i64>,
    listed: HashMap<String, u64>,
    authentication: Option<&'static str>,
    activity: Vec<(u64, String)>,
    status: Status,
    last: Option<u64>,
    catalog: Option<Catalog>,
    refresh: Option<Refresh>,
    previous_version: Option<String>,
    logs: Vec<(u64, &'static str)>,
    error: Option<&'static str>,
}
impl Snapshot {
    fn log(&mut self, msg: &'static str) {
        if self.logs.len() >= 50 {
            self.logs.remove(0);
        }
        self.logs.push((now(), msg))
    }
    fn start_refresh(&mut self) -> Result<(), String> {
        if self.status != Status::Connected {
            return Err("Conecte primeiro.".into());
        }
        if self.refresh == Some(Refresh::Running) {
            return Err("Atualização em andamento.".into());
        }
        self.refresh = Some(Refresh::Running);
        Ok(())
    }
    fn connected(&mut self, mut data: Catalog) {
        if self.status == Status::Stopping {
            return;
        }
        data.discovered = now();
        self.listed.clear();
        self.error = None;
        if self.catalog.is_none() {
            self.refresh = None;
            self.last = Some(now());
            self.log("Conectado.");
        }
        self.status = Status::Connected;
        if let Some(previous) = &self.catalog {
            self.refresh = Some(Refresh::Done {
                at: data.discovered,
                changed: previous.tools != data.tools
                    || previous.resources != data.resources
                    || previous.prompts != data.prompts
                    || previous.templates != data.templates
                    || previous.announced != data.announced,
            });
            let mut removed = vec![];
            for (old, new) in [
                (&previous.tools, &data.tools),
                (&previous.resources, &data.resources),
                (&previous.prompts, &data.prompts),
                (&previous.templates, &data.templates),
            ] {
                let names: std::collections::HashSet<_> = new
                    .iter()
                    .map(|i| i.uri.as_ref().unwrap_or(&i.name))
                    .collect();
                for item in old {
                    let key = item.uri.as_ref().unwrap_or(&item.name);
                    if !names.contains(key) {
                        removed.push(format!("Removida · {key}"))
                    }
                }
            }
            for label in removed {
                self.record(label)
            }
        }
        self.catalog = Some(data);
        self.log("Catálogo atualizado.");
    }
    fn finish(&mut self, result: Result<(), &'static str>) {
        self.refresh = if result.is_err() && self.refresh == Some(Refresh::Running) {
            Some(Refresh::Failed)
        } else {
            None
        };
        self.previous_version = None;
        self.listed.clear();
        self.catalog = None;
        self.peer = None;
        self.secret = None;
        self.error = result.err();
        self.status = if self.error.is_some() {
            Status::Error
        } else {
            Status::Idle
        };
        self.log(self.error.unwrap_or("Desconectado."));
    }
}
type Live = Arc<Mutex<Snapshot>>;
#[derive(Default)]
struct Entry {
    live: Live,
    stop: Option<oneshot::Sender<()>>,
    refresh: Arc<Notify>,
}
impl Entry {
    fn idle(&self) -> Result<(), String> {
        match self.live.lock().unwrap().status {
            Status::Idle | Status::Error => Ok(()),
            _ => Err("Desconecte o servidor primeiro.".into()),
        }
    }
    fn stop(&mut self) {
        let mut s = self.live.lock().unwrap();
        if matches!(s.status, Status::Connecting | Status::Connected) {
            s.status = Status::Stopping;
            s.log("Desconectando.");
            if let Some(stop) = self.stop.take() {
                let _ = stop.send(());
            }
        }
    }
}
/// Servidor conectado agora neste projeto. As origens equivalentes dos
/// agentes só ficam suspensas enquanto isso vale (ADR 073).
pub fn connected_in(manager: &Manager, project: i64, id: i64) -> bool {
    access::live(manager, id).is_ok_and(|live| {
        let s = live.lock().unwrap();
        s.project == Some(project) && s.status == Status::Connected
    })
}

#[derive(Default)]
pub struct Manager(Mutex<HashMap<i64, Entry>>);
impl Manager {
    pub fn detach(&self, project: i64) {
        for e in self.0.lock().unwrap().values_mut() {
            let bound = e.live.lock().unwrap().project == Some(project);
            if bound {
                e.stop()
            }
        }
    }
    pub fn stop_all(&self) {
        let mut entries = self.0.lock().unwrap();
        for e in entries.values_mut() {
            e.stop();
        }
        for _ in 0..350 {
            if entries.values().all(|e| e.idle().is_ok()) {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}
#[derive(Serialize)]
pub struct Server {
    can_update: bool,
    id: i64,
    config: Config,
    live: Snapshot,
}
#[tauri::command]
pub async fn mcp_servers(
    store: State<'_, Store>,
    manager: State<'_, Manager>,
) -> Result<Vec<Server>, String> {
    let entries = manager.0.lock().unwrap();
    Ok(config::list(&store)?
        .into_iter()
        .map(|(id, config)| Server {
            can_update: config.latest_args().is_some(),
            id,
            config,
            live: entries
                .get(&id)
                .map(|e| e.live.lock().unwrap().clone())
                .unwrap_or_default(),
        })
        .collect())
}
#[tauri::command]
pub async fn mcp_save(
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    id: Option<i64>,
    config: Config,
) -> Result<i64, String> {
    let mut entries = manager.0.lock().unwrap();
    if let Some(e) = id.and_then(|k| entries.get(&k)) {
        e.idle()?;
    }
    let key = config::save(&store, id, &config)?;
    entries.remove(&key);
    Ok(key)
}
#[tauri::command]
pub fn mcp_remove(
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    id: i64,
) -> Result<(), String> {
    let mut entries = manager.0.lock().unwrap();
    if let Some(e) = entries.get(&id) {
        e.idle()?;
    }
    config::remove(&store, id)?;
    entries.remove(&id);
    Ok(())
}
use crate::platform::confirm;
fn resolve(store: &Store, id: i64, project: Option<i64>) -> Result<Config, String> {
    let mut c = config::get(store, id)?;
    if let Some(project) = project {
        c.settings.merge(access::link(store, project, id)?.settings);
        if c.cwd {
            c.directory = Some(crate::files::directory(&store.project_path(project)?, "")?)
        }
    } else if c.cwd {
        return Err("Selecione o projeto e habilite o servidor primeiro.".into());
    }
    Ok(c)
}
async fn approve(
    app: &tauri::WebviewWindow,
    store: &Store,
    config: &Config,
    project: Option<i64>,
) -> Result<Option<std::path::PathBuf>, String> {
    let path = config.validate()?;
    let target = if config.url.is_empty() {
        crate::i18n::say!(
            "Executável: {:?}\nArgumentos: {:?}\nPasta: {}",
            "Executable: {:?}\nArguments: {:?}\nFolder: {}",
            path,
            config.args,
            config
                .directory
                .as_ref()
                .map_or(crate::i18n::pick("temporária", "temporary").into(), |d| d
                    .display()
                    .to_string())
        )
    } else {
        config.url.clone()
    };
    let description=crate::i18n::say!("{} · {}\n{}\nCampos públicos: {:?}\nReferência no Chaves: {:?} · {}\nReconexões: {}. Autorize apenas servidores confiáveis. Processos locais têm acesso à sua conta.","{} · {}\n{}\nPublic fields: {:?}\nKeychain reference: {:?} · {}\nReconnections: {}. Only authorize servers you trust. Local processes have access to your account.",config.name,project.map(|p|store.project_path(p).map(|d|d.display().to_string())).transpose()?.unwrap_or_else(||crate::i18n::pick("Descoberta global","Global discovery").into()),target,config.settings.values,config.settings.credential,config.settings.variable,config.retries);
    if !confirm(
        app,
        crate::i18n::pick("Iniciar servidor MCP?", "Start MCP server?"),
        description,
        crate::i18n::pick("Iniciar", "Start"),
    )
    .await?
    {
        return Ok(None);
    }
    Ok(Some(path))
}
#[tauri::command]
pub async fn mcp_probe(
    app: tauri::WebviewWindow,
    store: State<'_, Store>,
    mut config: Config,
    project: Option<i64>,
) -> Result<String, String> {
    if config.cwd {
        let root =
            store.project_path(project.ok_or("Escolha um projeto para a pasta de trabalho.")?)?;
        config.directory = Some(crate::files::directory(&root, "")?);
    }
    config.retries = 0;
    let Some(path) = approve(&app, &store, &config, project).await? else {
        return Ok("Teste cancelado.".into());
    };
    let live = Live::default();
    let (stop, rx) = oneshot::channel();
    let ready = Notify::new();
    let run = client::run(config, path, live.clone(), rx, Arc::default(), || {
        ready.notify_one()
    });
    tokio::pin!(run);
    tokio::select! {
    result=&mut run=>{result?;Err("Servidor encerrou durante o teste.".into())},
    _=ready.notified()=>{
    let _=stop.send(());
    run.await?;
    let state=live.lock().unwrap();
    let data=state.catalog.as_ref().ok_or("Servidor sem catálogo.")?;
    Ok(format!("Teste concluído · MCP {} · {} tools · {} resources · {} prompts. Conexão encerrada.",data.protocol,data.tools.len(),data.resources.len(),data.prompts.len()))
    }
    }
}
#[tauri::command]
pub async fn mcp_connect(
    app: tauri::WebviewWindow,
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    id: i64,
    project: Option<i64>,
    test: Option<bool>,
    latest: Option<bool>,
) -> Result<(), String> {
    let original = resolve(&store, id, project)?;
    let mut config = original.clone();
    let updating = if latest.unwrap_or(false) {
        if test.unwrap_or(false) {
            return Err("Atualização incompatível com teste.".into());
        }
        config.args = original.latest_args().ok_or("Comando npx incompatível.")?;
        let entries = manager.0.lock().unwrap();
        let entry = entries.get(&id).ok_or("Servidor inativo.")?;
        let state = entry.live.lock().unwrap();
        if state.status != Status::Connected || state.project != project {
            return Err("Conexão alterada.".into());
        }
        Some((
            entry.refresh.clone(),
            state.catalog.as_ref().and_then(|c| c.version.clone()),
        ))
    } else {
        None
    };
    let Some(path) = approve(&app, &store, &config, project).await? else {
        return Ok(());
    };
    if let Some((session, _)) = &updating {
        let live = {
            let mut entries = manager.0.lock().unwrap();
            let entry = entries.get_mut(&id).ok_or("Servidor inativo.")?;
            if !Arc::ptr_eq(session, &entry.refresh)
                || entry.live.lock().unwrap().status != Status::Connected
                || resolve(&store, id, project)? != original
            {
                return Err("Conexão alterada.".into());
            }
            entry.stop();
            entry.live.clone()
        };
        let _ = app.emit("mcp-change", id);
        tokio::time::timeout(Duration::from_secs(10), async {
            while live.lock().unwrap().status == Status::Stopping {
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
        })
        .await
        .map_err(|_| "Tempo limite ao encerrar o servidor.")?;
    }
    let mut entries = manager.0.lock().unwrap();
    if resolve(&store, id, project)? != original {
        return Err("Cadastro alterado.".into());
    }
    if let Some((session, _)) = &updating {
        if !entries
            .get(&id)
            .is_some_and(|entry| Arc::ptr_eq(session, &entry.refresh))
        {
            return Err("Conexão alterada.".into());
        }
    }
    let entry = entries.entry(id).or_default();
    let check = test.unwrap_or(false);
    start(
        app,
        entry,
        id,
        project,
        config,
        path,
        check,
        updating.and_then(|(_, version)| version),
    )?;
    drop(entries);
    // A confirmação vale para reabrir este projeto sem nova pergunta (ADR 086).
    if let (Some(project), false) = (project, check) {
        resume::remember(&store, project, id, &original);
    }
    Ok(())
}
/// Inicia a conexão já autorizada. Quem chama confere o cadastro antes.
#[allow(clippy::too_many_arguments)]
fn start(
    app: tauri::WebviewWindow,
    entry: &mut Entry,
    id: i64,
    project: Option<i64>,
    config: Config,
    path: std::path::PathBuf,
    check: bool,
    previous_version: Option<String>,
) -> Result<(), String> {
    entry.idle()?;
    let (tx, mut rx) = oneshot::channel();
    entry.stop = Some(tx);
    entry.refresh = Arc::default();
    let refresh = entry.refresh.clone();
    let live = entry.live.clone();
    {
        let mut s = live.lock().unwrap();
        if s.project != project {
            *s = Snapshot::default();
        }
        s.authentication = None;
        s.refresh = None;
        s.previous_version = previous_version;
        s.project = project;
        s.status = Status::Connecting;
        s.error = None;
        s.log("Iniciando conexão.");
    }
    tauri::async_runtime::spawn(async move {
        let changed = || {
            let _ = app.emit("mcp-change", id);
        };
        let mut attempt = 0;
        let result = loop {
            let (stop, stop_rx) = oneshot::channel();
            let ready = Arc::new(Notify::new());
            let event = || {
                changed();
                if check && live.lock().unwrap().status == Status::Connected {
                    ready.notify_one()
                }
            };
            let work = client::run(
                config.clone(),
                path.clone(),
                live.clone(),
                stop_rx,
                refresh.clone(),
                event,
            );
            tokio::pin!(work);
            let result = tokio::select! {
            r=&mut work=>r,
            _=&mut rx=>{let _=stop.send(());let _=work.await;break Ok(())},
            _=ready.notified()=>{let _=stop.send(());let _=work.await;live.lock().unwrap().log("Teste concluído com sucesso.");break Ok(())}
            };
            if result.is_ok() || attempt >= config.retries || check {
                break result;
            }
            {
                let mut s = live.lock().unwrap();
                s.finish(result);
                s.status = Status::Connecting;
                s.log("Reconectando.");
            }
            changed();
            tokio::select! {_=&mut rx=>break Ok(()),_=tokio::time::sleep(Duration::from_secs(1<<attempt))=>{}}
            attempt += 1;
        };
        live.lock().unwrap().finish(result);
        changed();
    });
    Ok(())
}
#[tauri::command]
pub fn mcp_keychain() -> Result<(), String> {
    std::process::Command::new("/usr/bin/open")
        .args(["-b", "com.apple.keychainaccess"])
        .spawn()
        .map_err(|_| "Não foi possível abrir o Acesso às Chaves.")?
        .wait()
        .map_err(|_| "Falha ao abrir o Chaves.")?
        .success()
        .then_some(())
        .ok_or("Acesso às Chaves indisponível.".into())
}
#[tauri::command]
pub fn mcp_disconnect(
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    id: i64,
) -> Result<(), String> {
    let project = {
        let mut entries = manager.0.lock().unwrap();
        let entry = entries.get_mut(&id).ok_or("Servidor inativo.")?;
        let project = entry.live.lock().unwrap().project;
        entry.stop();
        project
    };
    // Desconectar à mão encerra a reconexão automática neste projeto.
    if let Some(project) = project {
        resume::forget(&store, project, id);
    }
    Ok(())
}
#[tauri::command]
pub fn mcp_refresh(manager: State<'_, Manager>, id: i64) -> Result<(), String> {
    let entries = manager.0.lock().unwrap();
    let e = entries.get(&id).ok_or("Servidor inativo.")?;
    e.live.lock().unwrap().start_refresh()?;
    e.refresh.notify_one();
    Ok(())
}

#[cfg(test)]
mod tests;
