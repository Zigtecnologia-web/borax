import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";

const server = await preview({ preview: { host: "127.0.0.1", port: 4185 } });
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const theme of ["light", "dark"]) {
        const page = await browser.newPage({
          locale: "pt-BR",
          colorScheme: theme,
          viewport: { width: 1250, height: 800 },
        });
        page.setDefaultTimeout(5000);
        await page.addInitScript(() => {
          window.__TAURI_INTERNALS__ = {
            invoke: async (cmd) => {
              if (cmd === "get_preferences")
                return new Promise((resolve) => {
                  window.finishLoading = () =>
                    resolve({
                      theme: "system",
                      density: "balanced",
                      left: { visible: true, width: 224 },
                      right: { visible: true, width: 258 },
                    });
                });
              if (cmd === "agent_status") return [];
              if (cmd === "list_projects" && location.search === "?empty") return [];
              if (cmd === "list_projects")
                return [
                  { id: 1, name: "Atlas", path: "/test/Atlas", favorite: true },
                ];
            },
          };
        });
        await page.goto(server.resolvedUrls.local[0]);
        await page.getByText("Abrindo BÓRAX…").waitFor();
        assert.equal(
          await page.locator(".opening").evaluate(el => getComputedStyle(el).backgroundColor),
          theme === "dark" ? "rgb(23, 23, 29)" : "rgb(242, 233, 218)",
        );
        await page.evaluate(() => window.finishLoading());
        await page.getByText("Seja bem-vindo ao BÓRAX").waitFor();
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.title(), "BÓRAX");
        assert.equal(
          await page
            .locator(".studio")
            .evaluate((el) => getComputedStyle(el).backgroundColor),
          theme === "dark" ? "rgb(23, 23, 29)" : "rgb(242, 233, 218)",
        );
        const palette = () => page.locator(".studio").evaluate(el => {
          const style = getComputedStyle(el);
          return ["sidebar", "surface", "surface-elevated", "border", "text-primary", "text-secondary", "text-muted", "primary-soft"]
            .map(name => style.getPropertyValue("--color-" + name).trim());
        });
        const expectedPalette = {
          dark: ["#14141a", "#201f27", "#292733", "#363440", "#f0eef5", "#a5a1b0", "#777382", "#302a40"],
          light: ["#f7f4ed", "#fbf4e6", "#eae0cf", "#d6cab7", "#292520", "#61594f", "#6c6257", "#eae3f3"],
        };
        async function checkPanels(mode) {
          assert.deepEqual(await palette(), expectedPalette[mode]);
          const colors = await page.locator(".sidebar, .rightPanel").evaluateAll(
            panels => panels.map(panel => getComputedStyle(panel).backgroundColor),
          );
          assert.deepEqual(colors, mode === "light"
            ? ["rgb(251, 244, 230)", "rgb(251, 244, 230)"]
            : ["rgb(20, 20, 26)", "rgb(32, 31, 39)"]);
        }
        await checkPanels(theme);
        if (process.env.SHOTS && engine === webkit)
          await page.screenshot({
            path: "docs/preview/inicio-" + theme + ".png",
          });
        for (const [width, height] of [
          [850, 600],
          [1250, 800],
          [1600, 1000],
        ]) {
          await page.setViewportSize({ width, height });
          const bori = page.getByAltText("Bori, mascote do BÓRAX, dando um joinha");
          await bori.evaluate((img) => img.decode());
          const box = await bori.boundingBox();
          const valley = await page.locator(".valley").boundingBox();
          assert.ok(Math.abs(box.width - box.height * 0.75) < 1);
          assert.ok(box.y > 0 && box.y + box.height <= valley.y + valley.height);
          assert.equal(await page.getByText("Conheça o Bori").count(), 0);
          const overflow = await page
            .locator(".studio,nav,main header,main section,.context,.tabs")
            .evaluateAll((els) =>
              els.map((el) => el.scrollWidth - el.clientWidth),
            );
          assert.ok(
            overflow.every((n) => n === 0),
            JSON.stringify({ width, overflow }),
          );
        }
        const primary = page.locator(".primary");
        async function contrast(selector) {
          const ratio = await page
            .locator(selector)
            .first()
            .evaluate((el) => {
              const ctx = document.createElement("canvas").getContext("2d");
              function luminance(color) {
                ctx.fillStyle = color;
                ctx.fillRect(0, 0, 1, 1);
                const [r, g, b] = Array.from(
                  ctx.getImageData(0, 0, 1, 1).data,
                  (n) => n / 255,
                ).map((c) =>
                  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
                );
                return r * 0.2126 + g * 0.7152 + b * 0.0722;
              }
              let node = el;
              while (
                getComputedStyle(node).backgroundColor === "rgba(0, 0, 0, 0)"
              )
                node = node.parentElement;
              const a = luminance(getComputedStyle(el).color),
                b = luminance(getComputedStyle(node).backgroundColor);
              return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            });
          assert.ok(ratio >= 4.5, selector + " " + ratio);
          return ratio.toFixed(2);
        }
        for (const selector of [
          "h1",
          "p",
          "nav [aria-current]",
          ".tabs [aria-pressed=true]",
          "footer",
        ])
          await contrast(selector);
        const normal = await contrast(".primary");
        await primary.hover();
        await primary.evaluate((el) =>
          Promise.all(el.getAnimations().map((a) => a.finished)),
        );
        console.log(engine.name(), theme, normal, await contrast(".primary"));
        await primary.click();
        const input = page.getByLabel("Nome do projeto");
        assert.ok(
          await input.evaluate(
            (el) =>
              el === document.activeElement &&
              getComputedStyle(el).outlineStyle === "solid",
          ),
        );
        assert.ok(await primary.isDisabled());
        await input.fill("Teste");
        assert.ok(await primary.isEnabled());
        const splitter = page.getByRole("separator", { name: "Contexto" });
        await splitter.press("ArrowRight");
        assert.equal(await splitter.getAttribute("aria-valuenow"), "248");
        await page.getByLabel("Ocultar navegação").click();
        await page.getByAltText("BÓRAX", { exact: true }).waitFor();
        await page.getByLabel("Mostrar navegação").click();
        await page.setViewportSize({ width: 850, height: 600 });
        for (const [name, key] of [
          ["Contexto", "ArrowRight"],
          ["Navegação", "ArrowLeft"],
        ]) {
          const divider = page.getByRole("separator", { name });
          for (let i = 0; i < 6; i++) await divider.press(key);
          assert.equal(await divider.getAttribute("aria-valuenow"), "190");
        }
        const scroll = page.locator(".navScroll");
        const settings = page.locator(".settingsLink");
        const before = await settings.boundingBox();
        await scroll.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        assert.deepEqual(await settings.boundingBox(), before);
        assert.ok(
          await scroll.evaluate((el) => el.scrollWidth === el.clientWidth),
        );
        const group = page
          .locator("nav")
          .getByRole("button", { name: "Desenvolvimento" });
        await group.press("Space");
        assert.equal(await group.getAttribute("aria-expanded"), "false");
        assert.equal(
          await page.locator("nav").getByText("Docker Monitor").isVisible(),
          false,
        );
        await group.press("Enter");
        assert.equal(await group.getAttribute("aria-expanded"), "true");
        for (const name of [
          "Projetos",
          "Conversas",
          "Agentes",
          "Terminal",
          "Configurações",
        ]) {
          await page
            .locator("nav")
            .getByRole("button", { name, exact: true })
            .click();
          if (name === "Terminal") await page.locator(".terminalBar").waitFor();
          assert.ok(
            await page
              .locator("nav,main section:visible,.context,.tabs")
              .evaluateAll((els) =>
                els.every((el) => el.scrollWidth === el.clientWidth),
              ),
            name,
          );
        }
        assert.equal(
          await page.locator(".studio").evaluate((el) =>
            getComputedStyle(el).getPropertyValue("--gap").trim(),
          ),
          "18px",
        );
        for (const [name, expected] of [
          ["Escuro", "rgb(23, 23, 29)"],
          ["Claro", "rgb(242, 233, 218)"],
        ]) {
          await page.getByRole("button", { name, exact: true }).click();
          await checkPanels(name === "Claro" ? "light" : "dark");
          assert.equal(
            await page
              .locator(".studio")
              .evaluate((el) => getComputedStyle(el).backgroundColor),
            expected,
          );
        }
        await page.goto(server.resolvedUrls.local[0] + "?empty");
        await page.getByText("Abrindo BÓRAX…").waitFor();
        await page.evaluate(() => window.finishLoading());
        await page.locator("nav").getByRole("button", { name: "Projetos", exact: true }).click();
        await page.locator(".empty", { hasText: "Nenhum projeto cadastrado" })
          .locator("svg.lucide-folder-open").waitFor();
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
