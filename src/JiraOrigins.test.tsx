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
import { JiraPanel } from "./TaskJira";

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
  const selector = screen.getByLabelText<HTMLSelectElement>("Servidor");
  expect(selector.value).toBe("0");
  fireEvent.change(selector, { target: { value: String(claude) } });
  fireEvent.click(screen.getByText("Consultar conta e sites"));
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
