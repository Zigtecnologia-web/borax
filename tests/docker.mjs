import { preview } from "vite";
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 4188 } });
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ locale: "pt-BR" });
      page.setDefaultTimeout(20000);
      await page.addInitScript(() => {
        let connected = false,
          started = false;
        window.__TAURI_INTERNALS__ = {
          invoke: async (cmd, args) => {
            if (cmd === "docker_action") {
              if (args.action.runtime === "Colima") connected = true;
              if (args.action.id === "project-api-1")
                started = args.action.kind === "start";
              return;
            }
            if (cmd === "docker_snapshot" && !connected)
              throw {
                offline: true,
                context: "colima",
                runtime: "Colima",
                message: "Offline",
              };
            if (cmd === "get_preferences")
              return {
                theme: "dark",
                density: "balanced",
                left: { visible: true, width: 224 },
                right: { visible: true, width: 258 },
              };
            if (cmd === "docker_snapshot")
              return {
                context: "colima",
                containers: [
                  "project-api-1",
                  "project-web-1",
                  "project-db-1",
                ].map((name, i) => ({
                  id: name,
                  name,
                  image: "image:1",
                  started: "2026-12-15T10:35:00Z",
                  created: "2026-12-01T10:00:00Z",
                  finished: "2026-12-16T09:00:00Z",
                  ports: "0.0.0.0:80->80/tcp",
                  status: i || started ? "Up" : "Exited",
                  state: i || started ? "running" : "exited",
                  exit: 0,
                  project: "project",
                  usage: i ? { cpu: 0.3, bytes: 1000000 } : null,
                })),
              };
            return [];
          },
        };
      });
      await page.goto(server.resolvedUrls.local[0], {
        waitUntil: "domcontentloaded",
      });
      await page.getByText("Docker Monitor", { exact: true }).click();
      await page.getByRole("button", { name: "Iniciar Colima" }).click();
      await page.getByText("project-api-1", { exact: true }).click();
      await page.locator(".rightPanel").getByText("Última execução").waitFor();
      for (const width of [1250, 850]) {
        await page.setViewportSize({
          width,
          height: width === 850 ? 600 : 800,
        });
        assert(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              document.querySelector("section:not([hidden])").scrollWidth <=
                document.querySelector("section:not([hidden])").clientWidth,
          ),
        );
        const actions = await page.locator(".dmState .dmAction").evaluateAll(
          (buttons) => buttons.map((button) => {
            const { left, right } = button.getBoundingClientRect();
            const end = button.parentElement.getBoundingClientRect().right;
            return { left, right, end };
          }),
        );
        assert.equal(actions.length, 3);
        for (const { left, right, end } of actions) {
          assert.ok(Math.abs(right - end) < 1);
          assert.ok(Math.abs(left - actions[0].left) < 1);
        }
        if (process.env.SHOTS)
          await page.screenshot({
            path: process.env.SHOTS + "/" + engine.name() + width + ".png",
          });
      }
      await page.getByLabel("Ocultar contexto").click();
      await page.locator(".dmDetails").getByText("Última execução").waitFor();
      await page.getByRole("button", { name: "Iniciar project-api-1" }).click();
      await page.locator(".dmDetails").getByText("Tempo ativo").waitFor();
      await page.getByRole("button", { name: "Parar project-api-1" }).click();
      await page.locator(".dmDetails").getByText("Última execução").waitFor();
      await page.getByRole("button", { name: "Parar project-db-1" }).waitFor();
      console.log(engine.name(), "Docker OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
