//! Display projection of the existing message format. Never use this to send or retry.
use serde::Serialize;

const DOCUMENT: &str = "--- Arquivo anexado: ";
const IMAGE: &str = "[Imagem anexada: ";
const END: &str = "\n--- Fim do arquivo ---";
const DEFAULT: &str = "Analise o material anexado.";

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct DisplayFile {
    pub name: String,
    pub image: bool,
}

fn header(line: &str) -> Option<DisplayFile> {
    let (encoded, image) = if let Some(rest) = line.strip_prefix(DOCUMENT) {
        (rest.strip_suffix(" ---")?, false)
    } else {
        (line.strip_prefix(IMAGE)?.strip_suffix(']')?, true)
    };
    let name: String = serde_json::from_str(encoded).ok()?;
    (!name.is_empty()).then_some(DisplayFile { name, image })
}

// Accept only a complete sequence at the end. An isolated marker in ordinary
// prose, or an end marker within a document, is not a boundary.
pub(crate) fn split(prompt: &str) -> (&str, Vec<DisplayFile>) {
    let mut files = Vec::new();
    let mut question = prompt;
    let mut last_image_end = None;
    for (pos, _) in prompt.match_indices('\n') {
        let Some(rest) = prompt[pos..].strip_prefix("\n\n") else {
            continue;
        };
        if !rest.starts_with(DOCUMENT) && !rest.starts_with(IMAGE) {
            continue;
        }
        if let Some(end) = last_image_end {
            if end != pos {
                return (prompt, Vec::new());
            }
        } else if !files.is_empty() && !prompt[..pos].ends_with(END) {
            continue;
        }
        let line = rest.split_once('\n').map_or(rest, |(line, _)| line);
        let Some(file) = header(line) else { continue };
        if files.is_empty() {
            question = &prompt[..pos];
        }
        last_image_end = file.image.then_some(pos + 2 + line.len());
        files.push(file);
    }
    let complete = match last_image_end {
        Some(end) => end == prompt.len(),
        None => prompt.ends_with(END),
    };
    if files.is_empty() || !complete {
        return (prompt, Vec::new());
    }
    (if question == DEFAULT { "" } else { question }, files)
}

pub(crate) fn preview(prompt: &str) -> String {
    let (question, files) = split(prompt);
    let parts = std::iter::once(question)
        .filter(|q| !q.is_empty())
        .chain(files.iter().map(|f| f.name.as_str()));
    let mut out = String::new();
    for part in parts {
        if !out.is_empty() {
            out.push_str(" · ")
        }
        out.extend(part.chars().take(120));
        if out.len() >= 480 {
            break;
        }
    }
    out.chars().take(120).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn display_multiple_files_and_keep_question() {
        let prompt="Confira\n\n[Imagem anexada: \"fig.png\"]\n\n--- Arquivo anexado: \"Séries.xlsx\" ---\nAno 2026\n--- Fim do arquivo ---\ncontinuação\n--- Fim do arquivo ---\n\n--- Arquivo anexado: \"a\\\"b.pdf\" ---\nTexto extraído\n--- Fim do arquivo ---\n\n[Imagem anexada: \"foto.jpg\"]";
        let (question, files) = split(prompt);
        assert_eq!(question, "Confira");
        assert_eq!(files.len(), 4);
        assert!(files[0].image && files[3].image);
        assert_eq!(files[2].name, "a\"b.pdf");
        assert_eq!(
            preview(prompt),
            "Confira · fig.png · Séries.xlsx · a\"b.pdf · foto.jpg"
        );
    }
    #[test]
    fn malformed_or_quoted_markers_stay_visible() {
        for value in [
            DEFAULT,
            "texto\n\n--- Arquivo anexado: \"x.txt\" ---\ncontinua",
            "olá\n\n[Imagem anexada: \"foto.png\"]\nexemplo",
            "oi\n\n--- Arquivo anexado: errado ---\na\n--- Fim do arquivo ---",
        ] {
            assert_eq!(split(value), (value, Vec::new()));
        }
        let only = format!(
            "{DEFAULT}\n\n--- Arquivo anexado: \"dados.csv\" ---\nconteúdo\n--- Fim do arquivo ---"
        );
        assert_eq!(split(&only).0, "");
        assert_eq!(preview(&only), "dados.csv");
    }
}
