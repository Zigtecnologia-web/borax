#[cfg(target_os = "macos")]
pub fn open(path: &std::path::Path, text: bool) -> Result<(), String> {
    let mut cmd = std::process::Command::new("/usr/bin/open");
    if text {
        cmd.arg("-t");
    } else {
        cmd.args(["-a", "Finder"]);
    }
    match cmd.arg(path).status() {
        Ok(status) if status.success() => Ok(()),
        _ => Err("Não foi possível abrir o item no macOS.".into()),
    }
}
#[cfg(not(target_os = "macos"))]
pub fn open(_path: &std::path::Path, _text: bool) -> Result<(), String> {
    Err("Abertura externa disponível apenas no macOS.".into())
}

pub(crate) fn web_url(text: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(text).map_err(|_| "Endereço inválido.")?;
    if text.len() > 4096
        || !matches!(url.scheme(), "https" | "http")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Somente links HTTP ou HTTPS sem credenciais.".into());
    }
    Ok(url)
}
#[tauri::command]
pub async fn open_link(href: String) -> Result<(), String> {
    let url = web_url(&href)?;
    let confirm = rfd::AsyncMessageDialog::new()
        .set_title(crate::i18n::pick(
            "Abrir no navegador padrão?",
            "Open in the default browser?",
        ))
        .set_description(url.as_str())
        .set_buttons(rfd::MessageButtons::OkCancel)
        .show()
        .await;
    if confirm != rfd::MessageDialogResult::Ok {
        return Ok(());
    }
    browse(url.as_str())
}
/// Abre no navegador padrão, sem passar por um shell. Quem chama já validou
/// que o endereço é HTTP ou HTTPS.
pub(crate) fn browse(url: &str) -> Result<(), String> {
    let (program, args): (_, &[&str]) = if cfg!(target_os = "macos") {
        ("/usr/bin/open", &[])
    } else if cfg!(windows) {
        ("rundll32.exe", &["url.dll,FileProtocolHandler"])
    } else {
        ("xdg-open", &[])
    };
    std::process::Command::new(program)
        .args(args)
        .arg(url)
        .status()
        .is_ok_and(|s| s.success())
        .then_some(())
        .ok_or("Falha ao abrir o navegador.".into())
}
#[test]
fn limits_link_protocols() {
    for bad in [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://user:pass@site.test",
        "foo",
    ] {
        assert!(web_url(bad).is_err())
    }
    assert!(web_url("https://example.com").is_ok())
}

pub(crate) async fn confirm(
    app: &tauri::WebviewWindow,
    title: &'static str,
    description: String,
    accept: &'static str,
) -> Result<bool, String> {
    let (reply, decision) = tokio::sync::oneshot::channel();
    let parent = app.clone();
    app.run_on_main_thread(move || {
        let dialog = rfd::AsyncMessageDialog::new()
            .set_parent(&parent)
            .set_title(title)
            .set_description(description)
            .set_buttons(rfd::MessageButtons::OkCancelCustom(
                accept.into(),
                crate::i18n::pick("Cancelar", "Cancel").into(),
            ))
            .show();
        tauri::async_runtime::spawn(async move {
            let _ = reply.send(dialog.await);
        });
    })
    .map_err(|_| "Não foi possível solicitar confirmação.")?;

    Ok(matches!(decision.await,Ok(rfd::MessageDialogResult::Custom(label)) if label==accept))
}
