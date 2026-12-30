// Prévia da voz com IPC simulado: controle rápido no cabeçalho e
// Configurações → Voz, em Chromium e WebKit, nos dois temas.
// Nenhum áudio é produzido. SHOTS=<pasta> grava as capturas.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";

const engines =
  process.env.BROWSER === "chromium"
    ? [chromium]
    : process.env.BROWSER === "webkit"
      ? [webkit]
      : [chromium, webkit];
const server = await preview({ preview: { host: "127.0.0.1", port: 4188 } });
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
          const settings = {
            enabled: false,
            muted: false,
            readSummaries: true,
            readNotifications: true,
            readQuestions: true,
            readExecutionResults: false,
            language: "pt-BR",
            voice: "system-default",
            speakingRate: 1,
            volume: 1,
            autoSpeak: true,
          };
          const state = () => ({
            state: !settings.enabled
              ? "disabled"
              : settings.muted
                ? "muted"
                : window.speaking
                  ? "speaking"
                  : "idle",
            provider: "fixture",
            problem: null,
            queued: 0,
            hasLast: true,
          });
          window.calls = [];
          let id = 0;
          window.__TAURI_INTERNALS__ = {
            transformCallback: (fn) => {
              const key = ++id;
              window["_cb" + key] = fn;
              return key;
            },
            invoke: async (cmd, args) => {
              window.calls.push(cmd);
              if (cmd === "get_preferences")
                return {
                  theme: "system",
                  density: "balanced",
                  left: { visible: true, width: 224 },
                  right: { visible: true, width: 258 },
                };
              if (cmd === "agent_status" || cmd === "list_projects") return [];
              if (cmd === "plugin:event|listen") return 1;
              if (cmd === "voice_status") return state();
              if (cmd === "voice_settings") return { ...settings };
              if (cmd === "voice_voices")
                return [
                  { id: "Luciana", name: "Luciana", language: "pt-BR" },
                  { id: "Felipe", name: "Felipe", language: "pt-BR" },
                ];
              if (cmd === "voice_save") {
                Object.assign(settings, args.settings);
                return state();
              }
              if (cmd === "voice_control") {
                if (args.action === "enable") settings.enabled = true;
                if (args.action === "disable") settings.enabled = false;
                if (args.action === "mute") settings.muted = true;
                if (args.action === "unmute") settings.muted = false;
                if (args.action === "repeat") window.speaking = true;
                if (args.action === "stop") window.speaking = false;
                return state();
              }
            },
          };
        });
        await page.goto(server.resolvedUrls.local[0]);
        await page.getByText("Seja bem-vindo ao BÓRAX").waitFor();
        const header = page.locator("main > header");
        const control = header.getByRole("button", { name: "Voz desativada" });
        await control.waitFor();
        // O controle fica no cabeçalho, alinhado ao botão de contexto.
        const [voiceBox, panelBox] = await Promise.all([
          control.boundingBox(),
          header
            .getByRole("button", { name: "Ocultar contexto" })
            .boundingBox(),
        ]);
        assert.ok(voiceBox.x + voiceBox.width <= panelBox.x + 1);
        assert.ok(
          Math.abs(
            voiceBox.y +
              voiceBox.height / 2 -
              (panelBox.y + panelBox.height / 2),
          ) < 2,
        );

        await control.click();
        await page.getByRole("menuitem", { name: "Ativar voz" }).click();
        const active = header.getByRole("button", { name: "Voz ativa" });
        await active.click();
        await page
          .getByRole("menuitem", { name: "Ouvir última mensagem" })
          .click();
        const speaking = header.getByRole("button", { name: "Falando…" });
        await speaking.waitFor();
        await speaking.click();
        await page.getByRole("menu").waitFor();
        if (process.env.SHOTS && theme === "dark")
          await page.screenshot({
            path: `${process.env.SHOTS}/voz-menu-${engine.name()}-${theme}.png`,
          });
        await page.getByRole("menuitem", { name: "Parar fala" }).click();
        await header.getByRole("button", { name: "Voz ativa" }).click();
        await page.getByRole("menuitem", { name: "Silenciar" }).click();
        await header.getByRole("button", { name: "Voz silenciada" }).waitFor();
        await page.keyboard.press("Tab");

        // Configurações → Voz pelo menu.
        await header.getByRole("button", { name: "Voz silenciada" }).click();
        await page
          .getByRole("menuitem", { name: "Configurações de voz" })
          .click();
        await page.getByRole("heading", { name: "Voz", exact: true }).waitFor();
        await page
          .getByRole("switch", { name: /Silenciar temporariamente/ })
          .press("Space");
        await header.getByRole("button", { name: "Voz ativa" }).waitFor();
        const voice = page.getByRole("combobox", { name: "Voz" });
        await voice.selectOption("Luciana");
        await page.waitForFunction(
          () => window.calls.filter((c) => c === "voice_save").length >= 2,
        );
        // Toda linha da seção mostra o texto inteiro, sem cortes.
        const clipped = await page
          .locator(".voiceSettings .row")
          .evaluateAll(
            (rows) =>
              rows.filter((r) => r.scrollWidth > r.clientWidth + 1).length,
          );
        assert.equal(clipped, 0);
        await page.getByRole("switch", { name: /Habilitar voz/ }).click();
        await header.getByRole("button", { name: "Voz desativada" }).waitFor();
        const options = page.locator(".voiceOptions");
        await options.waitFor({ state: "hidden" });
        assert.equal(await options.evaluate((el) => el.offsetHeight), 0);
        // Com a voz desligada, só o controle para habilitá-la permanece acessível.
        assert.equal(
          await page.locator(".voiceSettings").getByRole("switch").count(),
          1,
        );
        assert.equal(await voice.count(), 0);
        const enable = page.getByRole("switch", { name: "Habilitar voz" });
        await enable.hover();
        const style = await enable.evaluate(
          (el) => getComputedStyle(el).borderRadius,
        );
        assert.equal(style, "12px");
        await enable.press("Space");
        await voice.waitFor();
        await options.evaluate(async (el) => {
          await Promise.all(
            el.getAnimations().map((animation) => animation.finished),
          );
        });
        assert.equal(await voice.inputValue(), "Luciana");
        assert.equal(
          await page.getByRole("button", { name: "Testar voz" }).isEnabled(),
          true,
        );
        if (process.env.SHOTS) {
          await page
            .getByRole("heading", { name: "Voz", exact: true })
            .scrollIntoViewIfNeeded();
          await page.screenshot({
            path: `${process.env.SHOTS}/voz-config-${engine.name()}-${theme}.png`,
          });
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  console.log("voz: prévias aprovadas");
} finally {
  await new Promise((resolve) => server.httpServer.close(resolve));
}
