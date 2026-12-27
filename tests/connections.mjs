// Conexões dos agentes (ADR 071) com IPC simulado. Nenhum agente é iniciado.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 4191 } });
const only = process.env.BROWSER;
try {
  for (const engine of [webkit, chromium].filter((e) => !only || e.name() === only)) {
    const browser = await engine.launch();
    try {
      for (const width of [1280, 860]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        page.setDefaultTimeout(30000);
        await page.addInitScript(() => {
          const e = (o) => ({ target: "", tools: null, holder: null, suspended: false, ...o });
          const snaps = {
            claude: [
              e({ name: "claude.ai Gmail", label: "Gmail", origin: "cloud", status: "connected", target: "https://gmailmcp.googleapis.com/mcp/v1" }),
              e({ name: "claude.ai Google Drive", label: "Google Drive", origin: "cloud", status: "connected" }),
              ...["Slack", "Notion", "Linear", "Figma", "Asana", "Canva"].map((l) =>
                e({ name: "claude.ai " + l, label: l, origin: "cloud", status: "auth" })),
              e({ name: "claude.ai Atlassian Rovo", label: "Atlassian Rovo", origin: "cloud", status: "connected", holder: 3, suspended: true }),
              e({ name: "atlassian", label: "atlassian", origin: "local", status: "auth", holder: 3, suspended: true, target: "https://mcp.atlassian.com/v2/mcp" }),
            ],
            codex: [
              e({ name: "app:connector_mail", label: "Gmail", origin: "app", status: "connected" }),
              e({ name: "app:connector_outlook", label: "Microsoft Outlook Email", origin: "app", status: "connected" }),
              e({ name: "node_repl", label: "node_repl", origin: "builtin", status: "connected", tools: 4 }),
            ],
          };
          window.calls = [];
          window.__TAURI_INTERNALS__ = {
            transformCallback: () => 1,
            invoke: async (cmd, args) => {
              window.calls.push([cmd, args]);
              switch (cmd) {
                case "get_preferences":
                  return { theme: "dark", density: "balanced", left: { visible: true, width: 224 }, right: { visible: false, width: 258 } };
                case "list_projects":
                  return [{ id: 1, name: "Mais Estudo", path: "/m", favorite: false }];
                case "list_files":
                  return { items: [] };
                case "agent_status":
                  return ["claude", "codex"].map((agent) => ({ agent, installed: true, authenticated: true, commands: {} }));
                case "mcp_servers":
                  return [{ id: 3, config: { name: "Jira", executable: "npx", args: ["-y", "mcp-remote", "https://mcp.atlassian.com/v2/mcp"], timeout: 20 },
                    live: { status: "idle", project: 1, authentication: "completed", catalog: null, logs: [], last: null } }];
                case "mcp_links":
                  return [{ project: 1, server: 3, enabled: true, settings: { values: {} }, rules: [] }];
                case "mcp_connections":
                  return args.refresh || localStorage.getItem("checked")
                    ? (localStorage.setItem("checked", "1"), { at: 1797880000, entries: snaps[args.agent], error: null })
                    : { at: 0, entries: [], error: null };
                case "mcp_connect":
                case "mcp_rule":
                  window.unexpected = true;
                  return;
                default:
                  return [];
              }
            },
          };
        });
        await page.goto(server.resolvedUrls.local[0], { waitUntil: "domcontentloaded" });
        await page.getByRole("button", { name: "Mais Estudo", exact: true }).click();
        await page.locator("nav").getByText("MCP", { exact: true }).click();
        await page.getByLabel("Projeto para conexão").selectOption("1");
        await page.getByRole("heading", { name: "Conexões" }).waitFor();
        const queried = () => page.evaluate(() => window.calls.some(([c, a]) => c === "mcp_connections" && a.refresh));
        assert.equal(await queried(), false, "abrir a página não consulta os agentes");
        await page.getByRole("button", { name: "Consultar agentes" }).first().click();
        await page.getByText("BÓRAX · +2 suspensas").waitFor();
        assert.equal(await page.getByRole("button", { name: "Gmail", exact: true }).count(), 1);
        assert.equal(await page.getByRole("button", { name: "Slack", exact: true }).count(), 0);
        await page.getByRole("button", { name: /6 conectores dos agentes sem autorização/ }).waitFor();
        await page.getByRole("button", { name: "É outra conta" }).first().waitFor();
        const overflow = await page.locator(".mcp").evaluate((el) => el.scrollWidth > el.clientWidth + 1);
        assert.equal(overflow, false, "sem rolagem horizontal em " + width);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/conexoes-${engine.name()}-${width}.png`, fullPage: true });
        if (process.env.SHOTS) await page.locator(".mcpDetails").screenshot({ path: `${process.env.SHOTS}/jira-${engine.name()}-${width}.png` });
        await page.getByRole("button", { name: "Gmail", exact: true }).click();
        await page.getByText(/Conexão própria do agente/).waitFor();
        if (process.env.SHOTS) await page.locator(".mcpDetails").screenshot({ path: `${process.env.SHOTS}/servico-${engine.name()}-${width}.png` });
        await page.locator("nav").getByText("Conversas", { exact: true }).click();
        const tools = page.getByRole("button", { name: /Ferramentas · 0 de 1/ });
        await tools.click();
        const panel = page.getByRole("dialog", { name: "Ferramentas desta conversa" });
        await panel.getByText(/Atlassian Rovo, atlassian ficam suspensos/).waitFor();
        await panel.getByText(/BÓRAX · desconectado/).waitFor();
        const box = await panel.boundingBox();
        assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width, "painel visível em " + width);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chat-${engine.name()}-${width}.png` });
        await page.getByRole("button", { name: "Gerenciar conexões" }).click();
        await page.getByRole("heading", { name: "Conexões" }).waitFor();
        assert.ok(!(await page.evaluate(() => window.unexpected)));
        await page.close();
      }
      console.log(engine.name(), "Conexões OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
