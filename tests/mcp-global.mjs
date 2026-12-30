// Catálogo e persistência simulados. Nenhum servidor ou agente é iniciado.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 4188 } });
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        locale: "pt-BR",
        viewport: { width: 850, height: 680 },
      });
      page.setDefaultTimeout(30000);
      await page.addInitScript(() => {
        const entries = [
          { id: 1, name: "Loja" },
          { id: 2, name: "Portal" },
        ];
        window.__TAURI_INTERNALS__ = {
          transformCallback: () => 1,
          invoke: async (cmd, args) => {
            switch (cmd) {
              case "get_preferences":
                return {
                  theme: "dark",
                  density: "balanced",
                  left: { visible: true, width: 224 },
                  right: { visible: true, width: 258 },
                };
              case "list_files": return { items: [] };
              case "list_projects":
                return entries;
              case "mcp_servers":
                return [
                  {
                    id: 3,
                    config: {
                      name: "Docs",
                      executable: "node",
                      args: [],
                      timeout: 15,
                    },
                    live: {
                      status: localStorage.getItem("connected")
                        ? "connected"
                        : "idle",
                      project: 1,
                      catalog: localStorage.getItem("connected") ? {
                        tools: Array.from({length:26}, (_,i)=>({name:"tool"+i,schema:{}})),
                        resources: [], prompts: [], templates: []
                      } : null,
                      refresh: window.refresh,
                      logs: [],
                      last: null,
                    },
                  },
                ];
              case "mcp_links":
                return entries.map(({ id }) => ({
                  project: id,
                  server: 3,
                  enabled: localStorage.getItem(String(id)) === "true",
                  settings: { values: {} },
                  rules: localStorage.getItem("ask") ? [{agent:"claude",kind:"tools",identifier:"*",policy:"ask"}] : [],
                }));
              case "mcp_link":
                localStorage.setItem(
                  String(args.project),
                  String(args.enabled),
                );
                return;
              case "mcp_refresh":
                return new Promise((resolve) => {
                  window.completeRefresh = () => {
                    window.refresh = {
                      state: "done",
                      changed: false,
                      at: 1750000000,
                    };
                    resolve();
                  };
                });
              case "mcp_connect":
              case "mcp_save":
              case "mcp_remove":
                window.unexpected = true;
                return;
              default:
                return [];
            }
          },
        };
      });
      await page.goto(server.resolvedUrls.local[0], {
        waitUntil: "domcontentloaded",
      });
      const enter = async () => {
        await page.locator("nav").getByText("MCP Plugins", { exact: true }).click();
        await page.getByLabel("Projeto para conexão").selectOption("1");
      };
      await enter();
      const button = page.getByRole("switch", { name: "Docs em Loja" });
      await button.focus();
      await button.press("Space");
      await page.getByRole("switch", { checked: true }).waitFor();
      const advanced=page.getByRole("button",{name:"Avançado"});
      assert.equal(await page.getByLabel("Perfil MCP").count(),0);
      await advanced.click();
      const profiles = page.getByLabel("Perfil MCP");
      await profiles.waitFor();
      assert.deepEqual(await profiles.locator("option").allTextContents(), [
        "Claude Code", "Codex CLI", "Inspector",
      ]);
      await page.getByLabel("Projeto para conexão").selectOption("2");
      await page
        .getByRole("switch", { name: "Docs em Portal", checked: false })
        .waitFor();
      assert.ok(
        await page
          .getByRole("button", { name: "Conectar", exact: true })
          .isDisabled(),
      );
      assert.ok(!(await page.evaluate(() => window.unexpected)));
      await page.reload({ waitUntil: "domcontentloaded" });
      await enter();
      await page.getByRole("switch", { checked: true }).waitFor();
      await button.click();
      await page.getByRole("switch", { checked: false }).waitFor();
      assert.ok(!(await page.evaluate(() => window.unexpected)));
      await page.evaluate(() => localStorage.setItem("connected", "1"));
      await page.reload({ waitUntil: "domcontentloaded" });
      await enter();
      await advanced.click();
      await page.getByRole("button", { name: "Atualizar capacidades" }).click();
      const pending = page.getByRole("button", { name: "Atualizando…" });
      await pending.waitFor();
      assert.ok(await pending.isDisabled());
      assert.ok(!(await page.getByText(/Atualização concluída/).count()));
      await page.evaluate(() => window.completeRefresh());
      await page
        .getByRole("status")
        .filter({ hasText: /Nenhuma alteração/ })
        .waitFor();
      assert.ok(
        await page
          .getByRole("button", { name: "Atualizar capacidades" })
          .isEnabled(),
      );
      await button.click();
      await page.getByText(/Para liberar o acesso/).waitFor();
      await page.getByText("Claude Code · 0 de 26",{exact:true}).waitFor();
      await page.evaluate(()=>localStorage.setItem("ask","true"));
      await page.reload({waitUntil:"domcontentloaded"});
      await enter();
      await page.locator(".mcpSummary li").filter({ hasText: "26 ferramentas" }).waitFor();
      assert.equal(await page.locator(".mcpCard").filter({ hasText: "Conectado" }).count(), 1);
      assert.equal(await page.locator(".mcpSummary li").filter({ hasText: "Bloqueado" }).count(),1);
      if(process.env.SHOTS) await page.locator(".mcp").screenshot({path:"/tmp/mcp-simple-"+engine.name()+".png"});
      await advanced.click();
      await page.getByText("Claude Code · 26 de 26 · 26 com aprovação",{exact:true}).waitFor();
      await page.getByText("Codex CLI · 0 de 26",{exact:true}).waitFor();
      const panel=page.locator(".mcpToolAccess");
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      if(process.env.SHOTS) await panel.screenshot({path:"/tmp/bx66-"+engine.name()+".png"});
      console.log(engine.name(), "MCP OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
