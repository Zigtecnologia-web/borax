// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { DockerMonitor } from "./DockerMonitor";
import { type Container, duration, interval } from "./docker";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const api = vi.mocked(invoke);
const first: Container = {
  id: "a",
  name: "api",
  state: "exited",
  exit: 0,
  started: "2026-12-01T00:00:00Z",
  finished: "2026-12-01T01:05:00Z",
  created: "2025-01-01T00:00:00Z",
  restarting: false,
  policy: "no",
  image: "node:24",
  status: "Exited",
  service: "",
  number: "",
  project: "",
  limit: 0,
  ports: "",
  usage: null,
};
const second = {
  ...first,
  id: "b",
  name: "db",
  state: "running",
  image: "postgres:16",
  status: "Up",
  usage: { cpu: 12, bytes: 2048, pids: 5, percent: 2 },
};
const data = { context: "colima", containers: [first, second] };
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  api.mockReset();
});
it("usa início e fim, sem contar a idade ou datas nulas", () => {
  expect(duration(first, Date.now())).toBe("1h 5min");
  expect(duration(second, Date.parse("2026-12-03T02:00:00Z"))).toBe("2d 2h");
  expect(duration({ ...first, started: "0001-01-01T00:00:00Z" }, 0)).toBe("—");
});
it("ordena por métrica, inspeciona e filtra por estado e imagem", async () => {
  api.mockResolvedValue(data);
  render(<DockerMonitor panel={null} />);
  await screen.findByText("colima");
  fireEvent.click(screen.getByText("CPU"));
  expect(screen.getAllByRole("row")[1].textContent).toContain("db");
  fireEvent.click(screen.getByText("db"));
  screen.getByText("Sem projeto");
  fireEvent.change(screen.getByLabelText("Filtrar estado"), {
    target: { value: "exited" },
  });
  expect(screen.queryByText("db")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "postgres" },
  });
  screen.getByText(/Nenhum resultado/);
});
it("distingue desconexão de uma lista vazia", async () => {
  api
    .mockRejectedValueOnce({
      context: "local",
      message: "Indisponível",
      offline: true,
    })
    .mockResolvedValueOnce({ ...data, containers: [] });
  render(<DockerMonitor panel={null} />);
  await screen.findByRole("alert");
  expect(screen.queryByText(/Nenhum container/)).toBeNull();
  fireEvent.click(screen.getByText("Tentar novamente"));
  await screen.findByText(/Nenhum container/);
});
it("suspende consultas em segundo plano e ao desmontar", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  api.mockResolvedValue(data);
  const view = render(<DockerMonitor panel={null} />);
  await act(() => vi.advanceTimersByTimeAsync(interval));
  expect(api).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  await act(() => vi.advanceTimersByTimeAsync(interval * 2));
  expect(api).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(false);
  await act(async () => {
    fireEvent(document, new Event("visibilitychange"));
  });
  view.unmount();
  await vi.advanceTimersByTimeAsync(interval * 2);
  expect(api).toHaveBeenCalledTimes(3);
});

it("mantém a tabela e os filtros enquanto reconecta ao voltar", async () => {
  api.mockResolvedValueOnce(data).mockRejectedValueOnce("offline");
  const view = render(<DockerMonitor panel={null} />);
  await screen.findByText("api");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "api" } });
  view.rerender(<DockerMonitor panel={null} visible={false} />);
  expect(api).toHaveBeenCalledTimes(1);
  view.rerender(<DockerMonitor panel={null} />);
  screen.getByText("api");
  expect(screen.queryByText("db")).toBeNull();
  await screen.findByRole("alert");
  screen.getByText("api");
  expect(api).toHaveBeenCalledTimes(2);
});

it.each(["Colima", "Docker Desktop"])(
  "inicia %s uma vez e reconecta",
  async (runtime) => {
    let finish!: () => void;
    api
      .mockRejectedValueOnce({
        context: "local",
        offline: true,
        message: "Offline",
        runtime,
      })
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(data);
    render(<DockerMonitor panel={null} />);
    const button = await screen.findByRole("button", {
      name: "Iniciar " + runtime,
    });
    fireEvent.click(button);
    await screen.findByText("Iniciando " + runtime + "…");
    fireEvent.click(button);
    expect(api).toHaveBeenCalledTimes(2);
    expect(api).toHaveBeenLastCalledWith("docker_action", {
      context: "local",
      action: { kind: "startEngine", runtime },
    });
    finish();
    await screen.findByText(/Conectado/);
    expect(screen.queryByText("Iniciar " + runtime)).toBeNull();
  },
);

it("inicia só o escolhido e retira ações dos dados antigos após falha", async () => {
  api
    .mockResolvedValueOnce(data)
    .mockRejectedValueOnce("Porta ocupada")
    .mockRejectedValueOnce({
      context: "outro",
      offline: true,
      message: "Offline",
    });
  render(<DockerMonitor panel={null} />);
  const button = await screen.findByRole("button", { name: "Iniciar api" });
  expect(screen.queryByRole("button", { name: "Iniciar db" })).toBeNull();
  fireEvent.click(button);
  await screen.findByText("Porta ocupada");
  expect(api).toHaveBeenCalledWith("docker_action", {
    context: "colima",
    action: { kind: "start", id: first.id },
  });
  fireEvent.click(screen.getByLabelText("Fechar aviso"));
  await screen.findByText(/Dados anteriores/);
  expect(screen.queryByRole("button", { name: /Iniciar|Parar/ })).toBeNull();
});

it("para somente o container ativo e volta a oferecer início", async () => {
  let finish!: () => void;
  api
    .mockResolvedValueOnce(data)
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({
      ...data,
      containers: [first, { ...second, state: "exited", usage: null }],
    });
  render(<DockerMonitor panel={null} />);
  const stop = await screen.findByRole("button", { name: "Parar db" });
  expect(screen.queryByRole("button", { name: "Parar api" })).toBeNull();
  fireEvent.click(stop);
  await screen.findByText("Parando db…");
  fireEvent.click(stop);
  expect(api).toHaveBeenCalledTimes(2);
  expect(api).toHaveBeenLastCalledWith("docker_action", {
    context: data.context,
    action: { kind: "stop", id: second.id },
  });
  finish();
  await screen.findByRole("button", { name: "Iniciar db" });
  expect(screen.queryByRole("button", { name: "Parar db" })).toBeNull();
});
