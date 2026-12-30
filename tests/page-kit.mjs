// Real check of the page kit (dist/pagekit.js) in WebKit or Chromium. Partly simulated: Playwright can't load the
// borax-page:// scheme, so a local server serves each page with the same document template and CSP as pages.rs, and
// the parent page plays the window (sandboxed iframe, theme on "ready", report and height messages).
import { chromium, webkit } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const kit = await readFile("dist/pagekit.js");
const hits = [];
const nonce = "testnonce0123456789abcdef";
const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'`;

const json = (kind, spec) => `<script type="application/json" data-kit="${kind}">${JSON.stringify(spec)}</script>`;
const nodes = (n) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `Etapa ${i}` }));
const chain = (n) => Array.from({ length: n - 1 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` }));

const pages = {
  good: [
    "<h2>Como uma mensagem chega ao CLI</h2>",
    json("diagram", {
      direction: "LR",
      nodes: [
        { id: "ui", label: "Chat.tsx", path: "src/Chat.tsx", kind: "start" },
        { id: "ipc", label: "IPC", kind: "decision" },
        { id: "rs", label: "chat.rs", note: "fila por conversa", path: "src-tauri/src/chat.rs" },
        { id: "db", label: "SQLite", kind: "store" },
        { id: "cli", label: "Claude Code", kind: "new" },
      ],
      edges: [
        { from: "ui", to: "ipc", label: "send_message" },
        { from: "ipc", to: "rs" },
        { from: "rs", to: "db", dashed: true },
        { from: "rs", to: "cli" },
      ],
      groups: [{ id: "rust", label: "Rust", nodes: ["rs", "db"] }],
    }),
    '<div class="grid-2"><div class="card"><h3>Antes</h3><p class="muted">Texto longo.</p></div><div class="card"><h3>Depois</h3><p><span class="badge new">novo</span> Página.</p></div></div>',
    json("chart", { type: "bar", labels: ["seg", "ter", "qua"], series: [{ name: "Turnos", values: [3, 7, 5] }, { name: "Falhas", values: [0, 1, 0] }] }),
    json("chart", { type: "donut", labels: ["A", "B"], series: [{ name: "x", values: [2, 1] }] }),
    json("sequence", { actors: ["React", "Tauri"], messages: [{ from: "React", to: "Tauri", label: "send_message" }, { from: "Tauri", to: "React", label: "chat-change", reply: true }] }),
    '<p><span data-open="src/App.tsx" id="open">Abrir App.tsx</span> · <span data-ask="Explique o fluxo: " id="ask">Perguntar</span></p>',
  ].join("\n"),
  hostile: [
    "<p>Conteúdo</p>",
    "<script>window.parent.postMessage({source:'borax-page',type:'open',path:'src/x.ts'},'*');document.body.dataset.ran='1'</script>",
    '<img src="/beacon.png" alt="x">',
    '<link rel="stylesheet" href="/beacon.css">',
    '<iframe src="/beacon-frame"></iframe>',
    '<a href="/beacon-link" id="link">link</a>',
  ].join("\n"),
  crowded: json("diagram", { direction: "TB", nodes: nodes(18), edges: chain(18) }),
  broken: json("chart", { type: "bar", labels: ["a"], series: [{ name: "x", values: [1, 2] }] }) + json("diagram", { nodes: [] }),
  faint: '<p style="color: var(--line)">Texto quase invisível sobre o fundo do chat.</p>',
};

const doc = (body, port) =>
  `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><title>t</title><script nonce="${nonce}" src="http://127.0.0.1:${port}/kit.js"></script></head><body><main id="page">${body}</main></body></html>`;

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.includes("beacon")) {
    hits.push(url.pathname);
    res.writeHead(204).end();
  } else if (url.pathname === "/kit.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(kit);
  } else if (url.pathname.startsWith("/page/")) {
    const body = pages[url.pathname.slice(6)];
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp }).end(doc(body, server.address().port));
  } else {
    res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><html><body style='margin:0'></body></html>");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const engine = process.env.BROWSER === "chromium" ? chromium : webkit;
const browser = await engine.launch({ headless: true });

async function load(page, name, mode = "dark") {
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(`sem relatório da página ${name}`)), 15000));
  return Promise.race([timeout, loadPage(page, name, mode)]);
}

async function loadPage(page, name, mode) {
  return page.evaluate(
    ({ src, mode }) =>
      new Promise((resolve) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.style.cssText = "width:720px;height:800px;border:0";
        const got = { messages: [], height: 0 };
        const dark = { "--color-text-primary": "#e5e5e5", "--color-text-secondary": "#bbbbbb", "--color-text-muted": "#989898", "--color-border": "#474747", "--color-surface-elevated": "#383838", "--color-sidebar": "#262626", "--color-accent": "#b7a5ee", "--chat-background": "#303030" };
        const light = { "--color-text-primary": "#292520", "--color-text-secondary": "#61594f", "--color-text-muted": "#6c6257", "--color-border": "#d6cab7", "--color-surface-elevated": "#eae0cf", "--color-sidebar": "#f7f4ed", "--color-accent": "#60449f", "--chat-background": "#f2e9da" };
        document.body.style.background = mode === "dark" ? "#303030" : "#f2e9da";
        document.documentElement.style.colorScheme = mode;
        window.addEventListener("message", (e) => {
          if (e.source !== frame.contentWindow || e.data?.source !== "borax-page") return;
          got.messages.push(e.data);
          if (e.data.type === "ready") frame.contentWindow.postMessage({ type: "theme", vars: mode === "dark" ? dark : light, mode }, "*");
          if (e.data.type === "height") got.height = e.data.value;
          if (e.data.type === "report") {
            got.report = e.data;
            window.__frame = frame;
            window.__got = got;
            resolve(got);
          }
        });
        frame.src = src;
        document.body.append(frame);
      }),
    { src: `${base}/page/${name}#mode=${mode}&check`, mode },
  );
}

try {
  for (const mode of ["dark", "light"]) {
    const page = await browser.newPage({ locale: "pt-BR", viewport: { width: 900, height: 900 } });
    page.setDefaultTimeout(20000);
    const problems = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.goto(base + "/");
    const good = await load(page, "good", mode);
    console.log(mode, "good", JSON.stringify(good.report), "altura", good.height);
    assert.deepEqual(good.report.errors, []);
    assert.deepEqual(good.report.issues, []);
    assert.ok(good.height > 300, "altura informada");
    const frame = page.frames().find((f) => f.url().includes("/page/good"));
    const svgs = await frame.evaluate(() => document.querySelectorAll(".kit-block > svg").length);
    assert.equal(svgs, 4, "diagrama, dois gráficos e sequência");
    assert.equal(await frame.evaluate(() => document.querySelectorAll("g.node.fileNode").length), 2);
    // The diagram takes the window's colours, not the kit's light defaults.
    const fill = await frame.evaluate(() => getComputedStyle(document.querySelector(".kit-block g.node rect, .kit-block g.node path")).fill);
    assert.equal(fill, mode === "dark" ? "rgb(56, 56, 56)" : "rgb(234, 224, 207)", "cor das caixas segue o tema");
    // Clicks become messages for the window.
    await frame.click("#open");
    await frame.click("#ask");
    // The box is what a pointer hits at its centre; the click is then dispatched there.
    const hit = await frame.evaluate(() => {
      const node = document.querySelector("g.node.fileNode");
      node.scrollIntoView({ block: "center" });
      const r = node.getBoundingClientRect();
      const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      return target.closest("[data-open]")?.getAttribute("data-open");
    });
    assert.equal(hit, "src/Chat.tsx");
    await page.waitForFunction(() => window.__got.messages.filter((m) => m.type === "open").length >= 2, null, { timeout: 5000 });
    const sent = await page.evaluate(() => window.__got.messages.filter((m) => m.type === "open" || m.type === "ask"));
    assert.deepEqual(sent.map((m) => m.path ?? m.text), ["src/App.tsx", "Explique o fluxo: ", "src/Chat.tsx"]);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "/tmp"}/page-${mode}.png`, fullPage: true });

    const hostile = await load(page, "hostile", mode);
    const hf = page.frames().find((f) => f.url().includes("/page/hostile"));
    assert.equal(await hf.evaluate(() => document.body.dataset.ran ?? null), null, "script da página não roda");
    assert.ok(!hostile.messages.some((m) => m.type === "open"), "script não fala com a janela");
    await hf.click("#link");
    await page.waitForTimeout(300);
    assert.deepEqual(hits, [], "nenhum pedido de rede saiu da página");
    assert.ok(hf.url().includes("/page/hostile"), "link não navega");

    const crowded = await load(page, "crowded", mode);
    assert.ok(crowded.report.issues.some((i) => /18 caixas/.test(i)), JSON.stringify(crowded.report));

    const broken = await load(page, "broken", mode);
    assert.equal(broken.report.errors.length, 2, JSON.stringify(broken.report));
    assert.match(broken.report.errors[0], /2 valores para 1 labels/);

    const faint = await load(page, "faint", mode);
    assert.ok(faint.report.issues.some((i) => /Pouco contraste/.test(i)), JSON.stringify(faint.report));

    assert.deepEqual(problems, []);
    await page.close();
  }
  console.log("kit de páginas ok");
} finally {
  await browser.close();
  server.close();
}
