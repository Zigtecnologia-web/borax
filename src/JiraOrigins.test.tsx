// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { jiraAvailable, JiraPanel, syncJira } from "./TaskJira";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function mount() {
  render(
    <JiraPanel
      project={12}
      preferred="codex"
      onLinked={vi.fn()}
      onRemote={vi.fn()}
      save={vi.fn()}
    />,
  );
}
function tools(id: number, server: string) {
  return [
    "atlassianUserInfo",
    "getAccessibleAtlassianResources",
    "searchJiraIssuesUsingJql",
  ].map((key) => ({ id, server, kind: "tools", key }));
}
const claude = -4503599627370497;

it("mantém as origens separadas e usa o agente do servidor escolhido", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    const { agent } = args as { agent: string };
    if (cmd === "mcp_chat") return tools(4, "Local");
    if (cmd === "jira_agent_tools") {
      if (agent === "codex") throw Error("Codex indisponível");
      return tools(claude, "Claude Code · Demo");
    }
    throw Error("Consulta interrompida");
  });
  mount();
  await screen.findByText("Claude Code · Demo");
  await screen.findByText("BÓRAX · Local");
  fireEvent.click(screen.getByText("Claude Code · Demo"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("jira_read", {
      background: false,
      op: {
        agent: "claude",
        project: 12,
        id: claude,
        kind: "tools",
        key: "atlassianUserInfo",
        args: {},
      },
    }),
  );
});

it("não junta ferramentas de perfis diferentes para simular acesso", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd !== "mcp_chat") return [];
    const { agent } = args as { agent: string };
    const all = tools(4, "Local");
    return agent === "claude" ? all.slice(0, 2) : all.slice(2);
  });
  mount();
  await screen.findByText(/Nenhum Jira disponível/);
  expect(screen.queryByText("Consultar conta e sites")).toBeNull();
});

it("abre o projeto direto, reduz páginas grandes e mostra o progresso até salvar", async () => {
  const calls: number[] = [];
  const onLinked = vi.fn();
  let release!: (v: string[]) => void;
  const pending = new Promise<string[]>((resolve) => {
    release = resolve;
  });
  vi.mocked(invoke).mockImplementation(async (cmd, params) => {
    const { agent, op } = params as {
      agent: string;
      op: { key: string; args: { maxResults: number } };
    };
    switch (cmd) {
      case "jira_agent_tools":
        return agent === "claude"
          ? [
              ...tools(claude, "Claude Code · Demo"),
              { kind: "tools", key: "listJiraProjects", id: claude },
            ]
          : [];
      case "mcp_chat":
      case "list_tasks":
        return [];
      case "jira_binding":
        return null;
      case "jira_apply":
        return pending;
      case "jira_read": {
        const wrap = (data: unknown) => ({ structuredContent: { data } });
        if (op.key === "atlassianUserInfo")
          return wrap({ accountId: "me", displayName: "Ana" });
        if (op.key === "getAccessibleAtlassianResources")
          return wrap([{ id: "test", url: "https://demo.atlassian.net" }]);
        if (op.key === "listJiraProjects")
          return wrap({ values: [{ key: "APP", name: "Trilhas" }] });
        if (op.key === "searchJiraIssuesUsingJql") {
          calls.push(op.args.maxResults);
          if (calls.length === 1) throw Error("Resposta Jira muito grande.");
          return wrap({
            issues: [
              {
                id: 123,
                key: "APP-1",
                fields: {
                  status: { name: "Aberta" },
                  summary: "Revisar",
                  updated: "2026-12-29",
                },
              },
            ],
            isLast: true,
          });
        }
      }
    }
    throw Error(cmd);
  });
  render(
    <JiraPanel
      project={19}
      preferred="codex"
      onLinked={onLinked}
      onRemote={vi.fn()}
      save={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByText("Trilhas"));
  fireEvent.click(
    screen.getByRole("button", { name: "Importar tarefas · APP" }),
  );
  await screen.findByText("Salvando tarefas no BÓRAX…");
  expect(calls).toEqual([25, 12]);
  expect(onLinked).not.toHaveBeenCalled();
  release([]);
  await waitFor(() =>
    expect(onLinked).toHaveBeenCalledWith(
      expect.objectContaining({ agent: "claude", code: "APP" }),
      1,
      [],
    ),
  );
});

it("distingue uma busca vazia de uma página inteiramente inválida", async () => {
  let issues: unknown[] = [{ key: "APP-10", fields: {} }];
  const persisted = vi.fn();
  const binding = {
    server: 4,
    agent: "claude" as const,
    account: "me",
    cloud: "test",
    url: "https://demo.atlassian.net",
    code: "APP",
    name: "Trilhas",
    synced: "",
  };
  vi.mocked(invoke).mockImplementation(async (cmd, params) => {
    if (cmd === "jira_binding") return null;
    if (cmd === "list_tasks") return [];
    if (cmd === "mcp_chat") return tools(4, "Demo");
    if (cmd === "jira_apply") {
      persisted();
      return [];
    }
    const key = (params as { op: { key: string } }).op.key;
    return {
      structuredContent:
        key === "atlassianUserInfo"
          ? { accountId: "me" }
          : { issues, isLast: true },
    };
  });
  await expect(syncJira(21, binding, false)).rejects.toThrow(
    /campos necessários/,
  );
  expect(persisted).not.toHaveBeenCalled();
  issues = [];
  await expect(syncJira(21, binding, false)).resolves.toMatchObject({
    count: 0,
    skipped: [],
  });
  expect(persisted).toHaveBeenCalledTimes(1);
});

it("usa o catálogo local sem iniciar os agentes nem consultar a conta", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd, params) => {
    const { agent } = params as { agent: string };
    if (cmd === "mcp_chat" && agent === "claude") return tools(5, "Demo");
    return [];
  });
  expect(await jiraAvailable(13, () => true)).toBe(true);
  expect(
    vi.mocked(invoke).mock.calls.every(([cmd]) => cmd === "mcp_chat"),
  ).toBe(true);
});

it("não combina servidores e não usa uma descoberta de projeto encerrado", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "mcp_chat")
      return [...tools(4, "Demo").slice(0, 2), ...tools(5, "Outro").slice(2)];
    return tools(claude, "Demo");
  });
  expect(await jiraAvailable(12, () => false)).toBe(false);
  expect(vi.mocked(invoke).mock.calls).toHaveLength(2);
  vi.mocked(invoke).mockRejectedValue(new Error("Desconectado"));
  expect(await jiraAvailable(14, () => true)).toBe(false);
});
