//! Motor WebKit do Device Lab: o build do WebKit mantido pelo Playwright,
//! controlado direto pelo protocolo de inspeção dele, sem Node. Aceita as
//! mesmas entradas e emite os mesmos eventos que a sessão do Chromium.
//!
//! O navegador responde em três níveis: o próprio navegador, o "page proxy"
//! (mensagens com pageProxyId) e o alvo da página, alcançado por
//! Target.sendMessageToTarget. Uma navegação pode trocar o alvo por outro,
//! provisório até Target.didCommitProvisionalTarget.
use super::{
    allowed,
    browser::Pipe,
    console::{self, Logs},
    emulation::{key_code, key_text, Input, Metrics, AGENT},
    state::{self, Keeper},
    Message, CLOSED,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender},
    },
    time::{Duration, Instant},
};
use url::Url;

/// Reconhecida pelo frontend para oferecer o download do WebKit.
pub const NO_WEBKIT: &str =
    "O motor WebKit não está instalado. Baixe o WebKit de teste nas opções do aparelho.";
const UNSUPPORTED: &str = "O WebKit não aplicou uma das condições simuladas.";
const SAFE_AREA: &str =
    "O WebKit não aplica safe area à página. A guia visual continua disponível.";
const CPU: &str = "O WebKit não simula CPU lenta. As outras condições continuam valendo.";
const FONT: &str = "O WebKit não ajusta o tamanho do texto. Use o Chromium para essa simulação.";
const APP: &str = "Playwright.app/Contents/MacOS/Playwright";

/// Pastas com o WebKit: a do BÓRAX e a do Playwright, da revisão mais nova
/// para a mais antiga. Cada uma contém Playwright.app e os frameworks.
pub fn executable() -> Option<PathBuf> {
    // Fora do macOS o pacote tem outra estrutura e ainda não é usado (ADR 111).
    if !cfg!(target_os = "macos") {
        return None;
    }
    let home = crate::os::home()?;
    let mut found: Vec<(u32, PathBuf)> = Vec::new();
    for (dir, prefix) in [
        (home.join("Library/Caches/BORAX/webkit"), ""),
        (home.join("Library/Caches/ms-playwright"), "webkit-"),
    ] {
        for entry in dir.read_dir().into_iter().flatten().flatten() {
            let name = entry.file_name();
            let Some(revision) = name
                .to_str()
                .and_then(|s| s.strip_prefix(prefix))
                .and_then(|s| s.parse::<u32>().ok())
            else {
                continue;
            };
            let exe = entry.path().join(APP);
            if exe.is_file() {
                found.push((revision, exe));
            }
        }
    }
    found.sort_by_key(|f| std::cmp::Reverse(f.0));
    found.into_iter().map(|f| f.1).next()
}
/// Pasta dos frameworks: três níveis acima do executável dentro do .app.
fn frameworks(exe: &Path) -> Option<&Path> {
    exe.parent()?.parent()?.parent()?.parent()
}

pub struct Webkit {
    pipe: Pipe,
    seq: u64,
    inner: u64,
    proxy: String,
    target: String,
    context: String,
}
impl Webkit {
    pub(super) fn launch(tx: SyncSender<Message>) -> Result<Self, String> {
        let exe = executable().ok_or(NO_WEBKIT)?;
        let root = frameworks(&exe).ok_or(NO_WEBKIT)?.display().to_string();
        let pipe = Pipe::launch(
            &exe,
            |profile| {
                vec![
                    "--inspector-pipe".into(),
                    "--headless".into(),
                    "--no-startup-window".into(),
                    format!("--user-data-dir={}", profile.display()),
                ]
            },
            &[
                ("DYLD_FRAMEWORK_PATH", root.clone()),
                ("DYLD_LIBRARY_PATH", root),
            ],
            tx,
            "Não foi possível iniciar o WebKit.",
        )?;
        Ok(Self {
            pipe,
            seq: 0,
            inner: 0,
            proxy: String::new(),
            target: String::new(),
            context: String::new(),
        })
    }
    /// Comando do navegador.
    fn browser(&mut self, method: &str, params: Value) -> Result<u64, String> {
        self.seq += 1;
        self.pipe
            .write(&json!({"id":self.seq,"method":method,"params":params}))?;
        Ok(self.seq)
    }
    /// Comando do page proxy: janela, entrada, transmissão e diálogos.
    fn proxy(&mut self, method: &str, params: Value) -> Result<u64, String> {
        self.seq += 1;
        self.pipe.write(
            &json!({"id":self.seq,"method":method,"params":params,"pageProxyId":self.proxy}),
        )?;
        Ok(self.seq)
    }
    /// Comando da página atual. O número devolvido é o da mensagem interna.
    fn page(&mut self, method: &str, params: Value) -> Result<u64, String> {
        let target = self.target.clone();
        self.page_to(&target, method, params)
    }
    fn page_to(&mut self, target: &str, method: &str, params: Value) -> Result<u64, String> {
        self.inner += 1;
        let message = json!({"id":self.inner,"method":method,"params":params}).to_string();
        self.proxy(
            "Target.sendMessageToTarget",
            json!({"targetId":target,"message":message}),
        )?;
        Ok(self.inner)
    }
}

/// Chamadas cujo erro vira só um aviso, por nível.
#[derive(Default)]
struct Soft {
    outer: HashSet<u64>,
    inner: HashSet<u64>,
}

/// Comandos de edição do macOS para as teclas que não inserem texto.
fn mac_commands(key: &str, modifiers: u8) -> Vec<&'static str> {
    let meta = modifiers & 4 != 0;
    match key {
        "Backspace" if meta => vec!["deleteToBeginningOfLine"],
        "Backspace" => vec!["deleteBackward"],
        "Delete" => vec!["deleteForward"],
        "Enter" => vec!["insertNewline"],
        "Tab" => vec!["insertTab"],
        "ArrowLeft" => vec!["moveLeft"],
        "ArrowRight" => vec!["moveRight"],
        "ArrowUp" => vec!["moveUp"],
        "ArrowDown" => vec!["moveDown"],
        "Home" => vec!["scrollToBeginningOfDocument"],
        "End" => vec!["scrollToEndOfDocument"],
        "PageUp" => vec!["scrollPageUp"],
        "PageDown" => vec!["scrollPageDown"],
        "a" if meta => vec!["selectAll"],
        "z" if meta => vec!["undo"],
        _ => vec![],
    }
}

/// Toque com arraste vira rolagem; toque curto vira tap.
#[derive(Default)]
struct Gesture {
    start: Option<(f64, f64)>,
    last: (f64, f64),
    moved: bool,
}

/// Tamanho da transmissão: o viewport na densidade do aparelho, até 1600 px.
fn cast_size(m: &Metrics) -> (u32, u32) {
    let (w, h) = (m.width as f64, m.height as f64);
    let scale = m.dpr.min(1600. / w.max(h)).max(0.1);
    ((w * scale).round() as u32, (h * scale).round() as u32)
}

/// Configurações do page proxy: viewport, densidade e orientação.
fn apply_proxy(b: &mut Webkit, m: &Metrics, origin: &str, soft: &mut Soft) -> Result<(), String> {
    b.proxy(
        "Emulation.setDeviceMetricsOverride",
        json!({"width":m.width,"height":m.height,"fixedLayout":m.mobile,"deviceScaleFactor":m.dpr}),
    )?;
    if m.mobile {
        soft.outer.insert(b.proxy(
            "Emulation.setOrientationOverride",
            json!({"angle":if m.wide {90} else {0}}),
        )?);
    }
    if m.env.geo.is_some() {
        soft.outer.insert(b.proxy(
            "Emulation.grantPermissions",
            json!({"origin":origin,"permissions":["geolocation"]}),
        )?);
    }
    Ok(())
}
/// Configurações do contexto: idiomas e localização.
fn apply_context(b: &mut Webkit, m: &Metrics, soft: &mut Soft) -> Result<(), String> {
    let context = b.context.clone();
    let languages: Vec<&str> = [m.env.locale.as_str()]
        .into_iter()
        .filter(|l| !l.is_empty())
        .collect();
    soft.outer.insert(b.browser(
        "Playwright.setLanguages",
        json!({"browserContextId":context,"languages":languages}),
    )?);
    let geo = m.env.geo.map(|[latitude, longitude]| {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as f64)
            .unwrap_or_default();
        json!({"timestamp":now,"latitude":latitude,"longitude":longitude,"accuracy":50})
    });
    let mut params = json!({"browserContextId":context});
    if let Some(geo) = geo {
        params["geolocation"] = geo;
    }
    soft.outer
        .insert(b.browser("Playwright.setGeolocationOverride", params)?);
    Ok(())
}
/// Configurações da página. Devolve a última chamada.
fn apply_page(b: &mut Webkit, target: &str, m: &Metrics, soft: &mut Soft) -> Result<u64, String> {
    let e = &m.env;
    b.page_to(target, "Page.overrideUserAgent", json!({"value":m.ua}))?;
    soft.inner.insert(b.page_to(
        target,
        "Page.overridePlatform",
        json!({"value":m.platform()}),
    )?);
    b.page_to(
        target,
        "Page.setScreenSizeOverride",
        json!({"width":m.sw.max(m.width),"height":m.sh.max(m.height)}),
    )?;
    soft.inner.insert(b.page_to(
        target,
        "Page.setTouchEmulationEnabled",
        json!({"enabled":m.touch}),
    )?);
    let scheme = match e.scheme.as_str() {
        "light" => json!({"name":"PrefersColorScheme","value":"Light"}),
        "dark" => json!({"name":"PrefersColorScheme","value":"Dark"}),
        _ => json!({"name":"PrefersColorScheme"}),
    };
    soft.inner
        .insert(b.page_to(target, "Page.overrideUserPreference", scheme)?);
    let motion = if e.motion {
        json!({"name":"PrefersReducedMotion","value":"Reduce"})
    } else {
        json!({"name":"PrefersReducedMotion"})
    };
    soft.inner
        .insert(b.page_to(target, "Page.overrideUserPreference", motion)?);
    let zone = if e.timezone.is_empty() {
        json!({})
    } else {
        json!({"timeZone":e.timezone})
    };
    soft.inner
        .insert(b.page_to(target, "Page.setTimeZone", zone)?);
    let net = e.network();
    soft.inner.insert(b.page_to(
        target,
        "Network.setEmulateOfflineState",
        json!({"offline":net.as_ref().is_some_and(|n| n.offline)}),
    )?);
    let conditions = match &net {
        Some(n) if !n.offline => {
            json!({"bandwidth":n.down.round() as u64,"latency":n.latency.round() as u64})
        }
        _ => json!({}),
    };
    let last = b.page_to(target, "Network.setEmulatedConditions", conditions)?;
    soft.inner.insert(last);
    Ok(last)
}
/// Prepara um alvo novo, inclusive o provisório de uma navegação.
fn init_target(
    b: &mut Webkit,
    target: &str,
    m: &Metrics,
    soft: &mut Soft,
    bootstrap: &str,
) -> Result<u64, String> {
    for (method, params) in [
        ("Page.enable", json!({})),
        ("Network.enable", json!({})),
        ("Console.enable", json!({})),
        ("Runtime.enable", json!({})),
        ("Network.setInterceptionEnabled", json!({"enabled":true})),
        (
            "Network.addInterception",
            json!({"url":".*","stage":"request","isRegex":true}),
        ),
        (
            "Page.setInterceptFileChooserDialog",
            json!({"enabled":true}),
        ),
        ("Runtime.addBinding", json!({"name":"__borax"})),
        ("Page.setBootstrapScript", json!({"source":bootstrap})),
    ] {
        b.page_to(target, method, params)?;
    }
    apply_page(b, target, m, soft)
}
/// Avisos das simulações que o WebKit não oferece.
fn limits(m: &Metrics, told: &mut HashSet<&'static str>, emit: &impl Fn(Value) -> bool) {
    let mut tell = |text: &'static str| {
        if told.insert(text) {
            emit(json!({"kind":"notice","value":text}));
        }
    };
    if m.env.cpu > 1 {
        tell(CPU);
    }
    if m.env.font != 0 && m.env.font != 100 {
        tell(FONT);
    }
    if [m.top, m.right, m.bottom, m.left].iter().any(|n| *n > 0) {
        tell(SAFE_AREA);
    }
}

pub(super) fn run(
    mut b: Webkit,
    base: Url,
    mut metrics: Metrics,
    rx: Receiver<Message>,
    quit: &AtomicBool,
    mut keeper: Keeper,
    emit: impl Fn(Value) -> bool,
) -> Result<(), String> {
    let origin = base.origin().ascii_serialization();
    let mut soft = Soft::default();
    let mut logs = Logs::default();
    let mut told = HashSet::new();
    b.browser("Playwright.enable", json!({}))?;
    // Só o loopback escapa do proxy inexistente; o resto falha antes da rede.
    let create = b.browser(
        "Playwright.createContext",
        json!({"proxyServer":"http://127.0.0.1:9","proxyBypassList":"localhost,127.0.0.1,[::1]"}),
    )?;
    let mut page = None;
    let mut ready = None;
    let mut navigation = None;
    let mut capture = None;
    let mut start_cast = None;
    let mut generation = 0u64;
    let mut cast = true;
    let mut casting = false;
    let mut deadline = Some(Instant::now() + Duration::from_secs(20));
    let mut document = String::new();
    let mut documents: HashMap<String, bool> = HashMap::new();
    let mut main_frame = String::new();
    let mut gesture = Gesture::default();
    // O WebKit guarda um só script inicial: o do Lab, com a reposição do login
    // até a aplicação abrir.
    let mut bootstrap = match keeper.script() {
        Some(restore) => format!("{restore};{AGENT}"),
        None => AGENT.to_owned(),
    };
    let mut restoring = None;
    limits(&metrics, &mut told, &emit);

    macro_rules! start_screencast {
        () => {{
            let (width, height) = cast_size(&metrics);
            start_cast = Some(b.proxy(
                "Screencast.startScreencast",
                json!({"width":width,"height":height,"toolbarHeight":0,"quality":86}),
            )?);
            casting = true;
        }};
    }
    macro_rules! log {
        ($level:expr, $text:expr, $source:expr) => {
            if !logs.push(&emit, $level, $text, $source) {
                break;
            }
        };
    }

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
                    save(&mut b, &mut keeper, Some(reply))?;
                }
                continue;
            }
            Message::Action(Input::Resize { metrics: m }) => {
                m.validate()?;
                metrics = m;
                limits(&metrics, &mut told, &emit);
                if !b.target.is_empty() {
                    apply_proxy(&mut b, &metrics, &origin, &mut soft)?;
                    apply_context(&mut b, &metrics, &mut soft)?;
                    let target = b.target.clone();
                    apply_page(&mut b, &target, &metrics, &mut soft)?;
                    if casting {
                        b.proxy("Screencast.stopScreencast", json!({}))?;
                        start_screencast!();
                    }
                }
                continue;
            }
            Message::Action(Input::Screencast { on }) => {
                cast = on;
                if !b.target.is_empty() && on != casting {
                    if on {
                        start_screencast!();
                    } else {
                        b.proxy("Screencast.stopScreencast", json!({}))?;
                        casting = false;
                    }
                }
                continue;
            }
            Message::Action(input) => {
                if b.target.is_empty() {
                    continue;
                }
                keeper.input(&input);
                dispatch(
                    &mut b,
                    input,
                    &metrics,
                    &base,
                    &mut gesture,
                    &mut capture,
                    &mut deadline,
                )?;
                continue;
            }
            Message::Event(e) => e,
        };
        let id = event["id"].as_u64();
        let error = event["error"].is_object();
        if let Some(id) = id {
            // Um cookie recusado não impede a abertura.
            if keeper.got_cookies(id, &event["result"], 1000.) || restoring == Some(id) {
                continue;
            }
            if soft.outer.remove(&id) {
                if error {
                    emit(json!({"kind":"notice","value":UNSUPPORTED}));
                }
                continue;
            }
            if id == create {
                b.context = event["result"]["browserContextId"]
                    .as_str()
                    .ok_or("Não foi possível iniciar o WebKit.")?
                    .to_owned();
                let context = b.context.clone();
                b.browser(
                    "Playwright.setDownloadBehavior",
                    json!({"behavior":"deny","browserContextId":context}),
                )?;
                apply_context(&mut b, &metrics, &mut soft)?;
                let cookies: Vec<Value> = keeper.cookies().iter().map(|c| c.webkit()).collect();
                if !cookies.is_empty() {
                    restoring = Some(b.browser(
                        "Playwright.setCookies",
                        json!({"browserContextId":context,"cookies":cookies}),
                    )?);
                }
                page =
                    Some(b.browser("Playwright.createPage", json!({"browserContextId":context}))?);
            } else if Some(id) == page && error {
                return Err("Não foi possível iniciar o WebKit.".into());
            } else if Some(id) == start_cast {
                generation = event["result"]["generation"].as_u64().unwrap_or(0);
            } else if Some(id) == navigation && error {
                return Err(
                    "Não foi possível abrir a aplicação. Verifique a URL, a porta e o servidor local."
                        .into(),
                );
            } else if Some(id) == capture {
                capture = None;
                let png = event["result"]["dataURL"]
                    .as_str()
                    .and_then(|d| d.strip_prefix("data:image/png;base64,"))
                    .and_then(|d| STANDARD.decode(d).ok())
                    .filter(|bytes| bytes.starts_with(b"\x89PNG\r\n\x1a\n"));
                match png {
                    Some(bytes) => {
                        if !emit(json!({"kind":"capture","value":STANDARD.encode(bytes)})) {
                            break;
                        }
                    }
                    None => {
                        emit(json!({"kind":"notice","value":"Falha ao capturar a tela."}));
                    }
                }
            }
            continue;
        }
        let params = &event["params"];
        match event["method"].as_str().unwrap_or_default() {
            "Playwright.pageProxyCreated" if b.proxy.is_empty() => {
                b.proxy = params["pageProxyId"].as_str().ok_or(CLOSED)?.to_owned();
                b.proxy("Target.setPauseOnStart", json!({"pauseOnStart":true}))?;
                b.proxy("Dialog.enable", json!({}))?;
                b.proxy("Emulation.setActiveAndFocused", json!({"active":true}))?;
                apply_proxy(&mut b, &metrics, &origin, &mut soft)?;
            }
            "Playwright.provisionalLoadFailed" if deadline.is_some() => {
                return Err("Falha de conexão. Confira o servidor e a porta local.".into());
            }
            "Target.targetCreated" => {
                let info = &params["targetInfo"];
                let target = info["targetId"].as_str().unwrap_or_default().to_owned();
                if info["type"] != "page" || target.is_empty() {
                    if info["isPaused"] == true {
                        b.proxy("Target.resume", json!({"targetId":target}))?;
                    }
                    continue;
                }
                let last = init_target(&mut b, &target, &metrics, &mut soft, &bootstrap)?;
                if info["isPaused"] == true {
                    b.proxy("Target.resume", json!({"targetId":target}))?;
                }
                // O primeiro alvo é a página; os seguintes são provisórios.
                if b.target.is_empty() {
                    b.target = target;
                    ready = Some(last);
                }
            }
            "Target.didCommitProvisionalTarget" => {
                if let Some(new) = params["newTargetId"].as_str() {
                    b.target = new.to_owned();
                }
            }
            "Screencast.screencastFrame" => {
                if !emit(json!({"kind":"frame","value":params["data"],"frame":generation})) {
                    break;
                }
            }
            "Dialog.javascriptDialogOpening" => {
                b.proxy("Dialog.handleJavaScriptDialog", json!({"accept":false}))?;
            }
            "Target.dispatchMessageFromTarget" => {
                let Ok(inner) =
                    serde_json::from_str::<Value>(params["message"].as_str().unwrap_or_default())
                else {
                    continue;
                };
                let target = params["targetId"].as_str().unwrap_or_default().to_owned();
                if let Some(id) = inner["id"].as_u64() {
                    if keeper.got_storage(id, &inner["result"]) {
                        continue;
                    }
                    if soft.inner.remove(&id) && inner["error"].is_object() {
                        emit(json!({"kind":"notice","value":UNSUPPORTED}));
                    }
                    // Perfil aplicado: começa a transmissão e abre a aplicação.
                    if Some(id) == ready {
                        ready = None;
                        if cast {
                            start_screencast!();
                        }
                        let proxy = b.proxy.clone();
                        navigation = Some(b.browser(
                            "Playwright.navigate",
                            json!({"url":base.as_str(),"pageProxyId":proxy}),
                        )?);
                    }
                    continue;
                }
                let p = &inner["params"];
                match inner["method"].as_str().unwrap_or_default() {
                    "Network.requestWillBeSent" => {
                        let url = p["request"]["url"].as_str().unwrap_or_default();
                        let request = p["requestId"].as_str().unwrap_or_default();
                        let is_document = p["type"] == "Document";
                        if is_document && allowed(&base, url, true) {
                            document = request.to_owned();
                        }
                        if documents.len() > 5000 {
                            documents.clear();
                        }
                        documents.insert(request.to_owned(), is_document);
                        logs.request(request, url);
                    }
                    "Network.requestIntercepted" => {
                        let request = p["requestId"].clone();
                        let url = p["request"]["url"].as_str().unwrap_or_default();
                        let key = request.as_str().unwrap_or_default();
                        let is_document = documents.get(key).copied().unwrap_or(false);
                        if allowed(&base, url, is_document) {
                            b.page_to(
                                &target,
                                "Network.interceptContinue",
                                json!({"requestId":request,"stage":"request"}),
                            )?;
                        } else {
                            b.page_to(
                                &target,
                                "Network.interceptRequestWithError",
                                json!({"requestId":request,"errorType":"AccessControl"}),
                            )?;
                            if is_document {
                                return Err(
                                    "Navegação bloqueada fora da origem local selecionada.".into(),
                                );
                            }
                        }
                    }
                    "Network.responseReceived" => {
                        let status = p["response"]["status"].as_f64().unwrap_or(0.);
                        if status >= 400. {
                            if p["requestId"] == document.as_str() {
                                emit(
                                    json!({"kind":"notice","value":format!("A aplicação respondeu com HTTP {}.",p["response"]["status"])}),
                                );
                            } else {
                                let text = format!(
                                    "HTTP {} {}",
                                    p["response"]["status"],
                                    p["response"]["statusText"].as_str().unwrap_or_default()
                                );
                                log!(
                                    "warning",
                                    text.trim(),
                                    p["response"]["url"].as_str().unwrap_or_default()
                                );
                            }
                        }
                    }
                    "Network.loadingFailed" if p["canceled"] != true => {
                        let request = p["requestId"].as_str().unwrap_or_default();
                        if request == document && deadline.is_some() {
                            return Err(
                                "Falha de conexão. Confira o servidor e a porta local.".into()
                            );
                        }
                        let url = logs.url(request);
                        let reason = p["errorText"].as_str().unwrap_or("falha");
                        log!("error", &format!("Falha na requisição: {reason}"), &url);
                    }
                    "Page.loadEventFired" if target == b.target => {
                        deadline = None;
                        if !emit(json!({"kind":"loaded"})) {
                            break;
                        }
                    }
                    "Page.frameNavigated" if p["frame"]["parentId"].is_null() => {
                        main_frame = p["frame"]["id"].as_str().unwrap_or_default().to_owned();
                        // O próximo documento só é liberado depois, na interceptação.
                        if keeper.navigated(p["frame"]["url"].as_str().unwrap_or_default())
                            && bootstrap != AGENT
                        {
                            bootstrap = AGENT.to_owned();
                            b.page_to(&target, "Page.setBootstrapScript", json!({"source":AGENT}))?;
                        }
                        if !emit(json!({"kind":"navigated","value":p["frame"]["url"]})) {
                            break;
                        }
                    }
                    "Page.navigatedWithinDocument" if p["frameId"] == main_frame.as_str() => {
                        if !emit(json!({"kind":"navigated","value":p["url"]})) {
                            break;
                        }
                    }
                    "Console.messageAdded" => {
                        let m = &p["message"];
                        // Falhas de rede já chegam por loadingFailed e responseReceived.
                        if m["source"] != "network" {
                            let source = match (
                                m["url"].as_str().filter(|u| !u.is_empty()),
                                m["line"].as_u64(),
                            ) {
                                (Some(url), Some(line)) if line > 0 => format!("{url}:{line}"),
                                (Some(url), _) => url.to_owned(),
                                _ => String::new(),
                            };
                            log!(
                                console::level(m["level"].as_str().unwrap_or_default()),
                                m["text"].as_str().unwrap_or_default(),
                                &source
                            );
                        }
                    }
                    "Runtime.bindingCalled" if p["name"] == "__borax" => {
                        if let Some(event) =
                            console::agent(p["argument"].as_str().unwrap_or_default())
                        {
                            if !emit(event) {
                                break;
                            }
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
    if keeper.opened() && save(&mut b, &mut keeper, None).is_ok() {
        keeper.drain(&rx, |keeper, event| {
            if let Some(id) = event["id"].as_u64() {
                keeper.got_cookies(id, &event["result"], 1000.);
            } else if let Some(inner) = event["params"]["message"]
                .as_str()
                .and_then(|m| serde_json::from_str::<Value>(m).ok())
            {
                if let Some(id) = inner["id"].as_u64() {
                    keeper.got_storage(id, &inner["result"]);
                }
            }
        });
    }
    Ok(())
}
/// Pede os cookies do contexto e o armazenamento da página ao WebKit.
fn save(
    b: &mut Webkit,
    keeper: &mut Keeper,
    reply: Option<mpsc::Sender<()>>,
) -> Result<(), String> {
    let context = b.context.clone();
    let cookies = b.browser(
        "Playwright.getAllCookies",
        json!({"browserContextId":context}),
    )?;
    let storage = b.page(
        "Runtime.evaluate",
        json!({"expression":state::READ,"returnByValue":true}),
    )?;
    keeper.begin(cookies, storage, reply);
    Ok(())
}

fn dispatch(
    b: &mut Webkit,
    input: Input,
    m: &Metrics,
    base: &Url,
    gesture: &mut Gesture,
    capture: &mut Option<u64>,
    deadline: &mut Option<Instant>,
) -> Result<(), String> {
    let inside = |x: f64, y: f64| {
        (0.0..=m.width as f64).contains(&x) && (0.0..=m.height as f64).contains(&y)
    };
    match input {
        Input::Pointer {
            phase,
            x,
            y,
            pressed,
        } if inside(x, y) => {
            let (xi, yi) = (x.round() as i64, y.round() as i64);
            if m.touch {
                // Arrastar rola a página; um toque curto vira tap.
                match phase.as_str() {
                    "down" => {
                        *gesture = Gesture {
                            start: Some((x, y)),
                            last: (x, y),
                            moved: false,
                        };
                    }
                    "move" if pressed => {
                        if let Some((sx, sy)) = gesture.start {
                            if (x - sx).hypot(y - sy) > 6. {
                                gesture.moved = true;
                            }
                            if gesture.moved {
                                let (lx, ly) = gesture.last;
                                b.proxy(
                                    "Input.dispatchWheelEvent",
                                    json!({"x":xi,"y":yi,"deltaX":(lx - x).round() as i64,"deltaY":(ly - y).round() as i64}),
                                )?;
                                gesture.last = (x, y);
                            }
                        }
                    }
                    "up" => {
                        if gesture.start.is_some() && !gesture.moved {
                            b.proxy("Input.dispatchTapEvent", json!({"x":xi,"y":yi}))?;
                        }
                        *gesture = Gesture::default();
                    }
                    _ => {}
                }
            } else {
                let kind = match phase.as_str() {
                    "down" => "down",
                    "move" => "move",
                    "up" => "up",
                    _ => return Ok(()),
                };
                let button = if kind == "move" && !pressed {
                    "none"
                } else {
                    "left"
                };
                b.proxy(
                    "Input.dispatchMouseEvent",
                    json!({"type":kind,"x":xi,"y":yi,"button":button,"buttons":u8::from(pressed),"clickCount":u8::from(kind != "move")}),
                )?;
            }
        }
        Input::Wheel { x, y, dx, dy } if [x, y, dx, dy].iter().all(|n| n.abs() <= 10000.) => {
            b.proxy(
                "Input.dispatchWheelEvent",
                json!({"x":x.round() as i64,"y":y.round() as i64,"deltaX":dx.round() as i64,"deltaY":dy.round() as i64}),
            )?;
        }
        Input::Key {
            key,
            down,
            modifiers,
        } if key.len() <= 32 && modifiers < 16 => {
            let text = key_text(&key, down, modifiers);
            let mut params = json!({
                "type":if down {"keyDown"} else {"keyUp"},
                "key":key,
                "text":text,
                "unmodifiedText":text,
                "windowsVirtualKeyCode":key_code(&key),
                "modifiers":modifiers,
            });
            if down {
                let commands = mac_commands(&key, modifiers);
                if !commands.is_empty() {
                    params["macCommands"] = json!(commands);
                }
            }
            b.proxy("Input.dispatchKeyEvent", params)?;
        }
        Input::Text { text } if text.len() <= 65536 => {
            b.page("Page.insertText", json!({"text":text}))?;
        }
        Input::Reload => {
            *deadline = Some(Instant::now() + Duration::from_secs(20));
            b.page("Page.reload", json!({"ignoreCache":true}))?;
        }
        Input::Capture if capture.is_none() => {
            let proxy = b.proxy.clone();
            *capture = Some(b.browser(
                "Playwright.takePageScreenshot",
                json!({"pageProxyId":proxy,"x":0,"y":0,"width":m.width,"height":m.height}),
            )?);
        }
        Input::Navigate { url } if allowed(base, &url, true) => {
            *deadline = Some(Instant::now() + Duration::from_secs(20));
            let proxy = b.proxy.clone();
            b.browser(
                "Playwright.navigate",
                json!({"url":url,"pageProxyId":proxy}),
            )?;
        }
        Input::ScrollTo { fraction } if (0.0..=1.0).contains(&fraction) => {
            b.page(
                "Runtime.evaluate",
                json!({"expression":super::emulation::scroll_to(fraction)}),
            )?;
        }
        Input::Ack { frame } => {
            b.proxy("Screencast.screencastFrameAck", json!({"generation":frame}))?;
        }
        _ => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_editing_keys_to_mac_commands() {
        assert_eq!(mac_commands("Backspace", 0), ["deleteBackward"]);
        assert_eq!(mac_commands("Backspace", 4), ["deleteToBeginningOfLine"]);
        assert_eq!(mac_commands("a", 4), ["selectAll"]);
        assert!(mac_commands("a", 0).is_empty());
    }

    #[test]
    fn casts_at_device_density_up_to_1600() {
        let mut m = super::super::tests::profile();
        assert_eq!(cast_size(&m), (738, 1600));
        m.dpr = 2.;
        m.width = 360;
        m.height = 640;
        assert_eq!(cast_size(&m), (720, 1280));
    }

    #[test]
    fn finds_frameworks_beside_the_app() {
        let exe = Path::new("/c/webkit/2370/Playwright.app/Contents/MacOS/Playwright");
        assert_eq!(frameworks(exe), Some(Path::new("/c/webkit/2370")));
    }
}
