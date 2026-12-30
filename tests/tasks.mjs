import { preview } from "vite";
import { webkit, chromium } from "playwright";
import assert from "node:assert/strict";
const source = process.env.JIRA_SOURCE ?? "borax";
assert.ok(["borax", "claude", "codex"].includes(source));
const id = { borax: 8, claude: -4503599627370497, codex: -4503599627370498 }[source];
const shots = !process.env.NO_SHOTS && source === "borax";
const server = await preview({ preview: { host: "127.0.0.1", port: 4198 } });
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        locale: "pt-BR",
        viewport: { width: 1360, height: 900 },
      });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (e) => console.error(e));
      await page.addInitScript(({ source, id: serverId }) => {
        const date = (offset = 0) => {
          const d = new Date();
          d.setDate(d.getDate() + offset);
          return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 10);
        };
        const tasks = [
          "Corrigir autenticação com Google",
          "Ajustar a navegação em telas pequenas",
          "Testar o retorno do login em janela privada",
          "Validar cadastro de estudantes",
          "Revisar documentação da API",
          "Criar testes de recuperação de senha",
          "Atualizar dependências",
          "Revisar textos de boas-vindas",
        ].map((title, i) => ({
          id: i + 1,
          version: 1,
          session: i < 3 ? i + 1 : null,
          body: {
            title,
            planned: date(i < 5 ? 0 : 1),
            due: date(2),
            done: i > 5,
            notes: i
              ? ""
              : "A sessão expira ao retornar do Google. Verificar o redirecionamento e validar o acesso em uma janela privada.",
            steps: (i === 0
              ? [
                  "Reproduzir o erro de login",
                  "Revisar o redirecionamento",
                  "Testar uma nova sessão",
                ]
              : []
            ).map((text, k) => ({ text, done: k === 0 })),
            jira: [0, 2, 3].includes(i)
              ? {
                  key: "ME-" + (142 + i),
                  kind: i === 2 ? "Subtarefa" : "História",
                  parent: i === 2 ? "ME-142" : "",
                  children: i === 0 ? ["ME-144"] : [],
                  subtask: i === 2,
                  completed: false,
                  reporter: i === 0 ? "Luiza Silva" : "Carlos Souza",
                  assignee: i === 0 ? "Ana Lima" : i === 2 ? "João Silva" : "",
                  avatar:
                    i === 2
                      ? "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net/user/48"
                      : "",
                  issue: String(i + 1),
                  server: serverId,
                  account: "user",
                  cloud: "cloud",
                  url: "https://example.org/browse/ME-" + (142 + i),
                  status: "Em andamento",
                  updated: "1",
                  synced: new Date().toISOString(),
                }
              : null,
          },
        }));
        const sessions = tasks.slice(0, 3).map((t, i) => ({
          id: t.id,
          title: t.body.title,
          agent: i === 1 ? "codex" : "claude",
          status: ["done", "done", "running"][i],
        }));
        window.startup = [];
        window.__TAURI_INTERNALS__ = {
          transformCallback: (f) => f,
          invoke: async (cmd, p) => {
            switch (cmd) {
              case "get_preferences":
                return {
                  theme: "dark",
                  density: "balanced",
                  left: { width: 218, visible: true },
                  right: { width: 304, visible: true },
                };
              case "list_projects":
                return [
                  {
                    id: 1,
                    name: "Trilhas Demo",
                    path: "/projetos/trilhas-demo",
                    favorite: true,
                  },
                ];
              case "list_files":
                return { items: [] };
              case "jira_avatar":
                return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
              case "task_time":
                tasks.find((t) => t.id === p.task).time = [p];
                return;
              case "list_tasks":
                return structuredClone(tasks);
              case "list_sessions":
                return sessions;
              case "agent_status":
                return ["claude", "codex"].map((agent) => ({
                  agent,
                  installed: true,
                  authenticated: true,
                }));
              case "agent_models":
              case "get_turns":
                return [];
              case "mcp_resume":
                window.startup.push("resume:" + p.project);
                return;
              case "mcp_servers":
                window.startup.push("servers");
                return [];
              case "mcp_connections":
                if (p.refresh) window.startup.push(p.agent + ":" + p.project);
                return { at: p.refresh ? 1 : 0, entries: [], error: null };
              case "mcp_chat":
              case "jira_agent_tools":
                window.startup.push(cmd + ":" + p.agent);
                if (window.jiraOffline) return [];
                if (cmd === "mcp_chat" ? source !== "borax" : source !== p.agent) return [];
                return [
                  "atlassianUserInfo",
                  "getAccessibleAtlassianResources",
                  "executeRead",
                  "searchJiraIssuesUsingJql",
                  "getJiraIssue",
                  "addCommentToJiraIssue",
                  "createJiraIssue",
                  "getTransitionsForJiraIssue",
                  "transitionJiraIssue",
                ].map((key) => ({
                  key,
                  id: serverId,
                  server: "Jira · Demonstração",
                  schema: {
                    properties: {
                      view: {},
                      projectKey: {},
                      issueTypeName: {},
                      parentIssueIdOrKey: {},
                      transitionId: {},
                    },
                  },
                  kind: "tools",
                }));
              case "jira_binding":
                return window.jiraLink ?? null;
              case "jira_apply":
                if (p.items.length !== 2) throw Error("Falta a segunda página");
                window.jiraLink = p.binding;
                window.syncs = (window.syncs ?? 0) + 1;
                return;
              case "jira_read":
              case "mcp_execute": {
                if (p.op.id !== serverId || (source !== "borax" && p.op.agent !== source))
                  throw Error("Origem incorreta");
                if (
                  [
                    "addCommentToJiraIssue",
                    "createJiraIssue",
                    "transitionJiraIssue",
                  ].includes(p.op.key) !==
                  (cmd === "mcp_execute")
                )
                  throw Error("Confirmação incorreta");
                if (
                  p.op.key === "executeRead" &&
                  (p.op.args.name !== "listJiraProjects" ||
                    p.op.args.cloudId !== "cloud")
                )
                  throw Error("Consulta inválida");
                if (
                  p.op.key === "searchJiraIssuesUsingJql" &&
                  !p.op.args.jql.includes('project = "ME"')
                )
                  throw Error("Projeto incorreto");
                if (
                  ["getJiraIssue", "searchJiraIssuesUsingJql"].includes(
                    p.op.key,
                  ) &&
                  (!p.op.args.fields.includes("reporter") ||
                    p.op.args.view !== "full")
                )
                  throw Error("Faltam pessoas");
                if (p.op.key === "searchJiraIssuesUsingJql" && !window.failedOnce && !window.jiraLink) {
                  window.failedOnce = true;
                  throw Error("Falha simulada");
                }
                if (p.op.key === "searchJiraIssuesUsingJql")
                  (window.jqls ??= []).push(p.op.args.jql);
                if (p.op.key === "createJiraIssue") window.created = p.op.args;
                if (
                  p.op.key === "transitionJiraIssue" &&
                  p.op.args.transitionId === "2"
                )
                  window.moved = true;
                const issue = {
                  id: "1",
                  key: "ME-142",
                  fields: {
                    summary: tasks[0].body.title,
                    updated: "1",
                    status: {
                      name: window.moved ? "Em revisão" : "Em andamento",
                      statusCategory: { key: "indeterminate" },
                    },
                    issuetype: { name: "História" },
                    assignee: {
                      accountId: "colega:1",
                      displayName: "Equipe de produto",
                    },
                  },
                };
                const data = {
                  atlassianUserInfo: { accountId: "user" },
                  getAccessibleAtlassianResources: {
                    resources: [
                      {
                        cloudId: "cloud",
                        url: "https://example.org",
                        products: [{ id: "jira" }],
                      },
                    ],
                  },
                  executeRead: {
                    values: [
                      { key: "ME", name: "Trilhas Demo" },
                      { key: "EDU", name: "Educação" },
                      { key: "APP", name: "Aplicativo móvel" },
                    ],
                    isLast: true,
                    startAt: 0,
                  },
                  searchJiraIssuesUsingJql: p.op.args.nextPageToken
                    ? {
                        issues: [{ ...issue, id: "2", key: "ME-143" }],
                        isLast: true,
                      }
                    : { issues: [issue], nextPageToken: "two", isLast: false },
                  getJiraIssue: issue,
                  getTransitionsForJiraIssue: {
                    transitions: [{ id: "2", name: "Em revisão" }],
                  },
                  addCommentToJiraIssue: { id: "99" },
                  createJiraIssue: { key: "ME-999" },
                  transitionJiraIssue: { success: true },
                };
                if (p.op.key === "searchJiraIssuesUsingJql" && source !== "borax") {
                  const { issues, isLast, nextPageToken } = data[p.op.key];
                  if (p.op.args.nextPageToken && p.op.args.nextPageToken !== "two")
                    throw Error("Cursor incorreto");
                  return {
                    structuredContent: {
                      issues: {
                        nodes: source === "claude" ? issues.map(({key}) => ({key})) : issues,
                        pageInfo: { hasNextPage: !isLast, endCursor: nextPageToken ?? null },
                      },
                    },
                    content: source === "claude"
                      ? [{ type: "text", text: JSON.stringify({ issues }) }]
                      : [],
                  };
                }
                return {
                  isError: false,
                  content: [
                    {
                      type: "text",
                      text: JSON.stringify({ data: data[p.op.key] }),
                    },
                  ],
                };
              }
              case "save_task": {
                const t = tasks.find((t) => t.id === p.link?.id);
                if (t) {
                  t.body = p.body;
                  t.version++;
                  return t.id;
                }
                tasks.push({
                  body: p.body,
                  id: tasks.length + 1,
                  version: 1,
                  session: null,
                });
                return tasks.length;
              }
              case "send_message":
                window.sent = p;
                return 9;
            }
          },
        };
      }, { source, id });
      await page.goto(server.resolvedUrls.local[0]);
      // Ainda no Início, antes de visitar MCP ou Tarefas.
      await page.waitForFunction((origin) =>
        ["resume:1", "servers", "claude:1", "codex:1",
          origin === "borax" ? "mcp_chat:claude" : "jira_agent_tools:" + origin,
        ].every((item) => window.startup.includes(item)), source, { timeout: 20000 });
      const btn = (name) => page.getByRole("button", { name, exact: true });
      await page
        .locator("nav")
        .getByText("Tarefas", { exact: true })
        .click({ timeout: 20000 });
      // Sem projeto aberto, Tarefas leva a Projetos (ADR 093).
      if (await page.getByText("Abra um projeto para ver as tarefas").isVisible()) {
        await btn("Ir para Projetos").click();
        await page.locator(".projectInfo").first().click();
        await page.locator("nav").getByText("Tarefas", { exact: true }).click();
      }
      await page.locator(".taskDetail h3").waitFor();
      // A presença de tarefas salvas não constitui uma conexão MCP.
      const jiraButton = btn("Jira");
      await jiraButton.locator(".mcpLogo svg path").waitFor();
      assert.equal(
        (await jiraButton.boundingBox()).height,
        (await btn("Nova tarefa").boundingBox()).height,
        "Jira e Nova tarefa devem ter a mesma altura",
      );
      await page.evaluate(() => {
        window.jiraOffline = true;
        window.dispatchEvent(new Event("focus"));
      });
      await jiraButton.waitFor({ state: "detached" });
      assert.ok(await btn("Nova tarefa").isVisible());
      await page.evaluate(() => {
        window.jiraOffline = false;
        window.dispatchEvent(new Event("focus"));
      });
      await jiraButton.waitFor();
      await page
        .locator(".taskSelect .jiraPerson")
        .getByText("Ana Lima")
        .waitFor();
      await page
        .locator(".taskSelect .jiraPerson")
        .getByText("Sem responsável")
        .waitFor();
      assert.equal(
        await page
          .locator(".jiraOwner [data-role=assignee] .jiraPortrait")
          .innerText(),
        "AL",
      );
      await page
        .locator(".jiraTree .jiraPortrait img")
        .evaluate((img) => img.decode());
      await page
        .locator(".jiraPortrait img")
        .evaluateAll((images) =>
          images.forEach((img) => img.dispatchEvent(new Event("error"))),
        );
      await page
        .locator(".jiraTree .jiraPortrait")
        .filter({ hasText: "JS" })
        .waitFor();
      assert.equal(
        await page
          .locator(".jiraOwner [data-role=reporter] .jiraPortrait")
          .innerText(),
        "LS",
      );
      await page.locator(".jiraOwner").getByText("Reportado por").waitFor();
      await page.locator(".jiraOwner").getByText("Atribuído a").waitFor();
      const story = page
        .locator(".taskSelect")
        .filter({ hasText: "ME-142" })
        .first();
      assert.match(
        await story.locator(".taskAgent").innerText(),
        /Claude\s*Aguardando revisão/,
      );
      assert.equal(await story.locator(":scope > em").count(), 0);
      assert.equal(
        await story.locator(":scope > .jiraState").innerText(),
        "Em andamento",
      );
      assert.equal(
        await page.locator(".taskAgent em[data-state=running]").innerText(),
        "Em execução",
      );
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      if (shots && engine === chromium)
        await page.screenshot({ path: "docs/preview/tarefas.png" });
      const tools = page.locator(".taskTools");
      const search = tools.getByLabel("Buscar tarefas");
      const originFilter = tools.getByLabel("Origem");
      await originFilter.selectOption("Jira");
      await search.fill("303");
      for (const width of [1360, 850]) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await tools.evaluate((el) =>
          Array.from(el.children).map((child) => {
            const { height, top, width } = child.getBoundingClientRect();
            return { height, top, width };
          }),
        );
        // Busca, status, tipo, épico (com Jira vinculado), origem, agente e atualizar.
        assert.ok(dimensions.length >= 6);
        assert.ok(dimensions.every((d) => d.height === 36));
        const origin = dimensions.length - 3,
          agent = dimensions.length - 2;
        assert.equal(dimensions[origin].top, dimensions[agent].top);
        assert.equal(dimensions[origin].width, dimensions[agent].width);
        if (width === 1360) assert.equal(dimensions[0].top, dimensions[1].top);
        assert.equal(
          await search.evaluate((el) => getComputedStyle(el).outlineStyle),
          "none",
        );
        assert.notEqual(
          await tools
            .locator(":scope > label")
            .evaluate((el) => getComputedStyle(el).boxShadow),
          "none",
        );
        if (shots && engine === webkit)
          await page.screenshot({
            path: "docs/preview/filtros-" + width + ".png",
            clip: await tools.evaluate((el) => {
              const { x, y, width, height } = el.getBoundingClientRect();
              return {
                x: x - 6,
                y: y - 6,
                width: width + 12,
                height: height + 12,
              };
            }),
          });
      }
      await page.setViewportSize({ width: 1360, height: 900 });
      await search.press("Tab");
      assert.equal(
        await tools
          .getByLabel("Filtrar status")
          .evaluate((el) => document.activeElement === el),
        true,
      );
      await search.fill("");
      await originFilter.selectOption("Todas");
      assert.equal(
        await page.locator(".taskRow:has(.jiraSign) .taskCheck").count(),
        0,
      );
      await page.getByText("Subtarefas · 0/1", { exact: true }).waitFor();
      if (shots && engine === chromium)
        await page.screenshot({ path: "docs/preview/historia-jira.png" });
      await page.getByText("Horas locais · 0h 0min").click();
      await page.getByLabel("Minutos", { exact: true }).fill("75");
      await btn("Registrar tempo").click();
      await page.getByText("Horas locais · 1h 15min").waitFor();
      await page.locator(".jiraTree button").first().click();
      await page
        .locator(".taskDetail button")
        .filter({ hasText: "↑ ME-142" })
        .click();
      await btn("Nova tarefa").click();
      await page.getByLabel("Título", { exact: true }).fill("Conferir filtros");
      await page
        .getByLabel("Descrição", { exact: true })
        .fill("Testar a busca por turma e período.");
      await page
        .getByLabel(/Checklist · um/)
        .fill("Selecionar uma turma\nValidar resultados");
      if (shots && engine === chromium)
        await page.screenshot({ path: "docs/preview/tarefa-nova.png" });
      await btn("Salvar tarefa").click();
      await page.getByLabel("Buscar tarefas").fill("Conferir");
      await page
        .locator(".taskDetail h3")
        .getByText("Conferir filtros")
        .waitFor();
      await btn("Concluir Conferir filtros").click();
      await page.getByText("Nenhum resultado").waitFor();
      await page.locator(".taskTabs button").nth(1).click();
      await btn("Reabrir Conferir filtros").click();
      await page.getByText("Nenhum resultado").waitFor();
      await page.locator(".taskTabs button").first().click();
      await page.getByLabel("Buscar tarefas").fill("");
      await page.locator(".taskSelect").first().click();
      await btn("Consultar e publicar").click();
      await btn("Consultar conta e sites").click();
      await btn("Atualizar demanda").click();
      await page.getByText("Criar subtarefa em ME-142").click();
      await page
        .getByLabel("Título da subtarefa")
        .fill("Teste de autenticação");
      await btn("Revisar criação em ME-142").click();
      await page.getByText(/Subtarefa ME-999 criada em/).waitFor();
      assert.equal(
        await page.evaluate(() => window.created.parentIssueIdOrKey),
        "ME-142",
      );
      await btn("Atualizar demanda").click();
      await page.getByLabel("Transição").selectOption("2");
      await btn("Revisar mudança de status").click();
      await page.getByText(/Status confirmado pelo Jira/).waitFor();
      await btn("Atualizar demanda").click();
      await page.getByLabel("Comentário para ME-142").fill("Teste simulado");
      await btn("Revisar publicação do comentário").click();
      await page.getByText(/Jira confirmou/).waitFor();
      await btn("Fechar").click();
      // O tipo anterior não pode esconder os itens depois de vincular.
      await tools.getByLabel("Tipo", { exact: true }).selectOption("task");
      await btn("Jira").click();
      assert.equal(await page.getByLabel("Servidor").count(), 0);
      const input = page.getByPlaceholder("Buscar por nome ou sigla");
      await input.fill("educacao");
      await page.getByRole("button", { name: /Educação/ }).waitFor();
      await input.fill("");
      await page.getByRole("button", { name: /Trilhas Demo ME/ }).click();
      if (shots && engine === chromium)
        await page.screenshot({ path: "docs/preview/jira-projetos.png" });
      const button = btn("Importar tarefas · ME");
      await button.click();
      await page.getByRole("alert").filter({ hasText: "Falha simulada" }).waitFor();
      const retry = btn("Tentar importar novamente · ME");
      assert.ok(await retry.isVisible());
      await retry.click();
      await page.locator("dialog.taskModal").waitFor({ state: "detached" });
      await page.getByText("2 em aberto no Jira").waitFor();
      assert.equal(await tools.getByLabel("Tipo", { exact: true }).inputValue(), "");
      assert.ok(await page.locator(".taskRow:has(.jiraSign)").count() > 0);
      await page.locator("nav").getByText("Início", { exact: true }).click();
      await page.locator("nav").getByText("Tarefas", { exact: true }).click();
      await page.waitForFunction(() => window.syncs === 2);
      await page.getByText(/2 em aberto no Jira · atualizado às/).waitFor();
      // Os filtros escolhidos antes de sair continuam ao voltar para Tarefas.
      assert.equal(await page.getByLabel("Origem").inputValue(), "Jira");
      const mate = page.getByRole("button", {
        name: "Demandas de Equipe de produto",
      });
      await mate.click();
      assert.equal(await mate.getAttribute("aria-pressed"), "true");
      const remoteRows = page.locator(".taskGroup .taskSelect");
      await remoteRows.filter({ hasText: "ME-142" }).waitFor();
      // A segunda página chega pela rolagem infinita, sem clique.
      await remoteRows.filter({ hasText: "ME-143" }).waitFor();
      await page.locator(".taskMore").getByText("Fim da lista").waitFor();
      assert.match(
        await page.evaluate(() => window.jqls.at(-1)),
        /^project = "ME" AND \(assignee = "colega:1" OR reporter = "colega:1"\) AND statusCategory != Done ORDER BY updated DESC$/,
      );
      if (shots && engine === chromium)
        await page.screenshot({ path: "docs/preview/tarefas-equipe.png" });
      await remoteRows.filter({ hasText: "ME-143" }).click();
      await page.locator(".taskDetail").getByText("Somente leitura").waitFor();
      await page.getByLabel("Filtrar status").click();
      // A busca do menu recebe o foco e reduz a lista de status.
      await page.getByLabel("Buscar status").waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Buscar status",
      );
      await page.getByLabel("Buscar status").fill("andam");
      if (shots && engine === chromium)
        await page.screenshot({ path: "docs/preview/tarefas-status.png", clip: { x: 250, y: 330, width: 800, height: 260 } });
      assert.equal(
        await page.locator(".taskStatusMenu").first().getByRole("checkbox").count(),
        1,
      );
      await page
        .locator(".taskStatusMenu")
        .getByRole("checkbox", { name: "Em andamento", exact: true })
        .check();
      await page.waitForFunction(() =>
        window.jqls.at(-1).includes('status in ("Em andamento")'),
      );
      await page.getByRole("button", { name: "Todos", exact: true }).click();
      await page.waitForFunction(
        () =>
          window.jqls.at(-1) ===
          'project = "ME" AND statusCategory != Done AND status in ("Em andamento") ORDER BY updated DESC',
      );
      await page.getByRole("button", { name: "Minhas", exact: true }).click();
      await page.locator(".taskTabs b").first().waitFor();
      assert.equal(
        await page.locator(".taskRow:not(:has(.jiraSign))").count(),
        0,
      );
      await page.getByLabel("Filtrar status").click();
      await page.getByRole("button", { name: "Limpar status" }).click();
      await page.keyboard.press("Escape");
      await page.getByLabel("Origem").selectOption("Todas");
      assert.ok((await page.locator(".taskRow:not(:has(.jiraSign))").count()) > 0);
      await page.setViewportSize({ width: 850, height: 810 });
      assert.ok(
        await page
          .locator(".taskPage")
          .evaluate((e) => e.scrollWidth <= e.clientWidth),
      );
      await page.getByLabel("Buscar tarefas").fill("Conferir");
      assert.equal(await page.locator(".taskDetail h4", { hasText: "Conversa" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: /^Pedir parecer/ }).count(), 0);
      await page.getByLabel("Buscar tarefas").fill("ME-142");
      await page.getByRole("button", { name: /^Pedir parecer sobre/ }).first().click();
      await page.getByLabel("Mensagem", { exact: true }).waitFor();
      assert.match(
        await page.getByLabel("Mensagem", { exact: true }).inputValue(),
        /^Analise essa história e me traga um parecer\.[\s\S]*ME-142/,
      );
      await page.getByLabel("Mensagem", { exact: true }).press("Enter");
      await page.waitForFunction(() => window.sent);
      assert.equal(await page.evaluate(() => window.sent.task.id), 1);
      console.log(engine.name(), "OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
