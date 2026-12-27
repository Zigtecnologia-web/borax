// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { SessionPicker, type PickerSession } from "./SessionPicker";

const agents = { claude: "Claude Code", codex: "OpenAI Codex" };
const labels = {
  running: "Processando…",
  permission: "Aguardando decisão",
  done: "Concluída",
  failed: "Com erro",
  stopped: "Interrompida",
};
const sessions: PickerSession[] = [
  {
    id: 1,
    title: "Revisão do relatório",
    agent: "claude",
    status: "done",
    archived: false,
  },
  {
    id: 2,
    title: "Ajuste do login",
    agent: "codex",
    status: "running",
    archived: false,
    queued: [1, 2],
  },
  {
    id: 3,
    title: "Migração antiga",
    agent: "claude",
    status: "done",
    archived: true,
  },
  {
    id: 4,
    title: "Testes do Jira",
    agent: "claude",
    status: "permission",
    archived: false,
    subdir: "api",
  },
];
afterEach(cleanup);
const setup = (selected: number | null = 1) => {
  const onPick = vi.fn();
  render(
    <SessionPicker
      sessions={sessions}
      selected={selected}
      agents={agents}
      labels={labels}
      onPick={onPick}
    />,
  );
  return onPick;
};
const open = () =>
  fireEvent.click(screen.getByLabelText("Histórico de conversas"));
const list = () => screen.getByRole("listbox", { name: "Conversas" });
const names = () =>
  within(list())
    .getAllByRole("option")
    .map((o) => o.querySelector("strong")!.textContent);

it("mostra a conversa atual e agrupa a lista por situação", () => {
  setup(2);
  const trigger = screen.getByLabelText("Histórico de conversas");
  expect(trigger.textContent).toContain("Ajuste do login");
  expect(trigger.textContent).toContain(
    "OpenAI Codex · Processando… · 2 na fila",
  );
  open();
  expect(names()).toEqual([
    "Nova conversa",
    "Ajuste do login",
    "Testes do Jira",
    "Revisão do relatório",
    "Migração antiga",
  ]);
  expect(
    within(list()).getByRole("group", { name: "Encerradas" }).textContent,
  ).toContain("Migração antiga");
  expect(document.activeElement).toBe(
    screen.getByLabelText("Pesquisar conversas"),
  );
  // O cursor começa na conversa atual.
  const active = list().querySelector(".active strong");
  expect(active?.textContent).toBe("Ajuste do login");
});

it("pesquisa sem diferenciar acentos e escolhe pelo teclado", () => {
  const onPick = setup();
  open();
  const search = screen.getByLabelText("Pesquisar conversas");
  fireEvent.change(search, { target: { value: "migracao" } });
  expect(names()).toEqual(["Migração antiga"]);
  fireEvent.change(search, { target: { value: "codex" } });
  expect(names()).toEqual(["Ajuste do login"]);
  fireEvent.change(search, { target: { value: "api" } });
  expect(names()).toEqual(["Testes do Jira"]);
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.keyDown(search, { key: "ArrowUp" });
  fireEvent.keyDown(search, { key: "Enter" });
  expect(onPick).toHaveBeenCalledWith(3);
  expect(screen.queryByRole("listbox")).toBeNull();
});

it("avisa quando nada corresponde e fecha com Esc sem escolher", () => {
  const onPick = setup();
  open();
  fireEvent.change(screen.getByLabelText("Pesquisar conversas"), {
    target: { value: "zzz" },
  });
  expect(screen.getByRole("status").textContent).toContain(
    "Nenhuma conversa encontrada",
  );
  fireEvent.keyDown(screen.getByLabelText("Pesquisar conversas"), {
    key: "Escape",
  });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(onPick).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(
    screen.getByLabelText("Histórico de conversas"),
  );
});

it("abre conversa nova pelo clique e fecha ao clicar fora", () => {
  const onPick = setup();
  open();
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole("listbox")).toBeNull();
  open();
  fireEvent.click(within(list()).getByText("Nova conversa"));
  expect(onPick).toHaveBeenCalledWith(null);
});
