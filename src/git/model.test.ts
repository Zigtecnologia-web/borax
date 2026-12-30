import { expect, it } from "vitest";
import type { Task } from "../Tasks";
import {
  branchName,
  changeKind,
  describeGroup,
  groupRows,
  matchTask,
  period,
  reviewUrl,
  risky,
  search,
  stageOf,
  type Branch,
  type Links,
  type Repo,
} from "./model";

const task = (id: number, title: string, key?: string, kind = "História") =>
  ({
    id,
    version: 1,
    session: null,
    body: { title, done: false, jira: key ? { key, kind } : null },
  }) as unknown as Task;
const branch = (name: string, more: Partial<Branch> = {}): Branch => ({
  name,
  local: true,
  remote: null,
  tip: "abc",
  at: 100,
  author: "Ana",
  subject: "",
  ahead: 2,
  behind: 0,
  unpushed: 0,
  incoming: 0,
  within: [],
  subjects: [],
  copy: null,
  elsewhere: false,
  ...more,
});
const tasks = [
  task(1, "Corrigir autenticação com Google", "ME-142", "Bug"),
  task(2, "Exportar relatório de frequência", "ME-150"),
  task(3, "Revisar textos de boas-vindas"),
];
const repo = (branches: Branch[], more: Partial<Repo> = {}): Repo => ({
  path: "",
  data: {
    current: "main",
    base: "main",
    bases: ["main", "develop"],
    remote: "origin",
    web: null,
    branches,
    limited: false,
  },
  ...more,
});
const links: Links = { tasks: {}, bases: {} };

it("descobre a tarefa pelo vínculo, pelo nome, pelos commits ou por palpite", () => {
  expect(matchTask(branch("qualquer"), tasks, 3)).toMatchObject({
    how: "manual",
    task: tasks[2],
  });
  for (const name of ["feature/ME-142-login", "me_142", "fix/me142"])
    expect(matchTask(branch(name), tasks)).toMatchObject({
      how: "name",
      key: "ME-142",
    });
  // 1420 não é 142, e siglas técnicas não são tarefas.
  expect(matchTask(branch("me-1420"), tasks).task).toBeUndefined();
  expect(matchTask(branch("fix/UTF-8"), tasks).key).toBeUndefined();
  expect(
    matchTask(branch("ajustes", { subjects: ["ME-150 Ajusta filtro"] }), tasks),
  ).toMatchObject({ how: "commits", key: "ME-150" });
  expect(matchTask(branch("ABC-9-x"), tasks)).toEqual({
    key: "ABC-9",
    how: "name",
  });
  expect(matchTask(branch("feature/142-login"), tasks).guess).toBe(tasks[0]);
  expect(matchTask(branch("exportar-relatorio"), tasks).guess).toBe(tasks[1]);
  expect(matchTask(branch("teste"), tasks).guess).toBeUndefined();
});

it("encontra a branch com a mensagem do PO, o link ou o código", () => {
  const groups = groupRows(
    [
      repo([
        branch("main"),
        branch("fix/ME-142"),
        branch("rel", { subjects: ["ME-150 csv"], at: 200 }),
        branch("solta"),
      ]),
    ],
    tasks,
    links,
  );
  expect(groups.map((g) => g.key)).toEqual(["ME-150", "ME-142", undefined]);
  const find = (q: string) =>
    search(groups, q, describeGroup).map((g) => g.key ?? g.rows[0].branch.name);
  expect(find("https://x.atlassian.net/browse/ME-142")).toEqual(["ME-142"]);
  expect(find("me-150")).toEqual(["ME-150"]);
  expect(find("Oi! Sobe por favor a tarefa da autenticação do Google")).toEqual(
    ["ME-142"],
  );
  expect(find("relatorio")).toEqual(["ME-150"]);
  expect(find("solta")).toEqual(["solta"]);
  expect(find("pagamento")).toEqual([]);
});

it("explica em que ponto do caminho a branch está", () => {
  const stage = (b: Branch, r = repo([b])) =>
    stageOf(groupRows([r], tasks, links)[0].rows[0]);
  expect(stage(branch("x"))).toMatchObject({ done: false, waiting: true });
  expect(stage(branch("x", { remote: "origin/x", unpushed: 1 })).text).toBe(
    "Falta enviar 1 commit.",
  );
  expect(stage(branch("x", { remote: "origin/x" })).text).toBe(
    "Enviada. 2 commits ainda fora da main.",
  );
  expect(stage(branch("x", { within: ["develop"] })).done).toBe(false);
  expect(stage(branch("x", { within: ["main"] })).done).toBe(true);
  // Junção com squash só aparece no GitHub, e vale enquanto a branch não muda.
  const pull = {
    branch: "x",
    state: "MERGED",
    base: "main",
    tip: "abc",
  };
  const pulls = { state: "ok", items: [pull] } as unknown as Repo["pulls"];
  const sent = branch("x", { remote: "origin/x" });
  expect(stage(sent, repo([sent], { pulls })).done).toBe(true);
  const later = { ...sent, tip: "novo" };
  expect(stage(later, repo([later], { pulls })).done).toBe(false);
});

it("sugere nomes no padrão do repositório e endereços de revisão", () => {
  expect(branchName(tasks[0], [branch("fix/a"), branch("fix/b")])).toBe(
    "fix/ME-142-corrigir-autenticacao-com-google",
  );
  expect(branchName(tasks[2], [])).toBe(
    "feature/revisar-textos-de-boas-vindas",
  );
  expect(reviewUrl("https://gitlab.com/a/b", "main", "f/x")).toContain(
    "source_branch%5D=f%2Fx",
  );
  expect(reviewUrl("https://github.com/a/b", "main", "x")).toBe(
    "https://github.com/a/b/compare/main...x",
  );
});

it("separa por semana e protege arquivos de credenciais", () => {
  const now = new Date(2026, 11, 30, 12); // quarta-feira
  const at = (d: number) => new Date(2026, 11, d, 9).getTime() / 1000;
  expect(period(at(28), now)).toBe("Esta semana");
  expect(period(at(27), now)).toBe("Semana passada");
  expect(period(at(10), now)).toBe("Último mês");
  expect(risky("api/.env.local")).toBe(true);
  expect(risky(".env.example")).toBe(false);
  expect(changeKind("UU").tone).toBe("conflict");
  expect(changeKind(" D").label).toBe("Excluído");
});
