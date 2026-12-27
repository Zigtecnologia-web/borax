//! Run complex parsers apart from the GUI. The worker receives bytes, never a path.
use super::{office, MAX_IMAGE, MAX_TEXT};
use std::io::{Read, Write};
const FLAG: &str = "--borax-read-attachment";
const FAILED: &str = "Não foi possível ler o documento. Confira o formato e o tamanho do arquivo.";

fn parse(ext: &str, bytes: &[u8]) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    if ext == "pdf" {
        return super::pdf_text(bytes);
    }
    office::extract(ext, bytes).map_err(str::to_owned)
}

pub(crate) fn worker() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(FLAG)) {
        return false;
    }
    let Some(ext) = args.next().and_then(|a| a.into_string().ok()) else {
        return true;
    };
    let mut bytes = Vec::new();
    if std::io::stdin()
        .take(MAX_IMAGE as u64 + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() > MAX_IMAGE
    {
        return true;
    }
    let result = parse(&ext, &bytes);
    let mut stdout = std::io::stdout().lock();
    let _ = stdout.write_all(&[u8::from(result.is_err())]);
    let _ = stdout.write_all(result.unwrap_or_else(|err| err).as_bytes());
    true
}

#[cfg(target_os = "macos")]
fn oversized(pid: u32) -> bool {
    let mut data = std::mem::MaybeUninit::<libc::proc_taskinfo>::uninit();
    let size = std::mem::size_of::<libc::proc_taskinfo>() as i32;
    // The kernel initializes the entire structure on a full-length return.
    unsafe {
        libc::proc_pidinfo(
            pid as i32,
            libc::PROC_PIDTASKINFO,
            0,
            data.as_mut_ptr().cast(),
            size,
        ) == size
            && data.assume_init().pti_resident_size > 320 * 1024 * 1024
    }
}
#[cfg(not(target_os = "macos"))]
fn oversized(_: u32) -> bool {
    false
}

fn run(ext: &str, bytes: &[u8]) -> std::io::Result<Vec<u8>> {
    use std::{
        process::{Command, Stdio},
        thread,
        time::{Duration, Instant},
    };
    let mut child = Command::new(std::env::current_exe()?)
        .env_clear()
        .args([FLAG, ext])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut input = child.stdin.take().unwrap();
    let output = child.stdout.take().unwrap();
    let start = Instant::now();
    let result = thread::scope(|scope| {
        scope.spawn(move || {
            let _ = input.write_all(bytes);
        });
        let read = scope.spawn(move || {
            let mut data = Vec::new();
            output.take(MAX_TEXT as u64 + 2).read_to_end(&mut data)?;
            Ok(data)
        });
        loop {
            match child.try_wait() {
                Ok(Some(status)) if status.success() => return read.join().unwrap(),
                Ok(None) if start.elapsed() < Duration::from_secs(12) && !oversized(child.id()) => {
                    thread::sleep(Duration::from_millis(15))
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(std::io::Error::other(FAILED));
                }
            }
        }
    });
    result
}
pub(super) fn extract(ext: &str, bytes: &[u8]) -> Result<String, String> {
    let data = run(ext, bytes).map_err(|_| FAILED)?;
    let (code, text) = data.split_first().ok_or(FAILED)?;
    if text.is_empty() || text.len() > MAX_TEXT {
        return Err(FAILED.into());
    }
    let text = std::str::from_utf8(text).map_err(|_| FAILED)?.to_owned();
    match code {
        0 => Ok(text),
        1 => Err(text),
        _ => Err(FAILED.into()),
    }
}
