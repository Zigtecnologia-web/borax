import { expect, it, vi } from "vitest";

const calls: { cmd: string; args: Record<string, unknown> }[] = [];
let catalog: unknown[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, a: { op?: { args: Record<string, unknown> } }) => {
    calls.push({ cmd, args: a?.op?.args ?? {} });
    if (cmd === "mcp_chat") return catalog;
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            data: {
              isLast: true,
              issues: [
                {
                  id: "1",
                  key: "ME-1",
                  fields: {
                    summary: "Item",
                    updated: "2026-12-22",
                    status: { name: "A FAZER" },
                    assignee: { accountId: "a:1", displayName: "Ana Lima" },
                  },
                },
              ],
            },
          }),
        },
      ],
    };
  },
}));

const binding = {
  server: 1,
  agent: "claude" as const,
  cloud: "c",
  account: "me:1",
  url: "https://example.org",
  name: "Projeto",
  code: "ME",
  synced: "",
};

it("não memoriza a visão da busca enquanto o servidor MCP não conectou", async () => {
  const { searchIssues } = await import("./TaskJira");
  const views = () =>
    calls.filter((c) => c.cmd === "jira_read").map((c) => c.args.view ?? "compacta");
  catalog = [];
  await searchIssues(binding, 1, "project = ME", { background: true });
  catalog = [
    {
      id: 1,
      kind: "tools",
      key: "searchJiraIssuesUsingJql",
      schema: { properties: { view: {} } },
    },
  ];
  await searchIssues(binding, 1, "project = ME", { background: true });
  await searchIssues(binding, 1, "project = ME", { background: true });
  expect(views()).toEqual(["compacta", "full", "full"]);
  expect(calls.filter((c) => c.cmd === "mcp_chat")).toHaveLength(2);
});
