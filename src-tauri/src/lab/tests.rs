use super::*;
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpListener,
};

#[test]
fn rejects_remote_credentials_and_other_ports() {
    for bad in [
        "file:///tmp/test",
        "http://localhost.evil.test",
        "https://a:b@localhost",
        "http://192.168.0.1",
        "javascript:alert(1)",
        "http://127.0.0.1:0",
    ] {
        assert!(local(bad).is_err());
    }
    let base = local("http://localhost:3000").unwrap();
    assert!(allowed(&base, "http://localhost:3000/app", true));
    assert!(!allowed(&base, "http://localhost:3001", true));
    assert!(!allowed(&base, "https://localhost:3000", true));
    // A API local em outra porta responde à página; a internet, não.
    assert!(allowed(&base, "http://localhost/v1/login", false));
    assert!(allowed(&base, "http://127.0.0.1:8000/api", false));
    assert!(!allowed(&base, "https://api.example.com/v1", false));
    assert!(!allowed(&base, "http://192.168.0.10/v1", false));
    assert!(local("http://[::1]:8000").is_ok());
}

#[test]
fn accepts_only_png_captures() {
    assert!(png("iVBORw0KGgo=").is_ok());
    assert!(png(&STANDARD.encode(b"GIF89a")).is_err());
    assert!(png("não é base64").is_err());
}

pub(super) fn profile() -> Metrics {
    Metrics {
        width: 360,
        height: 780,
        sw: 0,
        sh: 0,
        dpr: 3.,
        top: 32,
        right: 0,
        bottom: 24,
        left: 0,
        wide: false,
        mobile: true,
        touch: true,
        ua: "BoraxTest".into(),
        env: Default::default(),
    }
}
fn keeper(jar: &Jar, url: &Url) -> Keeper {
    Keeper::new(
        jar.clone(),
        None,
        url.origin().ascii_serialization(),
        Default::default(),
    )
}
#[test]
fn invalid_profile() {
    let mut p = profile();
    p.dpr = 100.;
    assert!(p.validate().is_err());
    p = profile();
    p.ua.push('\n');
    assert!(p.validate().is_err());
    // A tela física nunca é menor que o viewport.
    p = profile();
    (p.sw, p.sh) = (360, 700);
    assert!(p.validate().is_err());
    (p.sw, p.sh) = (360, 836);
    assert!(p.validate().is_ok());
    // Tablets cabem; telas maiores que um iPad de 13 polegadas não.
    p = profile();
    (p.width, p.height, p.sw, p.sh) = (800, 1236, 800, 1280);
    assert!(p.validate().is_ok());
    (p.width, p.height, p.sw, p.sh) = (1100, 1300, 0, 0);
    assert!(p.validate().is_err());
    // Notebook: MacBook Air no Safari, sempre deitado e só como desktop.
    p = profile();
    (p.width, p.height, p.sw, p.sh, p.top, p.bottom) = (1440, 824, 1440, 900, 0, 0);
    assert!(p.validate().is_err());
    p.mobile = false;
    assert!(p.validate().is_ok());
    p.wide = true;
    assert!(p.validate().is_err());
    p.wide = false;
    (p.width, p.height) = (800, 1200);
    assert!(p.validate().is_err());
    (p.width, p.height, p.sw, p.sh) = (2560, 1500, 0, 0);
    assert!(p.validate().is_err());
    // Janela do navegador menor que a tela do notebook.
    (p.width, p.height, p.sw, p.sh) = (800, 500, 1440, 900);
    assert!(p.validate().is_ok());
    // Teclado virtual aberto: o viewport do celular encolhe.
    p = profile();
    (p.height, p.sw, p.sh) = (420, 360, 780);
    assert!(p.validate().is_ok());
}

#[test]
fn validates_environment_conditions() {
    use super::emulation::Env;
    let ok = Env {
        scheme: "dark".into(),
        motion: true,
        network: "3g".into(),
        cpu: 4,
        locale: "pt-BR".into(),
        timezone: "America/Sao_Paulo".into(),
        geo: Some([-12.97, -38.5]),
        font: 150,
    };
    assert!(ok.validate());
    assert!(Env::default().validate());
    for bad in [
        Env {
            scheme: "sepia".into(),
            ..ok.clone()
        },
        Env {
            network: "5g".into(),
            ..ok.clone()
        },
        Env {
            cpu: 50,
            ..ok.clone()
        },
        Env {
            locale: "PT".into(),
            ..ok.clone()
        },
        Env {
            locale: "pt-BR;q=1".into(),
            ..ok.clone()
        },
        Env {
            timezone: "../etc".into(),
            ..ok.clone()
        },
        Env {
            timezone: "America/Sao Paulo".into(),
            ..ok.clone()
        },
        Env {
            geo: Some([91., 0.]),
            ..ok.clone()
        },
        Env {
            font: 20,
            ..ok.clone()
        },
    ] {
        assert!(!bad.validate(), "{bad:?}");
    }
    let n = ok.network().unwrap();
    assert!(!n.offline && n.latency > 500. && n.down > n.up);
    assert!(
        Env {
            network: "offline".into(),
            ..ok.clone()
        }
        .network()
        .unwrap()
        .offline
    );
    assert!(Env::default().network().is_none());
}

#[test]
#[ignore = "Chromium local e servidor de teste temporário"]
fn lab_chromium() {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = local(&format!("http://{}", server.local_addr().unwrap())).unwrap();
    let (requests, seen) = mpsc::channel();
    // A segunda porta faz o papel da API, como http://localhost/v1 ao lado do Vite.
    let api = TcpListener::bind("127.0.0.1:0").unwrap();
    let api_port = api.local_addr().unwrap().port();
    let api_seen = requests.clone();
    thread::spawn(move || {
        if let Ok((client, _)) = api.accept() {
            let mut line = String::new();
            let _ = BufReader::new(&client).read_line(&mut line);
            let _ = api_seen.send(format!("API {line}"));
        }
    });
    let quit = Arc::new(AtomicBool::new(false));
    let stop = quit.clone();
    server.set_nonblocking(true).unwrap();
    let fixture = thread::spawn(move || {
        while !stop.load(Ordering::Acquire) {
            let Ok((mut client, _)) = server.accept() else {
                thread::sleep(Duration::from_millis(5));
                continue;
            };
            thread::spawn({
                let requests = requests.clone();
                move || {
                    // Accepted sockets inherit non-blocking mode on macOS.
                    let _ = client.set_nonblocking(false);
                    let mut line = String::new();
                    let _ = client.set_read_timeout(Some(Duration::from_secs(4)));
                    let mut reader = BufReader::new(&client);
                    let _ = reader.read_line(&mut line);
                    if line.is_empty() {
                        return;
                    }
                    // Consume the headers so closing the socket does not reset it.
                    let mut header = String::new();
                    while reader.read_line(&mut header).is_ok_and(|n| n > 2) {
                        header.clear();
                    }
                    let _ = requests.send(line);
                    let html = r#"<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
 <input style="position:absolute;inset:0;width:100%;height:100%;padding-top:env(safe-area-inset-top)">
 <script>
 const field=document.querySelector('input');
 function report(){fetch('/size/'+[innerWidth,innerHeight,devicePixelRatio,navigator.userAgent,navigator.maxTouchPoints,getComputedStyle(field).paddingTop,navigator.platform].join('/'))}
 fetch('http://127.0.0.1:API_PORT/v1/ping',{mode:'no-cors'});
 report();onresize=report;field.oninput=()=>fetch('/typed/'+field.value);window.ontouchstart=()=>fetch('/touch');
 </script>"#;
                    let html = html.replace("API_PORT", &api_port.to_string());
                    let _=write!(client,"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",html.len(),html);
                }
            });
        }
    });
    let (tx, rx) = mpsc::sync_channel(64);
    let b = Browser::launch(tx.clone()).unwrap();
    let (out, events) = mpsc::channel();
    let done = quit.clone();
    let url_origin = url.clone();
    let worker = thread::spawn(move || {
        let result = run(
            b,
            url,
            profile(),
            rx,
            &done,
            keeper(&Jar::default(), &url_origin),
            |v| out.send(v).is_ok(),
        );
        if let Err(error) = &result {
            let _ = out.send(json!({"kind":"error","value":error}));
        }
        result
    });
    let action = |v| tx.send(Message::Action(v)).unwrap();
    let wait = |kind: &str| {
        // A inicialização do Lab tem prazo de 20 s. Aguarde o diagnóstico
        // do próprio Lab mesmo na primeira abertura do Chrome no Windows.
        let timeout = if kind == "loaded" { 25 } else { 15 };
        let until = Instant::now() + Duration::from_secs(timeout);
        loop {
            let Ok(event) = events.recv_timeout(until.saturating_duration_since(Instant::now()))
            else {
                panic!("sem evento {kind}")
            };
            if event["kind"] == "frame" {
                action(Input::Ack {
                    frame: event["frame"].as_u64().unwrap() as u32,
                });
            }
            assert_ne!(event["kind"], "error", "{event}");
            if event["kind"] == kind {
                return event;
            }
        }
    };
    // Requisições simultâneas chegam em qualquer ordem: guarda as já recebidas.
    let earlier = std::cell::RefCell::new(Vec::<String>::new());
    let request = |s: &str| {
        let found = earlier.borrow().iter().position(|l| l.contains(s));
        if let Some(i) = found {
            earlier.borrow_mut().remove(i);
            return;
        }
        let until = Instant::now() + Duration::from_secs(5);
        loop {
            let line = seen
                .recv_timeout(until.saturating_duration_since(Instant::now()))
                .expect(s);
            if line.contains(s) {
                break;
            }
            earlier.borrow_mut().push(line);
        }
    };
    wait("loaded");
    request("API GET /v1/ping");
    request("/size/360/780/3/BoraxTest/5/32px/Linux%20armv8l");
    action(Input::Capture);
    wait("capture");
    thread::sleep(Duration::from_millis(300));
    for phase in ["down", "up"] {
        action(Input::Pointer {
            phase: phase.into(),
            x: 120.,
            y: 180.,
            pressed: phase == "down",
        });
    }
    request("/touch");
    thread::sleep(Duration::from_millis(150));
    action(Input::Text { text: "ola".into() });
    request("/typed/ola");
    let mut m = profile();
    m.wide = true;
    m.width = 780;
    m.height = 360;
    m.top = 0;
    action(Input::Resize { metrics: m });
    request("/size/780/360/");
    action(Input::Capture);
    let png = wait("capture");
    assert!(png["value"].as_str().unwrap().starts_with("iVBOR"));
    action(Input::Reload);
    wait("loaded");
    // Tablet: iPad mini no modo navegador, com User-Agent de Mac e toque.
    let ipad = Metrics {
        width: 744,
        height: 1089,
        sw: 744,
        sh: 1133,
        dpr: 2.,
        top: 0,
        bottom: 0,
        ua: "BoraxTest Macintosh".into(),
        ..profile()
    };
    action(Input::Resize { metrics: ipad });
    request("/size/744/1089/2/BoraxTest%20Macintosh/5/0px/MacIntel");
    // Notebook: MacBook Air como desktop, sem toque, abaixo das barras do Safari.
    let macbook = Metrics {
        width: 1440,
        height: 824,
        sw: 1440,
        sh: 900,
        dpr: 2.,
        top: 0,
        bottom: 0,
        mobile: false,
        touch: false,
        ua: "BoraxTest Macintosh".into(),
        ..profile()
    };
    action(Input::Resize { metrics: macbook });
    request("/size/1440/824/2/BoraxTest%20Macintosh/0/0px/MacIntel");
    // Pausado, o redesenho da página não gera quadros; ao retomar, eles voltam.
    action(Input::Screencast { on: false });
    thread::sleep(Duration::from_millis(300));
    while events.try_recv().is_ok() {}
    action(Input::Resize { metrics: profile() });
    request("/size/360/780/");
    let quiet = Instant::now() + Duration::from_millis(800);
    while let Ok(event) = events.recv_timeout(quiet.saturating_duration_since(Instant::now())) {
        assert_ne!(event["kind"], "frame", "quadro durante a pausa");
    }
    action(Input::Screencast { on: true });
    wait("frame");
    quit.store(true, Ordering::Release);
    let _ = tx.send(Message::Closed);
    fixture.join().unwrap();
    worker.join().unwrap().unwrap();
}

#[test]
fn validates_video_container_before_saving() {
    let data = b"\0\0\0\x0cftypisom\0\0\0\x0cmoovtest\0\0\0\x0cmdattest";
    assert!(valid_video(data));
    for end in 0..data.len() {
        assert!(!valid_video(&data[..end]));
    }
    assert!(!valid_video(&data[12..]));
    assert!(!valid_video(b"\0\0\0\0ftypisom"));
}

/// Servidor de teste que responde HTML fixo, 404 em /nao-existe, e repassa a
/// primeira linha de cada requisição.
struct Fixture {
    url: Url,
    seen: mpsc::Receiver<String>,
    quit: Arc<AtomicBool>,
    handle: thread::JoinHandle<()>,
}
fn fixture(html: &'static str) -> Fixture {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = local(&format!(
        "http://localhost:{}/",
        server.local_addr().unwrap().port()
    ))
    .unwrap();
    let (requests, seen) = mpsc::channel();
    let quit = Arc::new(AtomicBool::new(false));
    let stop = quit.clone();
    server.set_nonblocking(true).unwrap();
    let handle = thread::spawn(move || {
        while !stop.load(Ordering::Acquire) {
            let Ok((mut client, _)) = server.accept() else {
                thread::sleep(Duration::from_millis(5));
                continue;
            };
            let requests = requests.clone();
            thread::spawn(move || {
                let _ = client.set_nonblocking(false);
                let _ = client.set_read_timeout(Some(Duration::from_secs(4)));
                let mut line = String::new();
                let mut reader = BufReader::new(&client);
                let _ = reader.read_line(&mut line);
                let mut header = String::new();
                while reader.read_line(&mut header).is_ok_and(|n| n > 2) {
                    header.clear();
                }
                let missing = line.contains(" /nao-existe");
                let _ = requests.send(line);
                let (status, body) = if missing {
                    ("404 Not Found", "")
                } else {
                    ("200 OK", html)
                };
                let _ = write!(client, "HTTP/1.1 {status}\r\nContent-Type: text/html\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}", body.len());
            });
        }
    });
    Fixture {
        url,
        seen,
        quit,
        handle,
    }
}

const CONDITIONS: &str = r#"<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{height:4000px;margin:0}</style>
<input id="f" style="position:fixed;top:10px;left:10px;width:200px;height:40px">
<script>
const q=(s)=>matchMedia(s).matches;
fetch('/env/'+[innerWidth,innerHeight,q('(prefers-color-scheme: dark)'),q('(prefers-reduced-motion: reduce)'),Intl.DateTimeFormat().resolvedOptions().timeZone,navigator.language,getComputedStyle(document.documentElement).fontSize,navigator.platform].join('/'));
navigator.geolocation.getCurrentPosition(p=>fetch('/geo/'+p.coords.latitude.toFixed(2)),e=>fetch('/geo/erro'+e.code));
console.log('ola console');console.error('falhou aqui');fetch('/nao-existe');
</script>"#;

/// Roda uma sessão real com condições simuladas e confere o que a página vê,
/// o console, o foco, a rolagem e a navegação espelhada.
fn conditions(engine: Engine, expected_env: &str) {
    let f = fixture(CONDITIONS);
    let mut m = profile();
    m.env = emulation::Env {
        scheme: "dark".into(),
        motion: true,
        network: "4g".into(),
        cpu: 4,
        locale: "fr-FR".into(),
        timezone: "Asia/Tokyo".into(),
        geo: Some([-12.97, -38.5]),
        font: 150,
    };
    let (tx, rx) = mpsc::sync_channel(64);
    let (out, events) = mpsc::channel();
    let done = Arc::new(AtomicBool::new(false));
    let stop = done.clone();
    let url = f.url.clone();
    let sender = tx.clone();
    let keeper = keeper(&Jar::default(), &url);
    let worker = thread::spawn(move || match engine {
        Engine::Chromium => run(
            Browser::launch(sender).unwrap(),
            url,
            m,
            rx,
            &stop,
            keeper,
            |v| out.send(v).is_ok(),
        ),
        Engine::Webkit => webkit::run(
            webkit::Webkit::launch(sender).unwrap(),
            url,
            m,
            rx,
            &stop,
            keeper,
            |v| out.send(v).is_ok(),
        ),
    });
    let action = |v| tx.send(Message::Action(v)).unwrap();
    let seen_events = std::cell::RefCell::new(Vec::<Value>::new());
    let frames = std::cell::Cell::new(0);
    let wait = |test: &dyn Fn(&Value) -> bool, what: &str| {
        let found = seen_events.borrow().iter().position(test);
        if let Some(i) = found {
            return seen_events.borrow_mut().remove(i);
        }
        let until = Instant::now() + Duration::from_secs(15);
        loop {
            let event = events
                .recv_timeout(until.saturating_duration_since(Instant::now()))
                .unwrap_or_else(|_| panic!("sem evento {what}: {:?}", seen_events.borrow()));
            if event["kind"] == "frame" {
                frames.set(frames.get() + 1);
                action(Input::Ack {
                    frame: event["frame"].as_u64().unwrap() as u32,
                });
                continue;
            }
            assert_ne!(event["kind"], "error", "{event}");
            if test(&event) {
                return event;
            }
            seen_events.borrow_mut().push(event);
        }
    };
    let earlier = std::cell::RefCell::new(Vec::<String>::new());
    let request = |s: &str| {
        let found = earlier.borrow().iter().position(|l| l.contains(s));
        if let Some(i) = found {
            earlier.borrow_mut().remove(i);
            return;
        }
        let until = Instant::now() + Duration::from_secs(8);
        loop {
            let line = f
                .seen
                .recv_timeout(until.saturating_duration_since(Instant::now()))
                .unwrap_or_else(|_| panic!("{s}: {:?}", earlier.borrow()));
            if line.contains(s) {
                break;
            }
            earlier.borrow_mut().push(line);
        }
    };
    wait(&|e| e["kind"] == "loaded", "loaded");
    request(expected_env);
    request("/geo/-12.97");
    let log = |level: &'static str, text: &'static str| {
        wait(
            &move |e| {
                e["kind"] == "log"
                    && e["level"] == level
                    && e["text"].as_str().is_some_and(|t| t.contains(text))
            },
            text,
        )
    };
    log("log", "ola console");
    log("error", "falhou aqui");
    log("warning", "HTTP 404");
    // Foco no campo de texto abre o teclado virtual no Lab.
    thread::sleep(Duration::from_millis(300));
    for phase in ["down", "up"] {
        action(Input::Pointer {
            phase: phase.into(),
            x: 60.,
            y: 30.,
            pressed: phase == "down",
        });
    }
    wait(&|e| e["kind"] == "focus" && e["value"] == true, "foco");
    action(Input::Wheel {
        x: 180.,
        y: 400.,
        dx: 0.,
        dy: 600.,
    });
    wait(
        &|e| e["kind"] == "scroll" && e["value"].as_f64().unwrap_or(0.) > 0.,
        "rolagem",
    );
    action(Input::ScrollTo { fraction: 1. });
    wait(
        &|e| e["kind"] == "scroll" && e["value"] == 1.0,
        "rolar até o fim",
    );
    action(Input::Navigate {
        url: format!("{}segunda", f.url),
    });
    request("GET /segunda");
    wait(
        &|e| {
            e["kind"] == "navigated" && e["value"].as_str().is_some_and(|u| u.ends_with("/segunda"))
        },
        "navegação",
    );
    wait(&|e| e["kind"] == "loaded", "página nova carregada");
    action(Input::Capture);
    let png = wait(&|e| e["kind"] == "capture", "captura");
    assert!(png["value"].as_str().unwrap().starts_with("iVBOR"));
    // Digitação no campo focado da página nova.
    thread::sleep(Duration::from_millis(300));
    for phase in ["down", "up"] {
        action(Input::Pointer {
            phase: phase.into(),
            x: 60.,
            y: 30.,
            pressed: phase == "down",
        });
    }
    wait(
        &|e| e["kind"] == "focus" && e["value"] == true,
        "foco na página nova",
    );
    assert!(frames.get() > 0, "nenhum quadro transmitido");
    // Outra origem nunca é aberta.
    action(Input::Navigate {
        url: "http://example.com/".into(),
    });
    done.store(true, Ordering::Release);
    let _ = tx.send(Message::Closed);
    worker.join().unwrap().unwrap();
    f.quit.store(true, Ordering::Release);
    f.handle.join().unwrap();
    assert!(earlier.borrow().iter().all(|l| !l.contains("example.com")));
}

#[test]
#[ignore = "Chromium local e servidor de teste temporário"]
fn lab_chromium_conditions() {
    conditions(
        Engine::Chromium,
        "/env/360/780/true/true/Asia/Tokyo/fr-FR/24px/Linux%20armv8l",
    );
}

#[test]
#[ignore = "WebKit do Playwright e servidor de teste temporário"]
fn lab_webkit_conditions() {
    // O WebKit não ajusta o tamanho do texto: a fonte padrão continua 16 px.
    conditions(
        Engine::Webkit,
        "/env/360/780/true/true/Asia/Tokyo/fr-FR/16px/Linux%20armv8l",
    );
}

/// Página que entra em /entrar, sai em /sair e informa o que encontrou.
const LOGIN: &str = r#"<script>
const p=location.pathname;
if(p==='/entrar'){document.cookie='sid=c1; path=/; max-age=3600';document.cookie='tmp=c2; path=/';localStorage.setItem('token','l1');sessionStorage.setItem('aba','s1')}
if(p==='/sair'){document.cookie='sid=; path=/; max-age=0';document.cookie='tmp=; path=/; max-age=0';localStorage.clear();sessionStorage.clear()}
const has=(n)=>document.cookie.includes(n)?1:0;
fetch('/estado'+p+'/'+[has('sid=c1'),has('tmp=c2'),localStorage.getItem('token'),sessionStorage.getItem('aba')].join('-'));
</script>"#;

/// Abre uma sessão real, visita as páginas na ordem e encerra. Cada passo
/// espera a requisição com o estado visto pela página.
fn visit(engine: Engine, jar: &Jar, f: &Fixture, steps: &[(&str, &str)]) {
    let (tx, rx) = mpsc::sync_channel(64);
    let (out, events) = mpsc::channel();
    let done = Arc::new(AtomicBool::new(false));
    let stop = done.clone();
    let url = f.url.join(steps[0].0).unwrap();
    let keeper = keeper(jar, &url);
    let sender = tx.clone();
    let worker = thread::spawn(move || {
        let emit = |v: Value| v["kind"] == "frame" || out.send(v).is_ok();
        match engine {
            Engine::Chromium => {
                let b = Browser::launch(sender).unwrap();
                run(b, url, profile(), rx, &stop, keeper, emit)
            }
            Engine::Webkit => {
                let b = webkit::Webkit::launch(sender).unwrap();
                webkit::run(b, url, profile(), rx, &stop, keeper, emit)
            }
        }
    });
    for (i, (path, expected)) in steps.iter().enumerate() {
        if i > 0 {
            let url = f.url.join(path).unwrap().to_string();
            tx.send(Message::Action(Input::Navigate { url })).unwrap();
        }
        let line = loop {
            let line = f.seen.recv_timeout(Duration::from_secs(15)).expect(path);
            if line.contains("/estado") {
                break line;
            }
        };
        assert!(
            line.contains(&format!("/estado{path}/{expected} ")),
            "{line}"
        );
        loop {
            let e = events.recv_timeout(Duration::from_secs(15)).expect(path);
            assert_ne!(e["kind"], "error", "{e}");
            if e["kind"] == "loaded" {
                break;
            }
        }
    }
    done.store(true, Ordering::Release);
    let _ = tx.try_send(Message::Closed);
    worker.join().unwrap().unwrap();
}
const IN: &str = "1-1-l1-s1";
const OUT: &str = "0-0--";
fn keeps_login(first: Engine, second: Engine) {
    let f = fixture(LOGIN);
    let jar = Jar::default();
    visit(first, &jar, &f, &[("/", OUT), ("/entrar", IN)]);
    // A sessão seguinte abre logada, e o logout nela não é desfeito.
    visit(second, &jar, &f, &[("/", IN), ("/sair", OUT), ("/", OUT)]);
    visit(first, &jar, &f, &[("/", OUT)]);
    f.quit.store(true, Ordering::Release);
    f.handle.join().unwrap();
}

#[test]
#[ignore = "Chromium local e servidor de teste temporário"]
fn lab_chromium_keeps_login() {
    keeps_login(Engine::Chromium, Engine::Chromium);
}

#[test]
#[ignore = "WebKit do Playwright e servidor de teste temporário"]
fn lab_webkit_keeps_login() {
    keeps_login(Engine::Webkit, Engine::Webkit);
}

#[test]
#[ignore = "Chromium, WebKit e servidor de teste temporário"]
fn lab_engines_share_login() {
    keeps_login(Engine::Chromium, Engine::Webkit);
    keeps_login(Engine::Webkit, Engine::Chromium);
}

/// Campo de CPF que só aceita dígitos por keydown e aplica a máscara.
const MASK: &str = r#"<input id="f" style="position:fixed;inset:0;width:100%;height:100%">
<script>
const f=document.querySelector('#f');let digits='';
f.addEventListener('keydown',(e)=>{e.preventDefault();if(/^[0-9]$/.test(e.key))digits+=e.key;if(e.key==='Backspace')digits=digits.slice(0,-1);
f.value=digits.replace(/^(...)(...)/,'$1.$2.');fetch('/cpf/'+f.value+'/'+e.keyCode)});
</script>"#;
fn types_in_masked_field(engine: Engine) {
    let f = fixture(MASK);
    let (tx, rx) = mpsc::sync_channel(64);
    let (out, events) = mpsc::channel();
    let done = Arc::new(AtomicBool::new(false));
    let (stop, url, sender) = (done.clone(), f.url.clone(), tx.clone());
    let keeper = keeper(&Jar::default(), &url);
    let worker = thread::spawn(move || {
        let emit = |v: Value| v["kind"] == "frame" || out.send(v).is_ok();
        match engine {
            Engine::Chromium => {
                let b = Browser::launch(sender).unwrap();
                run(b, url, profile(), rx, &stop, keeper, emit)
            }
            Engine::Webkit => {
                let b = webkit::Webkit::launch(sender).unwrap();
                webkit::run(b, url, profile(), rx, &stop, keeper, emit)
            }
        }
    });
    let wait = |kind: &str| loop {
        let e = events.recv_timeout(Duration::from_secs(15)).expect(kind);
        assert_ne!(e["kind"], "error", "{e}");
        if e["kind"] == kind {
            break;
        }
    };
    wait("loaded");
    thread::sleep(Duration::from_millis(300));
    for phase in ["down", "up"] {
        tx.send(Message::Action(Input::Pointer {
            phase: phase.into(),
            x: 100.,
            y: 100.,
            pressed: phase == "down",
        }))
        .unwrap();
    }
    wait("focus");
    for key in ["1", "2", "3", "4", "5", "6", "7", ".", "Backspace"] {
        for down in [true, false] {
            tx.send(Message::Action(Input::Key {
                key: key.into(),
                down,
                modifiers: 0,
            }))
            .unwrap();
        }
    }
    let mut lines = Vec::new();
    // Os fetches do ponto e do Backspace podem chegar fora de ordem.
    while !["/cpf/123.456.7/190 ", "/cpf/123.456./8 "]
        .iter()
        .all(|expected| lines.iter().any(|line: &String| line.contains(*expected)))
    {
        lines.push(
            f.seen
                .recv_timeout(Duration::from_secs(8))
                .unwrap_or_else(|_| panic!("{lines:?}")),
        );
    }
    done.store(true, Ordering::Release);
    let _ = tx.try_send(Message::Closed);
    worker.join().unwrap().unwrap();
    f.quit.store(true, Ordering::Release);
    f.handle.join().unwrap();
}

#[test]
#[ignore = "Chromium local e servidor de teste temporário"]
fn lab_chromium_types_in_masked_field() {
    types_in_masked_field(Engine::Chromium);
}

#[test]
#[ignore = "WebKit do Playwright e servidor de teste temporário"]
fn lab_webkit_types_in_masked_field() {
    types_in_masked_field(Engine::Webkit);
}
