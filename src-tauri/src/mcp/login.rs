// Autorização das conexões próprias dos agentes (ADR 076). Só pelos CLIs
// oficiais ou pelas páginas fixas de conectores; nenhuma credencial passa
// pelo BÓRAX.
use super::{access, origins};
use crate::agents::{process, Agent};
use crate::storage::Store;
use std::{
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use tauri::State;

const LIMIT: Duration = Duration::from_secs(300);
static RUNNING: AtomicBool = AtomicBool::new(false);

/// Páginas fixas onde os conectores de nuvem são autorizados.
pub fn page(target: &str) -> Option<&'static str> {
    match target {
        "claude" => Some("https://claude.ai/settings/connectors"),
        "chatgpt" => Some("https://chatgpt.com/#settings/Connectors"),
        _ => None,
    }
}

#[tauri::command]
pub fn mcp_agent_page(target: String) -> Result<(), String> {
    let url = page(&target).ok_or("Destino inválido.")?;
    #[cfg(target_os = "macos")]
    if std::process::Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .is_ok_and(|s| s.success())
    {
        return Ok(());
    }
    Err("Falha ao abrir o navegador.".into())
}

/// Servidor local do Codex: `codex mcp login <nome>` abre o navegador e
/// termina quando o login é concluído.
#[tauri::command]
pub async fn mcp_agent_login(
    store: State<'_, Store>,
    project: i64,
    name: String,
) -> Result<(), String> {
    let cwd = store.project_path(project)?;
    if name.starts_with("app:") {
        return Err("Apps do ChatGPT são autorizados em chatgpt.com.".into());
    }
    // Só nomes presentes no config.toml do Codex.
    origins::check_alias(
        &cwd,
        &access::Rule {
            agent: "codex".into(),
            kind: "origin".into(),
            identifier: name.clone(),
            policy: "ask".into(),
        },
    )?;
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("Já existe uma autorização em andamento.".into());
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = process::command(Agent::Codex)?;
        cmd.current_dir(&cwd)
            .args(["mcp", "login", &name])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut child = cmd
            .spawn()
            .map_err(|_| "Não foi possível iniciar o Codex.".to_string())?;
        let end = Instant::now() + LIMIT;
        loop {
            match child.try_wait() {
                Ok(Some(status)) if status.success() => return Ok(()),
                Ok(Some(_)) => {
                    return Err("A autorização não foi concluída. Tente de novo.".to_string())
                }
                Ok(None) if Instant::now() < end => std::thread::sleep(Duration::from_millis(400)),
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("Tempo esgotado aguardando o login no navegador.".to_string());
                }
            }
        }
    })
    .await
    .map_err(|_| "Falha na autorização.".to_string())
    .and_then(|r| r);
    RUNNING.store(false, Ordering::SeqCst);
    result
}

#[test]
fn pages_are_fixed() {
    assert_eq!(
        page("claude"),
        Some("https://claude.ai/settings/connectors")
    );
    assert!(page("chatgpt").unwrap().starts_with("https://chatgpt.com/"));
    assert_eq!(page("https://evil.test"), None);
}
