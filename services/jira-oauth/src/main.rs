// Serviço confidencial independente. Nunca é incorporado ao aplicativo Tauri.
use axum::{
    extract::{DefaultBodyLimit, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post},
    Json, Router,
};
use rand::{rngs::SysRng, TryRng};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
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

const BAD: StatusCode = StatusCode::BAD_REQUEST;
const COOKIE: &str = "__Host-borax-jira";
const SCOPES: &str = "read:jira-user read:jira-work";
struct Config {
    callback: String,
    id: String,
    secret: String,
    client: reqwest::Client,
    flows: Mutex<Flows>,
}
type Shared = Arc<Config>;
struct Pending {
    expires: Instant,
    challenge: String,
    step: Step,
}
enum Step {
    Browser { port: u16, cookie: String },
    Desktop { code: String },
}
#[derive(Default)]
struct Flows(HashMap<String, Pending>);
fn random() -> Result<String, StatusCode> {
    let mut bytes = [0u8; 32];
    SysRng
        .try_fill_bytes(&mut bytes)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(hex(&bytes))
}
fn valid(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}
impl Flows {
    fn add(&mut self, challenge: String, step: Step, ttl: u64) -> Result<String, StatusCode> {
        self.prune();
        if self.0.len() >= 1024 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let id = random()?;
        self.0.insert(
            id.clone(),
            Pending {
                challenge,
                step,
                expires: Instant::now() + Duration::from_secs(ttl),
            },
        );
        Ok(id)
    }
    fn prune(&mut self) {
        self.0.retain(|_, p| p.expires > Instant::now());
    }
    fn complete(
        &mut self,
        state: &str,
        cookie: &str,
        code: Option<String>,
    ) -> Result<String, StatusCode> {
        self.prune();
        let flow = self.0.get(state).ok_or(BAD)?;
        let Step::Browser {
            port,
            cookie: expected,
        } = &flow.step
        else {
            return Err(BAD);
        };
        if cookie != expected
            || code
                .as_ref()
                .is_some_and(|c| c.is_empty() || c.len() > 8192)
        {
            return Err(BAD);
        }
        let port = *port;
        let challenge = flow.challenge.clone();
        self.0.remove(state);
        let Some(code) = code else {
            return Ok(format!(
                "http://127.0.0.1:{port}/jira?state={challenge}&denied=1"
            ));
        };
        let ticket = self.add(challenge.clone(), Step::Desktop { code }, 60)?;
        Ok(format!(
            "http://127.0.0.1:{port}/jira?state={challenge}&ticket={ticket}"
        ))
    }
    fn redeem(&mut self, input: Exchange) -> Result<String, StatusCode> {
        self.prune();
        if !valid(&input.verifier) || !valid(&input.ticket) {
            return Err(BAD);
        }
        let challenge = hex(&Sha256::digest(input.verifier.as_bytes()));
        let flow = self.0.get(&input.ticket).ok_or(BAD)?;
        if challenge != flow.challenge || !matches!(flow.step, Step::Desktop { .. }) {
            return Err(BAD);
        }
        match self.0.remove(&input.ticket).ok_or(BAD)?.step {
            Step::Desktop { code } => Ok(code),
            _ => Err(BAD),
        }
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Start {
    port: u16,
    challenge: String,
}
async fn start(State(s): State<Shared>, Query(q): Query<Start>) -> Result<Response, StatusCode> {
    if q.port < 1024 || !valid(&q.challenge) {
        return Err(BAD);
    }
    let cookie = random()?;
    let state = s.flows.lock().map_err(|_| BAD)?.add(
        q.challenge,
        Step::Browser {
            port: q.port,
            cookie: cookie.clone(),
        },
        300,
    )?;
    let mut target = Url::parse("https://auth.atlassian.com/authorize").map_err(|_| BAD)?;
    target.query_pairs_mut().extend_pairs([
        ("audience", "api.atlassian.com"),
        ("client_id", &s.id),
        ("scope", SCOPES),
        ("redirect_uri", &s.callback),
        ("state", &state),
        ("response_type", "code"),
        ("prompt", "consent"),
    ]);
    Ok((
        [(
            header::SET_COOKIE,
            format!("{COOKIE}={cookie}; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=300"),
        )],
        Redirect::to(target.as_str()),
    )
        .into_response())
}
#[derive(Deserialize)]
struct Callback {
    state: String,
    code: Option<String>,
    error: Option<String>,
}
async fn callback(
    State(s): State<Shared>,
    headers: HeaderMap,
    Query(q): Query<Callback>,
) -> Result<Response, StatusCode> {
    let cookie = headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| {
            v.split(';')
                .find_map(|kv| kv.trim().strip_prefix("__Host-borax-jira="))
        })
        .ok_or(BAD)?;
    let code = if q.error.is_some() {
        None
    } else {
        Some(q.code.ok_or(BAD)?)
    };
    let location = s
        .flows
        .lock()
        .map_err(|_| BAD)?
        .complete(&q.state, cookie, code)?;
    Ok((
        [(
            header::SET_COOKIE,
            format!("{COOKIE}=; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=0"),
        )],
        Redirect::to(&location),
    )
        .into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Exchange {
    ticket: String,
    verifier: String,
}
#[derive(Deserialize, Serialize)]
struct Token {
    access_token: String,
    expires_in: u64,
}
async fn exchange(
    State(s): State<Shared>,
    Json(input): Json<Exchange>,
) -> Result<Json<Token>, StatusCode> {
    let code = s.flows.lock().map_err(|_| BAD)?.redeem(input)?;
    let result = s
        .client
        .post("https://auth.atlassian.com/oauth/token")
        .json(&HashMap::from([
            ("grant_type", "authorization_code"),
            ("client_id", &s.id),
            ("client_secret", &s.secret),
            ("code", &code),
            ("redirect_uri", &s.callback),
        ]))
        .send()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?;
    if !result.status().is_success() {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let token = result
        .json::<Token>()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?;
    Ok(Json(token))
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let setting = |name| {
        std::env::var(name)
            .ok()
            .filter(|v| !v.trim().is_empty())
            .ok_or("Configuração OAuth incompleta")
    };
    let origin = Url::parse(&setting("BORAX_JIRA_ORIGIN")?)?;
    if origin.scheme() != "https"
        || origin.as_str() != format!("{}/", origin.origin().ascii_serialization())
    {
        return Err("Origem HTTPS inválida".into());
    }
    let state = Arc::new(Config {
        id: setting("ATLASSIAN_CLIENT_ID")?,
        secret: setting("ATLASSIAN_CLIENT_SECRET")?,
        callback: origin.join("callback")?.into(),
        flows: Mutex::default(),
        client: reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .redirect(reqwest::redirect::Policy::none())
            .build()?,
    });
    let cleanup = state.clone();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            if let Ok(mut flows) = cleanup.flows.lock() {
                flows.prune()
            }
        }
    });
    let app = Router::new()
        .route("/start", get(start))
        .route("/callback", get(callback))
        .route("/exchange", post(exchange))
        .with_state(state)
        .layer(DefaultBodyLimit::max(1024))
        .layer(axum::middleware::map_response(
            |mut res: Response| async move {
                res.headers_mut()
                    .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
                res.headers_mut()
                    .insert(header::REFERRER_POLICY, "no-referrer".parse().unwrap());
                res
            },
        ));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:8787").await?;
    axum::serve(listener, app).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ticket_requires_both_browser_cookie_and_desktop_proof() {
        let mut flows = Flows::default();
        let verifier = "f".repeat(64);
        let challenge = hex(&Sha256::digest(verifier.as_bytes()));
        let state = flows
            .add(
                challenge.clone(),
                Step::Browser {
                    port: 4111,
                    cookie: "first".into(),
                },
                300,
            )
            .unwrap();
        assert!(flows
            .complete(&state, "other", Some("sample".into()))
            .is_err());
        let redirect = flows
            .complete(&state, "first", Some("sample".into()))
            .unwrap();
        assert!(redirect.starts_with(&format!(
            "http://127.0.0.1:4111/jira?state={challenge}&ticket="
        )));
        assert!(!redirect.contains("sample"));
        assert!(flows
            .complete(&state, "first", Some("sample".into()))
            .is_err());
        let ticket = redirect.split("ticket=").nth(1).unwrap().to_string();
        let request = |v: String| Exchange {
            ticket: ticket.clone(),
            verifier: v,
        };
        assert!(flows.redeem(request("e".repeat(64))).is_err());
        assert_eq!(flows.redeem(request(verifier.clone())).unwrap(), "sample");
        assert!(flows.redeem(request(verifier)).is_err());
    }
    #[test]
    fn expired_states_are_rejected() {
        let mut flows = Flows::default();
        let state = flows
            .add(
                "x".into(),
                Step::Browser {
                    port: 4111,
                    cookie: "first".into(),
                },
                0,
            )
            .unwrap();
        assert!(flows
            .complete(&state, "first", Some("sample".into()))
            .is_err());
        assert!(flows.0.is_empty());
    }
    #[test]
    fn denial_validates_cookie_and_consumes_state_without_ticket() {
        let mut flows = Flows::default();
        let state = flows
            .add(
                "nonce".into(),
                Step::Browser {
                    port: 4111,
                    cookie: "abc".into(),
                },
                60,
            )
            .unwrap();
        assert!(flows.complete(&state, "other", None).is_err());
        assert_eq!(
            flows.complete(&state, "abc", None).unwrap(),
            "http://127.0.0.1:4111/jira?state=nonce&denied=1"
        );
        assert!(flows.0.is_empty());
    }

    #[test]
    fn scope_is_read_only() {
        assert_eq!(SCOPES, "read:jira-user read:jira-work");
    }
}
