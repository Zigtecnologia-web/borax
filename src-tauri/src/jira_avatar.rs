use base64::{engine::general_purpose::STANDARD, Engine};
use std::time::Duration;
use url::Url;

const LIMIT: usize = 256 * 1024;
pub fn valid(value: &str) -> bool {
    if value.len() > 1024 || value.contains(char::is_control) {
        return false;
    }
    let Ok(u) = Url::parse(value) else {
        return false;
    };
    u.scheme() == "https"
        && u.username().is_empty()
        && u.password().is_none()
        && u.port().is_none()
        && u.fragment().is_none()
        && match u.host_str() {
            Some("avatar-management--avatars.us-west-2.prod.public.atl-paas.net") => {
                u.query().is_none() && u.path() != "/"
            }
            Some("secure.gravatar.com") => {
                u.query() == Some("d=404")
                    && u.path().strip_prefix("/avatar/").is_some_and(|hash| {
                        matches!(hash.len(), 32 | 64) && hash.bytes().all(|b| b.is_ascii_hexdigit())
                    })
            }
            _ => false,
        }
}

#[tauri::command]
pub async fn jira_avatar(url: String) -> Result<String, String> {
    fetch(&url).await.ok_or_else(|| "Foto indisponível".into())
}

async fn fetch(value: &str) -> Option<String> {
    if !valid(value) {
        return None;
    }
    static CLIENT: std::sync::OnceLock<Option<reqwest::Client>> = std::sync::OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(5))
                .build()
                .ok()
        })
        .as_ref()?;
    let mut res = client.get(value).send().await.ok()?;
    if !res.status().is_success() || res.content_length().unwrap_or(0) > LIMIT as u64 {
        return None;
    }
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.ok()? {
        if data.len() + chunk.len() > LIMIT {
            return None;
        }
        data.extend_from_slice(&chunk);
    }
    encode(&data)
}
fn encode(data: &[u8]) -> Option<String> {
    let kind = if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if data.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return None;
    };
    Some(format!(
        "data:image/{kind};base64,{}",
        STANDARD.encode(data)
    ))
}
#[test]
fn rejects_non_avatar_sources() {
    let base = "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net";
    assert!(valid(&format!("{base}/user/48")));
    for v in [
        format!("{base}.example.org/user/48"),
        format!("{base}/user/48?token=x"),
        format!("{base}:444/user/48"),
        format!("{base}@localhost/48"),
        base.replace("https", "http") + "/48",
    ] {
        assert!(!valid(&v));
    }
    let photo = "https://secure.gravatar.com/avatar/0123456789abcdef0123456789abcdef";
    assert!(valid(&format!("{photo}?d=404")));
    assert!(!valid(&format!("{photo}?d=https://example.org")));
    assert!(encode(b"<svg/>").is_none());
    assert!(encode(b"\x89PNG\r\n\x1a\n")
        .unwrap()
        .starts_with("data:image/png;"));
}
