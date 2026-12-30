//! Compartilhamento na rede local. Um proxy HTTP com token expõe a aplicação
//! local no IP privado do Mac, para abrir no celular pelo QR Code, sem mudar o
//! host do servidor de desenvolvimento.
use qrcode::{Color, EcLevel, QrCode};
use serde::Serialize;
use std::{
    collections::HashSet,
    fmt::Write as _,
    io::{self, Read, Write},
    net::{IpAddr, Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs},
    sync::{
        atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::State;
use url::Url;

const COOKIE: &str = "borax_share";
const ENTRY: &str = "/__borax/";
const BODY_LIMIT: usize = 32 * 1024 * 1024;
const HEAD_LIMIT: usize = 64 * 1024;
const CONNECTIONS: usize = 128;
const NO_NETWORK: &str = "Nenhuma rede local encontrada. Conecte o Mac ao mesmo Wi-Fi do celular.";
const ONLY_HTTP: &str =
    "O compartilhamento aceita apenas URLs HTTP de localhost, 127.0.0.1 ou [::1].";

#[derive(Serialize, Clone, Debug)]
pub struct Shared {
    /// Endereço de entrada com o token, codificado no QR Code.
    pub url: String,
    /// QR Code em SVG, sem scripts, para exibir num <img>.
    pub qr: String,
}

struct Context {
    token: String,
    /// Origem vista pelo celular, como http://192.168.0.5:51234.
    origin: String,
    /// Origem local, como http://localhost:5173.
    local: String,
    /// Host local e porta da página.
    host: String,
    port: u16,
    /// Portas locais citadas pela aplicação, liberadas em /__borax/<token>/N.
    ports: Mutex<HashSet<u16>>,
    /// Caminho e consulta da URL informada, destino após a entrada.
    entry: String,
    upstream: Vec<SocketAddr>,
    peers: Mutex<Vec<(u64, TcpStream)>>,
    serial: AtomicU64,
    active: AtomicUsize,
}
struct Running {
    quit: Arc<AtomicBool>,
    context: Arc<Context>,
    worker: thread::JoinHandle<()>,
}
impl Running {
    fn stop(self) {
        self.quit.store(true, Ordering::Release);
        if let Ok(peers) = self.context.peers.lock() {
            for (_, stream) in peers.iter() {
                let _ = stream.shutdown(Shutdown::Both);
            }
        }
        let _ = self.worker.join();
    }
}

#[derive(Default)]
pub struct Share(Mutex<Option<Running>>);
impl Share {
    pub fn stop(&self) {
        if let Some(running) = self.0.lock().ok().and_then(|mut g| g.take()) {
            running.stop();
        }
    }
}

#[tauri::command]
pub fn lab_share(share: State<'_, Share>, address: String) -> Result<Shared, String> {
    share.stop();
    let ip = lan().ok_or(NO_NETWORK)?;
    let (shared, running) = open(&address, IpAddr::V4(ip))?;
    *share.0.lock().map_err(|_| NO_NETWORK)? = Some(running);
    Ok(shared)
}
#[tauri::command]
pub fn lab_unshare(share: State<'_, Share>) {
    share.stop();
}

fn target(text: &str) -> Result<(Url, Vec<SocketAddr>), String> {
    let url = super::local(text).map_err(|_| ONLY_HTTP)?;
    if url.scheme() != "http" {
        return Err(ONLY_HTTP.into());
    }
    let addrs: Vec<_> = url
        .socket_addrs(|| None)
        .map_err(|_| ONLY_HTTP)?
        .into_iter()
        .filter(|a| a.ip().is_loopback())
        .collect();
    if addrs.is_empty() {
        return Err(ONLY_HTTP.into());
    }
    Ok((url, addrs))
}

fn open(address: &str, ip: IpAddr) -> Result<(Shared, Running), String> {
    let (url, upstream) = target(address)?;
    let listener = TcpListener::bind((ip, 0))
        .map_err(|_| "Não foi possível abrir uma porta na rede local.")?;
    listener.set_nonblocking(true).map_err(|_| NO_NETWORK)?;
    let port = listener.local_addr().map_err(|_| NO_NETWORK)?.port();
    let token = token()?;
    let origin = format!("http://{}", SocketAddr::new(ip, port));
    let host = url.host_str().unwrap_or("localhost");
    let local_port = url.port_or_known_default().unwrap_or(80);
    let mut entry = url.path().to_owned();
    if let Some(query) = url.query() {
        entry.push('?');
        entry.push_str(query);
    }
    let shared = Shared {
        url: format!("{origin}{ENTRY}{token}"),
        qr: qr(&format!("{origin}{ENTRY}{token}"))?,
    };
    let context = Arc::new(Context {
        token,
        origin,
        local: url.origin().ascii_serialization(),
        host: host.to_owned(),
        port: local_port,
        ports: Mutex::new(HashSet::from([local_port])),
        entry,
        upstream,
        peers: Mutex::default(),
        serial: AtomicU64::new(0),
        active: AtomicUsize::new(0),
    });
    let quit = Arc::new(AtomicBool::new(false));
    let (done, ctx) = (quit.clone(), context.clone());
    let worker = thread::spawn(move || {
        while !done.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((stream, _)) => {
                    if ctx.active.load(Ordering::Acquire) >= CONNECTIONS
                        || stream.set_nonblocking(false).is_err()
                    {
                        continue;
                    }
                    ctx.active.fetch_add(1, Ordering::AcqRel);
                    let ctx = ctx.clone();
                    thread::spawn(move || {
                        let id = ctx.serial.fetch_add(1, Ordering::AcqRel);
                        let _ = serve(stream, &ctx, id);
                        if let Ok(mut peers) = ctx.peers.lock() {
                            peers.retain(|(p, _)| *p != id);
                        }
                        ctx.active.fetch_sub(1, Ordering::AcqRel);
                    });
                }
                Err(_) => thread::sleep(Duration::from_millis(40)),
            }
        }
    });
    Ok((
        shared,
        Running {
            quit,
            context,
            worker,
        },
    ))
}

fn token() -> Result<String, String> {
    crate::os::token::<24>().map_err(|_| "Não foi possível gerar o token de acesso.".into())
}
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

/// QR Code em SVG com margem de quatro módulos.
pub(super) fn qr(text: &str) -> Result<String, String> {
    let code = QrCode::with_error_correction_level(text, EcLevel::M)
        .map_err(|_| "Endereço longo demais para o QR Code.")?;
    let width = code.width();
    let mut path = String::new();
    for (i, color) in code.to_colors().into_iter().enumerate() {
        if color == Color::Dark {
            let _ = write!(path, "M{},{}h1v1h-1z", i % width + 4, i / width + 4);
        }
    }
    let size = width + 8;
    Ok(format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" shape-rendering="crispEdges"><rect width="{size}" height="{size}" fill="#fff"/><path d="{path}" fill="#000"/></svg>"##
    ))
}

/// IPv4 privado da rota de saída. Conectar um soquete UDP só consulta a tabela
/// de rotas: nada é enviado ao endereço, reservado para documentação.
#[cfg(windows)]
fn lan() -> Option<Ipv4Addr> {
    let socket = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) => choose(vec![(String::new(), ip)]),
        IpAddr::V6(_) => None,
    }
}
/// IPv4 privado de uma interface ativa. Wi-Fi e Ethernet vêm antes de pontes;
/// túneis de VPN e redes de containers ficam por último.
#[cfg(unix)]
fn lan() -> Option<Ipv4Addr> {
    let mut found = Vec::new();
    // SAFETY: a lista de getifaddrs é percorrida só até ifa_next nulo e
    // liberada uma única vez com freeifaddrs.
    unsafe {
        let mut list: *mut libc::ifaddrs = std::ptr::null_mut();
        if libc::getifaddrs(&mut list) != 0 {
            return None;
        }
        let mut cur = list;
        while !cur.is_null() {
            let ifa = &*cur;
            let flags = ifa.ifa_flags as libc::c_int;
            if !ifa.ifa_addr.is_null()
                && (*ifa.ifa_addr).sa_family as libc::c_int == libc::AF_INET
                && flags & libc::IFF_UP != 0
                && flags & libc::IFF_RUNNING != 0
                && flags & libc::IFF_LOOPBACK == 0
            {
                let sin = &*(ifa.ifa_addr as *const libc::sockaddr_in);
                let ip = Ipv4Addr::from(u32::from_be(sin.sin_addr.s_addr));
                let name = std::ffi::CStr::from_ptr(ifa.ifa_name)
                    .to_string_lossy()
                    .into_owned();
                found.push((name, ip));
            }
            cur = ifa.ifa_next;
        }
        libc::freeifaddrs(list);
    }
    choose(found)
}
pub(super) fn choose(list: Vec<(String, Ipv4Addr)>) -> Option<Ipv4Addr> {
    let rank = |name: &str| match name {
        // en* no macOS; en*, eth* e wl* no Linux.
        n if ["en", "eth", "wl"].iter().any(|p| n.starts_with(p)) => 0,
        n if n.starts_with("bridge") => 1,
        n if ["docker", "br-", "veth", "virbr"]
            .iter()
            .any(|p| n.starts_with(p)) =>
        {
            3
        }
        _ => 2,
    };
    list.into_iter()
        .filter(|(_, ip)| ip.is_private())
        .min_by_key(|(name, _)| rank(name))
        .map(|(_, ip)| ip)
}

fn reply(stream: &mut TcpStream, status: &str, headers: &str, body: &str) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n{headers}\r\n{body}",
        body.len()
    )
}

fn read_head(stream: &mut TcpStream) -> io::Result<(String, Vec<u8>)> {
    let mut data = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    loop {
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        data.extend_from_slice(&chunk[..n]);
        if let Some(end) = data.windows(4).position(|w| w == b"\r\n\r\n") {
            let rest = data.split_off(end + 4);
            data.truncate(end);
            let head = String::from_utf8(data).map_err(|_| io::ErrorKind::InvalidData)?;
            return Ok((head, rest));
        }
        if data.len() > HEAD_LIMIT {
            return Err(io::ErrorKind::InvalidData.into());
        }
    }
}

fn authorized(headers: &[(&str, &str)], token: &str) -> bool {
    headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("cookie"))
        .flat_map(|(_, value)| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .any(|(name, value)| name == COOKIE && same(value, token))
}

fn authority(host: &str, port: u16) -> String {
    if port == 80 {
        host.to_owned()
    } else {
        format!("{host}:{port}")
    }
}

impl Context {
    /// Porta local, caminho de destino e se o pedido depende do cookie.
    /// `/__borax/<token>/8000/v1` chega à porta 8000 como `/v1`, desde que a
    /// página tenha citado essa porta. O token no caminho dispensa o cookie,
    /// porque `fetch` com `credentials: 'omit'` não envia cookies.
    fn route(&self, path: &str) -> Option<(u16, String, bool)> {
        let Some(rest) = path.strip_prefix(ENTRY) else {
            return Some((self.port, path.to_owned(), true));
        };
        let (token, rest) = rest.split_once('/')?;
        if !same(token, &self.token) {
            return None;
        }
        let end = rest.find(['/', '?']).unwrap_or(rest.len());
        let port: u16 = rest[..end].parse().ok()?;
        if !self.ports.lock().ok()?.contains(&port) {
            return None;
        }
        let tail = &rest[end..];
        let tail = if tail.starts_with('/') {
            tail.to_owned()
        } else {
            format!("/{tail}")
        };
        Some((port, tail, false))
    }

    /// Troca endereços de loopback (`http://localhost:8000`, também na forma
    /// `http:\/\/` do JSON) pelo endereço compartilhado. A porta da página vira
    /// a origem do proxy; as demais passam por `/__borax/<token>/N` e ficam liberadas.
    fn relink(&self, body: &[u8]) -> Vec<u8> {
        const HOSTS: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];
        let mut out = Vec::with_capacity(body.len());
        let mut i = 0;
        'scan: while i < body.len() {
            for escaped in [false, true] {
                let scheme: &[u8] = if escaped { b"http:\\/\\/" } else { b"http://" };
                if !body[i..].starts_with(scheme) {
                    continue;
                }
                for host in HOSTS {
                    let mut j = i + scheme.len();
                    if !body[j..].starts_with(host.as_bytes()) {
                        continue;
                    }
                    j += host.len();
                    let mut port = 80u16;
                    if body.get(j) == Some(&b':') {
                        let digits = body[j + 1..]
                            .iter()
                            .take_while(|b| b.is_ascii_digit())
                            .count();
                        match std::str::from_utf8(&body[j + 1..j + 1 + digits])
                            .ok()
                            .and_then(|d| d.parse().ok())
                        {
                            Some(p) if digits > 0 => port = p,
                            _ => continue,
                        }
                        j += 1 + digits;
                    }
                    if body
                        .get(j)
                        .is_some_and(|b| b.is_ascii_alphanumeric() || b"-._@:".contains(b))
                    {
                        continue;
                    }
                    let mut to = self.origin.clone();
                    if port != self.port {
                        to.push_str(&format!("{ENTRY}{}/{port}", self.token));
                        if let Ok(mut ports) = self.ports.lock() {
                            ports.insert(port);
                        }
                    }
                    if escaped {
                        to = to.replace('/', "\\/");
                    }
                    out.extend_from_slice(to.as_bytes());
                    i = j;
                    continue 'scan;
                }
            }
            out.push(body[i]);
            i += 1;
        }
        out
    }

    /// Ajusta a resposta para o celular: cookies sem Domain nem Secure (o
    /// proxy é HTTP) e redirecionamentos para localhost reescritos.
    fn response(&self, head: &str) -> String {
        let mut lines = head.split("\r\n");
        let mut out = format!("{}\r\n", lines.next().unwrap_or_default());
        for line in lines {
            let Some((name, value)) = line.split_once(':') else {
                continue;
            };
            let (name, value) = (name.trim(), value.trim());
            let value = match name.to_ascii_lowercase().as_str() {
                "connection" | "keep-alive" | "content-length" | "transfer-encoding" => continue,
                "set-cookie" => value
                    .split(';')
                    .map(str::trim)
                    .filter(|a| {
                        let a = a.to_ascii_lowercase();
                        !a.starts_with("domain=") && a != "secure"
                    })
                    .map(|a| {
                        if a.eq_ignore_ascii_case("samesite=none") {
                            "SameSite=Lax"
                        } else {
                            a
                        }
                    })
                    .collect::<Vec<_>>()
                    .join("; "),
                "location" => String::from_utf8_lossy(&self.relink(value.as_bytes())).into_owned(),
                _ => value.to_owned(),
            };
            let _ = write!(out, "{name}: {value}\r\n");
        }
        out
    }
}

/// Reescreve o cabeçalho para o servidor local: Host, Origin e Referer passam
/// a apontar para a origem local, e o cookie de acesso não chega à aplicação.
/// Sem Accept-Encoding, o corpo vem sem compressão e pode ser reescrito.
pub(super) fn rewrite(
    request: &str,
    headers: &[(&str, &str)],
    ctx_origin: &str,
    local: &str,
    authority: &str,
) -> String {
    let upgrade = headers.iter().any(|(n, v)| {
        n.eq_ignore_ascii_case("connection") && v.to_ascii_lowercase().contains("upgrade")
    });
    let mut out = format!("{request}\r\nHost: {authority}\r\n");
    out.push_str(if upgrade {
        "Connection: Upgrade\r\n"
    } else {
        "Connection: close\r\n"
    });
    for (name, value) in headers {
        let lower = name.to_ascii_lowercase();
        let value = match lower.as_str() {
            "host" | "connection" | "keep-alive" | "proxy-connection" | "accept-encoding" => {
                continue
            }
            "cookie" => {
                let kept: Vec<_> = value
                    .split(';')
                    .map(str::trim)
                    .filter(|p| !p.starts_with(&format!("{COOKIE}=")))
                    .collect();
                if kept.is_empty() {
                    continue;
                }
                kept.join("; ")
            }
            "origin" if *value == ctx_origin => local.to_owned(),
            "referer" if value.starts_with(&format!("{ctx_origin}/")) => {
                format!("{local}{}", &value[ctx_origin.len()..])
            }
            _ => (*value).to_owned(),
        };
        let _ = write!(out, "{name}: {value}\r\n");
    }
    out.push_str("\r\n");
    out
}

fn header<'a>(head: &'a str, name: &str) -> Option<&'a str> {
    head.split("\r\n").skip(1).find_map(|l| {
        let (n, v) = l.split_once(':')?;
        n.trim().eq_ignore_ascii_case(name).then(|| v.trim())
    })
}
/// Decodifica `Transfer-Encoding: chunked`. None se o corpo estiver malformado.
fn dechunk(mut data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(data.len());
    loop {
        let line = data.windows(2).position(|w| w == b"\r\n")?;
        let size = std::str::from_utf8(&data[..line]).ok()?;
        let size = usize::from_str_radix(size.split(';').next()?.trim(), 16).ok()?;
        data = &data[line + 2..];
        if size == 0 {
            return Some(out);
        }
        out.extend_from_slice(data.get(..size)?);
        data = data.get(size + 2..)?;
    }
}

fn serve(mut client: TcpStream, ctx: &Context, id: u64) -> io::Result<()> {
    if let (Ok(c), Ok(mut peers)) = (client.try_clone(), ctx.peers.lock()) {
        peers.push((id, c));
    }
    client.set_read_timeout(Some(Duration::from_secs(15)))?;
    client.set_write_timeout(Some(Duration::from_secs(30)))?;
    let (head, rest) = read_head(&mut client)?;
    let mut lines = head.split("\r\n");
    let request = lines.next().unwrap_or_default();
    let mut parts = request.split(' ');
    let (method, path, version) = (
        parts.next().unwrap_or_default(),
        parts.next().unwrap_or_default(),
        parts.next().unwrap_or("HTTP/1.1"),
    );
    if !path.starts_with('/') {
        return reply(
            &mut client,
            "400 Bad Request",
            "",
            crate::i18n::pick("Requisição inválida.", "Invalid request."),
        );
    }
    let headers: Vec<(&str, &str)> = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(n, v)| (n.trim(), v.trim()))
        .collect();
    if let Some(token) = path.strip_prefix(ENTRY).filter(|t| !t.contains('/')) {
        if !same(token, &ctx.token) {
            return reply(
                &mut client,
                "403 Forbidden",
                "",
                crate::i18n::pick(
                    "Link expirado. Leia o QR Code novamente no BÓRAX.",
                    "Link expired. Scan the QR code again in BÓRAX.",
                ),
            );
        }
        let cookie = format!(
            "Location: {}\r\nSet-Cookie: {COOKIE}={}; Path=/; HttpOnly; SameSite=Lax\r\n",
            ctx.entry, ctx.token
        );
        return reply(&mut client, "302 Found", &cookie, "");
    }
    let Some((port, target, cookie)) = ctx.route(path) else {
        return reply(
            &mut client,
            "403 Forbidden",
            "",
            crate::i18n::pick(
                "Endereço não liberado. Leia o QR Code novamente no BÓRAX.",
                "Address not allowed. Scan the QR code again in BÓRAX.",
            ),
        );
    };
    if cookie && !authorized(&headers, &ctx.token) {
        return reply(
            &mut client,
            "403 Forbidden",
            "",
            crate::i18n::pick(
                "Acesso não autorizado. Leia o QR Code no BÓRAX.",
                "Access not authorized. Scan the QR code in BÓRAX.",
            ),
        );
    }
    let addrs: Vec<SocketAddr> = if port == ctx.port {
        ctx.upstream.clone()
    } else {
        (ctx.host.trim_matches(['[', ']']), port)
            .to_socket_addrs()
            .map(|a| a.filter(|a| a.ip().is_loopback()).collect())
            .unwrap_or_default()
    };
    let Some(mut upstream) = addrs
        .iter()
        .find_map(|a| TcpStream::connect_timeout(a, Duration::from_secs(5)).ok())
    else {
        return reply(
            &mut client,
            "502 Bad Gateway",
            "",
            &crate::i18n::say!(
                "O servidor local na porta {port} não respondeu. Confira se ele está em execução.",
                "The local server on port {port} did not respond. Check that it is running."
            ),
        );
    };
    if let (Ok(u), Ok(mut peers)) = (upstream.try_clone(), ctx.peers.lock()) {
        peers.push((id, u));
    }
    let line = format!("{method} {target} {version}");
    upstream.write_all(
        rewrite(
            &line,
            &headers,
            &ctx.origin,
            &ctx.local,
            &authority(&ctx.host, port),
        )
        .as_bytes(),
    )?;
    upstream.write_all(&rest)?;
    client.set_read_timeout(None)?;
    client.set_write_timeout(None)?;
    let (mut from_client, mut to_upstream) = (client.try_clone()?, upstream.try_clone()?);
    let forward = thread::spawn(move || {
        let _ = io::copy(&mut from_client, &mut to_upstream);
        let _ = to_upstream.shutdown(Shutdown::Write);
    });
    let _ = respond(&mut upstream, &mut client, ctx, method);
    let _ = client.shutdown(Shutdown::Both);
    let _ = upstream.shutdown(Shutdown::Both);
    let _ = forward.join();
    Ok(())
}

fn respond(
    upstream: &mut TcpStream,
    client: &mut TcpStream,
    ctx: &Context,
    method: &str,
) -> io::Result<()> {
    let (head, mut body) = read_head(upstream)?;
    let status: u16 = head
        .split(' ')
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    // WebSocket (HMR) e outros Upgrades seguem sem interpretação.
    if status == 101 {
        client.write_all(head.as_bytes())?;
        client.write_all(b"\r\n\r\n")?;
        client.write_all(&body)?;
        io::copy(upstream, client)?;
        return Ok(());
    }
    let kind = header(&head, "content-type")
        .unwrap_or_default()
        .to_ascii_lowercase();
    let encoded =
        header(&head, "content-encoding").is_some_and(|e| !e.eq_ignore_ascii_case("identity"));
    let textual = ["javascript", "json", "html", "css", "text/plain", "xml"]
        .iter()
        .any(|t| kind.contains(t))
        && !kind.contains("event-stream");
    let bodyless = method == "HEAD" || status == 204 || status == 304 || status < 200;
    let length: Option<usize> = header(&head, "content-length").and_then(|v| v.parse().ok());
    let chunked = header(&head, "transfer-encoding")
        .is_some_and(|v| v.to_ascii_lowercase().contains("chunked"));
    let fits = length.is_none_or(|n| n <= BODY_LIMIT);
    let rewritten = ctx.response(&head);
    if bodyless || !textual || encoded || !fits {
        // Repasse direto, com os cabeçalhos originais de tamanho.
        let mut out = rewritten;
        if let Some(n) = length {
            let _ = write!(out, "Content-Length: {n}\r\n");
        }
        if chunked {
            out.push_str("Transfer-Encoding: chunked\r\n");
        }
        out.push_str("Connection: close\r\n\r\n");
        client.write_all(out.as_bytes())?;
        if !bodyless {
            client.write_all(&body)?;
            io::copy(upstream, client)?;
        }
        return Ok(());
    }
    let limit = length.unwrap_or(BODY_LIMIT + 1);
    let mut chunk = [0u8; 16 * 1024];
    while body.len() < limit {
        let n = upstream.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
        if body.len() > BODY_LIMIT {
            break;
        }
    }
    let plain = if chunked {
        dechunk(&body)
    } else {
        Some(body.clone())
    };
    match plain.filter(|_| body.len() <= BODY_LIMIT) {
        Some(plain) => {
            let data = ctx.relink(&plain);
            client.write_all(
                format!(
                    "{rewritten}Content-Length: {}\r\nConnection: close\r\n\r\n",
                    data.len()
                )
                .as_bytes(),
            )?;
            client.write_all(&data)?;
        }
        None => {
            // Corpo grande ou malformado: segue sem reescrita.
            let mut out = rewritten;
            if chunked {
                out.push_str("Transfer-Encoding: chunked\r\n");
            } else if let Some(n) = length {
                let _ = write!(out, "Content-Length: {n}\r\n");
            }
            out.push_str("Connection: close\r\n\r\n");
            client.write_all(out.as_bytes())?;
            client.write_all(&body)?;
            io::copy(upstream, client)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};

    #[test]
    fn accepts_only_local_http() {
        for bad in [
            "https://localhost:5173",
            "http://192.168.0.10:5173",
            "http://a:b@localhost:5173",
            "file:///tmp",
        ] {
            assert!(target(bad).is_err(), "{bad}");
        }
        assert!(target("http://127.0.0.1:5173/app").is_ok());
    }

    #[test]
    fn prefers_wifi_and_ignores_public_addresses() {
        let ip = |s: &str| s.parse::<Ipv4Addr>().unwrap();
        let list = vec![
            ("utun3".into(), ip("10.8.0.2")),
            ("en1".into(), ip("8.8.8.8")),
            ("bridge100".into(), ip("192.168.2.1")),
            ("en0".into(), ip("192.168.0.12")),
        ];
        assert_eq!(choose(list), Some(ip("192.168.0.12")));
        assert_eq!(choose(vec![("en0".into(), ip("169.254.1.2"))]), None);
        // No Linux, a rede do Docker também é privada, mas o celular não a vê.
        let list = vec![
            ("docker0".into(), ip("172.17.0.1")),
            ("wlp2s0".into(), ip("192.168.0.20")),
        ];
        assert_eq!(choose(list), Some(ip("192.168.0.20")));
    }

    #[test]
    fn renders_qr_as_plain_svg() {
        let svg = qr("http://192.168.0.12:51234/__borax/abc").unwrap();
        assert!(svg.starts_with("<svg ") && svg.ends_with("</svg>"));
        assert!(!svg.contains("<script") && !svg.contains("href"));
    }

    #[test]
    fn rewrites_host_origin_and_drops_access_cookie() {
        let headers = [
            ("Host", "192.168.0.12:51234"),
            ("Connection", "keep-alive"),
            ("Cookie", "borax_share=abc; theme=dark"),
            ("Origin", "http://192.168.0.12:51234"),
            ("Referer", "http://192.168.0.12:51234/app"),
        ];
        let head = rewrite(
            "GET /src/main.ts HTTP/1.1",
            &headers,
            "http://192.168.0.12:51234",
            "http://localhost:5173",
            "localhost:5173",
        );
        assert!(head.contains("Host: localhost:5173\r\n"));
        assert!(head.contains("Connection: close\r\n"));
        assert!(head.contains("Cookie: theme=dark\r\n"));
        assert!(head.contains("Origin: http://localhost:5173\r\n"));
        assert!(head.contains("Referer: http://localhost:5173/app\r\n"));
        assert!(!head.contains("192.168") && !head.contains("abc"));
        let ws = rewrite(
            "GET /ws HTTP/1.1",
            &[("Connection", "Upgrade"), ("Upgrade", "websocket")],
            "o",
            "l",
            "a",
        );
        assert!(ws.contains("Connection: Upgrade\r\n") && ws.contains("Upgrade: websocket\r\n"));
    }

    fn get(addr: SocketAddr, path: &str, cookie: &str) -> String {
        let mut s = TcpStream::connect(addr).unwrap();
        write!(s, "GET {path} HTTP/1.1\r\nHost: {addr}\r\n{cookie}\r\n").unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        out
    }

    /// Verificação real com sockets em loopback: um servidor de teste responde
    /// com o cabeçalho recebido, e o proxy fica em 127.0.0.1 no lugar do IP da rede.
    #[test]
    fn proxies_only_with_token_and_stops() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let local = server.local_addr().unwrap();
        thread::spawn(move || {
            for stream in server.incoming().flatten() {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut head = String::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    head.push_str(&line);
                }
                let mut s = stream;
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{head}",
                    head.len()
                );
            }
        });
        let (shared, running) = open(
            &format!("http://{local}/app?x=1"),
            IpAddr::V4(Ipv4Addr::LOCALHOST),
        )
        .unwrap();
        let entry = Url::parse(&shared.url).unwrap();
        let addr = entry.socket_addrs(|| None).unwrap()[0];

        assert!(get(addr, "/app", "").starts_with("HTTP/1.1 403"));
        assert!(get(addr, "/__borax/errado", "").starts_with("HTTP/1.1 403"));
        let login = get(addr, entry.path(), "");
        assert!(login.starts_with("HTTP/1.1 302"));
        assert!(login.contains("Location: /app?x=1\r\n"));
        let cookie = login
            .lines()
            .find_map(|l| l.strip_prefix("Set-Cookie: "))
            .and_then(|c| c.split(';').next())
            .unwrap()
            .to_owned();
        assert!(get(addr, "/app", "Cookie: borax_share=0\r\n").starts_with("HTTP/1.1 403"));

        let page = get(addr, "/app?x=1", &format!("Cookie: {cookie}; a=1\r\n"));
        assert!(page.starts_with("HTTP/1.1 200"), "{page}");
        assert!(page.contains(&format!("Host: {local}\r\n")));
        assert!(page.contains("Cookie: a=1\r\n") && !page.contains("borax_share"));

        running.stop();
        assert!(TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_err());
    }

    fn context(port: u16) -> Context {
        Context {
            token: "t".into(),
            origin: "http://192.168.0.12:51234".into(),
            local: format!("http://localhost:{port}"),
            entry: "/".into(),
            host: "localhost".into(),
            port,
            ports: Mutex::new(HashSet::from([port])),
            upstream: vec![],
            peers: Mutex::default(),
            serial: AtomicU64::new(0),
            active: AtomicUsize::new(0),
        }
    }

    #[test]
    fn relinks_loopback_urls_and_allows_their_ports() {
        let ctx = context(5173);
        let js = br#"{"VITE_API_URL":"http://localhost/v1","A":"http://127.0.0.1:8000/x","S":"http://localhost:5173/a","J":"http:\/\/localhost\/v1\/f.pdf","E":"http://localhost.evil.test","U":"http://localhost:1@x"}"#;
        let out = String::from_utf8(ctx.relink(js)).unwrap();
        assert!(
            out.contains(r#""http://192.168.0.12:51234/__borax/t/80/v1""#),
            "{out}"
        );
        assert!(out.contains(r#""http://192.168.0.12:51234/__borax/t/8000/x""#));
        assert!(out.contains(r#""http://192.168.0.12:51234/a""#));
        assert!(out.contains(r#""http:\/\/192.168.0.12:51234\/__borax\/t\/80\/v1\/f.pdf""#));
        assert!(out.contains("http://localhost.evil.test") && out.contains("http://localhost:1@x"));
        assert_eq!(
            ctx.route("/__borax/t/80/v1/me?a=1"),
            Some((80, "/v1/me?a=1".into(), false))
        );
        assert_eq!(ctx.route("/__borax/t/80"), Some((80, "/".into(), false)));
        assert_eq!(ctx.route("/__borax/x/80/v1"), None);
        assert_eq!(ctx.route("/__borax/t/22/"), None);
        assert_eq!(
            ctx.route("/src/main.ts"),
            Some((5173, "/src/main.ts".into(), true))
        );
    }

    #[test]
    fn adapts_cookies_and_redirects_for_the_phone() {
        let ctx = context(5173);
        let head = "HTTP/1.1 302 Found\r\nSet-Cookie: laravel_session=x; Domain=localhost; Path=/; Secure; HttpOnly; SameSite=None\r\nLocation: http://localhost/v1/login\r\nContent-Length: 0\r\nConnection: keep-alive";
        let out = ctx.response(head);
        assert!(
            out.contains("Set-Cookie: laravel_session=x; Path=/; HttpOnly; SameSite=Lax\r\n"),
            "{out}"
        );
        assert!(out.contains("Location: http://192.168.0.12:51234/__borax/t/80/v1/login\r\n"));
        assert!(!out.contains("Content-Length") && !out.contains("keep-alive"));
        assert_eq!(
            dechunk(b"3\r\nabc\r\n2;x\r\nde\r\n0\r\n\r\n").unwrap(),
            b"abcde"
        );
        assert!(dechunk(b"zz\r\n").is_none());
    }

    fn server(reply: impl Fn(&str) -> String + Send + 'static) -> SocketAddr {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();
        thread::spawn(move || {
            for mut stream in server.incoming().flatten() {
                let (head, _) = read_head(&mut stream).unwrap();
                let _ = stream.write_all(reply(&head).as_bytes());
            }
        });
        addr
    }

    /// Verificação real em loopback: o módulo da página cita a API em outra
    /// porta, o proxy reescreve o endereço e encaminha a chamada para ela.
    #[test]
    fn reaches_the_api_cited_by_the_page() {
        let api = server(|head| {
            let body = format!("api:{}", head.lines().next().unwrap());
            let host = header(head, "host").unwrap_or_default().to_owned();
            let origin = header(head, "origin").unwrap_or_default().to_owned();
            format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nSet-Cookie: s=1; Domain=localhost; Path=/\r\nX-Host: {host}\r\nX-Origin: {origin}\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{body}\r\n0\r\n\r\n", body.len())
        });
        let port = api.port();
        let front = server(move |_| {
            let js = format!("const api = \"http://127.0.0.1:{port}/v1\";");
            format!("HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nContent-Length: {}\r\n\r\n{js}", js.len())
        });
        let (shared, running) =
            open(&format!("http://{front}/"), IpAddr::V4(Ipv4Addr::LOCALHOST)).unwrap();
        let entry = Url::parse(&shared.url).unwrap();
        let addr = entry.socket_addrs(|| None).unwrap()[0];
        let token = entry.path().rsplit('/').next().unwrap();
        let cookie = format!("Cookie: borax_share={token}\r\n");

        let api_path = format!("/__borax/{token}/{port}/v1/me");
        assert!(
            get(addr, &api_path, &cookie).starts_with("HTTP/1.1 403"),
            "porta ainda não citada"
        );
        let module = get(addr, "/src/api.ts", &cookie);
        assert!(
            module.contains(&format!("\"http://{addr}/__borax/{token}/{port}/v1\"")),
            "{module}"
        );
        let reply = get(
            addr,
            &api_path,
            // Sem cookie, como fetch com credentials: 'omit'.
            &format!("Origin: http://{addr}\r\n"),
        );
        assert!(reply.starts_with("HTTP/1.1 200"), "{reply}");
        assert!(reply.ends_with("api:GET /v1/me HTTP/1.1"), "{reply}");
        assert!(reply.contains(&format!("X-Host: 127.0.0.1:{port}\r\n")));
        assert!(reply.contains(&format!("X-Origin: http://{front}\r\n")));
        assert!(reply.contains("Set-Cookie: s=1; Path=/\r\n"));
        let wrong = format!("/__borax/{}/{port}/v1/me", "0".repeat(token.len()));
        assert!(get(addr, &wrong, "").starts_with("HTTP/1.1 403"));
        running.stop();
    }

    /// Verificação real opcional: compartilha `BORAX_SHARE_URL` no IP da rede
    /// e mantém o proxy aberto por `BORAX_SHARE_SECS` segundos.
    #[test]
    #[ignore]
    fn lab_share_real() {
        let address = std::env::var("BORAX_SHARE_URL").unwrap();
        let secs = std::env::var("BORAX_SHARE_SECS").map_or(20, |s| s.parse().unwrap());
        let ip = lan().expect("sem IPv4 privado");
        let (shared, running) = open(&address, IpAddr::V4(ip)).unwrap();
        println!("SHARE {}", shared.url);
        thread::sleep(Duration::from_secs(secs));
        running.stop();
    }
}
