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
const ipc = vi.mocked(invoke);
afterEach(() => {
  cleanup();
  ipc.mockReset();
});
function open(available = true) {
  ipc.mockImplementation(async (cmd, args) => {
    if (cmd === "mcp_chat")
      return [
        "atlassianUserInfo",
        "getAccessibleAtlassianResources",
        "searchJiraIssuesUsingJql",
      ].map((key) => ({ kind: "tools", key, id: 8, server: "Atlassian MCP" }));
    if (cmd === "jira_cloud_available") return available;
    if (cmd === "jira_cloud_connect")
      return {
        session: "session",
        sites: [{ id: "a", url: "https://demo.atlassian.net", name: "Demo" }],
      };
    if (cmd === "jira_cloud_read") {
      const { query } = args as { query: { type: string } };
      if (query.type === "account")
        return { accountId: "fixture", displayName: "Ana" };
      if (query.type === "projects")
        return { values: [{ key: "APP", name: "Trilhas" }], isLast: true };
      if (query.type === "assigned")
        return {
          issues: [
            {
              key: "APP-1",
              id: "1",
              fields: { summary: "Mapa", status: { name: "Aberta" } },
            },
          ],
          isLast: true,
        };
    }
    if (cmd !== "jira_cloud_disconnect")
      throw Error("Chamada inesperada: " + cmd);
  });
  return render(
    <JiraPanel
      project={5}
      preferred="claude"
      onLinked={vi.fn()}
      save={vi.fn()}
      onRemote={vi.fn()}
    />,
  );
}
it("preserva o servidor MCP selecionado após a prévia direta e encerra o acesso", async () => {
  open();
  const select = await screen.findByRole("combobox", { name: "Servidor" });
  fireEvent.change(select, { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: "Jira Cloud" }));
  expect(screen.queryByRole("combobox", { name: "Servidor" })).toBeNull();
  fireEvent.click(await screen.findByText("Conectar Jira Cloud"));
  fireEvent.click(await screen.findByText("Trilhas"));
  fireEvent.click(screen.getByText("Consultar minhas demandas"));
  await screen.findByText("APP-1");
  fireEvent.click(screen.getByRole("button", { name: "MCP" }));
  await waitFor(() =>
    expect(ipc).toHaveBeenCalledWith("jira_cloud_disconnect", {
      project: 5,
      session: "session",
    }),
  );
  expect(
    (screen.getByRole("combobox", { name: "Servidor" }) as HTMLSelectElement)
      .value,
  ).toBe("8");
  expect(
    ipc.mock.calls.every(
      ([cmd]) => cmd === "mcp_chat" || cmd.startsWith("jira_cloud_"),
    ),
  ).toBe(true);
});
it("sem serviço configurado, o MCP continua disponível e o login não é iniciado", async () => {
  open(false);
  fireEvent.click(screen.getByText("Jira Cloud"));
  await screen.findByText(/ainda não está configurada/);
  expect(screen.queryByText("Conectar Jira Cloud")).toBeNull();
  fireEvent.click(screen.getByText("MCP"));
  await screen.findByText("Atlassian MCP");
  expect(ipc.mock.calls.some(([cmd]) => cmd === "jira_cloud_connect")).toBe(
    false,
  );
});
