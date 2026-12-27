//! Exercise the real executable with synthetic inputs only. No profile or agent.
use std::{
    io::Write,
    process::{Command, Stdio},
};
fn parse(kind: &str, bytes: &[u8]) -> (u8, String) {
    let mut child = Command::new(env!("CARGO_BIN_EXE_dev-studio"))
        .env_clear()
        .args(["--borax-read-attachment", kind])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(bytes).unwrap();
    let result = child.wait_with_output().unwrap();
    assert!(result.status.success());
    let (status, text) = result.stdout.split_first().unwrap();
    (*status, String::from_utf8(text.to_vec()).unwrap())
}
#[test]
fn attachment_worker_reads_only_stdin() {
    let cases = [
        ("series.xlsx", "Turma B"),
        ("series.xls", "Código"),
        ("series.ods", "Código"),
        ("series.csv", "2026"),
        ("series.docx", "Ensino & séries"),
        ("series.pptx", "Médio"),
        #[cfg(target_os = "macos")]
        ("series.pdf", "Turma B"),
        #[cfg(target_os = "macos")]
        ("scan.pdf", "2026"),
    ];
    for (file, expected) in cases {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/fixtures/office")
            .join(file);
        let (status, text) = parse(
            path.extension().unwrap().to_str().unwrap(),
            &std::fs::read(&path).unwrap(),
        );
        assert_eq!(status, 0, "{file}: {text}");
        assert!(text.contains(expected), "{file}: {text}");
    }
    assert_eq!(parse("xlsx", b"invalid").0, 1);
}
