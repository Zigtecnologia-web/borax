import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4196, strictPort: false },
});
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const theme of ["light", "dark"]) {
        const page = await browser.newPage({
          viewport: { width: theme === "light" ? 850 : 1280, height: 800 },
        });
        page.setDefaultTimeout(5500);
        await page.addInitScript((theme) => {
          const summary = {
            count: 3,
            added: 4,
            removed: 2,
            undone: 0,
            partial: false,
            overlap: false,
          };
          const empty = {
            ...summary,
            count: 0,
            added: 0,
            removed: 0,
            partial: true,
          };
          const files = [
            {
              path: "src/Chat.tsx",
              kind: "Modificado",
              added: 2,
              removed: 1,
              uncertain: true,
            },
            {
              path:
                theme === "light"
                  ? "src/" + "long".repeat(40) + ".tsx"
                  : "src/components/changes/ActivityButton.tsx",
              kind: "Novo",
              added: 2,
              removed: 0,
            },
            {
              path: "src/old.ts",
              kind: "Excluído",
              added: 0,
              removed: 1,
              conflict: true,
            },
          ];
          window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => {},
          };
          window.__TAURI_INTERNALS__ = {
            transformCallback: () => 1,
            invoke: async (cmd, params) => {
              switch (cmd) {
                case "get_preferences":
                  return {
                    theme,
                    density: "balanced",
                    left: { visible: true, width: 220 },
                    right: {
                      visible: true,
                      width: theme === "light" ? 190 : 258,
                    },
                  };
                case "list_projects":
                  return [
                    { id: 1, name: "Exemplo", path: "/test", favorite: false },
                  ];
                case "detect_git":
                  if (window.gitError) throw new Error("Pasta indisponível");
                  return window.repos ?? [];
                case "git_overview":
                  return { branch: "main", changes: [], history: "" };
                case "list_files":
                  return { items: [] };
                case "list_sessions":
                  return [
                    {
                      id: 12,
                      turn_id: 91,
                      agent: "claude",
                      title: "Revisar o chat",
                      status: "done",
                    },
                  ];
                case "get_turns":
                  return [
                    {
                      id: 90,
                      status: "done",
                      prompt: "Só leitura",
                      blocks: [],
                      changes: empty,
                    },
                    {
                      id: 91,
                      status: "done",
                      prompt: "Revise o projeto",
                      blocks: [
                        {
                          kind: "assistant",
                          text: "Atualizei o botão da conversa.",
                        },
                      ],
                      changes: summary,
                    },
                  ];
                case "agent_status":
                  return ["codex", "claude"].map((agent) => ({
                    agent,
                    installed: true,
                    authenticated: true,
                  }));
                case "agent_commands":
                case "agent_models":
                  return [];
                case "list_reviews":
                  return [
                    {
                      id: 104,
                      session: 13,
                      agent: "claude",
                      request: "Adicione um método para o cálculo inverso",
                      at: 1800000010,
                      summary: { ...summary, count: 1 },
                    },
                    {
                      id: 103,
                      session: 13,
                      request: "Outra conversa",
                      at: 1800000001,
                      summary: empty,
                    },
                    {
                      id: 102,
                      session: 13,
                      request:
                        "Crie uma função para converter Celsius em Fahrenheit",
                      agent: "claude",
                      at: 1800000000,
                      summary: { ...summary, count: 1 },
                    },
                    {
                      id: 101,
                      session: 13,
                      agent: "claude",
                      request: "Crie um Hello World em Java",
                      at: 1799999000,
                      summary: { ...summary, count: 1 },
                    },
                    {
                      id: 91,
                      session: 12,
                      agent: "claude",
                      subdir: "",
                      request: "Revise o projeto",
                      at: 1799990000,
                      summary,
                    },
                  ];
                case "review_files":
                  if (params.id === 104)
                    return [
                      {
                        path: "ConversorTemperatura.java",
                        kind: "Modificado",
                        added: 8,
                        removed: 0,
                        repository: null,
                      },
                    ];
                  if (params.id !== 91)
                    return [
                      {
                        path:
                          params.id === 102
                            ? "ConversorTemperatura.java"
                            : "HelloWorld.java",
                        kind: "Novo",
                        added: params.id === 102 ? 5 : 1,
                        removed: 0,
                        repository: null,
                      },
                    ];
                  return files.map((f) => ({ ...f, repository: "" }));
                case "review_diff":
                  window.diff = params;
                  if (params.id === 104) {
                    const top =
                      "public class ConversorTemperatura {\n    public static double celsiusParaFahrenheit(double celsius) {\n        return celsius * 9.0 / 5.0 + 32.0;\n    }\n\n";
                    const middle =
                      "    /**\n     * Converte uma temperatura de graus Fahrenheit para Celsius (cálculo inverso).\n     * Fórmula: C = (F - 32) × 5/9\n     */\n    public static double fahrenheitParaCelsius(double fahrenheit) {\n        return (fahrenheit - 32.0) * 5.0 / 9.0;\n    }\n\n";
                    const end =
                      '    public static void main(String[] args) {\n        System.out.println("Conversão");\n    }\n}\n';
                    return {
                      before: top + end,
                      after:
                        top +
                        (theme === "light"
                          ? middle.replace("(cálculo inverso)", "x".repeat(400))
                          : middle) +
                        end,
                      edits: [[5, 5, 5, 13]],
                    };
                  }

                  if (params.id === 102)
                    return {
                      before: "",
                      after:
                        "public class ConversorTemperatura {\n    public static double celsiusParaFahrenheit(double celsius) {\n        return celsius * 9.0 / 5.0 + 32.0;\n    }\n}\n",
                      edits: [[0, 0, 0, 5]],
                    };
                  if (params.index === 1)
                    return {
                      before: "",
                      after: "x".repeat(400),
                      edits: [[0, 0, 0, 1]],
                    };
                  if (params.index === 2)
                    return {
                      before: "const old = true;",
                      after: "",
                      edits: [[0, 1, 0, 0]],
                    };
                  return {
                    before: "function Chat() {\n  return 'Olá';\n}\n",
                    after:
                      "function Chat() {\n  const message = 'Olá';\n  return message;\n}\n",
                    edits: [[1, 2, 1, 3]],
                  };
                case "review_message_preview":
                  return "Trechos do diff";
                case "review_message":
                  window.sent = params;
                  return "feat: atualiza botão da conversa";
                case "save_preferences":
                  window.saved = params.preferences;
                  return;
              }
            },
          };
        }, theme);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(server.resolvedUrls.local[0]);
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        for (const tab of ["Arquivos", "Alterações"]) {
          await button(tab).click();
          const empty = page.locator(".context .empty");
          assert.equal(await empty.locator("strong").innerText(), "Nenhum projeto aberto");
          await empty.locator("svg.lucide-folder-open").waitFor();
        }
        await button("Arquivos").click();
        await button("Exemplo").click();
        await button("Conversas").click();
        const input = page.getByLabel("Mensagem", { exact: true });
        await input.fill("Rascunho preservado");
        await button("Ocultar contexto").click();
        await button("Ver alterações").click();
        const file = page.locator(".reviewItem").first();
        await file.waitFor();
        assert.equal(await page.locator(".changeBar").count(), 1);
        // Only the file the agent did not edit carries the authorship warning.
        assert.equal(
          await page.getByText("Autoria incerta", { exact: true }).count(),
          1,
        );
        assert.equal(
          await page.locator('.reviewPanel option[value="103"]').count(),
          0,
        );
        assert.equal(
          await page.getByLabel("Pedido", { exact: true }).inputValue(),
          "91",
        );
        assert.ok(
          await page
            .locator(".reviewPanel")
            .evaluate((p) => p.scrollWidth <= p.clientWidth + 1),
        );
        if (process.env.SHOTS)
          await page
            .locator(".rightPanel")
            .screenshot({ path: "/tmp/review-" + theme + ".png" });
        await file.click();
        await page.locator(".diffCode").waitFor();
        assert.equal(
          await page.locator('.diffLine[data-tone="minus"]').count(),
          1,
        );
        assert.equal(
          await page.locator('.diffLine[data-tone="plus"]').count(),
          2,
        );
        assert.match(
          await page.locator(".diffCode").innerText(),
          /return message;/,
        );
        assert.deepEqual(await page.evaluate(() => window.diff), {
          project: 1,
          id: 91,
          index: 0,
        });
        if (process.env.SHOTS)
          await page
            .locator("dialog")
            .screenshot({ path: "/tmp/review-diff-" + theme + ".png" });
        await page.keyboard.press("Escape");
        assert.equal(await input.inputValue(), "Rascunho preservado");
        await button("Mensagem de commit").click();
        assert.equal(await page.evaluate(() => window.sent), undefined);
        await page.getByLabel("Agente para sugestão").selectOption("codex");
        await button("Gerar sugestão").click();
        await page.getByLabel("Mensagem sugerida").waitFor();
        assert.equal(await page.evaluate(() => window.sent.agent), "codex");
        await page.keyboard.press("Escape");

        assert.equal(
          await page
            .getByRole("button", { name: /Desfazer|Restaurar|Excluir arquivo/ })
            .count(),
          0,
        );
        const fits = async (selector) =>
          assert.ok(
            await page
              .locator(selector)
              .evaluateAll(
                (nodes) =>
                  nodes.length > 0 &&
                  nodes.every((el) => el.scrollWidth <= el.clientWidth + 1),
              ),
            selector,
          );
        await fits(".context, .reviewPanel, .reviewItem");
        await page.locator(".reviewItem").nth(1).click();
        await page.locator(".reviewSource pre").waitFor();
        await fits("dialog, .reviewSource, .reviewSource pre");
        await page.keyboard.press("Escape");
        await page.locator(".reviewItem").last().click();
        await page.locator(".reviewSource").waitFor();
        assert.equal(await button("Restaurar arquivo excluído").count(), 0);
        await page.keyboard.press("Escape");
        const history = page.getByLabel("Pedido", { exact: true });
        await history.selectOption("101");
        await page.getByText("HelloWorld.java", { exact: true }).waitFor();
        await history.selectOption("102");
        await page
          .getByText("ConversorTemperatura.java", { exact: true })
          .waitFor();
        assert.match(await page.locator(".reviewTitle").innerText(), /Celsius/);
        assert.equal(await page.locator(".reviewPanel input").count(), 0);
        assert.equal(await button("Mensagem de commit").count(), 0);
        assert.equal(await page.locator(".reviewPanel button").count(), 1);
        if (process.env.SHOTS)
          await page
            .locator(".rightPanel")
            .screenshot({ path: "/tmp/single-" + theme + ".png" });
        await file.click();
        await page.locator(".reviewSource .hljs-keyword").first().waitFor();
        assert.equal(await page.locator(".diffCode").count(), 0);
        assert.equal(await page.locator("dialog button").count(), 1);
        if (process.env.SHOTS)
          await page
            .locator("dialog")
            .screenshot({ path: "/tmp/java-" + theme + ".png" });
        await button("Fechar e voltar").click();
        await history.selectOption("104");
        await page
          .locator(".reviewItem")
          .filter({ hasText: "Arquivo modificado" })
          .click();
        const diff = page.locator(".diffCode");
        await diff.waitFor();
        await fits("dialog, .diffCode, .diffLine");
        if (theme === "light") {
          const long = diff
            .locator("code")
            .filter({ hasText: "x".repeat(400) });
          assert.ok(await long.evaluate((el) => el.clientHeight > 40));
        }
        assert.equal(await diff.locator(".diffLine").count(), 17);
        assert.equal(await diff.locator('[data-tone="plus"]').count(), 8);
        assert.equal(await diff.locator('[data-tone="minus"]').count(), 0);
        assert.ok(
          await diff.evaluate((el) => {
            const colors = ["keyword", "number", "title", "comment"].map(
              (c) =>
                getComputedStyle(
                  el.querySelector('[data-tone="plus"] .hljs-' + c),
                ).color,
            );
            return (
              new Set(colors).size === 4 &&
              [...el.querySelectorAll("code")].every(
                (line) => line.scrollWidth <= line.clientWidth + 1,
              )
            );
          }),
        );
        if (process.env.SHOTS)
          await page
            .locator("dialog")
            .screenshot({ path: "/tmp/conversor-" + theme + ".png" });
        await page.keyboard.press("Escape");
        const settings = () => button("Configurações").click();
        const toggle = page.getByRole("switch", { name: "Mostrar Alterações" });
        await settings();
        await toggle.click();
        await page.waitForFunction(() => window.saved?.hideChanges === true);
        assert.equal(await button("Alterações").count(), 0);
        assert.equal(await page.locator(".reviewPanel").count(), 0);
        assert.equal(
          await button("Arquivos").getAttribute("aria-pressed"),
          "true",
        );
        await button("Atividade").click();
        await page.locator(".context .repository").waitFor();
        await button("Conversas").click();
        await page.getByLabel("Mensagem", { exact: true }).waitFor();
        await page
          .getByText("Atualizei o botão da conversa.", { exact: false })
          .first()
          .waitFor();
        assert.equal(await page.locator(".changeBar").count(), 0);
        assert.equal(await button("Ver alterações").count(), 0);
        assert.equal(await button("Alterações").count(), 0);
        if (process.env.SHOTS)
          await page
            .locator(".rightPanel")
            .screenshot({ path: "/tmp/ro-hidden-" + theme + ".png" });
        await settings();
        await toggle.click();
        await page.waitForFunction(() => window.saved?.hideChanges === false);
        await button("Conversas").click();
        await button("Ver alterações").click();
        await file.click();
        await page.locator(".diffCode").waitFor();
        assert.equal(await button("Restaurar versão anterior").count(), 0);
        await page.keyboard.press("Escape");
        await button("Git").click();
        const notice = page.getByText("Sem repositório Git", { exact: true });
        await notice.waitFor();
        await page.mouse.move(0, 0);
        assert.equal(await page.locator(".explorer .treeTitle").count(), 0);
        assert.equal(
          await page.locator(".gitNotice .truncate").innerText(),
          "Exemplo",
        );
        assert.equal(await page.locator(".gitNotice > svg").count(), 1);
        await fits(".gitNotice");

        await button("Escolher repositório").waitFor();
        assert.equal(await page.locator(".gitPicker select").count(), 0);
        if (process.env.SHOTS)
          await page
            .locator(".rightPanel")
            .screenshot({ path: "/tmp/git-empty-" + theme + ".png" });
        if (process.env.SHOTS)
          await page
            .locator(".gitNotice")
            .screenshot({ path: "/tmp/git-row-" + theme + ".png" });
        await button("Escolher repositório").focus();
        assert.equal(
          await page
            .locator(".gitTools")
            .evaluate((el) => getComputedStyle(el).opacity),
          "1",
        );
        await fits(".gitNotice");
        await page.evaluate(
          () => (window.repos = [{ path: "app", branch: "main" }]),
        );
        await button("Atualizar").click();
        await page.getByText("Git apenas em subpastas").waitFor();
        await page.getByText("Nenhuma alteração.").waitFor();
        await page.evaluate(
          () => (window.repos = [{ path: "", branch: "main" }]),
        );
        await button("Atualizar").click();
        await page.getByText("Nenhuma alteração.").waitFor();
        assert.equal(await notice.count(), 0);
        await page.evaluate(() => (window.gitError = true));
        await button("Atualizar").click();
        await page.locator(".explorer [role=alert]").waitFor();
        assert.equal(await notice.count(), 0);
        console.log(engine.name(), theme, "ok");
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
