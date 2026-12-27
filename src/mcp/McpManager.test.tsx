// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { McpManager } from "./McpManager";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
let notify: () => void;
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (_name: string, listener: () => void) => {
    notify = listener;
    return () => {};
  },
}));
const api = vi.mocked(invoke);
afterEach(() => {
  cleanup();
  api.mockReset();
});
it("salva argumentos separados e não inicia ao cadastrar", async () => {
  api.mockImplementation(async (cmd) => (cmd === "mcp_save" ? 1 : []));
  render(<McpManager />);
  await screen.findByText("Nenhum servidor cadastrado");
  fireEvent.click(screen.getByText("Adicionar servidor"));
  fireEvent.change(screen.getByLabelText("Nome"), {
    target: { value: "Fixture" },
  });
  fireEvent.change(screen.getByLabelText("Executável"), {
    target: { value: "node" },
  });
  fireEvent.change(screen.getByLabelText(/Argumentos/), {
    target: { value: "a b.js\n--stdio" },
  });
  fireEvent.click(screen.getByText("Salvar"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("mcp_save", {
      id: null,
      config: {
        name: "Fixture",
        description: "",
        executable: "node",
        args: ["a b.js", "--stdio"],
        timeout: 20,
        url: "",
        settings: { values: {}, credential: "", variable: "" },
        execution: 30,
        retries: 0,
        cwd: false,
        auto: false,
      },
    }),
  );
  expect(api.mock.calls.some(([cmd]) => cmd === "mcp_connect")).toBe(false);
});
it("separa catálogo, ausência de recursos e diagnóstico", async () => {
  api.mockResolvedValue([
    {
      id: 1,
      config: {
        name: "Fixture",
        args: [],
        executable: "node",
        description: "",
        timeout: 10,
      },
      live: {
        logs: [[1, "Conectado."]],
        status: "connected",
        catalog: {
          tools: [{ name: "example" }],
          resources: [],
          prompts: [],
          protocol: "2026-07-28",
        },
      },
    },
  ]);
  render(<McpManager />);
  fireEvent.click(await screen.findByRole("button", { name: "Avançado" }));
  await screen.findByText(/Protocolo 2026/);
  fireEvent.click(screen.getByRole("button", { name: "Tools" }));
  screen.getByText("example");
  fireEvent.click(screen.getByRole("button", { name: "Resources" }));
  screen.getByText("Nenhuma entrada disponível.");
  fireEvent.click(screen.getByRole("button", { name: "Logs" }));
  screen.getByText(/Conectado\./);
  fireEvent.click(screen.getByText("Desconectar"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("mcp_disconnect", {
      id: 1,
      config: undefined,
    }),
  );
});

it("habilita o mesmo cadastro por projeto sem iniciar o servidor", async () => {
  const projects = ["Loja", "Portal"].map((name, i) => ({
    id: i + 1,
    name,
    path: "/" + name,
    favorite: false,
    createdAt: "",
    updatedAt: "",
    lastAccessedAt: "",
  }));
  const enabled = new Map([[1, true]]);
  api.mockImplementation(async (cmd, args) => {
    if (cmd === "mcp_servers")
      return [
        {
          id: 5,
          config: { name: "Docs", args: [], executable: "node" },
          live: { logs: [], status: "idle", catalog: null },
        },
      ];
    if (cmd === "mcp_links")
      return Array.from(enabled, ([project, on]) => ({
        project,
        enabled: on,
        server: 5,
        settings: { values: {} },
        rules: [],
      }));
    if (cmd === "mcp_link") {
      const input = args as { project: number; enabled: boolean };
      enabled.set(input.project, input.enabled);
    }
  });
  const view = render(<McpManager projects={projects} current={1} />);
  const toggle = await screen.findByRole("switch", {
    name: "Docs em Loja",
    checked: true,
  });
  fireEvent.click(toggle);
  await screen.findByRole("switch", { checked: false });
  expect(api).toHaveBeenCalledWith("mcp_link", {
    project: 1,
    id: 5,
    enabled: false,
  });
  expect(screen.getByText("Conectar").hasAttribute("disabled")).toBe(true);
  view.rerender(<McpManager projects={projects} current={2} />);
  fireEvent.click(
    screen.getByRole("switch", { name: "Docs em Portal", checked: false }),
  );
  await screen.findByRole("switch", { checked: true });
  expect(api).toHaveBeenCalledWith("mcp_link", {
    project: 2,
    id: 5,
    enabled: true,
  });
  view.rerender(<McpManager projects={projects} current={1} />);
  expect(
    screen.getByRole("switch", { name: "Docs em Loja", checked: false }),
  ).toBeTruthy();
  expect(
    api.mock.calls.some(([cmd]) =>
      ["mcp_save", "mcp_remove", "mcp_connect"].includes(cmd),
    ),
  ).toBe(false);
});

it("aguarda a descoberta real e distingue alterações, catálogo igual e falha", async () => {
  let refresh: { state: string; at?: number; changed?: boolean } | null = null;
  api.mockImplementation(async (cmd) => {
    if (cmd === "mcp_servers")
      return [
        {
          id: 8,
          config: { name: "Docs", args: [], executable: "node" },
          live: {
            logs: [],
            refresh,
            status: refresh?.state === "failed" ? "error" : "connected",
            error:
              refresh?.state === "failed"
                ? "Tempo limite de descoberta."
                : null,
            catalog: null,
          },
        },
      ];
    if (cmd === "mcp_refresh") {
      refresh = { state: "running" };
      return;
    }
    return [];
  });
  render(<McpManager />);
  fireEvent.click(await screen.findByRole("button", { name: "Avançado" }));
  for (const changed of [false, true, null]) {
    fireEvent.click(await screen.findByText("Atualizar capacidades"));
    const button = await screen.findByText("Atualizando…");
    expect(button.hasAttribute("disabled")).toBe(true);
    await screen.findByText(/Consultando as capacidades/);
    expect(screen.queryByText(/Atualização concluída/)).toBeNull();
    refresh =
      changed === null
        ? { state: "failed" }
        : { state: "done", at: 1750000000, changed };
    await act(async () => notify());
    if (changed === null) {
      await screen.findByText(/Falha ao atualizar capacidades. Tempo limite/);
    } else {
      await screen.findByText(
        changed ? /O catálogo mudou/ : /Nenhuma alteração/,
      );
      expect(screen.getByRole("status").textContent).toMatch(/\d\d:\d\d:\d\d/);
    }
  }
  expect(api.mock.calls.filter(([cmd]) => cmd === "mcp_refresh")).toHaveLength(
    3,
  );
});

it("pede latest no projeto conectado e mostra a versão após reconectar", async () => {
  let updated = false;
  api.mockImplementation(async (cmd) => {
    if (cmd === "mcp_servers")
      return [
        {
          id: 8,
          can_update: true,
          config: {
            name: "Docs",
            args: ["-y", "@sistemas/mcp"],
            executable: "Npx",
          },
          live: {
            logs: [],
            project: 42,
            status: "connected",
            previous_version: updated ? "0.1.4" : null,
            catalog: { version: updated ? "0.1.5" : "0.1.4" },
          },
        },
      ];
    if (cmd === "mcp_connect") updated = true;
    return [];
  });
  render(<McpManager current={1} />);
  fireEvent.click(await screen.findByRole("button", { name: "Avançado" }));
  fireEvent.click(await screen.findByText("Atualizar versão e reiniciar"));
  await screen.findByText(/Versão anterior 0.1.4 · Versão atual 0.1.5/);
  expect(api).toHaveBeenCalledWith("mcp_connect", {
    id: 8,
    project: 42,
    latest: true,
  });
  expect(
    api.mock.calls.some(([cmd]) =>
      ["mcp_disconnect", "mcp_save", "mcp_refresh"].includes(cmd),
    ),
  ).toBe(false);
});

it("separa conexão de ferramentas no chat e respeita exceções por agente", async () => {
  const projects = [
    {
      id: 1,
      name: "Loja",
      path: "/Loja",
      favorite: false,
      createdAt: "",
      updatedAt: "",
      lastAccessedAt: "",
    },
  ];
  const live = {
    status: "connected",
    project: 1,
    logs: [],
    catalog: {
      tools: [
        { name: "read", schema: {} },
        { name: "write", schema: {} },
      ],
      resources: [],
      prompts: [],
      templates: [],
    },
  };
  const rules = [
    { agent: "inspector", kind: "tools", identifier: "*", policy: "allow" },
  ];
  api.mockImplementation(async (cmd) =>
    cmd === "mcp_servers"
      ? [{ id: 2, config: { name: "Jira", args: [] }, live }]
      : cmd === "mcp_origins"
        ? []
        : [
            {
              project: 1,
              server: 2,
              enabled: true,
              settings: { values: {} },
              rules: [...rules],
            },
          ],
  );
  render(<McpManager current={1} projects={projects} />);
  await screen.findByText(/Para liberar o acesso/);
  expect(screen.getAllByText("Bloqueado")).toHaveLength(2);
  screen.getByText("Conectado · sem ferramentas liberadas");
  expect(screen.queryByLabelText("Perfil MCP")).toBeNull();
  expect(screen.queryByText(/Contas e diagnóstico/)).toBeNull();
  expect(api.mock.calls.some(([cmd]) => cmd === "mcp_origins")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Avançado" }));
  screen.getByText("Claude Code · 0 de 2");
  rules.push(
    { agent: "claude", kind: "tools", identifier: "*", policy: "ask" },
    { agent: "claude", kind: "tools", identifier: "write", policy: "deny" },
  );
  await act(async () => notify());
  await screen.findByText("Claude Code · 1 de 2 · 1 com aprovação");
  screen.getByText("Codex CLI · 0 de 2");
  rules.push({
    agent: "codex",
    kind: "tools",
    identifier: "read",
    policy: "allow",
  });
  await act(async () => notify());
  await screen.findByText("Codex CLI · 1 de 2 · 1 sem aprovação");
  live.project = 2;
  await act(async () => notify());
  await screen.findByText("Em outro projeto");
  expect(screen.queryByText("Ferramentas no chat")).toBeNull();
  expect(api.mock.calls.some(([cmd]) => cmd === "mcp_rule")).toBe(false);
});

it("mostra as origens equivalentes sem opção de exceção e mantém a permissão de ferramentas", async () => {
  const projects = [
    {
      id: 1,
      name: "Loja",
      path: "/Loja",
      favorite: false,
      createdAt: "",
      updatedAt: "",
      lastAccessedAt: "",
    },
  ];
  const live = {
    status: "idle",
    project: 1,
    authentication: "completed",
    logs: [],
    catalog: null,
  };
  const rules: {
    agent: string;
    kind: string;
    identifier: string;
    policy: string;
  }[] = [];
  api.mockImplementation(async (cmd) => {
    if (cmd === "mcp_servers")
      return [{ id: 5, config: { name: "Jira", args: [] }, live }];
    if (cmd === "mcp_links")
      return [
        {
          project: 1,
          server: 5,
          enabled: true,
          settings: { values: {} },
          rules: [...rules],
        },
      ];
    if (cmd === "mcp_origins") return ["atlassian", "claude.ai Atlassian Rovo"];
  });
  render(<McpManager current={1} projects={projects} />);
  fireEvent.click(await screen.findByRole("button", { name: "Avançado" }));
  fireEvent.change(await screen.findByLabelText("Perfil MCP"), {
    target: { value: "claude" },
  });
  fireEvent.click(await screen.findByText("Contas e diagnóstico"));
  screen.getByText(/concluída nesta execução.*Sem conexão ativa/);
  expect(api.mock.calls.some(([cmd]) => cmd === "mcp_rule")).toBe(false);
  await screen.findByText(
    /Origens equivalentes no agente · atlassian · claude.ai Atlassian Rovo/,
  );
  expect(screen.queryByText(/Manter conta separada/)).toBeNull();
  expect(
    (screen.getByLabelText("claude tools *") as HTMLSelectElement).value,
  ).toBe("deny");
  fireEvent.change(screen.getByLabelText("Perfil MCP"), {
    target: { value: "inspector" },
  });
  expect(screen.queryByText("Contas e diagnóstico")).toBeNull();
});
