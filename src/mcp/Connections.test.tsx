// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { McpManager } from "./McpManager";
import { ChatTools } from "./ChatTools";
import { useConnectionStartup, useConnections } from "./Connections";
import { ServiceDetails, type Connections, type Native } from "./Connections";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async () => () => {},
}));
const api = vi.mocked(invoke);
afterEach(() => {
  cleanup();
  api.mockReset();
});
const projects = [
  {
    id: 1,
    name: "Mais Estudo",
    path: "/m",
    favorite: false,
    createdAt: "",
    updatedAt: "",
    lastAccessedAt: "",
  },
];
const entry = (over: object) => ({
  target: "",
  tools: null,
  holder: null,
  suspended: false,
  ...over,
});
const snapshots = {
  claude: [
    entry({
      name: "claude.ai Gmail",
      label: "Gmail",
      origin: "cloud",
      status: "connected",
    }),
    entry({
      name: "claude.ai Slack",
      label: "Slack",
      origin: "cloud",
      status: "auth",
    }),
    entry({
      name: "claude.ai Notion",
      label: "Notion",
      origin: "cloud",
      status: "auth",
    }),
    entry({
      name: "claude.ai Atlassian Rovo",
      label: "Atlassian Rovo",
      origin: "cloud",
      status: "connected",
      holder: 5,
      suspended: true,
    }),
    entry({
      name: "atlassian",
      label: "atlassian",
      origin: "local",
      status: "auth",
      holder: 5,
      suspended: true,
    }),
  ],
  codex: [
    entry({
      name: "app:connector_mail",
      label: "Gmail",
      origin: "app",
      status: "connected",
    }),
    entry({
      name: "app:connector_jira",
      label: "Jira",
      origin: "app",
      status: "connected",
      holder: 5,
      suspended: true,
    }),
  ],
};
function mock(checked: boolean) {
  api.mockImplementation(async (cmd, args) => {
    const a = args as { agent: "claude" | "codex"; refresh?: boolean };
    if (cmd === "mcp_servers")
      return [
        {
          id: 5,
          config: { name: "Jira", args: [] },
          live: { status: "idle", project: 1, logs: [], catalog: null },
        },
      ];
    if (cmd === "mcp_links")
      return [
        {
          project: 1,
          server: 5,
          enabled: true,
          settings: { values: {} },
          rules: [],
        },
      ];
    if (cmd === "mcp_connections")
      return checked || a.refresh
        ? { at: 1797880000, entries: snapshots[a.agent], error: null }
        : { at: 0, entries: [], error: null };
  });
}

it("mostra as abas e consulta os agentes sem cadastrar servidores", async () => {
  api.mockImplementation(async (cmd, args) => {
    if (cmd !== "mcp_connections") return [];
    const { agent, refresh } = args as {
      agent: "claude" | "codex";
      refresh: boolean;
    };
    return refresh
      ? { at: 1, entries: [snapshots[agent][0]], error: null }
      : { at: 0, entries: [], error: null };
  });
  render(<McpManager projects={projects} />);
  await screen.findByText("Nenhum servidor cadastrado");
  const open = (name: string) =>
    fireEvent.click(screen.getByRole("tab", { name }));
  open("Claude");
  screen.getByText(/Selecione um projeto para ver as conexões do Claude/);
  expect(api.mock.calls.some(([cmd]) => cmd === "mcp_connections")).toBe(false);
  fireEvent.change(screen.getByLabelText("Projeto para conexão"), {
    target: { value: "1" },
  });
  await screen.findByTitle("via claude.ai");
  open("Codex");
  fireEvent.click(await screen.findByTitle("via ChatGPT"));
  screen.getByRole("heading", { name: /Gmail/ });
  open("BÓRAX");
  screen.getByText("Nenhum servidor cadastrado");
  expect(screen.queryByRole("heading", { name: /Gmail/ })).toBeNull();
});

it("separa as conexões em abas BÓRAX, Claude e Codex e busca em cada uma", async () => {
  mock(false);
  const { container } = render(<McpManager current={1} projects={projects} />);
  const tab = (name: string) => screen.getByRole("tab", { name });
  await screen.findByRole("tab", { name: "BÓRAX" });
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
    "BÓRAX",
    "Claude",
    "Codex",
  ]);
  expect(tab("BÓRAX").getAttribute("aria-selected")).toBe("true");
  // BÓRAX: só os servidores cadastrados, com a origem que o chat usa.
  await screen.findByText("Usando claude.ai");
  const cards = () =>
    [...container.querySelectorAll(".mcpCards .mcpCard strong")].map(
      (s) => s.textContent,
    );
  expect(cards()).toEqual(["Jira"]);
  const refreshes = () =>
    api.mock.calls.filter(
      ([cmd, args]) =>
        cmd === "mcp_connections" && (args as { refresh: boolean }).refresh,
    ).length;
  await waitFor(() => expect(refreshes()).toBe(2));
  // Claude: só as conexões do Claude, sem as suspensas pelo BÓRAX.
  fireEvent.click(tab("Claude"));
  await waitFor(() => expect(cards()).toEqual(["Gmail"]));
  expect(container.querySelectorAll(".mcpCards .mcpLogo svg")).toHaveLength(1);
  expect(screen.queryByText("Slack")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: /Disponíveis para conectar · 2/ }),
  );
  screen.getByText("Slack");
  fireEvent.change(screen.getByLabelText("Buscar conexão"), {
    target: { value: "gma" },
  });
  expect(screen.queryByText("Slack")).toBeNull();
  // Codex: só as do Codex.
  fireEvent.click(tab("Codex"));
  expect(
    (screen.getByLabelText("Buscar conexão") as HTMLInputElement).value,
  ).toBe("");
  expect(cards()).toEqual(["Gmail"]);
  expect(screen.queryByRole("button", { name: /Disponíveis/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Gmail/ }));
  await screen.findByText("Codex · ChatGPT");
  fireEvent.change(screen.getByLabelText("Buscar conexão"), {
    target: { value: "xyz" },
  });
  screen.getByText(/Nada encontrado/);
  expect(refreshes()).toBe(2);
});

it("resume no chat o que cada agente recebe", async () => {
  mock(true);
  const manage = vi.fn();
  render(<ChatTools project={1} agent="codex" manage={manage} />);
  const button = await screen.findByRole("button", {
    name: /Ferramentas · 0 de 1/,
  });
  screen.getByLabelText("Precisa de atenção");
  fireEvent.click(button);
  await screen.findByText("Codex recebe nesta conversa");
  screen.getByText(/BÓRAX · desconectado/);
  await screen.findByText(/Jira fica suspenso nesta conversa/);
  screen.getByText("Gmail");
  fireEvent.click(screen.getByRole("button", { name: "Gerenciar conexões" }));
  expect(manage).toHaveBeenCalled();
  expect(api.mock.calls.some(([cmd]) => cmd === "mcp_rule")).toBe(false);
});

it("autoriza pelo navegador: página fixa para nuvem e login do Codex para local", async () => {
  api.mockResolvedValue(undefined);
  const refresh = vi.fn(async () => {});
  const c = {
    data: {},
    loading: {},
    refresh,
    checked: true,
    project: 1,
  } as unknown as Connections;
  const { rerender } = render(
    <ServiceDetails
      connections={c}
      service={{
        key: "slack",
        label: "Slack",
        by: {
          claude: entry({
            name: "claude.ai Slack",
            label: "Slack",
            origin: "cloud",
            status: "auth",
          }) as Native,
        },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Abrir claude.ai" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("mcp_agent_page", { target: "claude" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Verificar" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(["claude"]));
  rerender(
    <ServiceDetails
      connections={c}
      service={{
        key: "linear",
        label: "Linear",
        by: {
          codex: entry({
            name: "linear",
            label: "Linear",
            origin: "local",
            status: "auth",
          }) as Native,
        },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Autorizar" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("mcp_agent_login", {
      project: 1,
      name: "linear",
    }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(["codex"]));
  expect(screen.queryByText("Autorize com: codex mcp login linear")).toBeNull();
});

it("compartilha a descoberta do Início com MCP e respeita o cache do projeto", async () => {
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  const refreshed: string[] = [];
  api.mockImplementation(async (cmd, args) => {
    if (cmd !== "mcp_connections") return [];
    const { agent, project, refresh } = args as {
      agent: string;
      project: number;
      refresh: boolean;
    };
    if (refresh) {
      refreshed.push(project + ":" + agent);
      await waiting;
    }
    return { at: refresh || agent === "claude" ? 1 : 0, entries: [], error: null };
  });
  const startup = renderHook((id: number) => useConnectionStartup(id), {
    initialProps: 0,
  });
  expect(api).not.toHaveBeenCalled();
  startup.rerender(1);
  await waitFor(() => expect(refreshed).toEqual(["1:codex"]));
  const screen = renderHook(() => useConnections(1, true));
  await waitFor(() => expect(screen.result.current.loading.codex).toBe(true));
  finish();
  await waitFor(() => expect(screen.result.current.data.codex?.at).toBe(1));
  startup.rerender(2);
  await waitFor(() => expect(refreshed).toEqual(["1:codex", "2:codex"]));
});
