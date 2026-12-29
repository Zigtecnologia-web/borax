//! Download do chrome-headless-shell oficial (Chrome for Testing) para quem
//! não tem Chrome. Exige confirmação na interface e grava só no cache do app.
use super::browser::SHELL;
use serde_json::Value;
use std::{
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tauri::ipc::Channel;

const INDEX: &str =
    "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json";
const HOST: &str = "storage.googleapis.com";
const FAILED: &str = "Não foi possível baixar o navegador de teste. Confira a conexão.";

/// Nome do pacote do Chrome for Testing. No Windows em ARM roda o de x64.
pub fn platform() -> &'static str {
    let arm = cfg!(target_arch = "aarch64");
    if cfg!(windows) {
        "win64"
    } else if cfg!(target_os = "macos") {
        ["mac-x64", "mac-arm64"][usize::from(arm)]
    } else {
        ["linux64", "linux-arm64"][usize::from(arm)]
    }
}
pub fn root() -> Option<PathBuf> {
    Some(
        crate::os::cache()?
            .join("BORAX")
            .join("chrome-headless-shell"),
    )
}
/// Executáveis já baixados, do mais novo para o mais antigo.
pub fn installed(root: &Path) -> Vec<PathBuf> {
    let mut found: Vec<(Vec<u64>, PathBuf)> = root
        .read_dir()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let version = name
                .split('.')
                .map(|p| p.parse().ok())
                .collect::<Option<Vec<u64>>>()?;
            let exe = e.path().join(package_exe());
            exe.is_file().then_some((version, exe))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|f| f.1).collect()
}
/// Caminho do executável dentro do pacote.
fn package_exe() -> String {
    format!("chrome-headless-shell-{}/{SHELL}", platform())
}
/// Versão e URL do pacote para esta arquitetura, só no host oficial.
pub fn pick(index: &Value) -> Result<(String, String), String> {
    let stable = &index["channels"]["Stable"];
    let version = stable["version"].as_str().ok_or(FAILED)?;
    if version.is_empty() || !version.split('.').all(|p| p.parse::<u64>().is_ok()) {
        return Err(FAILED.into());
    }
    let url = stable["downloads"]["chrome-headless-shell"]
        .as_array()
        .ok_or(FAILED)?
        .iter()
        .find(|d| d["platform"] == platform())
        .and_then(|d| d["url"].as_str())
        .ok_or(FAILED)?;
    let parsed = url::Url::parse(url).map_err(|_| FAILED)?;
    if parsed.scheme() != "https" || parsed.host_str() != Some(HOST) {
        return Err(FAILED.into());
    }
    Ok((version.to_owned(), url.to_owned()))
}

#[tauri::command]
pub async fn lab_install_browser(progress: Channel<String>) -> Result<(), String> {
    let root = root().ok_or(FAILED)?;
    let client = reqwest::Client::builder().build().map_err(|_| FAILED)?;
    let _ = progress.send("Consultando a versão estável…".into());
    let index: Value = client
        .get(INDEX)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| FAILED)?
        .text()
        .await
        .map_err(|_| FAILED)
        .and_then(|t| serde_json::from_str(&t).map_err(|_| FAILED))?;
    let (version, url) = pick(&index)?;
    fetch(
        &client,
        &url,
        &root,
        &version,
        &package_exe(),
        FAILED,
        &progress,
    )
    .await
}

/// Baixa um zip, extrai numa pasta temporária ao lado do destino e só então o
/// move para root/name, se contiver o executável esperado.
async fn fetch(
    client: &reqwest::Client,
    url: &str,
    root: &Path,
    name: &str,
    exe: &str,
    failed: &'static str,
    progress: &Channel<String>,
) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(|_| failed)?;
    let stage = tempfile::tempdir_in(root).map_err(|_| failed)?;
    let zip = stage.path().join("package.zip");
    let mut file = std::fs::File::create(&zip).map_err(|_| failed)?;
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| failed)?;
    let total = response.content_length().unwrap_or(0);
    let mut done = 0u64;
    let mut reported = 0u64;
    while let Some(chunk) = response.chunk().await.map_err(|_| failed)? {
        file.write_all(&chunk).map_err(|_| failed)?;
        done += chunk.len() as u64;
        if done - reported >= 2 * 1024 * 1024 {
            reported = done;
            let mb = |n: u64| n / (1024 * 1024);
            let text = if total > 0 {
                format!("Baixando {} de {} MB…", mb(done), mb(total))
            } else {
                format!("Baixando {} MB…", mb(done))
            };
            let _ = progress.send(text);
        }
    }
    file.flush().map_err(|_| failed)?;
    drop(file);
    let _ = progress.send("Extraindo…".into());
    let unpacked = stage.path().join("out");
    let target = root.join(name);
    let exe = exe.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        if !extract(&zip, &unpacked) || !unpacked.join(&exe).is_file() {
            return Err(failed.to_owned());
        }
        let _ = std::fs::remove_dir_all(&target);
        std::fs::rename(&unpacked, &target).map_err(|_| failed.to_owned())
    })
    .await
    .map_err(|_| failed)??;
    drop(stage);
    let _ = progress.send("Pronto.".into());
    Ok(())
}

/// O ditto preserva links e atributos do Playwright.app.
#[cfg(target_os = "macos")]
fn extract(zip: &Path, target: &Path) -> bool {
    Command::new("/usr/bin/ditto")
        .args(["-x", "-k"])
        .arg(zip)
        .arg(target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}
/// Recusa caminhos fora do destino e mantém a permissão de execução.
#[cfg(not(target_os = "macos"))]
fn extract(zip: &Path, target: &Path) -> bool {
    std::fs::File::open(zip)
        .ok()
        .and_then(|f| zip::ZipArchive::new(f).ok())
        .is_some_and(|mut z| z.extract(target).is_ok())
}

const WEBKIT_FAILED: &str = "Não foi possível baixar o WebKit de teste. Confira a conexão.";
const WEBKIT_CDN: &str = "https://cdn.playwright.dev/dbazure/download/playwright/builds/webkit";

/// Revisão e pacote do WebKit do Playwright para esta versão do macOS, como no
/// browsers.json do Playwright 1.64. Antes do macOS 14 não há build.
pub fn webkit_package(major: u32, arm: bool) -> Option<(u32, String)> {
    let (revision, mac) = match major {
        14 => (2251, "14"),
        15 => (2370, "15"),
        m if m >= 26 => (2370, "26"),
        _ => return None,
    };
    let arch = if arm { "-arm64" } else { "" };
    Some((
        revision,
        format!("{WEBKIT_CDN}/{revision}/webkit-mac-{mac}{arch}.zip"),
    ))
}
fn macos_major() -> Option<u32> {
    let out = Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    String::from_utf8(out.stdout)
        .ok()?
        .trim()
        .split('.')
        .next()?
        .parse()
        .ok()
}

/// Baixa o WebKit mantido pelo Playwright para o cache do BÓRAX.
#[tauri::command]
pub async fn lab_install_webkit(progress: Channel<String>) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("O WebKit de teste está disponível apenas no macOS. Use o Chromium.".into());
    }
    let root = PathBuf::from(std::env::var_os("HOME").ok_or(WEBKIT_FAILED)?)
        .join("Library/Caches/BORAX/webkit");
    let (revision, url) = macos_major()
        .and_then(|m| webkit_package(m, cfg!(target_arch = "aarch64")))
        .ok_or("O WebKit de teste requer o macOS 14 ou mais novo.")?;
    let client = reqwest::Client::builder()
        .build()
        .map_err(|_| WEBKIT_FAILED)?;
    let _ = progress.send("Preparando o download…".into());
    fetch(
        &client,
        &url,
        &root,
        &revision.to_string(),
        "Playwright.app/Contents/MacOS/Playwright",
        WEBKIT_FAILED,
        &progress,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn picks_only_official_https_package() {
        let url = format!(
            "https://{HOST}/chrome-for-testing-public/1.2.3/{p}/chrome-headless-shell-{p}.zip",
            p = platform()
        );
        let index = json!({"channels":{"Stable":{"version":"1.2.3","downloads":{"chrome-headless-shell":[
            {"platform":"outro","url":"https://example.com/x.zip"},
            {"platform":platform(),"url":url}
        ]}}}});
        assert_eq!(pick(&index).unwrap(), ("1.2.3".into(), url));
        let bad = json!({"channels":{"Stable":{"version":"1.2.3","downloads":{"chrome-headless-shell":[
            {"platform":platform(),"url":"https://evil.example/x.zip"}]}}}});
        assert!(pick(&bad).is_err());
        let traversal = json!({"channels":{"Stable":{"version":"../1","downloads":{}}}});
        assert!(pick(&traversal).is_err());
    }
    #[test]
    fn picks_the_webkit_build_for_this_macos() {
        let (rev, url) = webkit_package(26, true).unwrap();
        assert_eq!(rev, 2370);
        assert!(url.ends_with("/builds/webkit/2370/webkit-mac-26-arm64.zip"));
        assert!(url.starts_with("https://cdn.playwright.dev/"));
        assert_eq!(webkit_package(14, false).unwrap().0, 2251);
        assert!(webkit_package(15, false)
            .unwrap()
            .1
            .ends_with("webkit-mac-15.zip"));
        assert!(webkit_package(13, true).is_none());
    }
    #[test]
    fn newest_installed_copy_first() {
        let tmp = tempfile::tempdir().unwrap();
        for v in ["120.0.1", "159.0.8154.112", "notes"] {
            let dir = tmp
                .path()
                .join(v)
                .join(format!("chrome-headless-shell-{}", platform()));
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join(SHELL), "").unwrap();
        }
        let found = installed(tmp.path());
        assert_eq!(found.len(), 2);
        assert!(found[0].to_string_lossy().contains("159.0.8154.112"));
    }
}
