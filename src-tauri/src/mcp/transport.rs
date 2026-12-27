use super::config::{sensitive, Config};
use reqwest::header::{HeaderName, HeaderValue};
use rmcp::transport::{
    streamable_http_client::StreamableHttpClientTransportConfig as HttpConfig,
    StreamableHttpClientTransport,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    net::{IpAddr, Ipv4Addr},
    time::Duration,
};
use url::Url;

#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub values: BTreeMap<String, String>,
    pub credential: String,
    pub variable: String,
}
impl Settings {
    pub fn validate(&self, http: bool) -> Result<(), String> {
        if self.values.len() > 32 {
            return Err("Limite de 32 campos.".into());
        }
        for (name, value) in &self.values {
            if !valid_key(name, http)
                || value.len() > 1024
                || value.chars().any(char::is_control)
                || sensitive(value)
                || sensitive(name)
                || name.to_lowercase().contains("cookie")
            {
                return Err("Campo inválido. Use somente dados públicos e headers X-*.".into());
            }
        }
        if self.credential.is_empty() && !self.variable.is_empty() {
            return Err("Informe a conta do Chaves ou limpe a variável.".into());
        }
        if !self.credential.is_empty()
            && (!self
                .credential
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
                || self.credential.len() > 96
                || (http && !self.variable.is_empty())
                || (!http && !valid_key(&self.variable, false)))
        {
            return Err("Referência do Chaves ou variável inválida.".into());
        }
        Ok(())
    }
    pub fn merge(&mut self, other: Self) {
        self.values.extend(other.values);
        if !other.credential.is_empty() {
            self.credential = other.credential;
            self.variable = other.variable;
        }
    }
    pub fn secret(&self) -> Result<Option<String>, &'static str> {
        if self.credential.is_empty() {
            return Ok(None);
        }
        #[cfg(not(target_os = "macos"))]
        return Err("O Chaves requer macOS.");
        #[cfg(target_os = "macos")]
        {
            let bytes =
                security_framework::passwords::get_generic_password("BÓRAX MCP", &self.credential)
                    .map_err(|_| "Referência indisponível no Chaves do macOS.")?;
            String::from_utf8(bytes)
                .ok()
                .filter(|s| !s.is_empty() && !s.chars().any(char::is_control))
                .map(Some)
                .ok_or("Credencial inválida.")
        }
    }
}
fn valid_key(name: &str, http: bool) -> bool {
    if name.is_empty() || name.len() > 100 {
        return false;
    }
    if http {
        return name.to_ascii_lowercase().starts_with("x-")
            && HeaderName::from_bytes(name.as_bytes()).is_ok();
    }
    name.bytes()
        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
        && ![
            "PATH",
            "HOME",
            "SHELL",
            "BASH_ENV",
            "ENV",
            "NODE_OPTIONS",
            "NODE_PATH",
            "PYTHONPATH",
            "RUBYOPT",
            "PERL5OPT",
        ]
        .contains(&name)
        && !name.starts_with("DYLD_")
        && !name.starts_with("LD_")
}
pub fn url(raw: &str) -> Result<Url, &'static str> {
    let u = Url::parse(raw).map_err(|_| "URL inválida.")?;
    if u.scheme() != "https"
        || u.host_str().is_none()
        || matches!(u.host(), Some(url::Host::Ipv6(_)))
        || matches!(u.host(),Some(url::Host::Ipv4(ip)) if !public(ip))
        || u.host_str().is_some_and(|host| {
            host == "localhost" || host.ends_with(".local") || host.ends_with(".localhost")
        })
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || raw.len() > 2048
        || sensitive(raw)
    {
        return Err("Use HTTPS público sem credenciais, consulta ou fragmento.");
    }
    Ok(u)
}
fn public(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_documentation()
        || a == 0
        || a >= 224
        || (a == 100 && (64..128).contains(&b))
        || (a == 198 && (18..=19).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 88 && c == 99))
}
pub async fn http(
    c: &Config,
    secret: Option<String>,
) -> Result<StreamableHttpClientTransport<reqwest::Client>, &'static str> {
    let u = url(&c.url)?;
    let host = u.host_str().ok_or("Destino inválido.")?;
    let addr = tokio::net::lookup_host((host, u.port_or_known_default().unwrap_or(443)))
        .await
        .map_err(|_| "Falha de DNS.")?
        .find(|a| matches!(a.ip(),IpAddr::V4(ip) if public(ip)))
        .ok_or("Exigido endereço IPv4 público.")?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve(host, addr)
        .connect_timeout(Duration::from_secs(c.timeout))
        .build()
        .map_err(|_| "Falha ao configurar HTTPS.")?;
    let mut headers = std::collections::HashMap::new();
    for (k, v) in &c.settings.values {
        headers.insert(
            HeaderName::from_bytes(k.as_bytes()).map_err(|_| "Header inválido.")?,
            HeaderValue::from_str(v).map_err(|_| "Valor HTTP inválido.")?,
        );
    }
    let mut config = HttpConfig::with_uri(u.to_string())
        .custom_headers(headers)
        .reinit_on_expired_session(false);
    if let Some(key) = secret {
        config = config.auth_header(key);
    }
    Ok(StreamableHttpClientTransport::with_client(client, config))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn destinations() {
        for ip in [
            "10.0.0.2",
            "127.0.0.1",
            "169.254.169.254",
            "100.64.0.1",
            "192.168.1.1",
            "198.19.1.1",
            "0.0.0.0",
        ] {
            assert!(!public(ip.parse().unwrap()))
        }
        assert!(public("8.8.8.8".parse().unwrap()));
        for raw in ["http://host", "https://a:b@host", "https://host/?key=1"] {
            assert!(url(raw).is_err())
        }
    }
}

#[cfg(test)]
mod stream_test {
    use super::*;
    use rmcp::{model::ProtocolVersion, ClientLifecycleMode, ClientServiceExt};
    use serde_json::{json, Value};
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

    // Local HTTP is reachable only from this SDK fixture. Production always validates and pins HTTPS.
    #[tokio::test]
    async fn streamable_http_discovery() {
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let uri = format!("http://{}/mcp", socket.local_addr().unwrap());
        let server = tokio::spawn(async move {
            loop {
                let (stream, _) = socket.accept().await.unwrap();
                let mut input = BufReader::new(stream);
                let mut headers = String::new();
                while !headers.ends_with("\r\n\r\n") {
                    if input.read_line(&mut headers).await.unwrap() == 0 {
                        return;
                    }
                }
                let headers = headers.to_lowercase();
                if !headers.starts_with("post ") {
                    input.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
                    continue;
                }
                assert!(headers.contains("authorization: bearer fixture"));
                assert!(headers.contains("x-test: probe"));
                let n = headers
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length: "))
                    .unwrap()
                    .parse::<usize>()
                    .unwrap();
                let mut bytes = vec![0; n];
                input.read_exact(&mut bytes).await.unwrap();
                let req: Value = serde_json::from_slice(&bytes).unwrap();
                let result = match req["method"].as_str().unwrap() {
                    "server/discover" => {
                        json!({"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{}},"ttlMs":0,"cacheScope":"private"})
                    }
                    "tools/list" => {
                        json!({"resultType":"complete","tools":[{"name":"remote","inputSchema":{"type":"object"}}]})
                    }
                    other => panic!("unexpected: {other}"),
                };
                let body = json!({"jsonrpc":"2.0","id":req["id"],"result":result}).to_string();
                let response=format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body);
                input.write_all(response.as_bytes()).await.unwrap();
                if req["method"] == "tools/list" {
                    return;
                }
            }
        });
        let config = HttpConfig::with_uri(uri)
            .custom_headers(
                [(
                    HeaderName::from_static("x-test"),
                    HeaderValue::from_static("probe"),
                )]
                .into(),
            )
            .auth_header("fixture");
        let io = StreamableHttpClientTransport::with_client(
            reqwest::Client::builder().no_proxy().build().unwrap(),
            config,
        );
        tokio::time::timeout(Duration::from_secs(6), async {
            let client = ()
                .serve_with_lifecycle(
                    io,
                    ClientLifecycleMode::Auto {
                        preferred_versions: vec![ProtocolVersion::V_2026_07_28],
                        legacy_version: None,
                    },
                )
                .await
                .unwrap();
            let list = client.list_all_tools().await.unwrap();
            assert_eq!(list[0].name, "remote");
            server.await.unwrap();
            client.cancel().await.unwrap();
        })
        .await
        .unwrap();
    }
}
