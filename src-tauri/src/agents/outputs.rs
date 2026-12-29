use super::{Turn, Value};
use crate::attachments::{media, MAX_IMAGE};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{io::Read, path::Path};

#[derive(Default)]
pub(crate) struct Outputs {
    pub images: Vec<Vec<u8>>,
    reads: usize,
    reported: bool,
    limited: bool,
}

impl Outputs {
    fn insert(&mut self, bytes: Vec<u8>) -> bool {
        if bytes.len() > MAX_IMAGE || media(&bytes).is_none() {
            return false;
        }
        if self.images.contains(&bytes) {
            return true;
        }
        if self.images.len() < 8
            && self.images.iter().map(Vec::len).sum::<usize>() + bytes.len() <= 4 * MAX_IMAGE
        {
            self.images.push(bytes);
        } else {
            self.limited = true;
        }
        true
    }

    pub(super) fn encoded(&mut self, value: &Value) -> bool {
        self.reported = true;
        let Some(data) = value.as_str() else {
            return false;
        };
        let data = data
            .strip_prefix("data:image/")
            .and_then(|s| s.split_once(";base64,"))
            .map_or(data, |(_, s)| s);
        data.len() <= MAX_IMAGE.div_ceil(3) * 4
            && STANDARD.decode(data).is_ok_and(|bytes| self.insert(bytes))
    }

    // Keep binary payloads out of activity text, including on errors.
    pub(super) fn content(&mut self, value: &mut Value, success: bool) {
        let items = if value.is_array() {
            value.as_array_mut()
        } else {
            value.get_mut("content").and_then(Value::as_array_mut)
        };
        for item in items.into_iter().flatten() {
            if item["type"] == "image" {
                if success && !self.encoded(&item["data"]) {
                    self.encoded(&item["source"]["data"]);
                }
                *item = Value::String("[Imagem]".into());
            }
        }
    }

    pub(super) fn file(&mut self, base: &Path, name: &str) {
        if self.reads >= 32 || self.images.len() >= 8 || name.len() > 4096 || name.contains("://") {
            return;
        }
        let path = Path::new(name);
        let relative = path.strip_prefix(base).unwrap_or(path);
        let relative = relative.strip_prefix(".").unwrap_or(relative);
        if relative.is_absolute()
            || !matches!(
                relative
                    .extension()
                    .and_then(|s| s.to_str())
                    .map(str::to_ascii_lowercase)
                    .as_deref(),
                Some("png" | "jpg" | "jpeg" | "gif" | "webp")
            )
        {
            return;
        }
        self.reads += 1;
        let Ok(dir) = crate::files::root(base.into()) else {
            return;
        };
        if crate::files::validate(&dir, relative).is_err()
            || !dir
                .metadata(relative)
                .is_ok_and(|m| m.is_file() && m.len() <= MAX_IMAGE as u64)
        {
            return;
        }
        let Ok(file) = dir.open(relative) else { return };
        let mut bytes = Vec::new();
        if file
            .take(MAX_IMAGE as u64 + 1)
            .read_to_end(&mut bytes)
            .is_ok()
        {
            self.insert(bytes);
        }
    }
}

impl Turn {
    // Only resolve explicit references in the answer. Never scan the workspace.
    pub(crate) fn collect_reply_files(&mut self) {
        for block in self.blocks.iter().filter(|b| b.kind == "assistant") {
            self.outputs.reported |= block.text.split("![").skip(1).any(|s| s.contains("]("));
            for link in block.text.split("](").skip(1) {
                if let Some((path, _)) = link.split_once(')') {
                    let path = path.trim_matches(['<', '>']).replace("%20", " ");
                    self.outputs.file(&self.cwd, &path);
                }
            }
            for path in block.text.split('`').skip(1).step_by(2) {
                self.outputs.file(&self.cwd, path);
            }
            for word in block.text.split_whitespace() {
                self.outputs.file(
                    &self.cwd,
                    word.trim_matches([',', ';', ':', '"', '\'', '(', ')', '*'])
                        .trim_end_matches('.'),
                );
            }
        }
        if self.outputs.reported && self.outputs.images.is_empty() {
            self.add("image_notice","Prévia indisponível. Peça ao agente para salvar a imagem na pasta da conversa em PNG, JPEG, GIF ou WebP de até 5 MiB e informar o caminho.".into());
        } else if self.outputs.limited {
            self.add(
                "image_notice",
                "A galeria atingiu o limite de 8 imagens ou 20 MiB por resposta.".into(),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::Agent;
    use serde_json::json;
    #[test]
    fn both_adapters_collect_images_even_without_assistant_text() {
        let data = STANDARD.encode(b"GIF89aimage");
        let mut codex = Turn::new(Agent::Codex, Default::default(), String::new(), None);
        codex.codex(json!({"method":"item/completed","params":{"item":{"type":"imageGeneration","status":"completed","result":data}}})).unwrap();
        assert_eq!(codex.outputs.images.len(), 1);
        codex.codex(json!({"method":"item/completed","params":{"item":{"type":"mcpToolCall","result":{"content":[{"type":"image","data":data}]}}}})).unwrap();
        let mut claude = Turn::new(Agent::Claude, Default::default(), String::new(), None);
        claude.claude(json!({"type":"user","message":{"content":[{"type":"tool_result","content":[{"type":"image","source":{"type":"base64","data":data}}]}]}})).unwrap();
        assert_eq!(claude.outputs.images, codex.outputs.images);
        assert!(codex
            .blocks
            .iter()
            .chain(&claude.blocks)
            .all(|b| !b.text.contains(&data)));
    }
    #[test]
    fn unusable_image_keeps_the_answer_and_explains_the_missing_preview() {
        let mut turn = Turn::new(Agent::Codex, Default::default(), String::new(), None);
        turn.complete("![Arte](https://example.org/art.png)");
        turn.collect_reply_files();
        assert!(turn.outputs.images.is_empty());
        assert_eq!(turn.blocks[0].kind, "assistant");
        assert_eq!(turn.blocks[1].kind, "image_notice");
    }
    #[cfg(unix)]
    #[test]
    fn references_are_scoped_and_deduplicated() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let cwd = root.join("project");
        std::fs::create_dir(&cwd).unwrap();
        std::fs::write(root.join("private.png"), b"GIF89asecret").unwrap();
        std::os::unix::fs::symlink(root.join("private.png"), cwd.join("link.png")).unwrap();
        std::fs::write(cwd.join("art.gif"), b"GIF89aart").unwrap();
        std::fs::write(cwd.join("fake.png"), b"text").unwrap();
        for agent in [Agent::Claude, Agent::Codex] {
            let mut turn = Turn::new(agent, cwd.clone(), String::new(), None);
            turn.complete("Aqui: [arte](./art.gif) `art.gif` link.png ../private.png fake.png https://example.org/test.png");
            turn.collect_reply_files();
            assert_eq!(turn.outputs.images, vec![b"GIF89aart"]);
        }
    }
}
