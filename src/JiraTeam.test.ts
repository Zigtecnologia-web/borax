import { expect, it } from "vitest";
import { matchesKind, shortNames, teamJql, teamPeople } from "./JiraTeam";
import { matchesStatus, statusOptions } from "./TaskStatus";
import { fromIssue, issuePage, jiraCategory } from "./TaskJira";

const site = { id: "cloud", url: "https://example.org" };
const row = (key: string, status: object, assignee?: object) => ({
  key,
  id: key.replace(/\D/g, ""),
  fields: { summary: "Item " + key, status, updated: "2026-12-22", assignee },
});

it("monta a JQL da equipe com filtros e valores protegidos", () => {
  expect(
    teamJql({ code: "ME", who: "all", tab: "Todas", statuses: [], search: "" }),
  ).toBe('project = "ME" ORDER BY updated DESC');
  expect(
    teamJql({
      code: "ME",
      who: "712020:abc-1",
      tab: "Ativas",
      statuses: ["PARA FAZER", 'Em "teste"'],
      search: "convites (acesso)",
    }),
  ).toBe(
    'project = "ME" AND (assignee = "712020:abc-1" OR reporter = "712020:abc-1") AND statusCategory != Done AND status in ("PARA FAZER", "Em \\"teste\\"") AND text ~ "convites acesso" ORDER BY updated DESC',
  );
  expect(
    teamJql({ code: "ME", who: "all", tab: "Concluídas", statuses: [], search: "me-824" }),
  ).toBe('project = "ME" AND statusCategory = Done AND key = "ME-824" ORDER BY updated DESC');
  expect(() =>
    teamJql({ code: "ME", who: 'x" OR 1=1', tab: "", statuses: [], search: "" }),
  ).toThrow();
  expect(() =>
    teamJql({ code: 'ME" OR', who: "all", tab: "", statuses: [], search: "" }),
  ).toThrow();
});

it("reúne as pessoas pelo accountId e abrevia nomes repetidos", () => {
  const mates = teamPeople([
    { assignee: { accountId: "a:1", displayName: "Ana Lima" } },
    { assignee: { accountId: "a:1", displayName: "Ana Lima" } },
    { assignee: { accountId: "b:2", displayName: "Ana Souza" } },
    { assignee: { accountId: "c 3", displayName: "Inválido" } },
    { assignee: null },
    { assignee: { accountId: "d:4", displayName: "Bruno" } },
  ]);
  expect([...mates.keys()]).toEqual(["a:1", "b:2", "d:4"]);
  expect(mates.get("a:1")?.count).toBe(2);
  const names = shortNames([...mates.values()]);
  expect(names.get("a:1")).toBe("Ana L.");
  expect(names.get("b:2")).toBe("Ana S.");
  expect(names.get("d:4")).toBe("Bruno");
});

it("lê a categoria do status pela chave ou pelo id", () => {
  expect(jiraCategory({ statusCategory: { key: "new" } })).toBe("new");
  expect(jiraCategory({ statusCategory: { id: 4 } })).toBe("indeterminate");
  expect(jiraCategory({ statusCategory: { key: "done" } })).toBe("done");
  expect(jiraCategory({ name: "Sem categoria" })).toBe("");
  const body = fromIssue(
    row("ME-824", { name: "PARA FAZER", statusCategory: { key: "new" } }),
    site,
    1,
    "user",
  );
  expect(body.jira?.category).toBe("new");
});

it("ignora só a demanda malformada e segue a paginação", () => {
  const page = issuePage(
    {
      issues: [
        row("ME-1", { name: "Aberto" }),
        { key: "ME-2", id: "2", fields: { summary: "", status: {} } },
        { id: "3", fields: {} },
      ],
      nextPageToken: "next",
      isLast: false,
    },
    site,
    1,
    "user",
  );
  expect(page.items.map((i) => i.body.jira?.key)).toEqual(["ME-1"]);
  expect(page.skipped).toEqual(["ME-2", "item sem chave"]);
  expect(page.token).toBe("next");
  expect(() =>
    issuePage({ issues: [], isLast: false }, site, 1, "user"),
  ).toThrow();
});

it("lista os status usados por categoria e filtra só demandas do Jira", () => {
  const options = statusOptions(
    [
      { status: "Concluído", category: "done", completed: true },
      { status: "PARA FAZER", category: "new", completed: false },
      { status: "Em andamento", category: "indeterminate", completed: false },
      { status: "PARA FAZER", category: "new", completed: false },
      { status: "Antigo", completed: true },
      { status: "Sem dado", completed: false },
    ],
    ["Removido"],
  );
  expect(options.map((o) => [o.name, o.category, o.count])).toEqual([
    ["PARA FAZER", "new", 2],
    ["Em andamento", "indeterminate", 1],
    ["Antigo", "done", 1],
    ["Concluído", "done", 1],
    ["Removido", "", 0],
    ["Sem dado", "", 1],
  ]);
  const jira = fromIssue(
    row("ME-5", { name: "PARA FAZER", statusCategory: { key: "new" } }),
    site,
    1,
    "user",
  ).jira;
  expect(matchesStatus(jira, [])).toBe(true);
  expect(matchesStatus(null, [])).toBe(true);
  expect(matchesStatus(jira, ["PARA FAZER"])).toBe(true);
  expect(matchesStatus(jira, ["Concluído"])).toBe(false);
  expect(matchesStatus(null, ["PARA FAZER"])).toBe(false);
});

it("busca fotos por conta em lotes de 10 e ignora contas inválidas", async () => {
  const { peoplePhotos } = await import("./JiraPeople");
  const url = (id: string) =>
    "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net/" + id + "/48";
  const ids = Array.from({ length: 12 }, (_, i) => "a:" + i);
  const calls: string[][] = [];
  const found = await peoplePhotos([...ids, "x y", ids[0]!], async (batch) => {
    calls.push(batch);
    return {
      items: batch.map((accountId) => ({
        data: { data: { facets: { identity: { data: { accountId, picture: url(accountId) } } } } },
      })),
    };
  });
  expect(calls.map((c) => c.length)).toEqual([10, 2]);
  expect(found.size).toBe(12);
  expect(found.get("a:3")).toBe(url("a:3"));
  expect(await peoplePhotos(["a:1"], async () => { throw Error("falhou"); })).toEqual(new Map());
});

it("filtra por tipo e épico na JQL e na lista local", () => {
  expect(
    teamJql({ code: "ME", who: "all", tab: "", statuses: [], search: "", kind: "story", epic: "me-28" }),
  ).toBe('project = "ME" AND issuetype in ("História", "Story") AND parent = "ME-28" ORDER BY updated DESC');
  expect(
    teamJql({ code: "ME", who: "all", tab: "", statuses: [], search: "", kind: "task" }),
  ).toBe('project = "ME" AND issuetype in ("Tarefa", "Task") ORDER BY updated DESC');
  expect(() =>
    teamJql({ code: "ME", who: "all", tab: "", statuses: [], search: "", epic: 'x" OR 1=1' }),
  ).toThrow();
  expect(matchesKind({ kind: "História" }, "story")).toBe(true);
  expect(matchesKind({ kind: "Tarefa" }, "story")).toBe(false);
  expect(matchesKind({ kind: "Task" }, "task")).toBe(true);
  expect(matchesKind(null, "task")).toBe(false);
  expect(matchesKind(null, "")).toBe(true);
});

it("conta relatores na equipe e lê o épico pai", () => {
  const mates = teamPeople([
    {
      assignee: { accountId: "a:1", displayName: "Ana Lima" },
      reporter: { accountId: "r:9", displayName: "Rita Melo" },
    },
    {
      assignee: { accountId: "a:1", displayName: "Ana Lima" },
      reporter: { accountId: "a:1", displayName: "Ana Lima" },
    },
  ]);
  expect([...mates.keys()]).toEqual(["a:1", "r:9"]);
  expect(mates.get("a:1")?.count).toBe(2);
  const body = fromIssue(
    {
      key: "ME-70",
      id: "70",
      fields: {
        summary: "Item",
        status: { name: "Aberto" },
        updated: "2026-12-22",
        issuetype: { name: "História", hierarchyLevel: 0 },
        parent: {
          key: "ME-28",
          fields: { summary: "Edital", issuetype: { name: "Epic", hierarchyLevel: 1 } },
        },
      },
    },
    site,
    1,
    "user",
  );
  expect(body.jira?.epic).toBe("ME-28");
  expect(body.jira?.epicName).toBe("Edital");
  expect(body.jira?.parent).toBe("");
});

it("lê issues.nodes do MCP e respeita o cursor da última página", () => {
  const first = issuePage(
    {
      issues: {
        nodes: [row("APP-1", { name: "Aberta" })],
        pageInfo: { hasNextPage: true, endCursor: "pagina-2" },
      },
    },
    site,
    1,
    "user",
  );
  expect(first.items[0].body.jira?.key).toBe("APP-1");
  expect(first.token).toBe("pagina-2");
  const last = issuePage(
    {
      issues: {
        nodes: [],
        pageInfo: { hasNextPage: false, endCursor: "ignorar" },
      },
    },
    site,
    1,
    "user",
  );
  expect(last).toEqual({ items: [], skipped: [], token: "" });
  expect(() =>
    issuePage(
      { issues: { nodes: [], pageInfo: { hasNextPage: true } } },
      site,
      1,
      "user",
    ),
  ).toThrow(/próxima página/);
  expect(() =>
    issuePage({ issues: { totalCount: 0 } }, site, 1, "user"),
  ).toThrow();
});

it("lê um nó compacto sem inventar título, data ou chave", () => {
  const compact = {
    issueKey: "APP-2",
    issueId: "2",
    updatedAt: "2026-12-29",
    summary: "Conferir o perfil",
    status: "Aberta",
  };
  const page = issuePage(
    { issues: { nodes: [compact, { issueKey: "APP-3" }] } },
    site,
    1,
    "user",
  );
  expect(page.items[0].body.jira).toMatchObject({
    key: "APP-2",
    status: "Aberta",
    issue: "2",
  });
  expect(page.skipped).toEqual(["APP-3"]);
});
