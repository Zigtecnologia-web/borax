import { webkit, chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const browser = await (
  process.env.BROWSER === "chromium" ? chromium : webkit
).launch();
const server = await preview({
  preview: { host: "127.0.0.1", port: 4183, strictPort: false },
});
try {
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      locale: "pt-BR",
      viewport: { width: 1250, height: 800 },
    });
    page.setDefaultTimeout(6000);
    await page.addInitScript((theme) => {
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        invoke: async (cmd, params) => {
          switch (cmd) {
            case "start_setup":
              window.setup = [params.agent, params.action];
              if (window.finishSetup) {
                params.output.onmessage([[79, 75], null]);
                params.output.onmessage([[], window.finishSetup === "ok"]);
              }
              return 771;
            case "close_terminal":
              window.closedTerminal = params.id;
              return;
            case "start_terminal":
              (window.starts ??= []).push([params.project, params.path]);
              return window.starts.length;
            case "save_preferences":
              window.savedPreferences = params.preferences;
              return;
            case "get_preferences":
              return {
                theme,
                density: "balanced",
                left: { width: 224, visible: true },
                right: { width: 258, visible: true },
              };
            case "list_projects":
              return [
                { id: 1, name: "Exemplo", path: "/test", favorite: false },
              ];
            case "list_files":
              return { items: [] };
            case "set_turn_mode":
              if (
                params.id !== 91 ||
                params.session !== 12 ||
                params.project !== 1
              )
                throw "Turno incorreto";
              window.liveMode = params.mode;
              window.dispatchEvent(new Event("focus"));
              return;
            case "send_message":
              window.queued = [{ id: 1, text: params.prompt }];
              window.dispatchEvent(new Event("focus"));
              return 12;
            case "manage_queue":
              if (params.action.kind === "remove" && params.action.id === 1)
                window.queued = [];
              window.dispatchEvent(new Event("focus"));
              return;
            case "list_sessions":
              return [
                {
                  id: 12,
                  queued: window.queued,
                  live_mode: window.liveMode ?? "manual",
                  turn_id: 91,
                  agent: "claude",
                  title: "Projeto",
                  status: window.simulateLive ? "running" : "done",
                  context_live: !!window.simulateLive,
                  started_at: Math.floor(Date.now() / 1000) - 2895,
                  context_used: theme === "dark" ? 93000 : 78100,
                  context_limit: 100000,
                  resumable: true,
                },
              ];
            case "save_chat_image":
              window.downloaded = params.image;
              return true;
            case "get_chat_image": {
              if (params.source.kind !== "reply" || params.source.id !== 91)
                throw "Origem inválida";
              const canvas = document.createElement("canvas");
              canvas.width = 640;
              canvas.height = 480;
              const ctx = canvas.getContext("2d");
              ctx.fillStyle = "#5242b8";
              ctx.fillRect(0, 0, 640, 480);
              return {
                mime: "image/png",
                data: canvas.toDataURL().split(",")[1],
              };
            }
            case "get_turns":
              if (window.revoked)
                return [
                  {
                    id: 91,
                    prompt: "Exemplo",
                    status: "failed",
                    blocks: [],
                    error: "OAuth token revoked",
                    recovery: "revoked",
                  },
                ];
              if (window.card)
                return [
                  {
                    id: 91,
                    prompt: "Envie o relatório",
                    status: "permission",
                    blocks: [],
                    permission: window.card,
                  },
                ];
              return window.replied
                ? [
                    {
                      id: 91,
                      prompt: "Exemplo",
                      status: window.simulateLive ? "running" : "done",
                      started_at: window.startTime,
                      finished_at: window.simulateLive
                        ? null
                        : window.startTime + 92,
                      reply_image_count: window.gallery ?? 1,
                      blocks:
                        window.workers ??
                        (window.tool
                          ? [
                              {
                                kind: "activity",
                                text: "Início da edição",
                                activity: {
                                  id: "a",
                                  phase: "start",
                                  action: "edit",
                                  file: "chat.css",
                                  at: window.startTime + 3,
                                },
                              },
                              ...(window.finishedTool
                                ? [
                                    {
                                      kind: "activity",
                                      text: "Arquivo alterado",
                                      activity: {
                                        id: "a",
                                        phase: "done",
                                        action: "edit",
                                        at: window.startTime + 8,
                                      },
                                    },
                                  ]
                                : []),
                            ]
                          : []),
                      permission: null,
                    },
                  ]
                : [
                    {
                      id: 91,
                      prompt: "Exemplo",
                      status: "permission",
                      blocks: [],
                      permission: {
                        key: "r",
                        detail: "",
                        fields: [
                          {
                            id: "x",
                            label: "A",
                            multiple: false,
                            custom: true,
                            options: [],
                          },
                          {
                            id: "y",
                            label: "B",
                            multiple: false,
                            custom: false,
                            options: ["A", "B", "C", "D", "E", "F"].map(
                              (label) => ({ label, description: "" }),
                            ),
                          },
                          {
                            id: "z",
                            label: "C",
                            multiple: true,
                            custom: false,
                            options: ["Docker", "Redis"].map((label) => ({
                              label,
                              description: "",
                            })),
                          },
                        ],
                      },
                    },
                  ];
            case "decide_turn":
              window.decided = [params.allow, params.remember];
              window.card = null;
              window.dispatchEvent(new Event("focus"));
              return;
            case "reply_turn":
              window.replied = params.answers;
              window.dispatchEvent(new Event("focus"));
              return;
            case "agent_status":
              return ["claude", "codex"].map((agent) => ({
                agent,
                installed: true,
                authenticated: true,
                commands: {
                  login:
                    agent === "claude" ? "claude auth login" : "codex login",
                },
              }));
            case "dictate":
              params.updates.onmessage("teste de voz");
              return new Promise((resolve) => {
                window.finishVoice = resolve;
              });
            case "stop_dictation":
              window.finishVoice("Teste de voz.");
              return;
            case "agent_commands":
              return params.agent === "claude"
                ? ["/review"]
                : ["$review", "$test"];
            case "agent_models":
              if (window.offlineModels) throw new Error("Sem catálogo");

              return params.agent === "claude"
                ? [
                    { id: "opus", label: "Opus 5.5", default: true },
                    { id: "sonnet", label: "Sonnet 5.5" },
                  ]
                : [{ id: "gpt", label: "GPT-5.6-Luna", default: true }];
          }
        },
      };
    }, theme);
    await page.goto(server.resolvedUrls.local[0]);
    await page
      .getByRole("button", { name: /Ver informações do projeto/ })
      .click();
    const header = page.locator("main > header");
    assert.equal(
      await header
        .getByRole("button", { name: /^(Conversar|Abrir no Device Lab)$/ })
        .count(),
      0,
    );
    const menu = page.getByRole("navigation");
    await menu
      .getByRole("button", { name: "Device Lab", exact: true })
      .waitFor();
    await menu.getByRole("button", { name: "Conversas", exact: true }).click();
    const guided = page.getByRole("form", { name: "Resposta guiada" });
    await guided.getByRole("textbox").fill("Loja");
    await guided.getByRole("combobox").selectOption("C");
    await guided.getByLabel("Docker").check();
    await guided.getByLabel("Redis").check();
    await guided.getByText("Enviar respostas").click();
    await guided.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.replied), [
      ["Loja"],
      ["C"],
      ["Docker", "Redis"],
    ]);
    await page.evaluate((long) => {
      window.longMail = long;
      window.card = {
        key: "mail",
        detail: "",
        waiting: 1,
        card: {
          kind: "mail",
          title: "Enviar este e-mail?",
          connection: "Gmail",
          confirm: "Enviar e-mail",
          remember: true,
          rows: [
            {
              label: "Para",
              style: "people",
              items: ["ana@example.com", "Bia <bia@example.com>"].concat(
                window.longMail ? "a".repeat(150) : [],
              ),
            },
            { label: "Assunto", style: "subject", items: ["Relatório"] },
            {
              label: "Mensagem",
              style: "body",
              items: [
                "Olá, Ana.\n\nSegue o relatório da semana.\n".repeat(
                  window.longMail ? 20 : 1,
                ),
              ],
            },
            { label: "Anexos", style: "files", items: ["relatorio.pdf"] },
          ],
          details: [{ label: "Prioridade", style: "text", items: ["Alta"] }],
        },
      };
      window.dispatchEvent(new Event("focus"));
    }, !process.env.CONSENT_SHOTS);
    const consent = page.locator(".permission");
    await consent.getByText("Mais 1 pedido aguardando").waitFor();
    for (const width of [850, 1250]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(
        await consent.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.querySelector("dl").scrollWidth <=
              el.querySelector("dl").clientWidth,
        ),
      );
      await consent
        .getByRole("button", { name: "Enviar e-mail" })
        .click({ trial: true });
      if (process.env.CONSENT_SHOTS)
        await consent.evaluate((el) => el.scrollIntoView({ block: "start" }));
      if (process.env.CONSENT_SHOTS)
        await page.screenshot({
          path: `${process.env.CONSENT_SHOTS}/consent-${theme}-${width}.png`,
        });
    }
    await consent.getByText("Permitir nesta conversa").click();
    await consent.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.decided), [true, true]);
    const gallery = page.getByRole("group", { name: "Imagens da resposta" });
    const picture = gallery.getByRole("button", {
      name: "Visualizar imagem da resposta 1",
    });
    await picture.locator("img").evaluate((img) => img.decode());
    assert.ok((await picture.boundingBox()).width > 200);
    await gallery.getByLabel("Baixar imagem").click();
    assert(
      await picture
        .locator("img")
        .evaluate(
          (img) =>
            img.src === "data:image/png;base64," + window.downloaded.data,
        ),
    );
    assert.equal(await page.getByRole("dialog").count(), 0);
    await picture.click();
    await page.getByRole("dialog").getByLabel("Ampliar imagem").click();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.evaluate(() => {
      window.gallery = 2;
      window.dispatchEvent(new Event("focus"));
    });
    await gallery.getByLabel("Visualizar imagem da resposta 2").waitFor();
    await page.setViewportSize({ width: 850, height: 800 });
    assert.ok(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await page.evaluate(() => {
      window.gallery = 0;
      window.dispatchEvent(new Event("focus"));
    });
    await gallery.waitFor({ state: "detached" });
    await page
      .getByLabel("Mensagem", { exact: true })
      .fill("Revise as alterações recentes do projeto.");
    await page.getByLabel("Modelo", { exact: true }).selectOption("sonnet");
    for (const w of [1250, 850, 1000, 1100, 1180, 1450]) {
      await page.setViewportSize({ width: w, height: 800 });
      const meter = page.locator(".conversationMeter");
      await page
        .locator(
          ".meterRing[data-tip$='" +
            (theme === "dark"
              ? "Inicie nova conversa"
              : "Recomendo compactar") +
            "']",
        )
        .waitFor();
      assert.equal(
        await meter.evaluate((el) => el.scrollWidth - el.clientWidth),
        0,
      );
      if (process.env.SHOTS)
        await page
          .locator(".composeArea")
          .screenshot({ path: "/tmp/bar-" + theme + w + ".png" });
      // Seletores só com ícone; o anel de contexto fica ao lado de Enviar.
      const sizes = await page.locator(".composerBar").evaluate((el) => {
        const ring = el.querySelector(".meterRing").getBoundingClientRect();
        const send = el.querySelector(".sendArrow").getBoundingClientRect();
        return [
          el.scrollWidth - el.clientWidth,
          el.querySelectorAll(".chatPicker span").length,
          Math.round(ring.top + ring.height / 2 - (send.top + send.height / 2)),
          ring.right <= send.left && send.left - ring.right < 12 ? 0 : 1,
        ];
      });
      console.log(theme, w, sizes);
      assert.deepEqual(sizes, [0, 0, 0, 0]);
      const boxes = await page.locator(".chatPicker").evaluateAll((labels) =>
        labels.map((label) => {
          const r = label.getBoundingClientRect();
          const top = document.elementFromPoint(
            r.x + r.width / 2,
            r.y + r.height / 2,
          );
          return [r.y, top === label.querySelector("select")];
        }),
      );
      assert.equal(boxes.length, 3);
      assert.ok(boxes.every(([y, hit]) => y === boxes[0][0] && hit));
    }
    await page.evaluate(() => {
      window.startTime = Math.floor(Date.now() / 1000) - 24;
      window.simulateLive = true;
      window.dispatchEvent(new Event("focus"));
    });
    await page.locator(".meterRing[data-live]").waitFor();
    const mascot = page.locator(".runState .bori");
    const pose = async (name) => {
      const image = page.locator(`.runState [data-pose="${name}"]`);
      await image.waitFor();
      await image.evaluate((img) => img.decode());
      assert.equal(await mascot.count(), 1);
    };
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const state = page.locator(".runState");
    const dots = state.locator(".runDots span");
    await pose("thinking");
    assert.equal(await state.textContent(), "Pensando...");
    assert.deepEqual(
      await dots.evaluateAll((items) =>
        items.map((dot) => dot.getAnimations()[0].effect.getTiming().delay),
      ),
      [0, 150, 300],
    );
    assert.equal(await mascot.evaluate((img) => img.getAnimations().length), 1);
    if (process.env.SHOTS)
      await page
        .locator(".runState")
        .screenshot({ path: "/tmp/bori-" + theme + ".png" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(
      () => !document.querySelector(".runState .bori").getAnimations().length,
    );
    await page.evaluate(() => {
      window.tool = true;
      window.dispatchEvent(new Event("focus"));
    });
    await pose("working");
    assert.equal(await state.textContent(), "Editando arquivo...");
    const toggle = page.getByRole("button", { name: "1 atividade" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await page
      .locator(".activityList summary")
      .filter({ hasText: "chat.css" })
      .waitFor();
    if (process.env.SHOTS)
      await page
        .locator(".turnProgress")
        .screenshot({ path: "/tmp/bori-activity-" + theme + ".png" });
    await page.evaluate(() => {
      window.finishedTool = true;
      window.dispatchEvent(new Event("focus"));
    });
    await pose("thinking");
    assert.equal(await state.textContent(), "Pensando...");
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    await page.locator(".activityList summary").click();
    await page.getByText("Arquivo alterado").waitFor();
    await toggle.click();
    assert.equal(
      await dots.evaluateAll((items) =>
        items.every((dot) => !dot.getAnimations().length),
      ),
      true,
    );
    assert.equal(await mascot.evaluate((img) => img.getAnimations().length), 0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const updateAgents = async (phase) =>
      page.evaluate((phase) => {
        window.workers = ["Revisar a interface", "Conferir os testes"].map(
          (title, i) => ({
            kind: "activity",
            text: "Subagente",
            worker: {
              title,
              events: [
                { state: "running", at: window.startTime + 1 },
                {
                  state: "running",
                  at: window.startTime + 4,
                  action: i ? "test" : "read",
                },
                ...(phase > i
                  ? [{ state: i ? "failed" : "done", at: window.startTime + 8 }]
                  : []),
              ],
            },
          }),
        );
        window.dispatchEvent(new Event("focus"));
      }, phase);
    await page.setViewportSize({ width: 850, height: 700 });
    await updateAgents(0);
    await pose("working");
    await page.getByText("Coordenando 2 subagentes").waitFor();
    const group = page.locator(".workerList > summary");
    await group.focus();
    await page.keyboard.press("Enter");
    const first = page.locator(".workerRow > summary").first();
    await first.focus();
    await page.keyboard.press("Space");
    await page.getByText("Leitura de arquivo").waitFor();
    await updateAgents(1);
    await page.getByText("Coordenando 1 subagente").waitFor();
    await page.getByText("1 em execução · 1 concluído").waitFor();
    assert.ok(await page.getByText("Leitura de arquivo").isVisible());
    assert.ok(
      await page
        .locator(".workerList")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    if (process.env.SHOTS)
      await page
        .locator(".workerList")
        .screenshot({ path: "/tmp/borax-workers-" + theme + ".png" });
    await updateAgents(2);
    await pose("thinking");
    await page.getByText("1 concluído · 1 falha").waitFor();
    await group.click();
    for (const width of [850, 1250]) {
      await page.setViewportSize({ width, height: 800 });
      const info = page.locator(".conversationMeter");
      assert.equal(
        await info.evaluate((el) => el.scrollWidth - el.clientWidth),
        0,
      );
      await info.locator(".meterRing").click();
      await page
        .locator(".meterPanel .advice")
        .getByText(
          theme === "dark" ? "Inicie nova conversa" : "Recomendo compactar",
        )
        .waitFor();
      await page.keyboard.press("Escape");
      if (process.env.SHOTS)
        await page
          .locator(".composeArea")
          .screenshot({ path: "/tmp/live-" + theme + width + ".png" });
    }
    await page
      .getByLabel("Permissões", { exact: true })
      .selectOption("acceptEdits");
    await page.getByText(/Neste turno · Aceitar edições/).waitFor();
    await page.getByLabel("Modelo", { exact: true }).selectOption("opus");
    await page.getByLabel("Agente", { exact: true }).selectOption("codex");
    await page.getByText(/Claude Code continua/).waitFor();
    await page.getByLabel("Agente", { exact: true }).selectOption("claude");
    const message = page.getByLabel("Mensagem", { exact: true });
    await message.fill("Próxima tarefa");
    await message.press("Enter");
    await page.getByText("Próxima tarefa", { exact: true }).waitFor();
    assert.equal(await message.inputValue(), "");
    await page.getByText("Parar", { exact: true }).waitFor();
    await page.getByLabel("Remover mensagem 1 da fila").click();
    await page.locator(".chatQueue").waitFor({ state: "detached" });
    await page.evaluate(() => {
      window.simulateLive = false;
      window.dispatchEvent(new Event("focus"));
    });
    await page.locator(".liveTokens").waitFor({ state: "detached" });
    await pose("done");
    await mascot.waitFor({ state: "detached" });
    await page
      .locator(".turnProgress .turnClock")
      .filter({ hasText: "01:32" })
      .waitFor();
    await page.getByLabel("Agente", { exact: true }).selectOption("codex");
    await page.getByLabel("Modelo", { exact: true }).selectOption("gpt");
    await page
      .getByLabel("Permissões", { exact: true })
      .selectOption("workspaceWrite");
    await page
      .locator(".chatPicker[data-tip='Modelo · GPT-5.6-Luna']")
      .waitFor();
    await page.setViewportSize({ width: 850, height: 700 });
    await page.getByLabel("Agente", { exact: true }).focus();
    for (const field of ["Modelo", "Permissões"]) {
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() =>
          document.activeElement.getAttribute("aria-label"),
        ),
        field,
      );
    }
    const field = page.getByLabel("Mensagem", { exact: true });
    await field.fill("");
    await page.getByLabel("Ditar mensagem", { exact: true }).click();
    await page.getByText("Ouvindo · Português (Brasil)").waitFor();
    assert.equal(await field.inputValue(), "teste de voz");
    await page.getByLabel("Parar ditado", { exact: true }).click();
    await page.getByLabel("Ditar mensagem", { exact: true }).waitFor();
    assert.equal(await field.inputValue(), "Teste de voz.");
    await field.fill("Use $");
    await page.getByText("$review", { exact: true }).waitFor();
    await field.press("ArrowDown");
    await field.press("Tab");
    assert.equal(await field.inputValue(), "Use $test ");
    await field.fill("/clear");
    await field.press("Enter");
    await page.getByText("Converse sobre Exemplo").waitFor();
    assert.equal(await field.inputValue(), "");
    assert.equal(
      await page.getByLabel("Agente", { exact: true }).inputValue(),
      "codex",
    );
    assert.equal(
      await page.getByLabel("Permissões", { exact: true }).inputValue(),
      "workspaceWrite",
    );
    const nav = page.locator("nav");
    const model = page.getByLabel("Modelo", { exact: true });
    const agent = page.getByLabel("Agente", { exact: true });
    const history = page.getByLabel("Histórico de conversas", { exact: true });
    const backToChat = async () => {
      await nav.getByText("Início", { exact: true }).click();
      await nav.getByText("Conversas", { exact: true }).click();
    };
    assert.equal(await model.inputValue(), "gpt");
    await page.waitForFunction(
      () => window.savedPreferences?.models?.codex === "gpt",
    );
    assert.deepEqual(
      await page.evaluate(() => window.savedPreferences.models),
      { agent: "codex", claude: "opus", codex: "gpt" },
    );
    await backToChat();
    await page.getByText("Converse sobre Exemplo").waitFor();
    assert.equal(await agent.inputValue(), "codex");
    assert.equal(await model.inputValue(), "gpt");
    await history.click();
    await page
      .getByRole("listbox", { name: "Conversas" })
      .getByRole("option", { name: /Projeto/ })
      .click();
    await page.getByText("Exemplo", { exact: true }).first().waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('select[aria-label="Modelo"]').value === "opus",
    );
    await agent.selectOption("codex");
    await backToChat();
    await page
      .getByText(/Ao enviar, você inicia uma nova conversa com OpenAI Codex/)
      .waitFor();
    assert.equal(await model.inputValue(), "gpt");
    await page
      .getByRole("button", { name: "Nova conversa", exact: true })
      .click();
    assert.equal(await agent.inputValue(), "codex");
    assert.equal(await model.inputValue(), "gpt");
    await page.evaluate(() => (window.offlineModels = true));
    await backToChat();
    await page.getByText(/Não foi possível confirmar o modelo/).waitFor();
    await field.fill("teste sem catálogo");
    assert.equal(await model.inputValue(), "gpt");
    assert.ok(
      await page.getByLabel("Enviar mensagem", { exact: true }).isDisabled(),
    );
    await model.selectOption("");
    await page.waitForFunction(() => !window.savedPreferences.models.codex);
    assert.equal(
      await page.evaluate(() => window.savedPreferences.models.claude),
      "opus",
    );

    for (const name of ["Terminal", "Início", "Terminal"]) {
      await nav.getByText(name, { exact: true }).click();
      if (name === "Terminal")
        await page.locator(".terminalTabs .chosen").waitFor();
    }
    const bar = page.locator(".terminalBar");
    assert.equal(
      await bar.getByRole("button", { name: /OpenCode/i }).count(),
      0,
    );
    assert.ok(
      await bar.getByRole("button", { name: "Novo terminal" }).isVisible(),
    );
    assert.ok(
      await bar
        .getByRole("button", { name: "Abrir terminal em subpasta" })
        .isVisible(),
    );
    assert.deepEqual(await page.evaluate(() => window.starts), [[1, ""]]);
    await page.evaluate(() => {
      window.revoked = true;
      window.offlineModels = false;
    });
    await nav.getByText("Conversas", { exact: true }).click();
    await history.click();
    await page
      .getByRole("listbox", { name: "Conversas" })
      .getByRole("option", { name: /Projeto/ })
      .click();
    await page.setViewportSize({ width: 850, height: 600 });
    await page.getByText("Entrar novamente", { exact: true }).click();
    const login = page.getByRole("dialog", { name: /Entrar novamente/ });
    await login.getByText("claude auth login").waitFor();
    assert.equal(await page.evaluate(() => window.setup), undefined);
    await page.keyboard.press("Escape");
    await login.waitFor({ state: "detached" });
    await page.getByText("Entrar novamente", { exact: true }).click();
    await login.getByText("Entrar agora").click();
    await login.locator(".setupConsole").waitFor();
    await page.waitForFunction(() => window.setup);
    assert.deepEqual(await page.evaluate(() => window.setup), [
      "claude",
      "login",
    ]);
    const box = await login.boundingBox();
    assert.ok(
      box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= 850 &&
        box.y + box.height <= 600,
    );
    // Com o PTY em foco, Esc é uma tecla do CLI. Use o cancelamento explícito.
    await login.getByText("Cancelar", { exact: true }).click();
    await login.waitFor({ state: "detached" });
    await page.waitForFunction(() => window.closedTerminal === 771);
    for (const result of ["failed", "ok"]) {
      await page.evaluate((value) => (window.finishSetup = value), result);
      await page.getByText("Entrar novamente", { exact: true }).click();
      await login.getByText("Entrar agora").click();
      if (result === "failed") {
        await login.getByText(/O comando não foi concluído/).waitFor();
        assert.equal(await page.getByText("Reenviar mensagem").count(), 0);
        await login
          .getByRole("button", { name: "Fechar", exact: true })
          .click();
      } else {
        await page.getByText("Reenviar mensagem", { exact: true }).waitFor();
        await page.getByText("Agora não", { exact: true }).click();
        await page.getByText("Rever opções de reenvio").waitFor();
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
