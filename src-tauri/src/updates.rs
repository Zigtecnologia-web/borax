//! Only the main window can select an update previously resolved by Rust.
use crate::{chat::Jobs, lab::Lab, servers::Servers, terminal::Terminals, EditorDirty};
use serde::Serialize;
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use tauri::{ipc::Channel, AppHandle, Manager, WebviewWindow};
use tauri_plugin_updater::{Update, UpdaterExt};

const BASE: &str = "https://github.com/Zigtecnologia-web/borax/releases/";
const CHECK: &str =
    "Não foi possível consultar as atualizações. Confira a conexão e tente novamente.";
const INVALID: &str = "Não foi possível validar a atualização. A instalação foi cancelada.";
const INSTALL: &str = "Não foi possível instalar. Confira as permissões e o espaço disponível.";
const LIMIT: usize = 200 * 1024 * 1024;

#[derive(Default)]
pub struct Updates {
    pending: tokio::sync::Mutex<Option<Update>>,
    installing: AtomicBool,
}
impl Updates {
    pub fn installing(&self) -> bool {
        self.installing.load(Ordering::Acquire)
    }
}

#[derive(Serialize)]
pub struct Release {
    version: String,
    notes: String,
    date: Option<String>,
}

fn main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Janela inválida.".into());
    }
    Ok(())
}
fn marker(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| INSTALL)?
        .join("update.pending"))
}
fn completed(path: &std::path::Path, version: &str) -> Option<bool> {
    let expected = fs::read_to_string(path).ok()?;
    fs::remove_file(path).ok()?;
    Some(expected == version)
}

#[tauri::command]
pub fn update_result(window: WebviewWindow) -> Result<Option<bool>, String> {
    main_window(&window)?;
    let app = window.app_handle();
    Ok(completed(
        &marker(app)?,
        &app.package_info().version.to_string(),
    ))
}

fn client(seconds: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .https_only(true)
        .user_agent("BORAX-Updater")
        .timeout(Duration::from_secs(seconds))
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 6
                && attempt.url().scheme() == "https"
                && matches!(
                    attempt.url().host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| CHECK.into())
}

fn official(url: &url::Url, version: &str) -> bool {
    let Some(rest) = url
        .as_str()
        .strip_prefix(BASE)
        .and_then(|s| s.strip_prefix("download/"))
    else {
        return false;
    };
    let Some((tag, file)) = rest.split_once('/') else {
        return false;
    };
    !tag.is_empty()
        && tag != "."
        && tag != ".."
        && ["universal.app.tar.gz", "windows-x64.exe", "linux-amd64.deb"]
            .iter()
            .any(|suffix| file == format!("BORAX-{version}-{suffix}"))
}

#[tauri::command]
pub async fn check_update(window: WebviewWindow) -> Result<Option<Release>, String> {
    main_window(&window)?;
    let app = window.app_handle();
    let state = app.state::<Updates>();
    let mut pending = state
        .pending
        .try_lock()
        .map_err(|_| "Atualização em andamento.")?;
    let mut response = client(15)?
        .get(format!("{BASE}latest/download/latest.json"))
        .send()
        .await
        .map_err(|_| CHECK)?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        *pending = None;
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(CHECK.into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| CHECK)? {
        if body.len() + chunk.len() > 65536 {
            return Err(INVALID.into());
        }
        body.extend_from_slice(&chunk);
    }
    let builder = app.updater_builder();
    #[cfg(windows)]
    let builder = {
        let app = app.clone();
        builder.on_before_exit(move || {
            crate::shutdown(&app);
            app.cleanup_before_exit();
        })
    };
    let candidate = builder
        .build()
        .map_err(|_| CHECK)?
        .restore_update(serde_json::from_slice(&body).map_err(|_| INVALID)?)
        .map_err(|_| INVALID)?;
    if let Some(update) = &candidate {
        if !official(&update.download_url, &update.version) || update.signature.is_empty() {
            return Err(INVALID.into());
        }
    }
    *pending = candidate;
    Ok(pending.as_ref().map(|u| Release {
        version: u.version.clone(),
        notes: u
            .body
            .as_deref()
            .unwrap_or_default()
            .chars()
            .take(4000)
            .collect(),
        date: u.date.map(|d| d.date().to_string()),
    }))
}

fn ready(app: &AppHandle) -> Result<(), String> {
    if cfg!(debug_assertions) || app.config().identifier != "app.devstudio.local" {
        return Err("Use a edição de distribuição do BÓRAX para instalar atualizações. Esta cópia local será preservada.".into());
    }
    #[cfg(target_os = "macos")]
    {
        let exe = std::env::current_exe().map_err(|_| INSTALL)?;
        let bundle = exe.ancestors().nth(3).ok_or(INSTALL)?;
        if !exe.ends_with("Contents/MacOS/dev-studio")
            || !bundle.extension().is_some_and(|ext| ext == "app")
            || exe.starts_with("/Volumes")
            || exe
                .components()
                .any(|p| p.as_os_str() == "AppTranslocation")
        {
            return Err(
                "Mova o BÓRAX para Aplicativos e abra a cópia instalada antes de atualizar.".into(),
            );
        }
    }
    if app.state::<EditorDirty>().0.load(Ordering::Acquire) {
        return Err("Salve as alterações no editor antes de instalar.".into());
    }
    if app.state::<Terminals>().busy() || app.state::<Servers>().busy() || app.state::<Lab>().busy()
    {
        return Err("Feche os terminais e o Device Lab e pare os servidores iniciados pelo BÓRAX antes de instalar.".into());
    }
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Progress {
    Download { received: usize, total: Option<u64> },
    Verify,
    Install,
    Restart,
}

async fn download(update: &Update, channel: &Channel<Progress>) -> Result<Vec<u8>, String> {
    let mut response = client(600)?
        .get(update.download_url.clone())
        .send()
        .await
        .map_err(|_| CHECK)?;
    let total = response.content_length();
    if !response.status().is_success() || total.is_some_and(|n| n > LIMIT as u64) {
        return Err("Não foi possível baixar o pacote desta versão.".into());
    }
    let mut bytes = Vec::new();
    let mut last = Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|_| CHECK)? {
        if bytes.len() + chunk.len() > LIMIT {
            return Err(INVALID.into());
        }
        bytes.extend_from_slice(&chunk);
        if last.elapsed() >= Duration::from_millis(100) || total == Some(bytes.len() as u64) {
            channel
                .send(Progress::Download {
                    received: bytes.len(),
                    total,
                })
                .map_err(|_| INSTALL)?;
            last = Instant::now();
        }
    }
    channel.send(Progress::Verify).map_err(|_| INSTALL)?;
    update.verify(&bytes).map_err(|_| INVALID)?;
    Ok(bytes)
}

#[cfg(not(target_os = "linux"))]
fn apply(update: Update, bytes: Vec<u8>) -> Result<(), String> {
    update.install(bytes).map_err(|_| INSTALL.into())
}

// Only polkit handles authentication. Never ask for or read a sudo password.
#[cfg(target_os = "linux")]
fn apply(update: Update, bytes: Vec<u8>) -> Result<(), String> {
    update.verify(&bytes).map_err(|_| INVALID)?;
    let dir = tempfile::tempdir().map_err(|_| INSTALL)?;
    let file = dir.path().join("borax.deb");
    fs::write(&file, bytes).map_err(|_| INSTALL)?;
    let ok = std::process::Command::new("/usr/bin/pkexec")
        .args(["--disable-internal-agent", "/usr/bin/dpkg", "-i"])
        .arg(file)
        .status()
        .is_ok_and(|s| s.success());
    if !ok {
        return Err(
            "Instalação não autorizada ou incompleta. Verifique o polkit e as permissões.".into(),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    window: WebviewWindow,
    version: String,
    progress: Channel<Progress>,
) -> Result<(), String> {
    main_window(&window)?;
    let app = window.app_handle();
    let state = app.state::<Updates>();
    let pending = state
        .pending
        .try_lock()
        .map_err(|_| "Atualização em andamento.")?;
    let update = pending
        .as_ref()
        .filter(|u| u.version == version)
        .ok_or("Consulte novamente a versão disponível.")?
        .clone();
    ready(app)?;
    let bytes = download(&update, &progress).await?;
    ready(app)?;
    let path = marker(app)?;
    progress.send(Progress::Install).map_err(|_| INSTALL)?;
    let jobs = app.state::<Jobs>();
    jobs.updating(true)?;
    state.installing.store(true, Ordering::Release);
    let result = async {
        fs::write(&path, &version).map_err(|_| INSTALL)?;
        tauri::async_runtime::spawn_blocking(move || apply(update, bytes))
            .await
            .map_err(|_| INSTALL)?
    }
    .await;
    state.installing.store(false, Ordering::Release);
    if let Err(error) = result {
        let _ = fs::remove_file(path);
        jobs.updating(false)?;
        return Err(error);
    }
    let _ = progress.send(Progress::Restart);
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn release_endpoint_matches_the_repository() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(BASE, "https://github.com/Zigtecnologia-web/borax/releases/");
        assert_eq!(
            config["plugins"]["updater"]["endpoints"][0],
            format!("{BASE}latest/download/latest.json")
        );
    }
    #[test]
    fn restrict_assets_to_our_release() {
        let url = format!("{BASE}download/v2.0.0/BORAX-2.0.0-windows-x64.exe");
        assert!(official(&url.parse().unwrap(), "2.0.0"));
        for invalid in [
            url.replace("https:", "http:"),
            url.replace("github.com", "github.com.example.org"),
            url.replace("borax", "other"),
            url.replace("2.0.0", "1.0.0"),
            format!("{url}?redirect"),
        ] {
            assert!(!official(&invalid.parse().unwrap(), "2.0.0"));
        }
    }
    #[test]
    fn success_only_on_new_binary_and_only_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("marker");
        for version in ["1.0.0", "2.0.0"] {
            fs::write(&path, "2.0.0").unwrap();
            assert_eq!(completed(&path, version), Some(version == "2.0.0"));
            assert_eq!(completed(&path, version), None);
        }
    }

    // Real Tauri signer and installer, disposable app and key. No service calls.
    #[cfg(target_os = "macos")]
    #[test]
    fn install_only_signed_newer_fixture() {
        use std::process::{Command, Stdio};
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let binary = "Fixture.app/Contents/MacOS/fixture";
        let old = root.join(binary);
        let new = root.join("new").join(binary);
        fs::create_dir_all(old.parent().unwrap()).unwrap();
        fs::create_dir_all(new.parent().unwrap()).unwrap();
        fs::write(&old, "old").unwrap();
        fs::write(&new, "new").unwrap();
        let archive = root.join("fixture.tar.gz");
        assert!(Command::new("/usr/bin/tar")
            .env("COPYFILE_DISABLE", "1")
            .arg("-czf")
            .arg(&archive)
            .arg("-C")
            .arg(root.join("new"))
            .arg("Fixture.app")
            .status()
            .unwrap()
            .success());
        let cli =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../node_modules/.bin/tauri");
        for args in [
            vec!["generate", "--ci", "-p", "", "-w", "fixture.key"],
            vec![
                "sign",
                "-f",
                "fixture.key",
                "-p",
                "",
                "--app-version",
                "99.1.0",
                "fixture.tar.gz",
            ],
        ] {
            assert!(Command::new(&cli)
                .current_dir(root)
                .arg("signer")
                .args(args)
                .env_remove("TAURI_SIGNING_PRIVATE_KEY")
                .stdout(Stdio::null())
                .status()
                .unwrap()
                .success());
        }
        let key = fs::read_to_string(root.join("fixture.key.pub")).unwrap();
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        context
            .config_mut()
            .plugins
            .0
            .insert("updater".into(), config["plugins"]["updater"].clone());
        let app = tauri::test::mock_builder()
            .plugin(
                tauri_plugin_updater::Builder::new()
                    .pubkey(key.trim())
                    .build(),
            )
            .build(context)
            .unwrap();
        let updater = app
            .updater_builder()
            .executable_path(&old)
            .endpoints(vec!["https://example.invalid/latest.json".parse().unwrap()])
            .unwrap()
            .build()
            .unwrap();
        let signature = fs::read_to_string(root.join("fixture.tar.gz.sig")).unwrap();
        let release = |version: &str| {
            updater.restore_update(serde_json::json!({"version":version,"platforms":{
            "darwin-aarch64":{"url":"https://example.invalid/fixture","signature":signature.trim()},
            "darwin-x86_64":{"url":"https://example.invalid/fixture","signature":signature.trim()}
        }})).unwrap()
        };
        let bytes = fs::read(archive).unwrap();
        assert!(release("0.0.0").is_none());
        assert!(release("99.2.0").unwrap().verify(&bytes).is_err());
        let update = release("99.1.0").unwrap();
        assert!(update.verify(b"damaged").is_err());
        assert_eq!(fs::read_to_string(&old).unwrap(), "old");
        assert_eq!(
            tauri_plugin_updater::extract_path_from_executable(&old).unwrap(),
            root.join("Fixture.app")
        );
        update.install(bytes).unwrap();
        assert_eq!(fs::read_to_string(old).unwrap(), "new");
    }
}
