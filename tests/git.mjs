// Página Git no navegador, com IPC simulado. Não toca em repositórios.
import { preview } from "vite";
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";

const server = await preview({
  preview: { host: "127.0.0.1", port: 4211, strictPort: false },
});
const url = server.resolvedUrls.local[0];
const shots = process.env.SHOTS;

function mock(theme) {
  const now = Math.floor(Date.now() / 1000);
  const base = {
    local: true,
    remote: null,
    tip: "a1",
    author: "Ana Lima",
    subject: "",
    ahead: 2,
    behind: 0,
    unpushed: 0,
    incoming: 0,
    within: [],
    subjects: [],
    copy: null,
    elsewhere: false,
  };
  const task = (id, title, key, status) => ({
    id,
    version: 1,
    session: null,
    time: [],
    body: {
      title,
      notes: "",
      planned: "",
      due: "",
      done: false,
      steps: [],
      jira: key
        ? {
            key,
            status,
            kind: "História",
            url: "https://example.org/" + key,
            updated: "1",
            synced: new Date().toISOString(),
            assignee: "",
            server: 1,
            account: "a",
            cloud: "c",
            issue: key,
            completed: false,
          }
        : null,
    },
  });
  const before =
    "export function login(user: string) {\n  const token = read(user);\n  return token;\n}\n";
  const after =
    'export function login(user: string) {\n  const token = read(user);\n  if (!token) return redirect("/entrar");\n  return token;\n}\n';
  const branches = [
    {
      ...base,
      name: "feature/ME-142-corrigir-login",
      at: now - 3600,
      unpushed: 0,
      subjects: ["ME-142 Ajusta retorno"],
    },
    {
      ...base,
      name: "feature/ME-150-exportar-relatorio",
      at: now - 90000,
      remote: "origin/feature/ME-150-exportar-relatorio",
      within: ["develop"],
      ahead: 4,
    },
    {
      ...base,
      name: "boas-vindas-textos",
      at: now - 8 * 86400,
      remote: "origin/boas-vindas-textos",
      unpushed: 1,
      author: "João Silva",
    },
    {
      ...base,
      name: "feature/ME-120-menu",
      at: now - 20 * 86400,
      remote: "origin/feature/ME-120-menu",
      tip: "m1",
      within: ["develop"],
      ahead: 1,
    },
    { ...base, name: "main", at: now - 7200, remote: "origin/main", ahead: 0 },
    {
      ...base,
      name: "develop",
      at: now - 7200,
      remote: "origin/develop",
      ahead: 9,
    },
  ];
  window.calls = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    transformCallback: (f) => f,
    invoke: async (cmd, p) => {
      window.calls.push([cmd, p]);
      switch (cmd) {
        case "get_preferences":
          return {
            theme,
            density: "balanced",
            left: { width: 218, visible: true },
            right: { width: 280, visible: window.innerWidth > 1300 },
          };
        case "list_projects":
          return [
            {
              id: 1,
              name: "Trilhas Demo",
              path: "/projetos/trilhas",
              favorite: true,
            },
          ];
        case "detect_git":
          return [{ path: "", branch: "x" }];
        case "list_tasks":
          return [
            task(
              1,
              "Corrigir retorno do login com Google",
              "ME-142",
              "Em andamento",
            ),
            task(
              2,
              "Exportar relatório de frequência",
              "ME-150",
              "Em homologação",
            ),
            task(3, "Revisar textos de boas-vindas"),
            task(
              4,
              "Criar testes de recuperação de senha",
              "ME-160",
              "A fazer",
            ),
            task(5, "Reorganizar o menu lateral", "ME-120", "Concluído"),
          ];
        case "git_links":
          return { tasks: {}, bases: {} };
        case "git_branches":
          return {
            current: branches[0].name,
            base: "main",
            bases: ["main", "develop"],
            remote: "origin",
            web: "https://github.com/demo/trilhas",
            branches,
            limited: false,
          };
        case "git_pulls":
          return {
            state: "ok",
            items: [
              {
                number: 31,
                title: "ME-150 Exportar relatório",
                url: "https://github.com/demo/trilhas/pull/31",
                state: "OPEN",
                draft: false,
                branch: branches[1].name,
                tip: "a1",
                base: "main",
                author: "ana",
                passed: 4,
                failed: 0,
                pending: 1,
              },
              {
                number: 27,
                title: "ME-120 Menu",
                url: "https://github.com/demo/trilhas/pull/27",
                state: "MERGED",
                draft: false,
                branch: branches[3].name,
                tip: "m1",
                base: "main",
                author: "ana",
                passed: 5,
                failed: 0,
                pending: 0,
              },
            ],
          };
        case "git_overview":
          return {
            branch: branches[0].name,
            history: "",
            changes: [
              { status: " M", path: "src/auth/login.ts" },
              {
                status: "??",
                path: "src/auth/redirect/com/um/caminho/bem/longo/redirect.ts",
              },
              { status: " D", path: "src/old.ts" },
              { status: "??", path: ".env.local" },
            ],
          };
        case "git_file":
          return { before, after, edits: [[2, 2, 2, 3]] };
        case "git_log":
          return Array.from({ length: 9 }, (_, i) => ({
            id: String(i).repeat(40),
            at: now - i * 30000,
            author: i % 2 ? "João Silva" : "Ana Lima",
            subject: [
              "ME-142 Ajusta retorno do login",
              "Junta a branch develop",
              "ME-150 Exporta em CSV",
            ][i % 3],
            refs: i ? [] : [branches[0].name, "origin/main"],
            merge: i % 3 === 1,
          }));
        case "git_commit_detail":
          return {
            message:
              "ME-142 Ajusta retorno do login\n\nEvita a tela em branco.",
            author: "Ana Lima",
            at: now,
            files: [
              { path: "src/auth/login.ts", status: "M", added: 1, removed: 0 },
            ],
            conversations: [
              {
                session: 5,
                agent: "claude",
                title: "Corrigir o retorno do Google",
                files: 1,
              },
            ],
          };
        case "git_ai_preview":
          return "Arquivo src/auth/login.ts\n+  if (!token)";
        case "git_ai":
          return "Trata login sem token";
        case "list_sessions":
        case "agent_models":
        case "get_turns":
        case "mcp_servers":
        case "mcp_chat":
        case "jira_agent_tools":
        case "list_reviews":
          return [];
        case "list_files":
          return { items: [], limited: false, unreadable: 0 };
        case "agent_status":
          return ["claude", "codex"].map((agent) => ({
            agent,
            installed: true,
            authenticated: true,
            state: "ready",
          }));
        case "mcp_connections":
          return { at: 1, entries: [], error: null };
        default:
          return null;
      }
    },
  };
}

async function scenario(engine, theme, width) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ locale: "pt-BR", viewport: { width, height: 900 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(mock, theme);
    await page.goto(url);
    const button = (name, exact = true) =>
      page.getByRole("button", { name, exact });
    const shot = (name) =>
      shots && engine === chromium
        ? page.screenshot({ path: `${shots}/git-${name}-${theme}.png` })
        : undefined;
    const fits = async () =>
      assert.deepEqual(
        await page.evaluate(() => {
          const root = document.querySelector(".gitPage");
          const edge = root.getBoundingClientRect().right + 1;
          return [
            ...root.querySelectorAll(
              "button,select,input,strong,.gitTrack,.gitCard",
            ),
          ]
            .filter(
              (e) => e.offsetParent && e.getBoundingClientRect().right > edge,
            )
            .map((e) => e.className + e.textContent.slice(0, 40));
        }),
        [],
      );
    await page
      .locator("#nav-development")
      .getByRole("button", { name: "Versionamento Git", exact: true })
      .click();
    await page.getByRole("region", { name: "ME-142" }).waitFor();
    await page
      .getByText("Em revisão no pull request nº 31.", { exact: false })
      .waitFor();
    // Já subiu pelo GitHub: fica fora de "Falta subir".
    assert.equal(await page.getByRole("region", { name: "ME-120" }).count(), 0);
    await fits();
    await shot("branches");
    const find = page.getByLabel("Encontrar a branch de uma tarefa");
    await find.fill("Pessoal, sobe por favor o menu lateral");
    await page.getByText("Tudo desta branch já está na main.").waitFor();
    assert.equal(await page.locator(".gitCard").count(), 1);
    await find.fill("ME-160");
    await button("Criar branch").click();
    assert.equal(
      await page.getByLabel("Nome", { exact: true }).inputValue(),
      "feature/ME-160-criar-testes-de-recuperacao-de-senha",
    );
    await shot("nova");
    await page.keyboard.press("Escape");
    await find.fill("");
    await page
      .getByLabel("Mais ações de feature/ME-150-exportar-relatorio")
      .click();
    // O último item precisa estar visível e clicável, não cortado pelo cartão.
    const last = button("Abrir cópia para um agente");
    await last.scrollIntoViewIfNeeded();
    assert.ok(
      await last.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.bottom - 4);
        return (
          el.contains(hit) &&
          el.closest(".gitMenu > div").getBoundingClientRect().height > 100
        );
      }),
    );
    assert.equal(
      await page
        .locator(".gitCard")
        .first()
        .evaluate((el) => getComputedStyle(el).overflow),
      "visible",
    );
    await shot("menu");
    await button("Abrir cópia para um agente").click();
    await page.getByText("O agente trabalha nela", { exact: false }).waitFor();
    await button("Cancelar").click();
    await button("Alterações 4", false).last().click();
    await page.locator(".gitDiff .diffCode").waitFor();
    assert.equal(
      await page.getByLabel("Incluir .env.local").isChecked(),
      false,
    );
    await button("Sugerir mensagem").click();
    await button("Pedir ao agente").click();
    await button("Usar este texto").click();
    await fits();
    await shot("alteracoes");
    await button("Fazer commit de 3 arquivos").click();
    await page.getByText("ME-142 Trata login sem token").waitFor();
    await button("Fazer commit").last().click();
    await page.getByText("Commit feito.").waitFor();
    await button("Histórico").click();
    await page.getByText("Conversas que mexeram nestes arquivos").waitFor();
    await page.locator(".gitDiff .diffCode").waitFor();
    await fits();
    await shot("historico");
    await button("Pull requests").click();
    await page.getByText("1 verificação em andamento").waitFor();
    await fits();
    await shot("pulls");
    const writes = await page.evaluate(() =>
      window.calls
        .map(([c]) => c)
        .filter((c) =>
          /^git_(push|commit|switch|create|copy|sync|pull_create)$/.test(c),
        ),
    );
    assert.deepEqual(
      writes,
      ["git_commit"],
      "Só o commit confirmado altera o repositório",
    );
    // A tarefa mostra a branch e leva de volta à busca.
    await button("Tarefas").click();
    await page
      .getByText("Corrigir retorno do login com Google")
      .first()
      .click();
    await page.locator(".taskBranches button").first().click();
    await page.getByRole("region", { name: "ME-142" }).waitFor();
    assert.equal(await find.inputValue(), "ME-142");
    assert.deepEqual(errors, []);
    console.log(engine.name(), theme, width, "ok");
  } finally {
    await browser.close();
  }
}
try {
  await Promise.all([
    scenario(chromium, "dark", 1440),
    scenario(chromium, "light", 900),
    scenario(webkit, "dark", 900),
    scenario(webkit, "light", 1440),
  ]);
} finally {
  await server.close();
}
