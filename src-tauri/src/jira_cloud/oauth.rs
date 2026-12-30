// O segredo 3LO é exclusivo do serviço. No retorno local só circula um
// tíquete descartável, vinculado à prova que ficou neste processo.
use super::{response, ERR};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    time::timeout,
};
use url::Url;

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes
        .iter()
        .fold(String::with_capacity(bytes.len() * 2), |mut s, b| {
            let _ = write!(s, "{b:02x}");
            s
        })
}

const DISABLED: &str = "Jira Cloud não configurado nesta versão.";
fn origin(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| DISABLED)?;
    if url.scheme() != "https" || url.as_str() != format!("{}/", url.origin().ascii_serialization())
    {
        return Err(DISABLED.into());
    }
    Ok(url)
}
pub fn configured() -> Result<Url, String> {
    origin(option_env!("BORAX_JIRA_ORIGIN").ok_or(DISABLED)?)
}

fn ticket(line: &str, challenge: &str) -> Option<String> {
    let prefix = format!("GET /jira?state={challenge}&ticket=");
    let value = line.strip_prefix(&prefix)?.strip_suffix(" HTTP/1.1\r\n")?;
    (value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit())).then(|| value.to_owned())
}
async fn receive(listener: TcpListener, challenge: &str) -> Result<String, String> {
    loop {
        let (mut socket, _) = listener.accept().await.map_err(|_| ERR)?;
        let mut line = String::new();
        let mut reader = BufReader::new((&mut socket).take(8192));
        let read = async {
            reader.read_line(&mut line).await?;
            let mut header = String::new();
            loop {
                header.clear();
                if reader.read_line(&mut header).await? == 0 {
                    return Ok::<_, std::io::Error>(false);
                }
                if header == "\r\n" {
                    return Ok(true);
                }
            }
        };
        if !matches!(timeout(Duration::from_secs(2), read).await, Ok(Ok(true))) {
            continue;
        }
        let denied = line == format!("GET /jira?state={challenge}&denied=1 HTTP/1.1\r\n");
        let received = ticket(&line, challenge);
        if denied || received.is_some() {
            let message = if denied {
                "Autorização cancelada. Volte ao BÓRAX."
            } else {
                "Volte ao BÓRAX para conferir a conexão."
            };
            let reply=format!("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{message}");
            let _ = socket.write_all(reply.as_bytes()).await;
            return received.ok_or_else(|| "Autorização do Jira cancelada.".into());
        }
        let _ = socket
            .write_all(b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n")
            .await;
    }
}

#[derive(serde::Deserialize)]
pub(super) struct Grant {
    pub access_token: String,
    pub expires_in: u64,
}
pub(super) async fn connect(client: &reqwest::Client) -> Result<Grant, String> {
    let service = configured()?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|_| ERR)?;
    let port = listener.local_addr().map_err(|_| ERR)?.port();
    let verifier = crate::os::token::<32>().map_err(|_| ERR)?;
    let challenge = hex(&Sha256::digest(verifier.as_bytes()));
    let mut start = service.join("start").map_err(|_| ERR)?;
    start
        .query_pairs_mut()
        .append_pair("port", &port.to_string())
        .append_pair("challenge", &challenge);
    tauri::async_runtime::spawn_blocking(move || crate::platform::browse(start.as_str()))
        .await
        .map_err(|_| ERR)??;
    let ticket = timeout(Duration::from_secs(300), receive(listener, &challenge))
        .await
        .map_err(|_| "A autorização do Jira expirou. Tente novamente.")??;
    let request = client
        .post(service.join("exchange").map_err(|_| ERR)?)
        .header("Content-Type", "application/json")
        .body(json!({"ticket":ticket,"verifier":verifier}).to_string());
    let grant: Grant =
        serde_json::from_value(response(request, 32 * 1024).await?).map_err(|_| ERR)?;
    if grant.access_token.is_empty()
        || grant.access_token.len() > 16384
        || !grant.access_token.bytes().all(|b| b.is_ascii_graphic())
        || grant.expires_in <= 30
    {
        return Err(ERR.into());
    }
    Ok(grant)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixed_origin_and_exact_callback() {
        assert!(origin("https://jira.example.org").is_ok());
        for bad in [
            "http://localhost",
            "https://user@example.org",
            "https://example.org/extra",
            "https://example.org/?url=x",
        ] {
            assert!(origin(bad).is_err())
        }
        let id = "a".repeat(64);
        let line = format!("GET /jira?state=nonce&ticket={id} HTTP/1.1\r\n");
        assert_eq!(ticket(&line, "nonce"), Some(id));
        assert!(ticket(&line, "wrong").is_none());
        assert!(ticket(&line.replace("GET", "POST"), "nonce").is_none());
        assert!(ticket(&line.replace(" HTTP", "&ticket=y HTTP"), "nonce").is_none());
    }
    #[tokio::test]
    async fn loopback_ignores_unrelated_requests() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let worker = tokio::spawn(receive(listener, "expected"));
        for state in ["other", "expected"] {
            let mut client = tokio::net::TcpStream::connect(address).await.unwrap();
            let request = format!(
                "GET /jira?state={state}&ticket={} HTTP/1.1\r\nHost: {address}\r\n\r\n",
                "b".repeat(64)
            );
            client.write_all(request.as_bytes()).await.unwrap();
            let mut reply = String::new();
            client.read_to_string(&mut reply).await.unwrap();
            assert_eq!(reply.starts_with("HTTP/1.1 200"), state == "expected");
            assert!(!reply.contains(&"b".repeat(64)));
        }
        assert_eq!(worker.await.unwrap().unwrap(), "b".repeat(64));
    }
}
