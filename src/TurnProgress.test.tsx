// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  fireEvent,
  screen,
} from "@testing-library/react";
import {
  TurnProgress,
  describeTurn,
  timeline,
  duration,
  type Block,
} from "./TurnProgress";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const entry = {
  status: "running" as const,
  permission: null,
  started_at: 100,
  blocks: [],
};
function event(
  id: string,
  phase: "start" | "done" | "denied" | "failed",
  action: "edit" | "test" | "read" = "edit",
): Block {
  return {
    kind: "activity",
    text: id + " " + phase,
    activity: { id, phase, action, at: 103 },
  };
}
it("sincroniza pose e texto em paralelismo, recusa e resultado atrasado", () => {
  const blocks = [event("a", "start"), event("b", "start", "test")];
  const state = () => describeTurn({ ...entry, blocks }, timeline(blocks));
  expect(state()).toEqual({ pose: "working", text: "Trabalhando" });
  blocks.push(event("a", "denied"), event("a", "start"));
  expect(state().text).toBe("Rodando testes");
  blocks.push(event("b", "failed", "test"));
  expect(state()).toEqual({ pose: "thinking", text: "Pensando" });
  blocks.push({ kind: "assistant", text: "Resposta", streaming: true });
  expect(state()).toEqual({ pose: "thinking", text: "Respondendo" });
  expect(timeline(blocks).map((r) => r.phase)).toEqual(["denied", "failed"]);
  expect(timeline([event("x", "done"), event("x", "start")])[0].phase).toBe(
    "done",
  );
});
it("agrupa por turno, mantém o texto original e prioriza a espera", () => {
  const live = { ...entry, blocks: [event("a", "start", "read")] };
  const { rerender, container } = render(
    <TurnProgress entry={live} showPose />,
  );
  expect(screen.getByText("Lendo arquivo")).toBeTruthy();
  fireEvent.click(screen.getByText("1 atividade"));
  rerender(
    <TurnProgress
      showPose
      entry={{ ...live, status: "permission", permission: { fields: [] } }}
    />,
  );
  expect(screen.getByText("Aguardando resposta")).toBeTruthy();
  expect(container.querySelector(".bori")?.getAttribute("data-pose")).toBe(
    "attention",
  );
  rerender(
    <TurnProgress
      showPose
      entry={{ ...live, blocks: [...live.blocks, event("a", "done", "read")] }}
    />,
  );
  expect(screen.getByText("Pensando")).toBeTruthy();
  expect(screen.getByText("1 atividade").getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(container.querySelectorAll("pre")).toHaveLength(2);
  expect(screen.getByText("a done")).toBeTruthy();
});
it("conta a espera, fixa a duração e omite o tempo final desconhecido", () => {
  vi.useFakeTimers();
  vi.setSystemTime(159000);
  const { rerender } = render(<TurnProgress entry={entry} showPose={false} />);
  expect(screen.getByText("00:59")).toBeTruthy();
  rerender(
    <TurnProgress
      entry={{ ...entry, status: "permission" }}
      showPose={false}
    />,
  );
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText("01:00")).toBeTruthy();
  rerender(
    <TurnProgress
      entry={{ ...entry, status: "done", finished_at: 3701 }}
      showPose={false}
    />,
  );
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByText("1:00:01")).toBeTruthy();
  rerender(
    <TurnProgress entry={{ ...entry, status: "stopped" }} showPose={false} />,
  );
  expect(screen.queryByTitle("Tempo total do turno")).toBeNull();
  expect(duration(-5)).toBe("00:00");
});
it("não mantém ativa uma ferramenta sem identificador depois do resultado", () => {
  const blocks = [event("", "start"), event("", "done")];
  expect(describeTurn({ ...entry, blocks }, timeline(blocks)).text).toBe(
    "Pensando",
  );
});

function worker(
  title: string,
  state: "running" | "done" | "starting" | "failed",
): Block {
  return {
    kind: "activity",
    text: "Subagente",
    worker: { title, events: [{ at: 101, state }] },
  };
}
it("separa subagentes das ferramentas e prioriza as decisões", () => {
  const turn = {
    ...entry,
    blocks: [worker("Interface", "running"), worker("Dados", "running")],
  };
  const { rerender, container } = render(
    <TurnProgress entry={turn} showPose />,
  );
  expect(screen.getByText("Coordenando 2 subagentes")).toBeTruthy();
  expect(screen.getByText("2 em execução")).toBeTruthy();
  expect(container.querySelector(".bori")?.getAttribute("data-pose")).toBe(
    "working",
  );
  expect(container.querySelector(".activityToggle")).toBeNull();
  rerender(<TurnProgress entry={{ ...turn, status: "permission" }} showPose />);
  expect(screen.getByText("Aguardando decisão")).toBeTruthy();
  expect(container.querySelector(".bori")?.getAttribute("data-pose")).toBe(
    "attention",
  );
  const partial = {
    ...entry,
    blocks: [worker("Interface", "done"), worker("Dados", "running")],
  };
  rerender(<TurnProgress entry={partial} showPose={false} />);
  expect(screen.getByText("Coordenando 1 subagente")).toBeTruthy();
  expect(screen.getByText("1 em execução · 1 concluído")).toBeTruthy();
  expect(container.querySelector(".bori")).toBeNull();
  rerender(
    <TurnProgress entry={{ ...partial, status: "done" }} showPose={false} />,
  );
  expect(screen.getByText("1 concluído · 1 sem confirmação")).toBeTruthy();
  expect(screen.queryByText(/em execução/)).toBeNull();
});
it("não deduz sucesso da delegação ou do término do turno", () => {
  const turn = { ...entry, blocks: [worker("A", "starting")] };
  expect(describeTurn(turn, []).text).toBe("Iniciando 1 subagente");
  const { container } = render(
    <TurnProgress
      entry={{
        ...entry,
        status: "done",
        blocks: [worker("A", "failed"), worker("B", "done")],
      }}
      showPose={false}
    />,
  );
  expect(screen.getByText("1 concluído · 1 falha")).toBeTruthy();
  expect(container.querySelector(".bori")).toBeNull();
});
