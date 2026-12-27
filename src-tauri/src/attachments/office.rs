//! Read only the selected bytes. No extraction to disk, external links or macro execution.
use super::MAX_TEXT;
use calamine::{Data, Ods, Reader, SheetType, SheetVisible, Xls, Xlsx};
use roxmltree::{Document, ParsingOptions};
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};
use zip::ZipArchive;

const INVALID: &str =
    "Documento inválido, protegido ou incompatível. Salve uma cópia sem senha e tente novamente.";
const LARGE: &str =
    "Documento grande demais para a conversa. Separe as abas ou páginas em arquivos menores.";
const EMPTY: &str = "Sem texto ou células visíveis. Para conteúdo em imagem, anexe uma captura.";
const MAX_XML: usize = 12 * 1024 * 1024;
type Extract<T> = Result<T, &'static str>;
type Archive<'a> = ZipArchive<Cursor<&'a [u8]>>;

fn append(out: &mut String, value: &str) -> Extract<()> {
    if out.len() + value.len() > MAX_TEXT {
        return Err(LARGE);
    }
    out.push_str(value);
    Ok(())
}
fn field(out: &mut String, s: &str) -> Extract<()> {
    if s.contains(['\t', '\n', '\r', '"']) {
        append(out, "\"")?;
        append(out, &s.replace('"', "\"\""))?;
        append(out, "\"")
    } else {
        append(out, s)
    }
}

fn csv_text(bytes: &[u8]) -> Extract<String> {
    if bytes.len() > MAX_TEXT {
        return Err(LARGE);
    }
    if bytes.contains(&0) || std::str::from_utf8(bytes).is_err() {
        return Err("Salve o CSV com codificação UTF-8.");
    }
    let reader = |sep| {
        csv::ReaderBuilder::new()
            .has_headers(false)
            .flexible(true)
            .delimiter(sep)
            .from_reader(bytes)
    };
    // Count separators outside quotes. Preserve single-column CSV as plain text.
    let mut best = (0, b',');
    for sep in *b",;\t" {
        let mut r = reader(sep);
        let mut widths = r.records().take(12).flatten().map(|r| r.len());
        let n = widths.next().unwrap_or(0);
        let score = if n > 1 {
            1 + widths.filter(|w| *w == n).count()
        } else {
            0
        };
        if score > best.0 {
            best = (score, sep);
        }
    }
    if best.0 == 0 {
        return Ok(std::str::from_utf8(bytes)
            .map_err(|_| INVALID)?
            .trim_start_matches('\u{feff}')
            .to_string());
    }
    let mut out = String::new();
    for record in reader(best.1).records() {
        for (i, value) in record.map_err(|_| INVALID)?.iter().enumerate() {
            if i > 0 {
                append(&mut out, "\t")?
            }
            field(&mut out, value)?;
        }
        append(&mut out, "\n")?;
    }
    Ok(out)
}

fn column(mut n: u32) -> String {
    let mut s = String::new();
    loop {
        s.insert(0, (b'A' + (n % 26) as u8) as char);
        if n < 26 {
            return s;
        }
        n = n / 26 - 1;
    }
}
fn display(value: &Data) -> String {
    match value {
        Data::DateTime(d) if d.is_datetime() => {
            let (y, m, d, h, min, s, ms) = d.to_ymd_hms_milli();
            let mut text = format!("{y:04}-{m:02}-{d:02}");
            if (h, min, s, ms) != (0, 0, 0, 0) {
                text.push_str(&format!(" {h:02}:{min:02}:{s:02}"));
                if ms > 0 {
                    text.push_str(&format!(".{ms:03}"));
                }
            }
            text
        }
        _ => value.to_string(),
    }
}

fn workbook<'a>(mut book: impl Reader<Cursor<&'a [u8]>>) -> Extract<String> {
    let mut out = String::new();
    let mut populated = false;
    let mut skipped = 0;
    let sheets = book.sheets_metadata().to_vec();
    if sheets.len() > 256 {
        return Err(LARGE);
    }
    for sheet in sheets {
        if sheet.typ != SheetType::WorkSheet || sheet.visible != SheetVisible::Visible {
            skipped += 1;
            continue;
        }
        let name = sheet.name;
        let values = book.worksheet_range(&name).map_err(|_| INVALID)?;
        let formulas = book.worksheet_formula(&name).map_err(|_| INVALID)?;
        append(&mut out, &format!("Aba: {name}\n"))?;
        let starts = [values.start(), formulas.start()];
        let ends = [values.end(), formulas.end()];
        let Some(top) = starts.iter().flatten().map(|p| p.0).min() else {
            append(&mut out, "(vazia)\n\n")?;
            continue;
        };
        let left = starts.iter().flatten().map(|p| p.1).min().ok_or(INVALID)?;
        let bottom = ends.iter().flatten().map(|p| p.0).max().ok_or(INVALID)?;
        let right = ends.iter().flatten().map(|p| p.1).max().ok_or(INVALID)?;
        if u64::from(bottom - top + 1) * u64::from(right - left + 1) > MAX_TEXT as u64 {
            return Err(LARGE);
        }
        append(&mut out, "Linha")?;
        for col in left..=right {
            append(&mut out, &format!("\t{}", column(col)))?
        }
        append(&mut out, "\n")?;
        for row in top..=bottom {
            append(&mut out, &(row + 1).to_string())?;
            for col in left..=right {
                append(&mut out, "\t")?;
                let pos = (row, col);
                let mut value = values.get_value(pos).map(display).unwrap_or_default();
                if let Some(f) = formulas.get_value(pos).filter(|s| !s.is_empty()) {
                    let formula = f.strip_prefix("of:=").unwrap_or(f).trim_start_matches('=');
                    if !value.is_empty() {
                        value.push_str(" · ")
                    }
                    value.push('=');
                    value.push_str(formula);
                }
                populated |= !value.trim().is_empty();
                field(&mut out, &value)?;
            }
            append(&mut out, "\n")?;
        }
        append(&mut out, "\n")?;
    }
    if !populated {
        return Err(EMPTY);
    }
    if skipped > 0 {
        append(
            &mut out,
            &format!("Abas ocultas ou não tabulares omitidas: {skipped}\n"),
        )?
    }
    Ok(out)
}

fn part(zip: &mut Archive<'_>, name: &str) -> Extract<String> {
    let entry = zip.by_name(name).map_err(|_| INVALID)?;
    let mut text = String::new();
    entry
        .take(MAX_XML as u64 + 1)
        .read_to_string(&mut text)
        .map_err(|_| INVALID)?;
    if text.len() > MAX_XML {
        return Err(LARGE);
    }
    Ok(text)
}
fn xml(s: &str) -> Extract<Document<'_>> {
    Document::parse_with_options(
        s,
        ParsingOptions {
            nodes_limit: 300_000,
            ..Default::default()
        },
    )
    .map_err(|_| INVALID)
}

fn paragraphs(s: &str, out: &mut String) -> Extract<()> {
    let doc = xml(s)?;
    for n in doc.descendants().filter(|n| n.is_element()) {
        match n.tag_name().name() {
            "p" if !out.is_empty() && !out.ends_with(['\t', '\n']) => append(out, "\n")?,
            "tr" if !out.is_empty() => append(out, "\n")?,
            "tc" if n
                .prev_siblings()
                .skip(1)
                .find(|s| s.is_element())
                .is_some_and(|s| s.has_tag_name("tc")) =>
            {
                append(out, "\t")?
            }
            "t" => append(out, n.text().unwrap_or_default())?,
            "tab" => append(out, "\t")?,
            "br" | "cr" => append(out, "\n")?,
            _ => {}
        }
    }
    Ok(())
}

fn slides(zip: &mut Archive<'_>) -> Extract<String> {
    let rels = part(zip, "ppt/_rels/presentation.xml.rels")?;
    let rels = xml(&rels)?;
    let mut paths = HashMap::new();
    for rel in rels.descendants().filter(|n| {
        n.has_tag_name("Relationship")
            && n.attribute("Type").is_some_and(|s| s.ends_with("/slide"))
            && n.attribute("TargetMode") != Some("External")
    }) {
        let target = rel.attribute("Target").ok_or(INVALID)?;
        let path = target
            .strip_prefix('/')
            .map(str::to_owned)
            .unwrap_or_else(|| format!("ppt/{target}"));
        if !path.starts_with("ppt/slides/") || path.contains("..") {
            return Err(INVALID);
        }
        paths.insert(rel.attribute("Id").ok_or(INVALID)?, path);
    }
    let order = part(zip, "ppt/presentation.xml")?;
    let order = xml(&order)?;
    let mut out = String::new();
    let mut has_text = false;
    for (i, slide) in order
        .descendants()
        .filter(|n| {
            n.has_tag_name("sldId") && n.parent().is_some_and(|p| p.has_tag_name("sldIdLst"))
        })
        .enumerate()
    {
        let id = slide
            .attributes()
            .find(|a| a.name() == "id" && a.namespace().is_some())
            .ok_or(INVALID)?
            .value();
        let path = paths.remove(id).ok_or(INVALID)?;
        let mut body = String::new();
        paragraphs(&part(zip, &path)?, &mut body)?;
        has_text |= !body.trim().is_empty();
        append(&mut out, &format!("Slide {}\n", i + 1))?;
        append(&mut out, body.trim())?;
        append(&mut out, "\n\n")?;
    }
    if !has_text {
        return Err(EMPTY);
    }
    Ok(out)
}

pub(super) fn extract(ext: &str, bytes: &[u8]) -> Extract<String> {
    let input = Cursor::new(bytes);
    let result = match ext {
        "csv" => csv_text(bytes)?,
        "xls" => workbook(Xls::new(input).map_err(|_| INVALID)?)?,
        "xlsx" | "ods" | "docx" | "pptx" => {
            let mut zip = ZipArchive::new(input.clone()).map_err(|_| INVALID)?;
            if zip.len() > 4096 {
                return Err(LARGE);
            }
            let mut budget = 48 * 1024 * 1024u64;
            for i in 0..zip.len() {
                let entry = zip.by_index_raw(i).map_err(|_| INVALID)?;
                budget = budget.checked_sub(entry.size()).ok_or(LARGE)?;
            }
            match ext {
                "xlsx" => workbook(Xlsx::new(input).map_err(|_| INVALID)?)?,
                "ods" => workbook(Ods::new(input).map_err(|_| INVALID)?)?,
                "docx" => {
                    let mut out = String::new();
                    paragraphs(&part(&mut zip, "word/document.xml")?, &mut out)?;
                    out
                }
                _ => slides(&mut zip)?,
            }
        }
        _ => return Err(INVALID),
    };
    if result.trim().is_empty() {
        return Err(EMPTY);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(kind: &str) -> String {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join(format!("../tests/fixtures/office/series.{kind}"));
        extract(kind, &std::fs::read(path).unwrap()).unwrap()
    }
    #[test]
    fn sheets_keep_addresses_formulas_and_hide_private_tabs() {
        let text = sample("xlsx");
        assert!(
            text.contains("Aba: Séries")
                && text.contains("=B2+1")
                && text.contains("Aba: Turmas\nLinha\tC\n5\tTurma B"),
            "{text}"
        );
        assert!(!text.contains("não enviar"));
        let old = sample("xls");
        assert!(old.contains("Código") && old.contains("=A2+1"), "{old}");
        assert!(sample("ods").contains("Código\tTurma B"));
        assert_eq!(sample("csv"), "Ano\tTurma\tTexto\n2026\tA\ta;b\n");
    }
    #[test]
    fn office_preserves_tables_and_presentation_order() {
        let word = sample("docx");
        assert!(
            word.contains("Ensino & séries") && word.contains("Turma A\tTurma B"),
            "{word}"
        );
        assert_eq!(sample("pptx"), "Slide 1\nMédio\n\nSlide 2\nFundamental\n\n");
    }
    #[test]
    fn rejects_invalid_or_oversized_parts() {
        for ext in ["xls", "xlsx", "ods", "docx", "pptx"] {
            assert!(extract(ext, b"garbage").is_err())
        }
        assert!(xml("<!DOCTYPE data><data/>").is_err());
        assert!(append(&mut String::new(), &"a".repeat(MAX_TEXT + 1)).is_err());
        assert!(csv_text(b"a,b\n\xff,2").is_err());
        assert_eq!(column(26), "AA");
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn native_pdf_reads_both_pages() {
        let text =
            super::super::pdf_text(include_bytes!("../../../tests/fixtures/office/series.pdf"))
                .unwrap();
        assert!(text.contains("Turma A") && text.contains("Turma B"));
    }
}
