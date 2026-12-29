//! Videos handed to the agent as working files (ADR 105). The content never
//! enters the prompt: the agent receives a path in the conversation folder.
use serde::Serialize;
use std::{
    collections::BTreeMap,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

pub(crate) const MAX_VIDEO: u64 = 2 * 1024 * 1024 * 1024;
pub(crate) const MAX_VIDEOS: u64 = 4 * 1024 * 1024 * 1024;
pub(crate) const FOLDER: &str = "anexos";
/// Bytes read to recognise a video. The rest of the file is never loaded.
pub(crate) const HEAD: usize = 16;
const KEEP: usize = 64;
const RESERVE: u64 = 256 * 1024 * 1024;
const CHANGED: &str = "O vídeo mudou ou foi removido. Selecione-o novamente.";
const COPY: &str = "Não foi possível copiar o vídeo para a pasta da conversa.";

/// ISO base media brands of video files. HEIC, AVIF and audio-only M4A share
/// the container and stay out.
const BRANDS: &[&[u8; 4]] = &[
    b"qt  ", b"isom", b"iso2", b"iso4", b"iso5", b"iso6", b"mp41", b"mp42", b"avc1", b"M4V ",
    b"M4VH", b"M4VP", b"3gp4", b"3gp5", b"3gp6", b"3g2a", b"dash", b"MSNV", b"mmp4",
];

pub(crate) fn is_video(head: &[u8]) -> bool {
    if head.get(4..8) == Some(b"ftyp") {
        return head
            .get(8..12)
            .is_some_and(|brand| BRANDS.iter().any(|b| b.as_slice() == brand));
    }
    head.starts_with(&[0x1a, 0x45, 0xdf, 0xa3])
        || (head.starts_with(b"RIFF") && head.get(8..12) == Some(b"AVI "))
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Video {
    pub token: u64,
    pub size: u64,
}

/// A video chosen in the native picker. Kept only in Rust.
#[derive(Clone, Debug)]
pub(crate) struct Source {
    pub path: PathBuf,
    pub id: (u64, u64),
    pub size: u64,
}

struct Entry {
    source: Source,
    placed: Option<(PathBuf, String)>,
}

/// Videos the user picked in this run of the app, by token.
#[derive(Default, Clone)]
pub struct Staged(Arc<Mutex<(u64, BTreeMap<u64, Entry>)>>);

impl Staged {
    pub(crate) fn add(&self, source: Source) -> u64 {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let (next, entries) = &mut *guard;
        *next += 1;
        entries.insert(
            *next,
            Entry {
                source,
                placed: None,
            },
        );
        while entries.len() > KEEP {
            entries.pop_first();
        }
        *next
    }
    fn get(&self, token: u64) -> Result<(Source, Option<(PathBuf, String)>), String> {
        let guard = self.0.lock().map_err(|_| COPY)?;
        let entry = guard.1.get(&token).ok_or(CHANGED)?;
        Ok((entry.source.clone(), entry.placed.clone()))
    }
    fn placed(&self, token: u64, cwd: &Path, relative: &str) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(entry) = guard.1.get_mut(&token) {
                entry.placed = Some((cwd.to_owned(), relative.to_owned()));
            }
        }
    }
}

fn open(source: &Source) -> Result<std::fs::File, String> {
    let mut opts = std::fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = opts.open(&source.path).map_err(|_| CHANGED)?;
    let meta = file.metadata().map_err(|_| CHANGED)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if (meta.dev(), meta.ino()) != source.id {
            return Err(CHANGED.into());
        }
    }
    if !meta.is_file() || meta.len() != source.size {
        return Err(CHANGED.into());
    }
    Ok(file)
}

fn relative(path: &Path) -> Option<String> {
    let text = path.to_str()?;
    (!text.is_empty()).then(|| text.to_owned())
}

/// Control characters in a name would break the one-line marker of the prompt.
fn clean(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|c| if c.is_control() { '_' } else { c })
        .collect();
    if name.trim().is_empty() || name.starts_with('.') {
        format!("video{name}")
    } else {
        name
    }
}

#[cfg(unix)]
fn available(dir: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    // SAFETY: path is a valid C string and stat is a writable statvfs.
    if unsafe { libc::statvfs(path.as_ptr(), &mut stat) } != 0 {
        return None;
    }
    Some((stat.f_bavail as u64).saturating_mul(stat.f_frsize as u64))
}
#[cfg(not(unix))]
fn available(_: &Path) -> Option<u64> {
    None
}

fn folder(cwd: &Path) -> Result<PathBuf, String> {
    let dir = cwd.join(FOLDER);
    match dir.symlink_metadata() {
        Ok(meta) if meta.is_dir() => Ok(dir),
        Ok(_) => Err("anexos na pasta da conversa não é uma pasta comum.".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            std::fs::create_dir(&dir).map_err(|_| COPY)?;
            Ok(dir)
        }
        Err(_) => Err(COPY.into()),
    }
}

/// Copies through a temporary file and never replaces an existing name.
fn copy(cwd: &Path, source: &Source) -> Result<String, String> {
    let file = open(source)?;
    let dir = folder(cwd)?;
    if available(&dir).is_some_and(|free| free < source.size.saturating_add(RESERVE)) {
        return Err("Espaço insuficiente em disco para copiar o vídeo.".into());
    }
    let mut temp = tempfile::Builder::new()
        .prefix(".borax-")
        .suffix(".tmp")
        .tempfile_in(&dir)
        .map_err(|_| COPY)?;
    let copied =
        std::io::copy(&mut file.take(source.size + 1), temp.as_file_mut()).map_err(|_| COPY)?;
    if copied != source.size {
        return Err(CHANGED.into());
    }
    let original = clean(
        &source
            .path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
    );
    let (stem, ext) = match original.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_owned(), format!(".{ext}")),
        _ => (original.clone(), String::new()),
    };
    for n in 1..=999 {
        let name = if n == 1 {
            original.clone()
        } else {
            format!("{stem} ({n}){ext}")
        };
        match temp.persist_noclobber(dir.join(&name)) {
            Ok(_) => return Ok(format!("{FOLDER}/{name}")),
            Err(e) if e.error.kind() == ErrorKind::AlreadyExists => temp = e.file,
            Err(_) => return Err(COPY.into()),
        }
    }
    Err(COPY.into())
}

/// Returns the path the agent will use, relative to the conversation folder.
pub(crate) fn place(cwd: &Path, source: &Source) -> Result<String, String> {
    if let Ok(inside) = source.path.strip_prefix(cwd) {
        open(source)?;
        return relative(inside).ok_or_else(|| CHANGED.into());
    }
    copy(cwd, source)
}

fn reuse(cwd: &Path, source: &Source, placed: Option<(PathBuf, String)>) -> Option<String> {
    let (dir, rel) = placed?;
    let meta = cwd.join(&rel).symlink_metadata().ok()?;
    (dir == cwd && meta.is_file() && meta.len() == source.size).then_some(rel)
}

/// Places every token in order. A repeated call after a failed send reuses
/// the copy already made in the same folder.
pub(crate) fn stage(staged: &Staged, cwd: &Path, tokens: &[u64]) -> Result<Vec<String>, String> {
    if tokens.len() > KEEP {
        return Err("Anexe até 64 vídeos por mensagem.".into());
    }
    let mut seen = std::collections::HashSet::new();
    let mut total = 0u64;
    let mut sources = vec![];
    for &token in tokens {
        if !seen.insert(token) {
            return Err("Vídeo repetido na mensagem.".into());
        }
        let (source, placed) = staged.get(token)?;
        total = total.saturating_add(source.size);
        sources.push((token, source, placed));
    }
    if total > MAX_VIDEOS {
        return Err("Anexe até 4 GiB de vídeos por mensagem.".into());
    }
    let mut out = vec![];
    for (token, source, placed) in sources {
        let rel = match reuse(cwd, &source, placed) {
            Some(rel) => rel,
            None => place(cwd, &source)?,
        };
        staged.placed(token, cwd, &rel);
        out.push(rel);
    }
    Ok(out)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn source(path: &Path) -> Source {
        use std::os::unix::fs::MetadataExt;
        let path = path.canonicalize().unwrap();
        let meta = std::fs::metadata(&path).unwrap();
        Source {
            path,
            id: (meta.dev(), meta.ino()),
            size: meta.len(),
        }
    }

    #[test]
    fn recognises_video_by_content_only() {
        assert!(is_video(b"\0\0\0\x14ftypqt  \0\0\0\0"));
        assert!(is_video(b"\0\0\0\x18ftypisom\0\0\0\0"));
        assert!(is_video(b"\0\0\0\x18ftypmp42\0\0\0\0"));
        assert!(is_video(&[0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]));
        assert!(is_video(b"RIFF\0\0\0\0AVI LIST"));
        for other in [
            b"\0\0\0\x18ftypheic\0\0\0\0".as_slice(),
            b"\0\0\0\x18ftypavif\0\0\0\0",
            b"\0\0\0\x18ftypM4A \0\0\0\0",
            b"RIFF\0\0\0\0WEBPVP8 ",
            b"\x89PNG\r\n\x1a\n",
            b"filme.mov",
            b"",
        ] {
            assert!(!is_video(other), "{other:?}");
        }
    }

    #[test]
    fn copies_external_video_atomically_and_keeps_existing_names() {
        let outside = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let cwd = project.path().canonicalize().unwrap();
        let raw = b"\0\0\0\x14ftypqt  conteudo do video".repeat(1000);
        let video = outside.path().join("baixando.mov");
        std::fs::write(&video, &raw).unwrap();
        let staged = Staged::default();
        let token = staged.add(source(&video));
        let first = stage(&staged, &cwd, &[token]).unwrap();
        assert_eq!(first, vec!["anexos/baixando.mov".to_string()]);
        assert_eq!(std::fs::read(cwd.join(&first[0])).unwrap(), raw);
        // A retry after a failed send reuses the copy.
        assert_eq!(stage(&staged, &cwd, &[token]).unwrap(), first);
        // A new pick of the same name never overwrites the earlier copy.
        let again = staged.add(source(&video));
        assert_eq!(
            stage(&staged, &cwd, &[again]).unwrap(),
            vec!["anexos/baixando (2).mov".to_string()]
        );
        let left: Vec<_> = std::fs::read_dir(cwd.join(FOLDER))
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(left.len(), 2, "{left:?}");
        assert!(left.iter().all(|n| !n.ends_with(".tmp")));
    }

    #[test]
    fn video_inside_the_folder_is_referenced_without_copy() {
        let project = tempfile::tempdir().unwrap();
        let cwd = project.path().canonicalize().unwrap();
        std::fs::create_dir(cwd.join("midia")).unwrap();
        let video = cwd.join("midia/aula.mp4");
        std::fs::write(&video, b"\0\0\0\x18ftypisom").unwrap();
        let staged = Staged::default();
        let token = staged.add(source(&video));
        assert_eq!(
            stage(&staged, &cwd, &[token]).unwrap(),
            vec!["midia/aula.mp4".to_string()]
        );
        assert!(!cwd.join(FOLDER).exists());
    }

    #[test]
    fn refuses_changed_unknown_repeated_and_unsafe_destinations() {
        let outside = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let cwd = project.path().canonicalize().unwrap();
        let video = outside.path().join("a.mov");
        std::fs::write(&video, b"\0\0\0\x14ftypqt  1234").unwrap();
        let staged = Staged::default();
        let token = staged.add(source(&video));
        assert!(stage(&staged, &cwd, &[999]).is_err());
        assert!(stage(&staged, &cwd, &[token, token]).is_err());
        // The folder must be a real directory, never a link elsewhere.
        std::os::unix::fs::symlink(outside.path(), cwd.join(FOLDER)).unwrap();
        assert!(stage(&staged, &cwd, &[token]).is_err());
        std::fs::remove_file(cwd.join(FOLDER)).unwrap();
        // A file that changed after the pick is refused and nothing is copied.
        std::fs::write(&video, b"\0\0\0\x14ftypqt  12345").unwrap();
        assert!(stage(&staged, &cwd, &[token]).is_err());
        let copied = cwd.join(FOLDER);
        assert!(!copied.exists() || std::fs::read_dir(copied).unwrap().next().is_none());
    }

    #[test]
    fn names_with_control_characters_or_hidden_names_are_cleaned() {
        assert_eq!(clean("a\nb.mov"), "a_b.mov");
        assert_eq!(clean(".mov"), "video.mov");
        assert_eq!(clean("aula.mp4"), "aula.mp4");
    }

    #[test]
    fn keeps_only_recent_selections() {
        let staged = Staged::default();
        let src = Source {
            path: "/x".into(),
            id: (0, 0),
            size: 1,
        };
        let first = staged.add(src.clone());
        for _ in 0..KEEP {
            staged.add(src.clone());
        }
        assert!(staged.get(first).is_err());
    }
}
