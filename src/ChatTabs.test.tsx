// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import {
  ChatTabs,
  MAX_CHAT_TABS,
  closeTab,
  openRequest,
  type ChatTabsState,
} from "./ChatTabs";
import type { ChatPosition } from "./Chat";
import { resetAgents } from "./agentStatus";
configure({ asyncUtilTimeout: 4000 });
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    constructor(public onmessage: (text: string) => void) {}
  },
}));
type Listener = (event: { payload: [number, number] }) => void;
const listeners = new Set<Listener>();
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, callback: Listener) => {
    if (name !== "chat-change") return () => {};
    listeners.add(callback);
    return () => listeners.delete(callback);
  },
}));
const project = {
  id: 5,
  name: "Exemplo",
  path: "/qa",
  favorite: false,
  createdAt: "",
  updatedAt: "",
  lastAccessedAt: "",
};
type Row = { id: number; title: string; status: string };
let rows: Row[];
const emit = (session: number) =>
  act(async () => {
    for (const listener of [...listeners]) listener({ payload: [5, session] });
  });
beforeEach(() => {
  resetAgents();
  listeners.clear();
  rows = [
    { id: 1, title: "Ajuste do login", status: "running" },
    { id: 2, title: "Testes do Jira", status: "permission" },
  ];
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    const a = args as { session?: number; agent?: string };
    switch (cmd) {
      case "agent_status":
        return [
          { agent: "claude", installed: true, authenticated: true },
          { agent: "codex", installed: true, authenticated: true },
        ];
      case "agent_models":
        return [{ id: "sonnet", label: "Sonnet", default: true }];
      case "agent_commands":
        return [];
      case "list_sessions":
        return rows.map((r) => ({ ...r, agent: "claude", archived: false }));
      case "get_turns": {
        const row = rows.find((r) => r.id === a.session)!;
        return [
          {
            id: 100 + row.id,
            prompt: "Pedido " + row.title,
            blocks: [{ kind: "assistant", text: "Resposta " + row.title }],
            status: row.status,
            permission:
              row.status === "permission"
                ? { key: "req", detail: "Comando do Jira" }
                : null,
          },
        ];
      }
      default:
        return null;
    }
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const stores = () => ({
  store: new Map<number, ChatTabsState>(),
  positions: new Map<number, ChatPosition>(),
});
const tabs = () => screen.getAllByRole("tab");

describe("estado das abas", () => {
  const at = (session: number | null): ChatPosition => ({
    session,
    agent: "claude",
  });
  it("abre uma aba vazia e reaproveita a aba da mesma conversa", () => {
    const first = openRequest(undefined, undefined);
    expect(first.tabs).toEqual([{ key: 1 }]);
    const two = openRequest(first, at(7));
    expect(two.tabs).toHaveLength(2);
    expect(openRequest(two, at(7))).toEqual({ ...two, active: 2 });
    // Uma tarefa sempre começa um rascunho próprio.
    const task = { id: 1, version: 1, prompt: "p", title: "t" };
    expect(openRequest(two, { ...at(null), task }).tabs).toHaveLength(3);
  });
  it("no limite, substitui a aba ativa", () => {
    let state = openRequest(undefined, undefined);
    for (let i = 1; i < MAX_CHAT_TABS; i++) state = openRequest(state, at(i));
    expect(state.tabs).toHaveLength(MAX_CHAT_TABS);
    const next = openRequest(state, at(99));
    expect(next.tabs).toHaveLength(MAX_CHAT_TABS);
    expect(next.tabs.find((t) => t.key === next.active)?.position).toEqual(
      at(99),
    );
  });
  it("fecha ativando a vizinha e nunca fica sem aba", () => {
    let state = openRequest(openRequest(undefined, at(1)), at(2));
    state = closeTab(state, state.active);
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].position).toEqual(at(1));
    state = closeTab(state, state.active);
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].position).toBeUndefined();
  });
});

it("mantém duas conversas abertas com o estado de cada uma", async () => {
  const { store, positions } = stores();
  positions.set(5, { session: 1, agent: "claude" });
  render(<ChatTabs store={store} positions={positions} project={project} />);
  await screen.findByText("Resposta Ajuste do login");
  await waitFor(() =>
    expect(tabs()[0].title).toBe("Ajuste do login · Processando"),
  );
  expect(positions.has(5)).toBe(false);

  fireEvent.click(screen.getByLabelText("Nova aba de conversa"));
  expect(tabs()).toHaveLength(2);
  expect(tabs()[1].getAttribute("aria-selected")).toBe("true");
  // Sem perder a primeira aba, que continua montada e oculta.
  expect(
    screen.getByText("Resposta Ajuste do login").closest("[hidden]"),
  ).not.toBeNull();
  const panel = screen.getByRole("tabpanel");
  await within(panel).findByText("Converse sobre Exemplo");

  // O aviso de outra conversa aguardando abre a conversa nesta aba.
  fireEvent.click(
    await within(panel).findByRole("button", {
      name: /Aguardando decisão · Testes do Jira/,
    }),
  );
  await within(screen.getByRole("tabpanel")).findByText("Comando do Jira");
  await waitFor(() =>
    expect(tabs()[1].title).toBe("Testes do Jira · Aguardando decisão"),
  );
  expect(tabs()[0].title).toBe("Ajuste do login · Processando");
});

it("leva à aba que já mostra a conversa escolhida", async () => {
  const { store, positions } = stores();
  positions.set(5, { session: 1, agent: "claude" });
  render(<ChatTabs store={store} positions={positions} project={project} />);
  await screen.findByText("Resposta Ajuste do login");
  fireEvent.click(screen.getByLabelText("Nova aba de conversa"));
  const panel = screen.getByRole("tabpanel");
  await within(panel).findByRole("button", { name: /Aguardando decisão/ });
  fireEvent.click(within(panel).getByLabelText("Histórico de conversas"));
  fireEvent.click(
    within(panel).getByRole("option", { name: /Ajuste do login/ }),
  );
  expect(tabs()).toHaveLength(2);
  expect(tabs()[0].getAttribute("aria-selected")).toBe("true");
  // A segunda aba continua no rascunho novo.
  expect(store.get(5)?.tabs[1].position?.session).toBeNull();
});

it("preserva o rascunho ao trocar de aba e marca a resposta nova", async () => {
  const { store, positions } = stores();
  positions.set(5, { session: 1, agent: "claude" });
  render(<ChatTabs store={store} positions={positions} project={project} />);
  await screen.findByText("Resposta Ajuste do login");
  fireEvent.change(
    within(screen.getByRole("tabpanel")).getByLabelText("Mensagem"),
    {
      target: { value: "rascunho da aba 1" },
    },
  );
  fireEvent.click(screen.getByLabelText("Nova aba de conversa"));
  rows[0].status = "done";
  await emit(1);
  await waitFor(() =>
    expect(tabs()[0].title).toBe("Ajuste do login · Resposta nova"),
  );
  fireEvent.click(tabs()[0]);
  const panel = screen.getByRole("tabpanel");
  expect(
    (within(panel).getByLabelText("Mensagem") as HTMLTextAreaElement).value,
  ).toBe("rascunho da aba 1");
  await waitFor(() => expect(tabs()[0].title).toBe("Ajuste do login"));
});

it("fecha a aba sem encerrar a conversa e restaura as abas ao voltar", async () => {
  const { store, positions } = stores();
  positions.set(5, { session: 1, agent: "claude" });
  const first = render(
    <ChatTabs store={store} positions={positions} project={project} />,
  );
  await screen.findByText("Resposta Ajuste do login");
  positions.set(5, { session: 2, agent: "claude" });
  first.unmount();
  render(<ChatTabs store={store} positions={positions} project={project} />);
  await screen.findByText("Comando do Jira");
  expect(tabs()).toHaveLength(2);
  fireEvent.click(screen.getByLabelText("Fechar aba Testes do Jira"));
  expect(tabs()).toHaveLength(1);
  expect(invoke).not.toHaveBeenCalledWith("edit_session", expect.anything());
  expect(invoke).not.toHaveBeenCalledWith("stop_turn", expect.anything());
  expect(tabs()[0].getAttribute("aria-selected")).toBe("true");
});
