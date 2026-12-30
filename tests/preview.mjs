import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";

const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({ headless: true });
const server = await preview({
  preview: { host: "127.0.0.1", port: 4179, strictPort: false },
});
const url = server.resolvedUrls.local[0];
try {
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      locale: "pt-BR",
      viewport: { width: 850, height: 830 },
    });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => console.log("ERROR", e));
    await page.addInitScript((theme) => {
      const files = {
        "README.md":
          '# Guia do projeto\n\nEste documento explica **como executar** o sistema e configurar o ambiente de desenvolvimento. Use `npm run dev` para começar.\n\n## Configuração\n\n- Verifique as dependências.\n- Inicie o servidor.\n\n> Mantenha o arquivo de configuração local.\n\n```js\nconst projeto = "BÓRAX";\nconsole.log(projeto);\n```\n\n| Chave | Valor |\n|---|---|\n| Nome | ' +
          "W".repeat(300) +
          " |\n\n[https://example.com/" +
          "X".repeat(500) +
          "](https://example.com)\n\n`" +
          "W".repeat(450) +
          "`",
        "index.php":
          '<?php\nnamespace App;\n\nclass Projeto {\n  public function carregar(string $nome): string {\n    // Carrega o projeto\n    return "Olá, " . $nome;\n  }\n}\n',
        "app.js":
          'const nome = "Estúdio";\nfunction mostrar() {\n  console.log(nome, 42);\n}\n// ' +
          "Z".repeat(1200),
        "longo.js": 'const projeto = "Teste";\n'.repeat(4001),
      };
      files["linhas.txt"] = "um\r\ndois\r\n";
      files["vazio.txt"] = "";
      const handlers = new Map();
      window.disk = files;
      window.agentAppend = () => {
        files["novo.ts"] += " // agente";
        handlers.get("files-change")({ payload: 1 });
      };
      window.simulateAgentEdit = () => {
        files["novo.ts"] = "export {}";
        files["README.md"] = "# Revisão do agente";
        handlers.get("files-change")({ payload: 1 });
      };
      window.__TAURI_INTERNALS__ = {
        transformCallback: (handler) => handler,
        invoke: async (cmd, params) => {
          if (cmd === "plugin:event|listen") {
            handlers.set(params.event, params.handler);
            return handlers.size;
          }
          // The first activation is the startup restore (ADR 086): failing it, as for a missing folder,
          // keeps Conversas without a project for the checks below.
          if (cmd === "activate_project" && !window.restoreSkipped) {
            window.restoreSkipped = true;
            throw "Pasta indisponível";
          }
          if (cmd === "get_preferences")
            return {
              theme,
              density: "balanced",
              left: { width: 224, visible: true },
              right: { width: 258, visible: true },
            };
          if (cmd === "list_projects")
            return [{ id: 1, name: "Exemplo", path: "/test", favorite: false }];
          if (cmd === "list_files")
            return {
              items: Object.keys(files).map((name) => ({
                name,
                path: name,
                folder: false,
              })),
            };
          if (cmd === "read_file") return files[params.path];
          if (cmd === "save_file") {
            if (params.id !== 1 || files[params.path] !== params.original)
              throw "Versão divergente";
            files[params.path] = params.content;
          }
        },
      };
    }, theme);
    await page.goto(url);
    // Sem projeto aberto, Conversas só leva a Projetos (ADR 093).
    await page.locator("nav").getByText("Conversas", { exact: true }).click();
    await page.getByText("Abra um projeto para conversar").waitFor();
    await page.getByRole("button", { name: "Ir para Projetos", exact: true }).click();
    await page.getByRole("heading", { name: "Projetos", exact: true }).waitFor();
    await page.locator("nav").getByText("Início", { exact: true }).click();
    await page.getByRole("button", { name: /Ver informações do projeto/ }).click();
    for (const file of ["README.md", "index.php", "app.js", "longo.js"]) {
      await page.getByRole("button", { name: file, exact: true }).click();
      await page.locator(".filePath").filter({ hasText: file }).waitFor();
      await page.locator(".hljs-keyword").first().waitFor();
      for (const width of [850, 1250]) {
        await page.setViewportSize({ width, height: 830 });
        const info = await page.evaluate(() => {
          const sizes = [
            ...document.querySelectorAll(
              "main section,.preview,pre,.reading,.tableFrame,.codeBlock",
            ),
          ].map((x) => x.scrollWidth - x.clientWidth);
          const colors = [
            ".preview",
            ".hljs-string",
            ".hljs-keyword",
            ".hljs-variable",
          ].map((s) =>
            document.querySelector(s)
              ? getComputedStyle(document.querySelector(s)).color
              : "",
          );
          return { overflow: Math.max(...sizes), colors };
        });
        console.log(theme, file, width, info.overflow, info.colors.join(" / "));
        assert.equal(info.overflow, 0);
        assert.ok(
          info.colors[1] &&
            info.colors[2] &&
            new Set(info.colors.slice(0, 3)).size === 3,
        );
        if (file === "index.php")
          assert.ok(info.colors[3] && info.colors[3] !== info.colors[0]);
        if (file === "longo.js") {
          await page
            .locator(".preview .cm-scroller")
            .evaluate((el) => (el.scrollTop = el.scrollHeight));
          await page
            .locator(".cm-lineNumbers .cm-gutterElement", { hasText: /^4001$/ })
            .waitFor();
          await page
            .locator(".cm-line", { hasText: "const projeto" })
            .last()
            .locator(".hljs-keyword")
            .waitFor();
        }
      }
      if (file === "index.php" || file === "app.js") {
        const appearance = (block, text) => page.evaluate(([block, text]) => {
          const root = document.querySelector(block);
          const font = getComputedStyle(root.querySelector(text));
          const tokens = ["keyword", "string", "variable", "title", "comment", "number"];
          return {
            background: getComputedStyle(root).backgroundColor,
            color: font.color,
            type: [font.fontFamily, font.fontSize, font.lineHeight],
            tokens: tokens.map((name) => {
              const el = root.querySelector(".hljs-" + name);
              if (!el) return null;
              const style = getComputedStyle(el);
              return [style.color, style.fontWeight, style.fontStyle];
            }),
          };
        }, [block, text]);
        // O visualizador de código é o mesmo editor, só leitura, com números de linha.
        await page.locator(".cm-lineNumbers").waitFor();
        assert.equal(
          await page.locator(".cm-content").getAttribute("aria-readonly"),
          "true",
        );
        const reading = await appearance(".cm-editor", ".cm-scroller");
        await page.locator(".fileActions").getByText("Editar").click();
        await page.locator(".cm-content .hljs-keyword").first().waitFor();
        const editing = await appearance(".cm-editor", ".cm-scroller");
        assert.deepEqual(editing, reading, theme + " " + file);
        if (file === "app.js") {
          await page.keyboard.press("ControlOrMeta+ArrowDown");
          await page.keyboard.insertText("\n// teste de cor");
          await page.locator(".cm-content .hljs-comment").filter({hasText:"teste de cor"}).waitFor();
          await page.keyboard.press("ControlOrMeta+z");
          await page.locator(".fileDirty").waitFor({state:"detached"});
        }
        await page.locator(".fileActions").getByText("Concluir").click();
      }
    }
    await page.getByRole("button", { name: "README.md", exact: true }).click();
    await page.getByRole("button", { name: "Código-fonte" }).click();
    await page.evaluate(() => window.simulateAgentEdit());
    await page.getByRole("button", { name: "novo.ts", exact: true }).waitFor();
    await page.locator(".preview pre").filter({ hasText: "Revisão do agente" }).waitFor();
    const previewPane = page.locator(".preview");
    assert.deepEqual(await previewPane.locator(".actions button").evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent.trim()),
    ), [
      "Editar", "Fechar arquivo",
    ]);
    await previewPane.getByRole("button", { name: "Fechar arquivo" }).click();
    await previewPane.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "novo.ts", exact: true }).click();
    await previewPane.getByText("Exemplo / novo.ts", { exact: true }).waitFor();
    const action = (name) => previewPane.locator(".fileActions").getByRole("button", {name, exact:true});
    const editor = page.locator(".cm-content");
    const prompt = page.getByRole("dialog");
    const disk = () => page.evaluate(() => window.disk["novo.ts"]);
    await action("Editar").click();
    await editor.waitFor();
    await page.keyboard.press("ControlOrMeta+ArrowRight");
    await page.keyboard.insertText(" // manual");
    await page.keyboard.press("ControlOrMeta+s");
    await previewPane.getByText(/· Salvo/).waitFor();
    assert.equal(await disk(), "export {} // manual");
    await page.evaluate(() => window.agentAppend());
    await editor.filter({hasText: "manual // agente"}).waitFor();
    await page.keyboard.press("ControlOrMeta+ArrowRight");
    await page.keyboard.insertText(" rascunho");
    await page.getByRole("button", { name: "Atualizar", exact: true }).first().click();
    await page.evaluate(() => window.agentAppend());
    await page.locator(".fileConflict").waitFor();
    assert.ok(await action("Salvar").isDisabled());
    assert.ok((await editor.innerText()).includes("rascunho"));
    await action("Fechar arquivo").click();
    await prompt.getByText("Cancelar").click();
    await previewPane.getByText("Recarregar do disco").click();
    await prompt.getByRole("button",{name:"Descartar", exact:true}).click();
    await editor.filter({hasText: "agente // agente"}).waitFor();
    await page.keyboard.press("ControlOrMeta+ArrowRight");
    await page.keyboard.insertText(" final");
    await page.getByRole("button", {name:"README.md",exact:true}).click();
    await prompt.getByRole("button",{name:"Salvar",exact:true}).click();
    await previewPane.getByText("Exemplo / README.md").waitFor();
    assert.equal(await disk(), "export {} // manual // agente // agente final");
    await action("Editar").click();
    await editor.waitFor();
    await page.keyboard.insertText("teste");
    await page.locator("nav").getByText("Conversas", {exact:true}).click();
    await prompt.getByText("Cancelar").click();
    await editor.filter({hasText:"teste"}).waitFor();
    await action("Cancelar").click();
    await prompt.getByRole("button",{name:"Descartar", exact:true}).click();
    await previewPane.getByRole("heading", {name:"Revisão do agente"}).waitFor();
    await page.getByRole("button", { name:"linhas.txt", exact:true }).click();
    await action("Editar").click();
    await editor.waitFor();
    await page.keyboard.insertText("abc");
    await page.keyboard.press("ControlOrMeta+z");
    await page.locator(".fileDirty").waitFor({state:"detached"});
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await page.locator(".fileDirty").waitFor();
    await page.keyboard.press("ControlOrMeta+f");
    await page.locator(".cm-search").waitFor();
    await page.keyboard.press("Escape");
    await action("Salvar").click();
    await previewPane.getByText(/· Salvo/).waitFor();
    assert.equal(await page.evaluate(() => window.disk["linhas.txt"]), "abcum\r\ndois\r\n");
    await page.getByRole("button", { name:"vazio.txt", exact:true }).click();
    await action("Editar").click();
    await editor.waitFor();
    await page.keyboard.insertText("Olá");
    await page.evaluate(() => {window.disk["vazio.txt"] = "mudou sem aviso";});
    await action("Salvar").click();
    await page.locator(".fileConflict").waitFor();
    await editor.filter({hasText:"Olá"}).waitFor();
    assert.equal(await page.evaluate(() => window.disk["vazio.txt"]), "mudou sem aviso");
    await page.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
