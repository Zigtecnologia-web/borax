// Verificação local da documentação. Não inicia o app nem consulta serviços.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(resolve(root, file), "utf8");
const readme = read("README.md");
assert.ok(readme.includes('href="https://zigtecnologia-web.github.io/borax/"'), "Link do site no README");
const guide = read("docs/GUIA.md");
const macGuide = readme.split("## Instalação no macOS")[1];
assert.ok(macGuide?.includes("https://github.com/Zigtecnologia-web/borax/releases/latest"));
assert.equal(macGuide.match(/^`{3}bash$/gm)?.length, 4);
assert.ok(macGuide.includes('"/Volumes/BÓRAX/BÓRAX.app"'));
assert.ok(macGuide.includes('"/Applications/BÓRAX.app/Contents/MacOS/"*'));
assert.equal(readme.match(/<img /g)?.length, 1);
assert.ok(readme.includes('media="(prefers-color-scheme: dark)" srcset="docs/preview/borax-bori-dark.png"'));
assert.ok(readme.includes('src="docs/preview/borax-bori-light.png"'));
for (const theme of ["dark", "light"]) {
  assert.ok(existsSync(resolve(root, `docs/preview/borax-bori-${theme}.png`)));
}
assert.ok(readme.includes("](https://github.com/Zigtecnologia-web/borax/releases/download/v1.4.3/BORAX_video.mp4)"));
assert.match(readme, /^https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9-]{36}$/m);
assert.ok(read(".gitignore").split("\n").includes("/video/"));
const spec = read("docs/SPEC.md");
const { version } = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
assert.equal(lock.version, version, "Versão no lockfile npm");
assert.equal(lock.packages[""].version, version, "Versão do pacote raiz");
assert.equal(JSON.parse(read("src-tauri/tauri.conf.json")).version, version, "Versão no Tauri");
assert.equal(read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1], version, "Versão no Cargo");
assert.equal(read("src-tauri/Cargo.lock").match(/^name = "dev-studio"\r?\nversion = "([^"]+)"/m)?.[1], version, "Versão no lockfile Rust");
assert.ok(guide.startsWith(`# BÓRAX · ${version}\n`), "Versão no guia");
assert.ok(spec.includes(`código ${version} `), "Versão na especificação");

const migrations = readdirSync(resolve(root, "src-tauri/migrations"))
  .filter((name) => /^\d+\.sql$/.test(name))
  .map((name) => parseInt(name, 10));
const schema = Math.max(...migrations);
for (const file of ["docs/GUIA.md", "ARCHITECTURE.md"]) {
  assert.ok(read(file).includes(`esquema atual é o ${schema}.`), file);
}

const pages = read("src/App.tsx").match(/const pages = \{([\s\S]+?)\n\};/);
assert.ok(pages, "Mapa de páginas em App.tsx");
const names = [...pages[1].matchAll(/^\s*"?([^":\n]+)"?:/gm)].map((m) => m[1]);
const table = spec.match(/^\| Área \| Página .+(?:\n\|.+)+/m);
assert.ok(table, "Mapa de navegação na especificação");
const documented = table[0]
  .split("\n")
  .slice(2)
  .map((line) => line.split("|")[2].trim());
assert.deepEqual(
  documented.sort(),
  names.sort(),
  "Páginas do app e da especificação",
);

for (const file of [
  "README.md",
  "docs/GUIA.md",
  "ARCHITECTURE.md",
  "ROADMAP.md",
  "CHANGELOG.md",
  "DEVELOPMENT.md",
  "docs/SPEC.md",
  "docs/CLI.md",
  "docs/PLANO-PRODUTO.md",
  "docs/PLANO-TAREFAS.md",
  "docs/adr/077-tarefas.md",
  "docs/adr/078-historias-jira.md",
  "docs/adr/079-responsavel-jira.md",
  "docs/adr/080-pessoas-jira.md",
  "docs/adr/085-equipe-e-status-jira.md",
]) {
  for (const [, link] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
    if (/^[a-z]+:/i.test(link)) continue;
    const [path, anchor] = decodeURIComponent(link).split("#");
    const target = path
      ? resolve(root, dirname(file), path)
      : resolve(root, file);
    assert.ok(existsSync(target), `${file} → ${link}`);
    if (anchor && target.endsWith(".md")) {
      const headings = [...read(target).matchAll(/^#+ (.+)$/gm)];
      assert.ok(
        headings.some(
          ([, title]) =>
            title
              .toLowerCase()
              .replace(/[^\p{L}\p{N} _-]/gu, "")
              .replaceAll(" ", "-") === anchor,
        ),
        `${file} → ${link}`,
      );
    }
  }
}
console.log(
  `BÓRAX ${version} · ${names.length} páginas · esquema ${schema} · links locais válidos`,
);
