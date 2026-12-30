pub(crate) mod display;
mod office;
pub(crate) mod reader;
pub(crate) mod video;
use crate::storage::Store;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{io::Read, path::Path};
use tauri::State;

pub(crate) const MAX_IMAGE: usize = 5 * 1024 * 1024;
const MAX_TEXT: usize = 240 * 1024;
const UNREADABLE: &str = "Não foi possível ler o arquivo selecionado. Confira o acesso no macOS.";
const FORMAT: &str =
    "Formato não suportado. Use XLSX, XLS, ODS, CSV, DOCX, PPTX, PDF, texto UTF-8, PNG, JPEG, GIF, WebP ou vídeo (MOV, MP4, WebM, MKV, AVI).";

#[derive(Clone, Serialize, Deserialize)]
pub struct Image {
    pub mime: String,
    pub data: String,
}
#[derive(Serialize)]
pub struct Attachment {
    path: String,
    external: bool,
    text: Option<String>,
    image: Option<Image>,
    #[serde(skip_serializing_if = "Option::is_none")]
    video: Option<video::Video>,
    #[serde(skip)]
    source: Option<video::Source>,
}

pub(crate) fn media(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF89a") || bytes.starts_with(b"GIF87a") {
        Some("image/gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else {
        None
    }
}

impl Image {
    pub fn bytes(&self) -> Result<Vec<u8>, String> {
        if self.data.len() > MAX_IMAGE.div_ceil(3) * 4 {
            return Err("A imagem excede 5 MiB.".into());
        }
        let raw = STANDARD.decode(&self.data).map_err(|_| FORMAT)?;
        if media(&raw) != Some(self.mime.as_str()) || raw.len() > MAX_IMAGE {
            return Err(FORMAT.into());
        }
        Ok(raw)
    }
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() > MAX_IMAGE {
            return Err(FORMAT.into());
        }
        Ok(Self {
            mime: media(bytes).ok_or(FORMAT)?.into(),
            data: STANDARD.encode(bytes),
        })
    }
}

pub fn validate_images(images: &[Image]) -> Result<(), String> {
    let mut total = 0;
    for image in images {
        total += image.bytes()?.len();
        if total > MAX_IMAGE {
            return Err("Anexe até 5 MiB de imagens por mensagem.".into());
        }
    }
    Ok(())
}

// Only the native picker supplies a path. Never expose an arbitrary-path IPC reader.
fn selected_file(base: &Path, chosen: &Path) -> Result<Attachment, String> {
    let meta = chosen.symlink_metadata().map_err(|_| UNREADABLE)?;
    if meta.is_symlink() {
        return Err("Escolha o arquivo original em vez do link simbólico.".into());
    }
    if !meta.is_file() {
        return Err("Selecione um arquivo comum.".into());
    }
    let full = chosen.canonicalize().map_err(|_| UNREADABLE)?;
    if full
        .components()
        .any(|part| part.as_os_str().eq_ignore_ascii_case(".git"))
    {
        return Err("Arquivos internos do Git não podem ser anexados.".into());
    }
    let relative = full.strip_prefix(base).ok();
    let name = relative
        .or_else(|| full.file_name().map(Path::new))
        .ok_or(UNREADABLE)?;
    let mut opts = std::fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let reader = opts.open(&full).map_err(|_| UNREADABLE)?;
    let actual = reader.metadata().map_err(|_| UNREADABLE)?;
    if !actual.is_file() {
        return Err(UNREADABLE.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if (actual.dev(), actual.ino()) != (meta.dev(), meta.ino()) {
            return Err("O arquivo mudou. Selecione-o novamente.".into());
        }
    }
    let mut file = Attachment {
        path: name.to_string_lossy().into_owned(),
        external: relative.is_none(),
        text: None,
        image: None,
        video: None,
        source: None,
    };
    // Recognise a video from its first bytes and never load the rest (ADR 105).
    let mut bytes = Vec::new();
    (&reader)
        .take(video::HEAD as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| UNREADABLE)?;
    if video::is_video(&bytes) {
        if actual.len() > video::MAX_VIDEO {
            return Err("O vídeo excede 2 GiB.".into());
        }
        #[cfg(unix)]
        let id = {
            use std::os::unix::fs::MetadataExt;
            (actual.dev(), actual.ino())
        };
        #[cfg(not(unix))]
        let id = (0, 0);
        file.video = Some(video::Video {
            token: 0,
            size: actual.len(),
        });
        file.source = Some(video::Source {
            path: full,
            id,
            size: actual.len(),
        });
        return Ok(file);
    }
    (&reader)
        .take(MAX_IMAGE as u64 + 1 - bytes.len() as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| UNREADABLE)?;
    if bytes.len() > MAX_IMAGE {
        return Err("O arquivo excede 5 MiB. Reduza o tamanho e tente novamente.".into());
    }
    let ext = chosen
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let kind = if bytes.starts_with(b"%PDF-") {
        "pdf"
    } else {
        ext.as_str()
    };
    if matches!(
        kind,
        "pdf" | "xlsx" | "xls" | "ods" | "csv" | "docx" | "pptx"
    ) {
        file.text = Some(reader::extract(kind, &bytes)?);
        return Ok(file);
    }
    if let Some(mime) = media(&bytes) {
        file.image = Some(Image {
            mime: mime.into(),
            data: STANDARD.encode(bytes),
        });
    } else {
        if bytes.contains(&0) || bytes.starts_with(b"%PDF-") {
            return Err(FORMAT.into());
        }
        if bytes.len() > MAX_TEXT {
            return Err("O texto excede 240 KiB. Anexe um trecho menor.".into());
        }
        file.text = Some(String::from_utf8(bytes).map_err(|_| FORMAT)?);
    }
    Ok(file)
}

#[derive(Default, Serialize)]
pub struct Selection {
    files: Vec<Attachment>,
    warnings: Vec<String>,
}

// Skip a bad file without consuming any of the remaining IPC budget.
fn selected_files<'a>(base: &Path, paths: impl Iterator<Item = &'a Path>) -> Selection {
    let mut result = Selection::default();
    let mut text_left = 256 * 1024usize;
    let mut images_left = MAX_IMAGE;
    let mut videos_left = video::MAX_VIDEOS;
    for (index, path) in paths.enumerate() {
        if index >= 64 {
            result
                .warnings
                .push("Selecione até 64 arquivos por vez.".into());
            break;
        }
        let load = || {
            let file = selected_file(base, path)?;
            let text = file.path.len() + file.text.as_ref().map_or(0, String::len) + 80;
            let size = file.image.as_ref().map_or(0, |image| {
                image.data.len() / 4 * 3
                    - image.data.bytes().rev().take_while(|c| *c == b'=').count()
            });
            if text > text_left {
                return Err(String::from("Limite de 256 KiB de texto por mensagem."));
            }
            if size > images_left {
                return Err(String::from("Limite de 5 MiB de imagens por mensagem."));
            }
            let clip = file.video.map_or(0, |v| v.size);
            if clip > videos_left {
                return Err(String::from("Limite de 4 GiB de vídeos por mensagem."));
            }
            Ok((file, text, size, clip))
        };
        match load() {
            Ok((file, text, size, clip)) => {
                text_left -= text;
                images_left -= size;
                videos_left -= clip;
                result.files.push(file);
            }
            Err(reason) => result.warnings.push(format!(
                "{} — {reason}",
                path.file_name().unwrap_or_default().to_string_lossy()
            )),
        }
    }
    result
}

fn export_data(image: Image) -> Result<(Vec<u8>, &'static str), String> {
    let bytes = image.bytes()?;
    let extension = match image.mime.as_str() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        _ => return Err(FORMAT.into()),
    };
    Ok((bytes, extension))
}

fn write_image(path: &Path, bytes: &[u8], extension: &str) -> Result<(), String> {
    use std::io::Write;
    const ERROR: &str = "Não foi possível salvar a imagem. Confira a pasta e tente novamente.";
    let suffix = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    if !(suffix.eq_ignore_ascii_case(extension)
        || (extension == "jpg" && suffix.eq_ignore_ascii_case("jpeg")))
    {
        return Err(format!(
            "Use a extensão .{extension} para salvar esta imagem."
        ));
    }
    // Replace only after a complete write, without following a destination symlink.
    let mut temp =
        tempfile::NamedTempFile::new_in(path.parent().ok_or(ERROR)?).map_err(|_| ERROR)?;
    temp.write_all(bytes).map_err(|_| ERROR)?;
    temp.persist(path).map_err(|_| ERROR)?;
    Ok(())
}

#[tauri::command]
pub async fn save_chat_image(window: tauri::Window, image: Image) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Janela inválida.".into());
    }
    let (bytes, extension) = export_data(image)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title(crate::i18n::pick(
            "Salvar imagem da conversa",
            "Save conversation image",
        ))
        .set_file_name(format!("borax-{stamp}.{extension}"))
        .add_filter(extension.to_uppercase(), &[extension])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    write_image(file.path(), &bytes, extension)?;
    Ok(true)
}

/// Largest diagram file the window may hand over for saving.
const MAX_DIAGRAM_FILE: usize = 16 * 1024 * 1024;

/// A diagram exported by the window: SVG text or a base64 PNG. Checks the format before any dialog opens.
fn diagram_data(format: &str, data: &str) -> Result<(Vec<u8>, &'static str), String> {
    const INVALID: &str = "Arquivo de diagrama inválido.";
    if data.len() > MAX_DIAGRAM_FILE * 4 / 3 + 4 {
        return Err("Diagrama grande demais para salvar.".into());
    }
    match format {
        "svg" => {
            let text = data.trim_start();
            if !text.starts_with("<svg") || !text.trim_end().ends_with("</svg>") {
                return Err(INVALID.into());
            }
            Ok((data.as_bytes().to_vec(), "svg"))
        }
        "png" => {
            let bytes = STANDARD.decode(data).map_err(|_| INVALID)?;
            if bytes.len() > MAX_DIAGRAM_FILE || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err(INVALID.into());
            }
            Ok((bytes, "png"))
        }
        _ => Err(INVALID.into()),
    }
}

#[tauri::command]
pub async fn save_diagram(
    window: tauri::Window,
    format: String,
    data: String,
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Janela inválida.".into());
    }
    let (bytes, extension) = diagram_data(&format, &data)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title(crate::i18n::pick("Salvar diagrama", "Save diagram"))
        .set_file_name(format!("diagrama-{stamp}.{extension}"))
        .add_filter(extension.to_uppercase(), &[extension])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    write_image(file.path(), &bytes, extension)?;
    Ok(true)
}

#[tauri::command]
pub async fn choose_attachments(
    store: State<'_, Store>,
    staged: State<'_, video::Staged>,
    project: i64,
) -> Result<Selection, String> {
    let base = store.project_path(project)?;
    let Some(chosen) = rfd::AsyncFileDialog::new()
        .set_title(crate::i18n::pick(
            "Anexar arquivos à mensagem",
            "Attach files to the message",
        ))
        .set_directory(&base)
        .pick_files()
        .await
    else {
        return Ok(Selection::default());
    };
    let mut selection = tauri::async_runtime::spawn_blocking(move || {
        selected_files(&base, chosen.iter().map(|file| file.path()))
    })
    .await
    .map_err(|_| UNREADABLE.to_string())?;
    // Only a token reaches the window. The path stays in Rust.
    for file in &mut selection.files {
        if let (Some(source), Some(video)) = (file.source.take(), file.video.as_mut()) {
            video.token = staged.add(source);
        }
    }
    Ok(selection)
}

/// Puts the chosen videos in the conversation folder right before a send and
/// returns the paths the agent will use, in the same order.
#[tauri::command]
pub async fn stage_videos(
    store: State<'_, Store>,
    staged: State<'_, video::Staged>,
    project: i64,
    subdir: Option<String>,
    tokens: Vec<u64>,
) -> Result<Vec<String>, String> {
    let base = store.project_path(project)?;
    let cwd = crate::files::directory(&base, &subdir.unwrap_or_default())?;
    let staged = staged.inner().clone();
    // A large copy runs off the async runtime.
    tauri::async_runtime::spawn_blocking(move || video::stage(&staged, &cwd, &tokens))
        .await
        .map_err(|_| String::from("Não foi possível copiar o vídeo para a pasta da conversa."))?
}

#[cfg(target_os = "macos")]
mod pdf;
#[cfg(target_os = "macos")]
use pdf::pdf_text;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_preserves_format_and_bytes_and_rejects_mismatches() {
        let tmp = tempfile::tempdir().unwrap();
        for (raw, ext) in [
            (b"GIF89aanimation".as_slice(), "gif"),
            (b"\x89PNG\r\n\x1a\n", "png"),
            (b"\xff\xd8\xff", "jpg"),
            (b"RIFF1234WEBP", "webp"),
        ] {
            let image = Image::from_bytes(raw).unwrap();
            let (bytes, suffix) = export_data(image.clone()).unwrap();
            assert_eq!(suffix, ext);
            let path = tmp.path().join(format!("arte.{ext}"));
            write_image(&path, &bytes, suffix).unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), raw);
            let mut forged = image;
            forged.mime = "image/svg+xml".into();
            assert!(export_data(forged).is_err());
        }
        let other = tmp.path().join("texto.txt");
        std::fs::write(&other, "original").unwrap();
        assert!(write_image(&other, b"GIF89a", "gif").is_err());
        assert_eq!(std::fs::read(&other).unwrap(), b"original");
    }
    #[test]
    fn diagram_export_accepts_only_svg_text_and_png_bytes() {
        let (svg, ext) = diagram_data("svg", "<svg xmlns=\"x\"><text>A</text></svg>").unwrap();
        assert_eq!(
            (svg.as_slice(), ext),
            (b"<svg xmlns=\"x\"><text>A</text></svg>".as_slice(), "svg")
        );
        let png = STANDARD.encode(b"\x89PNG\r\n\x1a\nresto");
        assert_eq!(diagram_data("png", &png).unwrap().1, "png");
        for (format, data) in [
            ("svg", "<html></html>".to_string()),
            ("svg", "<svg>sem fim".to_string()),
            ("png", STANDARD.encode(b"GIF89a")),
            ("png", "não é base64".to_string()),
            ("pdf", "<svg></svg>".to_string()),
        ] {
            assert!(diagram_data(format, &data).is_err(), "{format}: {data}");
        }
        let huge = format!("<svg>{}</svg>", "a".repeat(MAX_DIAGRAM_FILE * 2));
        assert!(diagram_data("svg", &huge).is_err());
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("fluxo.svg");
        write_image(&path, &svg, "svg").unwrap();
        assert!(write_image(&tmp.path().join("fluxo.png"), &svg, "svg").is_err());
    }
    #[test]
    fn only_selected_external_file_and_no_absolute_name() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        let base = dir.join("workspace");
        std::fs::create_dir_all(base.join("docs")).unwrap();
        let inside = base.join("docs/test.md");
        let outside = dir.join("teste externo.md");
        for p in [&inside, &outside] {
            std::fs::write(p, "Olá").unwrap()
        }
        let a = selected_file(&base, &outside).unwrap();
        assert!(a.external);
        assert_eq!(a.text.as_deref(), Some("Olá"));
        assert_eq!(a.path, "teste externo.md");
        let b = selected_file(&base, &inside).unwrap();
        assert_eq!(b.path, "docs/test.md");
        assert!(!b.external);
        let root = crate::files::root(base.clone()).unwrap();
        assert!(crate::files::preview(&root, Path::new("../teste externo.md")).is_err());
        #[cfg(unix)]
        {
            let link = base.join("link");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(selected_file(&base, &link).is_err());
        }
    }
    #[test]
    fn detects_image_from_bytes_and_rejects_invalid_attachments() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("anexo");
        std::fs::write(&path, include_bytes!("../icons/icon.png")).unwrap();
        let a = selected_file(dir.path(), &path).unwrap();
        let mut image = a.image.unwrap();
        assert!(a.text.is_none());
        assert_eq!(image.mime, "image/png");
        validate_images(std::slice::from_ref(&image)).unwrap();
        image.mime = "image/jpeg".into();
        assert!(validate_images(&[image]).is_err());
        for content in [
            vec![0u8; 12],
            vec![b'a'; MAX_TEXT + 1],
            vec![0u8; MAX_IMAGE + 1],
        ] {
            std::fs::write(&path, content).unwrap();
            assert!(selected_file(dir.path(), &path).is_err())
        }
    }

    #[test]
    fn multiple_files_keep_order_and_hide_external_directories() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        let base = dir.join("workspace");
        std::fs::create_dir(&base).unwrap();
        let text = base.join("guia.md");
        let image = dir.join("tela.png");
        std::fs::write(&text, "Olá").unwrap();
        std::fs::write(&image, include_bytes!("../icons/icon.png")).unwrap();
        let files = selected_files(&base, [text.as_path(), image.as_path()].into_iter()).files;
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].text.as_deref(), Some("Olá"));
        assert!(!files[0].external);
        assert_eq!(files[1].path, "tela.png");
        assert!(files[1].external);
        assert_eq!(files[1].image.as_ref().unwrap().mime, "image/png");
        std::fs::write(&image, [0, 1, 2]).unwrap();
        let selection = selected_files(&base, [image.as_path(), text.as_path()].into_iter());
        assert_eq!(selection.files.len(), 1);
        assert_eq!(selection.files[0].path, "guia.md");
        let error = &selection.warnings[0];
        assert!(error.contains("tela.png"));
        assert!(!error.contains(dir.to_str().unwrap()));
    }

    #[test]
    fn limits_combined_files_before_ipc() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a");
        let b = dir.path().join("b");
        for mut data in [vec![b'a'; 140 * 1024], vec![0; 3 * 1024 * 1024]] {
            if data[0] == 0 {
                data[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
            }
            std::fs::write(&a, &data).unwrap();
            std::fs::write(&b, &data).unwrap();
            assert!(selected_file(dir.path(), &a).is_ok());
            let selection = selected_files(dir.path(), [a.as_path(), b.as_path()].into_iter());
            assert_eq!(selection.files.len(), 1);
            assert_eq!(selection.warnings.len(), 1);
        }
    }
    #[test]
    fn video_over_image_limit_is_a_working_file_without_content() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let clip = base.join("baixando.mov");
        let mut data = vec![7u8; 6 * 1024 * 1024];
        data[..12].copy_from_slice(b"\0\0\0\x14ftypqt  ");
        std::fs::write(&clip, &data).unwrap();
        let fake = base.join("falso.mov");
        std::fs::write(&fake, vec![7u8; 6 * 1024 * 1024]).unwrap();
        let selection = selected_files(&base, [clip.as_path(), fake.as_path()].into_iter());
        assert_eq!(selection.files.len(), 1);
        assert!(selection.warnings[0].contains("excede 5 MiB"));
        let file = &selection.files[0];
        assert_eq!(file.video.unwrap().size, data.len() as u64);
        assert!(file.text.is_none() && file.image.is_none());
        assert_eq!(file.source.as_ref().unwrap().path, clip);
        let json = serde_json::to_string(file).unwrap();
        assert!(!json.contains(base.to_str().unwrap()) && !json.contains("source"));
    }
}
