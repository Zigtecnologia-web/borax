// Somente o IPC é simulado. Nada é baixado, instalado ou reiniciado.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 4194 } });
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const theme of ["light", "dark"]) {
        const page = await browser.newPage({
          locale: "pt-BR",
          colorScheme: theme,
          viewport: { width: 1000, height: 710 },
        });
        page.setDefaultTimeout(8000);
        await page.addInitScript(() => {
          window.installs = 0;
          window.__TAURI_INTERNALS__ = {
            transformCallback: () => 1,
            invoke: async (cmd, args) => {
              if (cmd === "get_preferences")
                return {
                  theme: "system",
                  density: "balanced",
                  left: { visible: true, width: 224 },
                  right: { visible: true, width: 258 },
                };
              if (cmd === "list_projects") return [];
              if (cmd === "update_result")
                return sessionStorage.done === "yes" ? true : null;
              if (cmd === "check_update" && window.offline)
                throw "Sem conexão.";
              if (cmd === "check_update")
                return window.current
                  ? null
                  : {
                      version: "1.5.0",
                      notes:
                        "Agora você pode acompanhar as atualizações no cabeçalho.\n\nO BÓRAX verifica cada pacote antes de instalar.",
                      date: "2026-12-27",
                    };
              if (cmd === "install_update") {
                if (args.version !== "1.5.0") throw Error("Versão inválida");
                window.installs++;
                if (window.installs === 1)
                  throw "Salve as alterações no editor antes de instalar.";
                window.report = (value) => args.progress.onmessage(value);
                window.report({ phase: "download", received: 47, total: 100 });
                return new Promise((resolve) => {
                  window.finish = resolve;
                });
              }
            },
          };
        });
        await page.goto(server.resolvedUrls.local[0]);
        const available = page.getByRole("button", {
          name: /Atualização disponível/,
        });
        await available.waitFor();
        assert.equal(await page.locator("dialog[open]").count(), 0);
        await available.click();
        const modal = page.locator(".updateDialog");
        await modal.getByText("Nova versão disponível").waitFor();
        if (process.env.SHOTS)
          await modal.screenshot({ path: `/tmp/update-${theme}.png` });
        await page.keyboard.press("Escape");
        await modal.waitFor({ state: "hidden" });
        await available.click();
        const install = modal.getByRole("button", {
          name: "Baixar e instalar",
        });
        await install.click();
        await modal.getByRole("alert").waitFor();
        await install.click();
        await modal.getByText("47%").waitFor();
        await page.keyboard.press("Escape");
        assert.equal(await modal.isVisible(), true);
        assert.equal(await page.evaluate(() => window.installs), 2);
        for (const [phase, text] of [
          ["verify", "Verificando assinatura…"],
          ["install", "Instalando atualização…"],
        ]) {
          await page.evaluate((phase) => window.report({ phase }), phase);
          await modal.getByText(text).waitFor();
        }
        await page.evaluate(() => window.finish());
        await modal.getByText("Reabrindo o BÓRAX…").waitFor();
        await page.evaluate(() => {
          sessionStorage.done = "yes";
        });
        await page.reload();
        await modal.getByText("Instalação concluída").waitFor();
        await modal.getByText("Continuar").click();
        await page.evaluate(() => {
          window.current = true;
        });
        await page
          .getByRole("button", { name: "Verificar atualizações" })
          .click();
        await modal.getByText("BÓRAX atualizado").waitFor();
        await modal
          .getByRole("button", { name: "Fechar atualização", exact: true })
          .click();
        await page.evaluate(() => {
          window.offline = true;
        });
        await page
          .getByRole("button", { name: "Verificar atualizações" })
          .click();
        await modal.getByText("Sem conexão.").waitFor();
        await page.evaluate(() => {
          window.offline = false;
        });
        await modal.getByText("Tentar novamente").click();
        await modal.getByText("BÓRAX atualizado").waitFor();
        console.log(engine.name(), theme, "OK");
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
