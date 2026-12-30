mod browser;
mod console;
mod emulation;
pub mod float;
pub mod install;
pub mod share;
pub mod simulator;
mod state;
mod webkit;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use browser::Browser;
use console::Logs;
use emulation::{Input, Metrics, AGENT};
use serde_json::{json, Value};
use state::{Jar, Keeper};
use std::{
    collections::HashSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use url::Url;

/// Reconhecida pelo frontend para oferecer o download do navegador de teste.
pub const NO_BROWSER: &str =
    "O Device Lab precisa de um navegador Chromium. Instale o Google Chrome ou baixe o navegador de teste.";
/// Indica se há Chrome, Chromium ou navegador de teste disponível.
#[tauri::command]
pub fn lab_browser_ready() -> bool {
    browser::executable().is_some()
}
/// Indica se o WebKit de teste está instalado.
#[tauri::command]
pub fn lab_webkit_ready() -> bool {
    webkit::executable().is_some()
}
/// Sessões simultâneas: a principal e até três na comparação.
const SLOTS: u8 = 4;
const CLOSED: &str = "Sessão encerrada. Confira a instalação do Chromium.";
const SAFE_AREA: &str = "Este Chromium oferece apenas a guia visual de área segura.";
const UNSUPPORTED: &str = "O navegador não aplicou uma das condições simuladas.";
/// Arquivo e linha de uma mensagem, quando conhecidos.
fn source(url: Option<&str>, line: Option<u64>) -> String {
    match (url.filter(|u| !u.is_empty()), line) {
        (Some(url), Some(line)) => format!("{url}:{line}"),
        (Some(url), None) => url.to_owned(),
        _ => String::new(),
    }
}
const INVALID: &str =
    "Informe uma URL HTTP ou HTTPS de localhost, 127.0.0.1 ou [::1], sem credenciais.";
/// Quadros só existem enquanto alguém vê a tela: a pausa poupa codificação,
/// IPC e decodificação com o Lab oculto.
fn screencast(browser: &mut Browser) -> Result<u64, String> {
    browser.call(
        "Page.startScreencast",
        json!({"format":"jpeg","quality":86,"maxWidth":1600,"maxHeight":1600}),
    )
}
fn local(text: &str) -> Result<Url, String> {
    let url = Url::parse(text).map_err(|_| INVALID)?;
    if text.len() > 4096
        || text.contains(['\\', '\r', '\n', '\t'])
        || !matches!(url.scheme(), "http" | "https")
        || !matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port() == Some(0)
    {
        return Err(INVALID.into());
    }
    Ok(url)
}
/// Documents stay on the chosen origin. Requests made by the page may reach
/// any loopback port, such as an API beside the dev server, never the internet.
fn allowed(base: &Url, text: &str, document: bool) -> bool {
    local(text).is_ok_and(|url| !document || url.origin() == base.origin())
}

enum Message {
    Event(Value),
    Action(Input),
    /// Guarda o estado de login; a resposta é soltar o remetente.
    Save(mpsc::Sender<()>),
    Closed,
}
struct Session {
    id: u32,
    /// 0 é o aparelho principal; 1 a 3, a comparação lado a lado.
    slot: u8,
    origin: String,
    opened: Arc<AtomicBool>,
    tx: SyncSender<Message>,
    quit: Arc<AtomicBool>,
    worker: thread::JoinHandle<()>,
}
#[derive(Default)]
pub struct Lab(Mutex<Vec<Session>>, Jar);
impl Session {
    fn stop(self) {
        self.quit.store(true, Ordering::Release);
        let _ = self.tx.try_send(Message::Closed);
        let _ = self.worker.join();
    }
}
impl Lab {
    pub fn busy(&self) -> bool {
        self.0.lock().is_ok_and(|sessions| !sessions.is_empty())
    }

    pub fn stop(&self, id: Option<u32>) {
        let stopped: Vec<Session> = match self.0.lock() {
            Ok(mut guard) => {
                let (gone, kept) = std::mem::take(&mut *guard)
                    .into_iter()
                    .partition(|s| id.is_none_or(|v| v == s.id));
                *guard = kept;
                gone
            }
            Err(_) => return,
        };
        for s in stopped {
            s.stop();
        }
    }
}
#[derive(serde::Deserialize, Clone, Copy, PartialEq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    #[default]
    Chromium,
    Webkit,
}
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn lab_start(
    app: AppHandle,
    lab: State<'_, Lab>,
    id: u32,
    address: String,
    metrics: Metrics,
    events: Channel<Value>,
    slot: Option<u8>,
    engine: Option<Engine>,
    project: Option<i64>,
) -> Result<(), String> {
    let base = local(&address)?;
    metrics.validate()?;
    let slot = slot.unwrap_or(0);
    if slot >= SLOTS {
        return Err("Aparelho inválido.".into());
    }
    let mut guard = lab.0.lock().map_err(|_| CLOSED)?;
    if let Some(i) = guard.iter().position(|s| s.slot == slot || s.id == id) {
        guard.remove(i).stop();
    }
    if slot == 0 {
        app.state::<float::Float>().clear();
    }
    let origin = base.origin().ascii_serialization();
    // Quem está aberto na mesma aplicação guarda o login antes da cópia.
    let others: Vec<_> = guard
        .iter()
        .filter(|s| s.origin == origin && s.opened.load(Ordering::Acquire))
        .map(|s| s.tx.clone())
        .collect();
    let jar = lab.1.clone();
    let opened = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::sync_channel(64);
    let quit = Arc::new(AtomicBool::new(false));
    let done = quit.clone();
    let sender = tx.clone();
    let (app_origin, app_opened) = (origin.clone(), opened.clone());
    let worker = thread::spawn(move || {
        state::collect(others);
        let keeper = Keeper::new(jar, project, app_origin, app_opened);
        // Só o aparelho principal pode ir para a janela flutuante.
        let emit = |event: Value| {
            if slot == 0 {
                float::route(&app, event, &events)
            } else {
                events.send(event).is_ok()
            }
        };
        let result = match engine.unwrap_or_default() {
            Engine::Chromium => {
                Browser::launch(sender).and_then(|b| run(b, base, metrics, rx, &done, keeper, emit))
            }
            Engine::Webkit => webkit::Webkit::launch(sender)
                .and_then(|b| webkit::run(b, base, metrics, rx, &done, keeper, emit)),
        };
        if let Err(reason) = result {
            let _ = events.send(json!({"kind":"error","value":reason}));
        }
    });
    guard.push(Session {
        id,
        slot,
        origin,
        opened,
        tx,
        quit,
        worker,
    });
    Ok(())
}
#[tauri::command]
pub fn lab_input(lab: State<'_, Lab>, id: u32, action: Input) -> Result<(), String> {
    let guard = lab.0.lock().map_err(|_| CLOSED)?;
    let session = guard.iter().find(|s| s.id == id).ok_or(CLOSED)?;
    session
        .tx
        .try_send(Message::Action(action))
        .map_err(|_| "Device Lab ocupado. Tente novamente.".into())
}
fn png(data: &str) -> Result<Vec<u8>, String> {
    const INVALID: &str = "Captura inválida.";
    if data.len() > 48 * 1024 * 1024 {
        return Err(INVALID.into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| INVALID)?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(INVALID.into());
    }
    Ok(bytes)
}
/// Asks for the destination of a capture. The file name is generated here and
/// the dialog starts in the project's screenshots folder when there is one.
#[tauri::command]
pub async fn lab_save(
    store: State<'_, crate::storage::Store>,
    data: String,
    project: Option<i64>,
) -> Result<bool, String> {
    let bytes = png(&data)?;
    let base = project.and_then(|id| store.project_path(id).ok());
    save_media(&bytes, "png", base).await
}

// O MediaRecorder produz MP4 fragmentado. Valide os limites das caixas
// antes de abrir o seletor. Nenhum caminho vem da WebView.
fn valid_video(mut data: &[u8]) -> bool {
    if data.len() > 64 * 1024 * 1024 || data.get(4..8) != Some(b"ftyp") {
        return false;
    }
    let mut movie = false;
    let mut media = false;
    while !data.is_empty() {
        if data.len() < 8 {
            return false;
        }
        let size = u32::from_be_bytes(data[..4].try_into().unwrap()) as usize;
        if size <= 8 || size > data.len() {
            return false;
        }
        match &data[4..8] {
            b"moov" => movie = true,
            b"mdat" => media = true,
            _ => {}
        }
        data = &data[size..];
    }
    movie && media
}

#[tauri::command]
pub async fn lab_save_video(request: tauri::ipc::Request<'_>) -> Result<bool, String> {
    if let tauri::ipc::InvokeBody::Raw(bytes) = request.body() {
        if valid_video(bytes) {
            return save_media(bytes, "mp4", None).await;
        }
    }
    Err("Vídeo inválido ou maior que 64 MiB.".into())
}

async fn save_media(
    bytes: &[u8],
    extension: &str,
    base: Option<std::path::PathBuf>,
) -> Result<bool, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let mut dialog = rfd::AsyncFileDialog::new()
        .set_title(crate::i18n::pick(
            "Salvar captura do Device Lab",
            "Save Device Lab capture",
        ))
        .set_file_name(format!("device-lab-{stamp}.{extension}"))
        .add_filter(extension.to_uppercase(), &[extension]);
    if let Some(base) = base {
        let shots = base.join("screenshots");
        dialog = dialog.set_directory(if shots.is_dir() { shots } else { base });
    }
    let Some(file) = dialog.save_file().await else {
        return Ok(false);
    };
    std::fs::write(file.path(), bytes).map_err(|_| "Não foi possível gravar a captura.")?;
    Ok(true)
}
/// `forget` apaga também o login guardado: a próxima abertura começa do zero.
#[tauri::command]
pub fn lab_stop(lab: State<'_, Lab>, id: u32, forget: Option<bool>) {
    lab.stop(Some(id));
    if forget == Some(true) {
        lab.1.clear();
    }
}

fn run(
    mut browser: Browser,
    base: Url,
    mut metrics: Metrics,
    rx: Receiver<Message>,
    quit: &AtomicBool,
    mut keeper: Keeper,
    emit: impl Fn(Value) -> bool,
) -> Result<(), String> {
    let discover = browser.call("Target.getTargets", json!({}))?;
    let mut attach = None;
    let mut navigation = None;
    let mut capture = None;
    let mut safe = None;
    let mut deadline = Some(Instant::now() + Duration::from_secs(20));
    let mut document = String::new();
    let mut cast = true;
    let mut soft = HashSet::new();
    let mut logs = Logs::default();
    let mut main_frame = String::new();
    let mut restore = None;
    let mut script = None;
    let mut restoring = HashSet::new();
    let origin = base.origin().ascii_serialization();
    while !quit.load(Ordering::Acquire) {
        if deadline.is_some_and(|t| Instant::now() > t) {
            return Err("Tempo esgotado. Confira o servidor e a porta.".into());
        }
        let msg = match rx.recv_timeout(Duration::from_millis(200)) {
            Ok(msg) => msg,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        let event = match msg {
            Message::Closed if quit.load(Ordering::Acquire) => break,
            Message::Closed => return Err(CLOSED.into()),
            Message::Save(reply) => {
                if keeper.opened() {
                    save(&mut browser, &mut keeper, Some(reply))?;
                }
                continue;
            }
            Message::Action(Input::Resize { metrics: m }) => {
                m.validate()?;
                metrics = m;
                if !browser.session.is_empty() {
                    let (id, ids) = metrics.apply(&mut browser, &origin)?;
                    safe = Some(id);
                    soft.extend(ids);
                }
                continue;
            }
            Message::Action(Input::Navigate { url }) => {
                if !browser.session.is_empty() && allowed(&base, &url, true) {
                    deadline = Some(Instant::now() + Duration::from_secs(20));
                    browser.call("Page.navigate", json!({"url":url}))?;
                }
                continue;
            }
            Message::Action(Input::Screencast { on }) => {
                if on != cast {
                    cast = on;
                    // Antes da conexão, a escolha vale para o início da transmissão.
                    if !browser.session.is_empty() {
                        if on {
                            screencast(&mut browser)?;
                        } else {
                            browser.call("Page.stopScreencast", json!({}))?;
                        }
                    }
                }
                continue;
            }
            Message::Action(input) => {
                if browser.session.is_empty() {
                    continue;
                }
                keeper.input(&input);
                match input {
                    Input::Reload => {
                        deadline = Some(Instant::now() + Duration::from_secs(20));
                        browser.call("Page.reload", json!({"ignoreCache":true}))?;
                    }
                    Input::Capture if capture.is_none() => {
                        capture = Some(browser.call(
                            "Page.captureScreenshot",
                            json!({"format":"png","fromSurface":true}),
                        )?)
                    }
                    input => input.dispatch(&mut browser, &metrics)?,
                }
                continue;
            }
            Message::Event(e) => e,
        };
        let id = event["id"].as_u64();
        let result = &event["result"];
        let params = &event["params"];
        if let Some(i) = id {
            if keeper.got_cookies(i, result, 1.) || keeper.got_storage(i, result) {
                continue;
            }
            // Um cookie recusado não impede a abertura.
            if restoring.remove(&i) {
                continue;
            }
            if restore == Some(i) {
                script = result["identifier"].as_str().map(str::to_owned);
            }
        }
        if id.is_some_and(|i| soft.remove(&i)) {
            if event["error"].is_object() {
                emit(json!({"kind":"notice","value":UNSUPPORTED}));
            }
            continue;
        }
        if id == Some(discover) {
            let page = result["targetInfos"]
                .as_array()
                .and_then(|list| list.iter().find(|v| v["type"] == "page"))
                .ok_or(CLOSED)?;
            attach = Some(browser.call(
                "Target.attachToTarget",
                json!({"targetId":page["targetId"],"flatten":true}),
            )?);
        } else if id.is_some() && id == attach {
            browser.session = result["sessionId"].as_str().ok_or(CLOSED)?.to_owned();
            browser.call("Browser.setDownloadBehavior", json!({"behavior":"deny"}))?;
            browser.call("Page.enable", json!({}))?;
            browser.call(
                "Page.setInterceptFileChooserDialog",
                json!({"enabled":true}),
            )?;
            browser.call("Network.enable", json!({}))?;
            browser.call("Network.setBypassServiceWorker", json!({"bypass":true}))?;
            browser.call("Fetch.enable", json!({"patterns":[{"urlPattern":"*"}]}))?;
            browser.call("Runtime.enable", json!({}))?;
            browser.call("Log.enable", json!({}))?;
            browser.call("Runtime.addBinding", json!({"name":"__borax"}))?;
            browser.call(
                "Page.addScriptToEvaluateOnNewDocument",
                json!({"source":AGENT}),
            )?;
            for cookie in keeper.cookies() {
                restoring.insert(browser.call("Network.setCookie", cookie.chromium())?);
            }
            if let Some(source) = keeper.script() {
                restore = Some(browser.call(
                    "Page.addScriptToEvaluateOnNewDocument",
                    json!({"source":source}),
                )?);
            }
            let (id, ids) = metrics.apply(&mut browser, &origin)?;
            safe = Some(id);
            soft.extend(ids);
            if cast {
                screencast(&mut browser)?;
            }
        } else if id.is_some() && id == safe && navigation.is_none() {
            // Emulation runs in the renderer and may answer after Page commands.
            // The last override confirms the profile before the first request.
            if event["error"].is_object() {
                emit(json!({"kind":"notice","value":SAFE_AREA}));
            }
            navigation = Some(browser.call("Page.navigate", json!({"url":base.as_str()}))?);
        } else if id.is_some() && id == capture {
            capture = None;
            if let Some(data) = result["data"].as_str() {
                let bytes = STANDARD.decode(data).map_err(|_| CLOSED)?;
                if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                    return Err(CLOSED.into());
                }
                if !emit(json!({"kind":"capture","value":STANDARD.encode(bytes)})) {
                    break;
                }
            } else {
                emit(json!({"kind":"notice","value":"Falha ao capturar a tela."}));
            }
        } else if id.is_some() && id == safe && event["error"].is_object() {
            emit(json!({"kind":"notice","value":SAFE_AREA}));
        } else if id.is_some() && id == navigation && result["errorText"].is_string() {
            return Err(
                "Não foi possível abrir a aplicação. Verifique a URL, a porta e o servidor local."
                    .into(),
            );
        } else if event["error"].is_object() && deadline.is_some() {
            return Err(
                "Chromium incompatível com os controles de emulação. Atualize o navegador.".into(),
            );
        }
        match event["method"].as_str().unwrap_or_default() {
            "Fetch.requestPaused" => {
                let document = params["resourceType"] == "Document";
                let url = params["request"]["url"].as_str().unwrap_or_default();
                let ok = allowed(&base, url, document);
                let request = &params["requestId"];
                if ok {
                    browser.call("Fetch.continueRequest", json!({"requestId":request}))?;
                } else {
                    browser.call(
                        "Fetch.failRequest",
                        json!({"requestId":request,"errorReason":"BlockedByClient"}),
                    )?;
                    if document {
                        return Err("Navegação bloqueada fora da origem local selecionada.".into());
                    }
                }
            }
            "Network.requestWillBeSent" => {
                let url = params["request"]["url"].as_str().unwrap_or_default();
                let request = params["requestId"].as_str().unwrap_or_default();
                if params["type"] == "Document" && allowed(&base, url, true) {
                    document = request.to_owned();
                }
                logs.request(request, url);
            }
            "Network.responseReceived"
                if params["requestId"] == document
                    && params["response"]["status"].as_f64().unwrap_or(0.) >= 400. =>
            {
                emit(
                    json!({"kind":"notice","value":format!("A aplicação respondeu com HTTP {}.",params["response"]["status"])}),
                );
            }
            "Network.loadingFailed"
                if params["requestId"] == document && params["canceled"] != true =>
            {
                return Err("Falha de conexão. Confira o servidor e a porta local.".into());
            }
            "Network.loadingFailed" if params["canceled"] != true => {
                let url = logs.url(params["requestId"].as_str().unwrap_or_default());
                let reason = params["errorText"].as_str().unwrap_or("falha");
                if !logs.push(
                    &emit,
                    "error",
                    &format!("Falha na requisição: {reason}"),
                    &url,
                ) {
                    break;
                }
            }
            "Network.responseReceived"
                if params["response"]["status"].as_f64().unwrap_or(0.) >= 400. =>
            {
                let response = &params["response"];
                let text = format!(
                    "HTTP {} {}",
                    response["status"],
                    response["statusText"].as_str().unwrap_or_default()
                );
                if !logs.push(
                    &emit,
                    "warning",
                    text.trim(),
                    response["url"].as_str().unwrap_or_default(),
                ) {
                    break;
                }
            }
            "Runtime.consoleAPICalled" => {
                let frame = &params["stackTrace"]["callFrames"][0];
                let source = source(
                    frame["url"].as_str(),
                    frame["lineNumber"].as_u64().map(|l| l + 1),
                );
                let text = console::arguments(&params["args"]);
                if !logs.push(
                    &emit,
                    console::level(params["type"].as_str().unwrap_or_default()),
                    &text,
                    &source,
                ) {
                    break;
                }
            }
            "Runtime.exceptionThrown" => {
                let d = &params["exceptionDetails"];
                let text = d["exception"]["description"]
                    .as_str()
                    .or(d["text"].as_str())
                    .unwrap_or("Erro");
                let source = source(d["url"].as_str(), d["lineNumber"].as_u64().map(|l| l + 1));
                if !logs.push(&emit, "error", text, &source) {
                    break;
                }
            }
            "Log.entryAdded" => {
                let e = &params["entry"];
                let level = console::level(e["level"].as_str().unwrap_or_default());
                // Falhas de rede já chegam por loadingFailed e responseReceived.
                if e["source"] != "network" && matches!(level, "error" | "warning") {
                    let source = source(e["url"].as_str(), e["lineNumber"].as_u64().map(|l| l + 1));
                    if !logs.push(
                        &emit,
                        level,
                        e["text"].as_str().unwrap_or_default(),
                        &source,
                    ) {
                        break;
                    }
                }
            }
            "Runtime.bindingCalled" if params["name"] == "__borax" => {
                if let Some(event) = console::agent(params["payload"].as_str().unwrap_or_default())
                {
                    if !emit(event) {
                        break;
                    }
                }
            }
            "Page.frameNavigated" if params["frame"]["parentId"].is_null() => {
                main_frame = params["frame"]["id"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                // O próximo documento só é liberado depois, em Fetch.requestPaused.
                if keeper.navigated(params["frame"]["url"].as_str().unwrap_or_default()) {
                    if let Some(script) = script.take() {
                        browser.call(
                            "Page.removeScriptToEvaluateOnNewDocument",
                            json!({"identifier":script}),
                        )?;
                    }
                }
                if !emit(json!({"kind":"navigated","value":params["frame"]["url"]})) {
                    break;
                }
            }
            "Page.navigatedWithinDocument" if params["frameId"] == main_frame.as_str() => {
                if !emit(json!({"kind":"navigated","value":params["url"]})) {
                    break;
                }
            }
            "Page.javascriptDialogOpening" => {
                browser.call("Page.handleJavaScriptDialog", json!({"accept":false}))?;
            }
            "Page.loadEventFired" => {
                deadline = None;
                if !emit(json!({"kind":"loaded"})) {
                    break;
                }
            }
            "Page.screencastFrame" => {
                if !emit(json!({"kind":"frame","value":params["data"],"frame":params["sessionId"]}))
                {
                    break;
                }
            }
            "Inspector.targetCrashed" | "Inspector.detached" => return Err(CLOSED.into()),
            _ => {}
        }
    }
    if keeper.opened() && save(&mut browser, &mut keeper, None).is_ok() {
        keeper.drain(&rx, |keeper, event| {
            if let Some(id) = event["id"].as_u64() {
                let _ = keeper.got_cookies(id, &event["result"], 1.)
                    || keeper.got_storage(id, &event["result"]);
            }
        });
    }
    Ok(())
}
/// Pede os cookies e o armazenamento da página ao Chromium.
fn save(
    browser: &mut Browser,
    keeper: &mut Keeper,
    reply: Option<mpsc::Sender<()>>,
) -> Result<(), String> {
    let cookies = browser.call("Storage.getCookies", json!({}))?;
    let storage = browser.call(
        "Runtime.evaluate",
        json!({"expression":state::READ,"returnByValue":true}),
    )?;
    keeper.begin(cookies, storage, reply);
    Ok(())
}

#[cfg(test)]
mod tests;
