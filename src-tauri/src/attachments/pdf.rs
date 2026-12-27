//! PDFKit and Vision operate only on the bytes provided to this worker.
use objc2::{rc::autoreleasepool, AnyThread};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSSize, NSString};
use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPage};
use objc2_vision::{VNImageRequestHandler, VNRecognizeTextRequest, VNRequest};

const SMALLER: &str = "PDF grande demais. Divida o arquivo e anexe menos páginas.";
const OCR_ERROR: &str = "Não foi possível reconhecer o texto do PDF. Anexe uma captura da página.";

fn recognize(page: &PDFPage) -> Result<String, String> {
    // PDFKit owns the page throughout this synchronous, read-only operation.
    let thumbnail =
        unsafe { page.thumbnailOfSize_forBox(NSSize::new(1600., 1600.), PDFDisplayBox::CropBox) };
    let image = thumbnail.TIFFRepresentation().ok_or(OCR_ERROR)?;
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLanguages(&NSArray::from_retained_slice(&[
        NSString::from_str("pt-BR"),
        NSString::from_str("en-US"),
    ]));
    let handler = VNImageRequestHandler::initWithData_options(
        VNImageRequestHandler::alloc(),
        &image,
        &NSDictionary::new(),
    );
    handler
        .performRequests_error(&NSArray::<VNRequest>::from_slice(&[&request]))
        .map_err(|_| OCR_ERROR)?;
    let mut text = String::new();
    if let Some(results) = request.results() {
        for i in 0..results.count() {
            let candidates = results.objectAtIndex(i).topCandidates(1);
            if candidates.count() > 0 {
                text.push_str(&candidates.objectAtIndex(0).string().to_string());
                text.push('\n');
                if text.len() > super::MAX_TEXT {
                    return Err(SMALLER.into());
                }
            }
        }
    }
    Ok(text)
}

pub(super) fn pdf_text(bytes: &[u8]) -> Result<String, String> {
    autoreleasepool(|_| {
        let data = NSData::with_bytes(bytes);
        // The retained document and its pages are used on one thread. No PDF actions run.
        let doc = unsafe { PDFDocument::initWithData(PDFDocument::alloc(), &data) }
            .ok_or("Não foi possível abrir este PDF.")?;
        if unsafe { doc.isLocked() } {
            return Err("PDF protegido. Anexe uma cópia sem senha.".into());
        }
        let pages = unsafe { doc.pageCount() };
        if pages > 1000 {
            return Err(SMALLER.into());
        }
        let mut out = String::new();
        let mut scans = 0;
        let mut found = false;
        for i in 0..pages {
            let (body, ocr) = autoreleasepool(|_| -> Result<_, String> {
                let page = unsafe { doc.pageAtIndex(i) }.ok_or("Página de PDF inválida.")?;
                let text = unsafe { page.string() }
                    .map(|s| s.to_string())
                    .unwrap_or_default();
                if !text.trim().is_empty() {
                    return Ok((text, false));
                }
                scans += 1;
                if scans > 12 {
                    return Err("Anexe até 12 páginas digitalizadas por PDF.".into());
                }
                Ok((recognize(&page)?, true))
            })?;
            let label = if ocr { " · OCR, confira o texto" } else { "" };
            out.push_str(&format!("Página {}{label}\n", i + 1));
            if body.trim().is_empty() {
                out.push_str("(sem texto identificado)");
            } else {
                found = true;
                out.push_str(body.trim());
            }
            out.push_str("\n\n");
            if out.len() > super::MAX_TEXT {
                return Err(SMALLER.into());
            }
        }
        if !found {
            return Err("PDF sem texto identificável. Anexe uma captura da página.".into());
        }
        Ok(out)
    })
}

#[cfg(test)]
#[test]
fn scan_uses_local_ocr() {
    let text = pdf_text(include_bytes!("../../../tests/fixtures/office/scan.pdf")).unwrap();
    assert!(text.contains("OCR") && text.contains("2026"), "{text}");
}
