// Real check: draws Mermaid diagrams in the built frontend, under the CSP from tauri.conf.json, with simulated IPC.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const conf = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
const csp = conf.app.security.csp;
const engine = process.env.BROWSER === "chromium" ? chromium : webkit;
const browser = await engine.launch({ headless: true });
const server = await preview({
  preview: {
    host: "127.0.0.1",
    port: 4191,
    strictPort: false,
    headers: { "Content-Security-Policy": csp },
  },
});
const url = server.resolvedUrls.local[0];

const flow = [
  "flowchart LR",
  "  UI[Chat.tsx] --> IPC{{IPC}}",
  "  IPC --> Chat[chat.rs]",
  "  Chat --> Claude[claude.rs]",
  "  Chat --> Codex[codex.rs]",
  "  Claude --> CLI1([Claude Code])",
  "  Codex --> CLI2([Codex])",
  "  Chat --> DB[(SQLite)]",
  '  click UI "javascript:alert(1)"',
].join("\n");
const sequence = [
  "sequenceDiagram",
  "  participant R as React",
  "  participant T as Tauri",
  "  R->>T: send_message",
  "  T-->>R: chat-change",
].join("\n");
const source = [
  "# Diagramas",
  "",
  "```mermaid\n" + flow + "\n```",
  "",
  "```mermaid\n" + sequence + "\n```",
  "",
  "```mermaid\nflowchart ->\n```",
  "",
].join("\n");

try {
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      locale: "pt-BR",
      viewport: { width: 1250, height: 900 },
    });
    page.setDefaultTimeout(15000);
    const problems = [];
    page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
    page.on("console", (m) => {
      if (/content security policy|refused to/i.test(m.text()))
        problems.push("csp: " + m.text());
    });
    page.on("dialog", (d) => {
      problems.push("dialog: " + d.message());
      void d.dismiss();
    });
    await page.addInitScript(
      ({ theme, source }) => {
        window.__TAURI_INTERNALS__ = {
          transformCallback: (handler) => handler,
          invoke: async (cmd, params) => {
            if (cmd === "plugin:event|listen") return 1;
            if (cmd === "get_preferences")
              return {
                theme,
                density: "balanced",
                left: { width: 224, visible: true },
                right: { width: 258, visible: true },
              };
            if (cmd === "list_projects")
              return [
                { id: 1, name: "Exemplo", path: "/test", favorite: false },
              ];
            if (cmd === "list_files")
              return {
                items: [
                  { name: "diagramas.md", path: "diagramas.md", folder: false },
                ],
              };
            if (cmd === "read_file" && params.path === "diagramas.md")
              return source;
          },
        };
      },
      { theme, source },
    );
    await page.goto(url);
    await page.getByRole("button", { name: /Ver informações do projeto/ }).click();
    await page
      .getByRole("button", { name: "diagramas.md", exact: true })
      .click();
    await page.locator('.diagram[data-state="drawn"]').nth(1).waitFor();
    await page.locator('.diagram[data-state="failed"]').waitFor();

    const info = await page.evaluate(() => {
      const figures = [...document.querySelectorAll(".diagram")];
      return figures.map((f) => {
        const svg = f.querySelector(".diagramPicture svg");
        const box = f.querySelector(".diagramPicture");
        const text = svg?.querySelector("text");
        return {
          state: f.dataset.state,
          nodes: svg ? svg.querySelectorAll("text").length : 0,
          fits: svg
            ? svg.getBoundingClientRect().width <= box.clientWidth
            : null,
          scale: svg?.viewBox?.baseVal?.width
            ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width
            : null,
          fill: text ? getComputedStyle(text).fill : null,
          ink: getComputedStyle(f)
            .getPropertyValue("--color-text-primary")
            .trim(),
          scripts: svg
            ? svg.querySelectorAll("script,foreignObject,[onclick]").length
            : 0,
          js: svg
            ? [...svg.querySelectorAll("a")].some((a) =>
                /javascript:/i.test(
                  a.getAttribute("href") || a.getAttribute("xlink:href") || "",
                ),
              )
            : false,
          code: f.querySelector("pre code")?.textContent ?? "",
        };
      });
    });
    console.log(theme, JSON.stringify(info));
    assert.equal(info.length, 3);
    assert.deepEqual(
      info.map((d) => d.state),
      ["drawn", "drawn", "failed"],
    );
    for (const d of info.slice(0, 2)) {
      assert.ok(d.nodes >= 4, "diagrama sem rótulos");
      assert.ok(d.fits, "diagrama mais largo que a área de leitura");
      assert.ok(
        d.scale === null || d.scale >= 0.8,
        `diagrama encolhido para ${d.scale}`,
      );
      assert.equal(d.scripts, 0);
      assert.equal(d.js, false);
    }
    assert.equal(info[2].code, "flowchart ->");

    // Clicking a node with a click directive does nothing.
    await page.locator(".diagramPicture").first().getByText("Chat.tsx").click();
    await page.waitForTimeout(200);
    assert.equal(new URL(page.url()).pathname, "/");

    // The click is answered on screen: the box, its arrows and labels stand out and the rest fades.
    const pick = await page.evaluate(() => {
      const frame = document.querySelector(".diagramPicture");
      const node = frame.querySelector('g.isPicked[data-ast="n:UI"]');
      const shape = node?.querySelector(":scope > :is(rect, path, polygon)");
      const other = frame.querySelector('g[data-ast="n:DB"]');
      return {
        picking: frame.dataset.picking,
        picked: [...frame.querySelectorAll(".isPicked")]
          .map((e) => e.getAttribute("data-ast"))
          .sort(),
        stroke: shape ? getComputedStyle(shape).stroke : null,
        accent: getComputedStyle(frame)
          .getPropertyValue("--color-accent")
          .trim(),
        faded: other ? getComputedStyle(other).opacity : null,
        near: getComputedStyle(frame.querySelector('g[data-ast="n:IPC"]'))
          .opacity,
      };
    });
    assert.equal(pick.picking, "true");
    assert.deepEqual(pick.picked, ["e:UI>IPC", "n:UI"]);
    assert.ok(
      pick.stroke && pick.stroke !== "none",
      "caixa escolhida sem contorno",
    );
    assert.ok(Number(pick.faded) < 0.5, `o resto não esmaeceu: ${pick.faded}`);
    assert.equal(pick.near, "1", "a caixa ligada à escolhida esmaeceu");
    if (process.env.SHOT_DIR)
      await page
        .locator(".diagram")
        .first()
        .screenshot({
          path: `${process.env.SHOT_DIR}/diagram-picked-${theme}.png`,
        });
    await page.locator(".diagramPicture").first().getByText("Chat.tsx").click();
    assert.equal(
      await page
        .locator(".diagramPicture")
        .first()
        .locator(".isPicked")
        .count(),
      0,
    );

    await page.getByLabel("Ver código").first().click();
    assert.match(
      await page.locator(".diagram pre code").first().textContent(),
      /flowchart LR/,
    );
    await page.getByLabel("Ver diagrama").first().click();

    assert.deepEqual(problems, []);
    await page.screenshot({
      path: `${process.env.SHOT_DIR ?? "/tmp"}/diagram-${theme}.png`,
      fullPage: false,
    });
    await page.close();
  }
  console.log("diagramas ok");
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
