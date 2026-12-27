// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { useProjects } from "./workspace";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function Probe() {
  const ws = useProjects(true, () => {});
  return (
    <>
      <p>{ws.restored ? "pronto" : "restaurando"}</p>
      <p>{ws.current?.name ?? "nenhum"}</p>
      <button onClick={() => ws.open(2)}>Trocar</button>
    </>
  );
}
const rows = [
  { id: 2, name: "Último", path: "/b" },
  { id: 1, name: "Antigo", path: "/a" },
];
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("reabre o último projeto e reconecta o MCP aprovado antes de liberar o início", async () => {
  const calls: string[] = [];
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    calls.push(cmd + JSON.stringify(args ?? {}));
    if (cmd === "list_projects") return rows;
  });
  render(<Probe />);
  await screen.findByText("pronto");
  screen.getByText("Último");
  expect(calls).toEqual([
    "list_projects{}",
    'activate_project{"id":2}',
    'mcp_resume{"project":2}',
  ]);
});

it("reconecta ao trocar de projeto", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "list_projects") return rows;
  });
  render(<Probe />);
  await screen.findByText("pronto");
  vi.mocked(invoke).mockClear();
  fireEvent.click(screen.getByText("Trocar"));
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("mcp_resume", { project: 2 }),
  );
});

it("fica no Início quando a pasta do último projeto sumiu", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "list_projects") return rows;
    if (cmd === "activate_project") throw new Error("Pasta ausente.");
  });
  render(<Probe />);
  await screen.findByText("pronto");
  screen.getByText("nenhum");
  expect(invoke).not.toHaveBeenCalledWith("mcp_resume", expect.anything());
});

it("libera o início sem projetos cadastrados", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "list_projects") return [];
  });
  render(<Probe />);
  await screen.findByText("pronto");
  expect(invoke).toHaveBeenCalledTimes(1);
});
