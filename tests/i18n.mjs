// Abre as páginas em inglês e procura texto em português e texto cortado (ADR 118).
// IPC simulado. SHOTS=/pasta grava as telas. Dados de teste em inglês: todo português é da interface.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const catalog = JSON.parse(readFileSync("src/i18n/en.json", "utf8"));
const changed = Object.keys(catalog).filter((k) => k !== catalog[k]);
const shots = process.env.SHOTS;

function mock() {
  const now = Math.floor(Date.now() / 1000);
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const task = (id, title, extra = {}) => ({
    id, version: 1, session: null, time: [],
    body: { title, notes: "", planned: day(id - 2), due: day(id), done: false, steps: [{ text: "First step", done: true }, { text: "Second step", done: false }], jira: null, ...extra },
  });
  const branch = { local: true, remote: null, tip: "a1", author: "Ann Lee", subject: "", ahead: 2, behind: 0, unpushed: 0, incoming: 0, within: [], subjects: [], copy: null, elsewhere: false };
  const branches = [
    { ...branch, name: "feature/ME-142-fix-login", at: now - 3600 },
    { ...branch, name: "welcome-texts", at: now - 8 * 86400, remote: "origin/welcome-texts", unpushed: 1 },
    { ...branch, name: "main", at: now - 7200, remote: "origin/main", ahead: 0 },
  ];
  const session = { id: 5, project: 1, agent: "claude", title: "Fix the login", status: "idle", updated: now, created: now, model: null, permission: "ask", closed: false };
  window.failures = {};
  window.saved = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd, p) => {
      if (cmd === "save_preferences" || cmd === "set_language") window.saved.push([cmd, p]);
      switch (cmd) {
        case "get_preferences":
          return { theme: "light", density: "balanced", language: window.choice, left: { visible: true, width: 224 }, right: { visible: window.innerWidth > 1200, width: 258 } };
        case "list_projects":
          return [{ id: 1, name: "Trails Demo", path: "/projects/trails", favorite: true }];
        case "list_tasks":
          return [task(1, "Fix the Google login return"), task(2, "Export the attendance report"), task(3, "Review the welcome texts", { done: true })];
        case "detect_git": return [{ path: "", branch: "x" }];
        case "git_links": return { tasks: {}, bases: {} };
        case "git_branches":
          return { current: branches[0].name, base: "main", bases: ["main"], remote: "origin", web: "https://github.com/demo/trails", branches, limited: false };
        case "git_pulls": return { state: "ok", items: [] };
        case "git_overview":
          return { branch: branches[0].name, history: "", changes: [{ status: " M", path: "src/login.ts" }, { status: "??", path: ".env.local" }] };
        case "git_file": return { before: "a\n", after: "b\n", edits: [[0, 1, 0, 1]] };
        case "git_log":
          return [{ id: "1".repeat(40), at: now, author: "Ann Lee", subject: "ME-142 Fix login", refs: [], merge: false }];
        case "git_commit_detail":
          return { message: "ME-142 Fix login", author: "Ann Lee", at: now, files: [{ path: "src/login.ts", status: "M", added: 1, removed: 0 }], conversations: [] };
        case "list_sessions": return window.chat ? [session] : [];
        case "list_files": return { items: [{ name: "README.md", path: "README.md", directory: false }], limited: false, unreadable: 0 };
        case "agent_status":
          return [
            { agent: "claude", installed: true, authenticated: true, state: "ready", version: "2.1.345", auth_source: "Conta Claude", commands: {} },
            { agent: "codex", installed: false, authenticated: false, state: "missing", commands: {} },
          ];
        case "docker_snapshot": throw "Confira se o Docker ou o Colima está em execução e se o contexto está acessível.";
        case "lab_start":
        case "lab_open": throw "Não foi possível abrir a aplicação. Confira a URL, a porta e o servidor local.";
        case "mcp_servers":
          return [{ id: 3, config: { name: "Tracker", executable: "npx", args: ["-y", "tracker"], timeout: 20 }, live: { status: "idle", project: 1, authentication: "completed", catalog: null, logs: [], last: null } }];
        case "mcp_links": return [{ project: 1, server: 3, enabled: true, settings: { values: {} }, rules: [] }];
        case "mcp_connections": return { at: now, entries: [], error: null };
        case "voice_state": case "project_overview": case "git_task": return null;
        default: return [];
      }
    },
  };
}

/** Textos visíveis e rótulos da página, com os botões cujo texto não coube. */
function collect() {
  const seen = (el) => el.checkVisibility?.({ visibilityProperty: true }) ?? true;
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    if (!el.closest("script, style") && seen(el)) texts.push(walker.currentNode.data.trim());
  }
  for (const el of document.querySelectorAll("[aria-label], [title], [placeholder]"))
    if (seen(el)) for (const a of ["aria-label", "title", "placeholder"]) texts.push(el.getAttribute(a)?.trim());
  const cut = [...document.querySelectorAll("button, label, h1, h2, h3, summary, [role=tab]")]
    .filter((el) => seen(el) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== "inline" && getComputedStyle(el).textOverflow !== "ellipsis")
    .map((el) => el.textContent.trim().slice(0, 60));
  return { texts: [...new Set(texts.filter(Boolean))], cut, wide: document.documentElement.scrollWidth > innerWidth + 1 };
}
const portuguese = new Set(changed.filter((k) => !/\{\d\}/.test(k)).map((k) => k.trim()));
const english = new Set(Object.values(catalog).map((v) => v.trim()));
const accent = /[áéíóúâêôãõç]/i;
const word = /(^|\s)(não|uma?|dos|das|para|com|sem|foi|nenhum|abrir|fechar|novo|nova|em|de|conta|falha|sua|seu)(\s|$)/i;
const leaked = (text) => {
  const plain = text.replace(/BÓRAX|Português( \(Brasil\))?/g, "");
  return !english.has(text) && (accent.test(plain) || word.test(plain) || portuguese.has(text));
};

const server = await preview({ preview: { host: "127.0.0.1", port: 4213, strictPort: false } });
const url = server.resolvedUrls.local[0];
const problems = [];
const pages = {
  Home: "Início", Projects: "Projetos", Conversations: "Conversas", Tasks: "Tarefas", Agents: "Agentes", Terminal: "Terminal",
  "Git Versioning": "Versionamento Git", "Docker Monitor": "Docker Monitor", "MCP Plugins": "MCP Plugins", "Device Lab": "Device Lab", Settings: "Configurações",
};
async function visit(engine, width) {
  const browser = await engine.launch();
  try {
    const state = {};
    for (const locale of ["pt-BR", "en-US"]) {
      const english = locale === "en-US";
      const page = await browser.newPage({ locale, viewport: { width, height: 900 } });
      page.setDefaultTimeout(8000);
      page.on("pageerror", (e) => problems.push(`${engine.name()} ${width} ${locale} erro: ${e.message}`));
      await page.addInitScript(mock);
      await page.goto(url);
      const nav = page.locator("nav").first();
      for (const [en, pt] of Object.entries(pages)) {
        await nav.getByRole("button", { name: english ? en : pt, exact: true }).first().click();
        await page.waitForTimeout(350);
        const steps = { Tasks: "New task", "MCP Plugins": "Add server", "Git Versioning": "History" };
        for (const step of ["", steps[en]]) {
          if (step === undefined) continue;
          if (step) {
            const key = Object.keys(catalog).filter((k) => catalog[k] === step);
            const target = english ? step : new RegExp(`^(${key.join("|")})$`);
            const button = page.getByRole("button", { name: target }).or(page.getByRole("tab", { name: target })).first();
            if (!(await button.count())) { problems.push(`${engine.name()} ${width} ${en}: sem ${step} (${locale})`); continue; }
            await button.click();
            await page.waitForTimeout(250);
          }
          const at = `${en}${step && " · " + step}`;
          const found = await page.evaluate(collect);
          if (!english) { state[at] = found; if (step) await page.keyboard.press("Escape"); continue; }
          for (const text of found.texts.filter(leaked)) problems.push(`${engine.name()} ${width} ${at}: ${JSON.stringify(text)}`);
          if (found.cut.length > (state[at]?.cut.length ?? 0)) problems.push(`${engine.name()} ${width} ${at}: cortado ${JSON.stringify(found.cut)}`);
          if (found.wide && !state[at]?.wide) problems.push(`${engine.name()} ${width} ${at}: rolagem horizontal`);
          if (shots) await page.screenshot({ path: `${shots}/${engine.name()}-${width}-${at.replace(/\W+/g, "-")}.png` });
          if (step) await page.keyboard.press("Escape");
        }
      }
      if (english) {
        // Trocar o idioma muda a tela na hora e avisa o Rust.
        assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
        await page.getByRole("button", { name: "Português", exact: true }).click();
        await page.getByRole("heading", { name: "Configurações" }).first().waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.lang), "pt-BR");
        const saved = await page.evaluate(() => window.saved);
        assert.ok(saved.some(([c, p]) => c === "set_language" && Object.values(p).includes("pt")), JSON.stringify(saved));
        await page.waitForFunction(() => window.saved.some(([c, p]) => c === "save_preferences" && JSON.stringify(p).includes('"language":"pt"')));
        await page.getByRole("button", { name: "Automático", exact: true }).first().click();
        await page.getByRole("heading", { name: "Settings" }).first().waitFor();
      }
      await page.close();
    }
  } finally { await browser.close(); }
}
try {
  await Promise.all([visit(chromium, 1280), visit(webkit, 860)]);
  assert.deepEqual([...new Set(problems)], []);
  console.log("Inglês conferido em Chromium e WebKit");
} finally { await server.close(); }
