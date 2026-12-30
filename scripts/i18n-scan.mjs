// Lê os textos em português do código, para conferir o catálogo de src/i18n (ADR 118).
// Uso direto: node scripts/i18n-scan.mjs lista o que falta traduzir.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const walk = (dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
const accented = /[áéíóúâêôãõçÁÉÍÓÚÂÊÔÃÕÇ]/;
const slots = (text) => {
  let n = 0;
  return text.replace(/\{\{|\}\}|\{[^{}]*\}/g, (m) =>
    m === "{{" ? "{" : m === "}}" ? "}" : `{${n++}}`,
  );
};

const plainWord =
  /(^|[^a-zà-ú-])(o|os|as|de|da|do|das|dos|em|nas|nos|para|por|com|sem|uma?|falha|erro|conta|projeto|tarefas?|arquivos?|conversas?|servidor|todas|todos|abrir|fechar|novo|nova|ativos?|pendentes)([^a-zà-ú-]|$)/i;
/** Chaves de tr("…") e textos com acento fora dele. */
export function screen() {
  const keys = new Map();
  const loose = new Map();
  const files = walk("src").filter(
    (f) => /\.tsx?$/.test(f) && !/\.test\.|pagekit|i18n|testSetup/.test(f),
  );
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const at = (node) =>
      `${file.split(sep).join("/")}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    (function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText() === "tr") {
        const [first, ...rest] = node.arguments;
        if (ts.isStringLiteralLike(first)) keys.set(first.text, at(node));
        else visit(first);
        rest.forEach(visit);
        return;
      }
      const text =
        ts.isStringLiteralLike(node) || ts.isJsxText(node)
          ? node.text
          : ts.isTemplateExpression(node)
            ? node.head.text +
              node.templateSpans.map((s) => s.literal.text).join("…")
            : "";
      if (
        accented.test(text) ||
        (plainWord.test(text) && !/^#|:\/\/|^Mozilla/.test(text))
      )
        loose.set(text.trim(), at(node));
      ts.forEachChild(node, visit);
    })(source);
  }
  return { keys, loose };
}

const word =
  /(^|[^a-z])(o|os|as|de|da|do|das|dos|em|na|no|nas|nos|para|por|com|sem|uma?|foi|falha|erro|limite|tempo|servidor|pedido|autorizado|recusado|aguarde|selecione|escolha|confira|criar|enviar|permitir|roda|chave|pronto|ferramenta|galeria)([^a-z]|$)/i;
/** Mensagens que o Rust devolve à tela. Diálogos e prompts com pick/say! já têm os dois idiomas. */
export function native() {
  const found = new Map();
  for (const file of walk(join("src-tauri", "src"))) {
    if (!file.endsWith(".rs") || file.endsWith("tests.rs")) continue;
    let code = read(file).split(/\n#\[cfg\(test\)\]\s*mod \w+ \{/)[0];
    code = code.replace(/^\s*\/\/.*$/gm, "").replace(/#\[[^\]]*\]/g, "");
    let depth = 0;
    let skip = 0;
    for (const m of code.matchAll(
      /\b(?:pick|say!|expect|assert\w*!|execute|query_row|prepare)\(|'(?:\\.|[^\\'])'|"((?:[^"\\]|\\[\s\S])*)"|[()]/g,
    )) {
      if (m[0].endsWith("(") && m[0].length > 1) {
        depth++;
        skip ||= depth;
      } else if (m[0] === "(") depth++;
      else if (m[0] === ")") {
        if (skip === depth) skip = 0;
        depth--;
      } else if (m[1] !== undefined && !skip) {
        const text = m[1]
          .replace(/\\\n\s*/g, "")
          .replace(/\\n/g, "\n")
          .replace(/\\"/g, '"');
        if (
          (accented.test(text) || word.test(text)) &&
          /^[^a-z]|^[a-zà-ú]+( |$)/.test(text) &&
          text.length > 2
        )
          found.set(
            slots(text),
            relative(root, join(root, file)).split(sep).join("/"),
          );
      }
    }
  }
  return found;
}

export const catalog = () => JSON.parse(read("src/i18n/en.json"));
export const exempt = () => JSON.parse(read("src/i18n/exempt.json"));

/** O que ainda não tem tradução nem exceção registrada. */
export function missing() {
  const known = new Set([...Object.keys(catalog()), ...exempt()]);
  const { keys, loose } = screen();
  return [...keys, ...loose, ...native()].filter(([text]) => !known.has(text));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const list = missing();
  for (const [text, at] of list) console.log(`${at}\t${JSON.stringify(text)}`);
  console.log(`${list.length} sem tradução`);
}
