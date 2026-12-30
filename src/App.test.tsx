// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { App } from "./App";
import { tipFor } from "./Tooltips";
import { resetAgents } from "./agentStatus";
configure({ asyncUtilTimeout: 4000 });
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver;
const events = vi.hoisted(
  () => new Map<string, (event: { payload: unknown }) => void>(),
);
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    name: string,
    handler: (event: { payload: unknown }) => void,
  ) => {
    events.set(name, handler);
    return () => events.delete(name);
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
beforeEach(() => {
  resetAgents();
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "list_projects"
      ? []
      : {
          theme: "system",
          density: "balanced",
          left: { visible: true, width: 224 },
          right: { visible: true, width: 258 },
        },
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("navega pelas seções sem simular dados", async () => {
  render(<App />);
  await screen.findByText("Comece por aqui");
  for (const name of ["Projetos", "Conversas", "Agentes", "Configurações"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  }
});
it("abre o Device Lab com o painel do aparelho", async () => {
  render(<App />);
  fireEvent.click(await screen.findByText("Device Lab"));
  screen.getByText("Dispositivo");
  expect(screen.getAllByLabelText("Aparelho")).toHaveLength(2);
  screen.getByText(/Informe a URL de uma aplicação/);
});
it("persiste o tema e os interruptores sem exibir opções de densidade", async () => {
  const { container } = render(<App />);
  fireEvent.click(await screen.findByText("Configurações"));
  fireEvent.click(screen.getByText("Escuro"));
  for (const label of ["Densidade", "Minimalista", "Equilibrado", "Denso"]) {
    expect(screen.queryByText(label)).toBeNull();
  }
  const mascot = screen.getByRole("switch", { name: /Mostrar o Bori/ });
  const keys = screen.getByRole("switch", {
    name: /Usar chaves/,
    checked: true,
  });
  fireEvent.click(keys);
  // O temporizador deste interruptor não deve consultar o mock do próximo teste.
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("agent_status", { refresh: true }),
  );
  expect(keys.getAttribute("aria-checked")).toBe("false");
  expect(mascot.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(mascot);
  expect(mascot.getAttribute("aria-checked")).toBe("false");
  expect(container.firstElementChild?.getAttribute("data-theme")).toBe("dark");
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("save_preferences", {
      preferences: expect.objectContaining({
        theme: "dark",
        hideBori: true,
        ignoreShellKeys: true,
      }),
    }),
  );
});
it("liga e desliga cada tipo de notificação do sistema", async () => {
  render(<App />);
  fireEvent.click(await screen.findByText("Configurações"));
  screen.getByRole("heading", { name: "Notificações" });
  for (const name of [
    /Aprovações e perguntas/,
    /Respostas concluídas/,
    /Falhas na execução/,
  ])
    screen.getByRole("switch", { name, checked: true });
  fireEvent.click(screen.getByRole("switch", { name: /Respostas concluídas/ }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("save_preferences", {
      preferences: expect.objectContaining({ notifications: { done: false } }),
    }),
  );
  screen.getByRole("switch", { name: /Respostas concluídas/, checked: false });
});
it("abre a conversa avisada ao voltar pela notificação, trocando de projeto", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    switch (cmd) {
      case "get_preferences":
        return {
          theme: "light",
          density: "balanced",
          left: { visible: true, width: 224 },
          right: { visible: false, width: 258 },
        };
      case "list_projects":
        return [
          { id: 3, name: "Portal", path: "/p/Portal", favorite: false },
          { id: 4, name: "API", path: "/p/API", favorite: false },
        ];
      case "list_sessions":
        return [];
    }
  });
  render(<App />);
  await screen.findByText("Continue de onde parou");
  await waitFor(() => expect(events.has("notification-open")).toBe(true));
  events.get("notification-open")!({
    payload: { project: 4, session: 11, agent: "codex" },
  });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("activate_project", { id: 4 }),
  );
  await waitFor(() =>
    expect(document.querySelector("main > header")?.textContent).toContain(
      "Conversas",
    ),
  );
});
it("mantém a navegação acessível sem painéis", async () => {
  render(<App />);
  fireEvent.click(await screen.findByText("Atividade"));
  screen.getByText("Sem atividade");
  for (const name of ["Ocultar contexto", "Ocultar navegação"])
    fireEvent.click(screen.getByLabelText(name));
  fireEvent.click(screen.getByRole("button", { name: "Conversas" }));
  screen.getByText("Abra um projeto para conversar");
  fireEvent.click(screen.getByText("Ir para Projetos"));
  screen.getByRole("heading", { name: "Projetos" });
});
it("não grava em caso de falha de leitura", async () => {
  vi.mocked(invoke).mockRejectedValueOnce(new Error());
  render(<App />);
  await screen.findByText(/Não foi possível carregar/);
  const commands = vi.mocked(invoke).mock.calls.map(([cmd]) => cmd);
  expect(commands.filter((cmd) => cmd !== "update_result")).toEqual([
    "get_preferences",
  ]);
});

it("cria o projeto só com o nome e bloqueia nomes inválidos", async () => {
  render(<App />);
  fireEvent.click(await screen.findByText("Criar meu primeiro projeto"));
  const name = screen.getByLabelText("Nome do projeto");
  screen.getByText("O projeto fica em Documentos › BÓRAX.");
  fireEvent.change(name, { target: { value: "../fora" } });
  const submit = screen.getByText("Criar projeto");
  expect(submit.hasAttribute("disabled")).toBe(true);
  fireEvent.change(name, { target: { value: ".oculto" } });
  screen.getByText("O nome não pode começar com ponto.");
  fireEvent.change(name, { target: { value: "ç".repeat(200) } });
  expect(submit.hasAttribute("disabled")).toBe(true);
  fireEvent.change(name, { target: { value: "Meu app" } });
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "create_project") return 7;
    if (cmd === "list_projects")
      return [{ id: 7, name: "Meu app", path: "/Docs/BÓRAX/Meu app" }];
  });
  fireEvent.click(submit);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("create_project", {
      name: "Meu app",
      reuse: false,
    }),
  );
  expect(invoke).not.toHaveBeenCalledWith("pick_project", expect.anything());
});
it("oferece abrir o projeto quando o nome já existe", async () => {
  render(<App />);
  fireEvent.click(await screen.findByText("Criar meu primeiro projeto"));
  fireEvent.change(screen.getByLabelText("Nome do projeto"), {
    target: { value: "Meu app" },
  });
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "create_project") {
      if (!(args as { reuse: boolean }).reuse)
        throw "Esse nome já existe. Escolha outro ou abra a pasta existente.";
      return 7;
    }
    if (cmd === "list_projects") return [];
  });
  fireEvent.click(screen.getByText("Criar projeto"));
  fireEvent.click(await screen.findByText("Abrir “Meu app”"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("create_project", {
      name: "Meu app",
      reuse: true,
    }),
  );
});
it("mantém o nome após cancelar a escolha de outro local", async () => {
  render(<App />);
  fireEvent.click(await screen.findByText("Criar meu primeiro projeto"));
  fireEvent.change(screen.getByLabelText("Nome do projeto"), {
    target: { value: "Meu app" },
  });
  vi.mocked(invoke).mockResolvedValueOnce(null);
  fireEvent.click(screen.getByText("Criar em outro local…"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("pick_project", { name: "Meu app" }),
  );
  expect(screen.getByDisplayValue("Meu app")).toBeTruthy();
});
it("no primeiro uso o Início oferece um único caminho para criar o projeto", async () => {
  render(<App />);
  await screen.findByText("Comece por aqui");
  expect(screen.queryByText("Novo projeto")).toBeNull();
  expect(screen.queryByText("Acesso rápido")).toBeNull();
  vi.mocked(invoke).mockResolvedValueOnce(null);
  fireEvent.click(screen.getByText("ou abra uma pasta que já existe"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("pick_project", { name: null }),
  );
});
it("com projetos o Início retoma a última conversa e mostra tarefas em aberto", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    switch (cmd) {
      case "get_preferences":
        return {
          theme: "light",
          density: "balanced",
          left: { visible: true, width: 224 },
          right: { visible: false, width: 258 },
        };
      case "list_projects":
        return [{ id: 3, name: "Portal", path: "/p/Portal", favorite: false }];
      case "list_sessions":
        return [
          {
            id: 9,
            agent: "codex",
            title: "Ajustar login",
            archived: false,
            status: "permission",
          },
          {
            id: 8,
            agent: "claude",
            title: "Antiga",
            archived: true,
            status: "done",
          },
        ];
      case "list_tasks":
        return [
          {
            id: 1,
            version: 1,
            session: null,
            body: { title: "Feita", done: true, planned: "", due: "" },
          },
          {
            id: 2,
            version: 1,
            session: null,
            body: {
              title: "Publicar versão",
              done: false,
              planned: "",
              due: "2000-01-01",
            },
          },
        ];
    }
  });
  render(<App />);
  await screen.findByText("Continue de onde parou");
  screen.getByText("Aguardando sua aprovação");
  expect(screen.queryByText("Antiga")).toBeNull();
  expect(screen.queryByText("Feita")).toBeNull();
  screen.getByText("Publicar versão");
  screen.getByText("Atrasada");
  expect(
    screen.getByRole("heading", { name: "Seja bem-vindo ao BÓRAX" }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText("Ajustar login"));
  await waitFor(() =>
    expect(screen.queryByText("Continue de onde parou")).toBeNull(),
  );
  expect(invoke).toHaveBeenCalledWith(
    "list_sessions",
    expect.objectContaining({ project: 3 }),
  );
});
it("abre projeto, expande pastas, lê código, alterna e remove somente após confirmar", async () => {
  const rows = [
    { id: 1, name: "Alfa", path: "/local/Alfa", favorite: false },
    { id: 2, name: "Beta", path: "/local/Beta", favorite: true },
  ];
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    const request = args as { id: number; path: string };
    switch (cmd) {
      case "get_preferences":
        return {
          theme: "light",
          density: "balanced",
          left: { visible: true, width: 224 },
          right: { visible: false, width: 258 },
        };
      case "list_projects":
        return [...rows];
      case "pick_project":
        return 1;
      case "remove_project":
        rows.pop();
        return;
      case "list_files":
        return {
          items:
            request.id === 2
              ? []
              : request.path
                ? [{ path: "src/index.ts", name: "index.ts", folder: false }]
                : [{ path: "src", name: "src", folder: true }],
          limited: false,
          unreadable: 0,
        };
      case "read_file":
        return 'const sample = "<script>unsafe</script>"';
      case "git_overview":
        return { branch: "main", changes: [], history: "" };
      case "detect_git":
        return [{ path: "", branch: "main" }];
    }
  });
  const { container } = render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Projetos" }));
  fireEvent.click(await screen.findByText("Abrir projeto existente"));
  fireEvent.click(await screen.findByText("src"));
  expect(invoke).toHaveBeenCalledWith("pick_project", { name: null });
  fireEvent.click(await screen.findByText("index.ts"));
  await waitFor(() =>
    expect(container.querySelector(".hljs-keyword")?.textContent).toBe("const"),
  );
  expect(container.querySelector("script")).toBeNull();
  expect(invoke).toHaveBeenCalledWith(
    "read_file",
    expect.objectContaining({ id: 1, path: "src/index.ts" }),
  );
  // O Git saiu do Contexto e virou página, logo abaixo de Terminal.
  const menu = [...container.querySelectorAll("#nav-development button")];
  expect(menu.map((b) => b.textContent)).toEqual([
    "Terminal",
    "Versionamento Git",
    "Docker Monitor",
    "MCP Plugins",
  ]);
  expect(container.querySelector(".context .tabs")?.textContent).toBe(
    "ArquivosAlteraçõesAtividade",
  );
  fireEvent.click(screen.getByRole("button", { name: "Beta" }));
  await screen.findByText("Pasta vazia.");
  expect(container.querySelector("pre")).toBeNull();
  // Abrir um projeto mostra a página dele; a lista fica em "Todos os projetos".
  screen.getByRole("heading", { name: "Beta" });
  fireEvent.click(screen.getByText("Todos os projetos"));
  fireEvent.click(await screen.findByLabelText("Remover Beta da lista"));
  expect(invoke).not.toHaveBeenCalledWith("remove_project", { id: 2 });
  fireEvent.click(screen.getByText("Remover da lista"));
  await screen.findByText("Nenhum projeto aberto");
  expect(invoke).toHaveBeenCalledWith("remove_project", { id: 2 });
});

const overview = (repos: string[]) => ({
  description: "Portal escolar.",
  version: "1.0.0",
  stack: ["React"],
  languages: [{ name: "TypeScript", percent: 100 }],
  limited: false,
  commands: [{ run: "npm test", label: "roda os testes" }],
  repos,
  harness: {
    instructions: [],
    nested: 0,
    global: [],
    documents: [],
    claude: {
      instructions: [],
      permissions: null,
      mcp: 0,
      mcpGlobal: false,
      extras: 0,
    },
    codex: {
      instructions: [],
      permissions: null,
      mcp: 0,
      mcpGlobal: false,
      extras: null,
    },
    hooks: 0,
    broad: false,
    checks: [],
    verifyTold: false,
    ci: [],
  },
});

/** Projeto "Portal" com a página de informações e os repositórios dados. */
function portal(repos: string[], git: Record<string, unknown> = {}) {
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case "get_preferences":
        return {
          theme: "light",
          density: "balanced",
          left: { visible: true, width: 224 },
          right: { visible: false, width: 258 },
        };
      case "list_projects":
        return [{ id: 3, name: "Portal", path: "/p/Portal", favorite: false }];
      case "project_overview":
        return overview(repos);
      case "git_overview":
        return git[(args as { repo: string }).repo];
      case "list_sessions":
      case "list_tasks":
        return [];
    }
  });
}

it("abre a página do projeto pelo Início e volta para a lista pelo menu", async () => {
  portal([]);
  render(<App />);
  fireEvent.click(await screen.findByText("Ver informações do projeto"));
  await screen.findByText("Portal escolar.");
  screen.getByText("Sem repositório Git");
  screen.getByText("Nenhuma instrução para agentes");
  expect(invoke).toHaveBeenCalledWith("project_overview", { id: 3 });
  expect(invoke).not.toHaveBeenCalledWith("git_overview", expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "Projetos" }));
  await screen.findByText("Últimos acessos");
  expect(screen.queryByText("Portal escolar.")).toBeNull();
});
it("mostra cada repositório quando o Git está só nas subpastas", async () => {
  portal(["api", "front"], {
    api: {
      branch: "main",
      changes: [],
      history: "a1b2 · 2026-12-20 · Ajusta login\n",
    },
    front: {
      branch: "develop",
      changes: [{ status: " M", path: "a.ts" }],
      history: "",
    },
  });
  render(<App />);
  fireEvent.click(await screen.findByText("Ver informações do projeto"));
  await screen.findByText("Portal escolar.");
  await screen.findByText("api");
  screen.getByText("front");
  screen.getByText("main");
  screen.getByText("develop");
  screen.getByText("Tudo salvo no Git");
  screen.getByText("1 alteração não salva no Git");
  screen.getByText("Último commit: Ajusta login · 2026-12-20");
  expect(screen.queryByText("Sem repositório Git")).toBeNull();
  expect(invoke).toHaveBeenCalledWith("git_overview", {
    project: 3,
    repo: "front",
  });
});

it("recolhe categorias independentes sem fechar a página e restaura a preferência", async () => {
  const view = render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Device Lab" }));
  const toggle = screen.getByRole("button", { name: "Testes" });
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "Device Lab" })).toBeNull();
  screen.getByText("Dispositivo");
  screen.getByRole("button", { name: "Docker Monitor" });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("save_preferences", {
      preferences: expect.objectContaining({ collapsed: { testing: true } }),
    }),
  );
  const saved = vi
    .mocked(invoke)
    .mock.calls.find(([cmd]) => cmd === "save_preferences")?.[1] as {
    preferences: unknown;
  };
  view.unmount();
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "get_preferences" ? saved.preferences : [],
  );
  render(<App />);
  const restored = await screen.findByRole("button", { name: "Testes" });
  expect(restored.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(restored);
  screen.getByRole("button", { name: "Device Lab" });
  fireEvent.click(screen.getByRole("button", { name: "Desenvolvimento" }));
  fireEvent.click(screen.getByLabelText("Ocultar navegação"));
  const rail = screen.getByRole("group", { name: "Desenvolvimento" });
  expect(
    [...rail.querySelectorAll("button")].map((b) =>
      b.getAttribute("aria-label"),
    ),
  ).toEqual(["Terminal", "Versionamento Git", "Docker Monitor", "MCP Plugins"]);
});

it("recolhe o menu para uma faixa de ícones com o nome na dica", async () => {
  render(<App />);
  await screen.findByRole("button", { name: "Device Lab" });
  fireEvent.click(screen.getByLabelText("Ocultar navegação"));
  const rail = screen.getByRole("complementary", { name: "Navegação" });
  const mcp = within(rail).getByRole("button", { name: "MCP Plugins" });
  expect(mcp.textContent).toBe("");
  expect(tipFor(mcp)?.text).toBe("MCP Plugins");
  fireEvent.click(mcp);
  expect(mcp.getAttribute("aria-current")).toBe("page");
  fireEvent.click(screen.getByLabelText("Mostrar navegação"));
  expect(screen.queryByRole("complementary", { name: "Navegação" })).toBeNull();
});

it("mantém o Device Lab e remove Servidores do menu e da faixa de ícones", async () => {
  render(<App />);
  await screen.findByRole("button", { name: "Device Lab" });
  expect(screen.queryByRole("button", { name: "Servidores" })).toBeNull();
  fireEvent.click(screen.getByLabelText("Ocultar navegação"));
  screen.getByRole("button", { name: "Device Lab" });
  expect(screen.queryByRole("button", { name: "Servidores" })).toBeNull();
});

it("conduz a conexão de um agente no Início quando nenhum está pronto", async () => {
  const prefs = {
    theme: "system",
    density: "balanced",
    left: { visible: true, width: 224 },
    right: { visible: true, width: 258 },
  };
  let ready = false;
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "list_projects") return [];
    if (cmd === "agent_status")
      return [
        {
          agent: "claude",
          state: ready ? "ready" : "login",
          installed: true,
          authenticated: ready,
        },
        {
          agent: "codex",
          state: "missing",
          installed: false,
          authenticated: null,
        },
      ];
    return prefs;
  });
  render(<App />);
  await screen.findByText("Conecte um agente para começar");
  screen.getByRole("button", { name: "Entrar" });
  ready = true;
  window.dispatchEvent(new Event("focus"));
  fireEvent.click(screen.getByRole("button", { name: "Agentes" }));
  expect(screen.getByRole("heading", { name: "Agentes" })).toBeTruthy();
});
