// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Project } from "../workspace";
import { GitPage } from "./GitPage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const project = { id: 1, name: "Trilhas", path: "/p" } as Project;
const base = {
  local: true,
  remote: null,
  tip: "a",
  at: Date.now() / 1000,
  author: "Ana",
  subject: "",
  ahead: 1,
  behind: 0,
  unpushed: 0,
  incoming: 0,
  within: [],
  subjects: [],
  copy: null,
  elsewhere: false,
};
let answers: Record<string, unknown>;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  answers = {
    detect_git: [{ path: "", branch: "main" }],
    list_tasks: [
      {
        id: 7,
        version: 1,
        session: null,
        body: {
          title: "Corrigir login",
          done: false,
          jira: { key: "ME-142", status: "Em andamento" },
        },
      },
      {
        id: 8,
        version: 1,
        session: null,
        body: { title: "Exportar notas", done: false, jira: null },
      },
    ],
    git_links: { tasks: {}, bases: {} },
    git_branches: {
      current: "feature/ME-142",
      base: "main",
      bases: ["main"],
      remote: "origin",
      web: null,
      limited: false,
      branches: [
        { ...base, name: "main", ahead: 0 },
        { ...base, name: "feature/ME-142" },
        { ...base, name: "exportar-notas", remote: "origin/exportar-notas" },
      ],
    },
    git_overview: {
      branch: "feature/ME-142",
      history: "",
      changes: [
        { status: " M", path: "src/login.ts" },
        { status: "??", path: ".env" },
      ],
    },
    git_file: { before: "a\n", after: "b\n", edits: [[0, 1, 0, 1]] },
    list_sessions: [{ id: 1, status: "running" }],
  };
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    const value = answers[cmd as string];
    if (value instanceof Error) throw value.message;
    return value;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const show = (query = "") => {
  const chat = vi.fn();
  render(
    <GitPage
      project={project}
      preferred="claude"
      request={{ query, seq: 1 }}
      revision={0}
      chat={chat}
    />,
  );
  return chat;
};
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

it("encontra a branch da tarefa e só envia depois de confirmar", async () => {
  show("sobe a tarefa do login");
  const card = await screen.findByRole("region", { name: "ME-142" });
  within(card).getByText("Corrigir login");
  within(card).getByText(/só neste computador/);
  expect(screen.queryByRole("region", { name: "Exportar notas" })).toBeNull();
  fireEvent.click(
    within(card).getByRole("button", { name: "Enviar ao remoto" }),
  );
  expect(invoke).not.toHaveBeenCalledWith("git_push", expect.anything());
  click("Enviar");
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("git_push", {
      project: 1,
      repo: "",
      branch: "feature/ME-142",
    }),
  );
  await screen.findByText("feature/ME-142 enviada ao remoto.");
});

it("confirma o palpite de tarefa e avisa do agente ao trocar de branch", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("git_link", {
      project: 1,
      repo: "",
      branch: "exportar-notas",
      task: 8,
    }),
  );
  click("Trocar para esta");
  await screen.findByText(/Há um agente trabalhando/);
  screen.getByText(/2 alterações não salvas vão/);
  expect(invoke).not.toHaveBeenCalledWith("git_switch", expect.anything());
});

it("faz commit dos marcados com o código da tarefa e não repete após falha no envio", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: /^Alterações/ }));
  const env = await screen.findByLabelText<HTMLInputElement>("Incluir .env");
  expect(env.checked).toBe(false);
  fireEvent.change(screen.getByLabelText("Mensagem do commit"), {
    target: { value: "Ajusta retorno" },
  });
  click("Fazer commit de 1 arquivo");
  answers.git_push = new Error("Sem internet");
  click("Commit e enviar");
  await screen.findByText("Sem internet");
  delete answers.git_push;
  click("Commit e enviar");
  await screen.findByText("Commit feito e enviado ao remoto.");
  const commits = vi
    .mocked(invoke)
    .mock.calls.filter(([cmd]) => cmd === "git_commit");
  expect(commits).toEqual([
    [
      "git_commit",
      {
        project: 1,
        repo: "",
        branch: "feature/ME-142",
        paths: ["src/login.ts"],
        message: "ME-142 Ajusta retorno",
      },
    ],
  ]);
});

it("orienta quando não há repositório", async () => {
  answers.detect_git = [];
  show();
  await screen.findByText("Sem repositório Git");
  expect(screen.queryByRole("button", { name: "Nova branch" })).toBeNull();
});
