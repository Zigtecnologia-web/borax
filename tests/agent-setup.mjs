// Prévia do primeiro uso (ADR 040) com IPC simulado: cartão no Início,
// confirmação do comando, página Agentes e erro com atalho no chat.
// SHOTS=<pasta> grava as capturas. BROWSER=chromium|webkit escolhe o motor.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";

const engines = process.env.BROWSER
  ? [{ chromium, webkit }[process.env.BROWSER]]
  : [chromium, webkit];
const server = await preview({ preview: { host: "127.0.0.1", port: 4189 } });
try {
  for (const engine of engines) {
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
          const commands = (agent) => ({
            install:
              agent === "claude"
                ? "curl -fsSL https://claude.ai/install.sh | bash"
                : "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
            update: agent + " update",
            login: agent === "claude" ? "claude auth login" : "codex login",
          });
          window.__TAURI_INTERNALS__ = {
            invoke: async (cmd) => {
              if (cmd === "get_preferences")
                return {
                  theme: "system",
                  density: "balanced",
                  left: { visible: true, width: 224 },
                  right: { visible: true, width: 258 },
                };
              if (cmd === "agent_status")
                return [
                  {
                    agent: "claude",
                    state: "login",
                    installed: true,
                    authenticated: false,
                    version: "2.1.345",
                    verified: "2.1.345",
                    alternatives: [],
                    commands: commands("claude"),
                  },
                  {
                    agent: "codex",
                    state: "missing",
                    installed: false,
                    authenticated: null,
                    verified: "0.146.0",
                    alternatives: [],
                    commands: commands("codex"),
                  },
                ];
              if (cmd === "list_projects") return [];
            },
          };
        });
        await page.goto(server.resolvedUrls.local[0]);
        await page.getByText("Conecte um agente para começar").waitFor();
        await page.evaluate(() => document.fonts.ready);
        for (const [width, height] of [
          [850, 600],
          [1250, 800],
          [1600, 1000],
        ]) {
          await page.setViewportSize({ width, height });
          const overflow = await page
            .locator(".studio,main section,.agentSetup,.setupCard")
            .evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth));
          assert.ok(overflow.every((n) => n <= 0), JSON.stringify({ width, overflow }));
          for (const name of ["Entrar", "Instalar"]) {
            const box = await page.getByRole("button", { name, exact: true }).boundingBox();
            assert.ok(box.height >= 32 && box.width >= 60, name + JSON.stringify(box));
          }
        }
        await page.setViewportSize({ width: 1250, height: 800 });
        const dot = page.locator(".agentDot");
        assert.equal(await dot.getAttribute("data-state"), "missing");
        if (process.env.SHOTS)
          await page.screenshot({
            path: `${process.env.SHOTS}/setup-inicio-${theme}-${engine.name()}.png`,
          });
        await page.getByRole("button", { name: "Instalar", exact: true }).click();
        await page.getByText("curl -fsSL https://chatgpt.com/codex/install.sh | sh").waitFor();
        assert.equal(
          await page.getByRole("button", { name: "Entrar", exact: true }).isDisabled(),
          true,
        );
        // Teclado: Tab chega à confirmação. O WebKit só percorre botões com
        // a opção do Safari ligada, por isso a ordem é conferida no Chromium.
        await page.getByRole("button", { name: "Instalar agora" }).focus();
        if (engine === chromium) {
          await page.keyboard.press("Tab");
          assert.equal(
            await page.evaluate(() => document.activeElement?.textContent),
            "Cancelar",
          );
        } else {
          await page.getByRole("button", { name: "Cancelar" }).focus();
        }
        if (process.env.SHOTS)
          await page.screenshot({
            path: `${process.env.SHOTS}/setup-confirmar-${theme}-${engine.name()}.png`,
          });
        await page.keyboard.press("Enter");
        await page.locator("nav").getByRole("button", { name: "Agentes", exact: true }).click();
        await page.getByRole("heading", { name: "Agentes" }).waitFor();
        await page.getByText("Verificar novamente").waitFor();
        if (process.env.SHOTS)
          await page.screenshot({
            path: `${process.env.SHOTS}/setup-agentes-${theme}-${engine.name()}.png`,
          });
        await page.close();
        console.log(engine.name(), theme, "ok");
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.httpServer.close();
}
