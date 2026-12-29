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
import { Explorer, Preview } from "./Explorer";
import { useProjects } from "./workspace";

let changed: (event: { payload: number }) => void;
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: typeof changed) => {
    if (name === "files-change") changed = handler;
    return () => {};
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./Document", () => ({
  default: ({ source }: { source: string }) => <p>{source}</p>,
}));

function Files() {
  const ws = useProjects(true, () => {});
  if (!ws.current) return <button onClick={() => ws.open(1)}>Abrir</button>;
  return (
    <>
      <Explorer ws={ws} git={false} />
      {ws.file && <Preview ws={ws} />}
    </>
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("atualiza a pasta expandida e a prévia, agrupando eventos do projeto ativo", async () => {
  let edited = false;
  const file = (name: string) => ({ name, path: "src/" + name, folder: false });
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "list_projects") return [{ id: 1, name: "Projeto" }];
    if (cmd === "read_file") return edited ? "Depois" : "Antes";
    if (cmd === "list_files") {
      const { path, query } = args as { path: string; query: string };
      if (query) return { items: edited ? [file("novo.ts")] : [] };
      if (!path) return { items: [{ path: "src", name: "src", folder: true }] };
      return {
        items: edited ? [file("a.ts"), file("novo.ts")] : [file("a.ts")],
      };
    }
  });
  render(<Files />);
  fireEvent.click(screen.getByText("Abrir"));
  fireEvent.click(await screen.findByText("src"));
  fireEvent.click(await screen.findByText("a.ts"));
  await screen.findByText("Antes");
  vi.clearAllMocks();
  edited = true;
  act(() => {
    changed({ payload: 2 });
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 420));
  });
  expect(invoke).not.toHaveBeenCalled();
  act(() => {
    changed({ payload: 1 });
    changed({ payload: 1 });
  });
  await screen.findByText("novo.ts");
  await screen.findByText("Depois");
  expect(screen.getByTitle("src").getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByTitle("src/a.ts").getAttribute("aria-current")).toBe(
    "true",
  );
  expect(invoke).toHaveBeenCalledTimes(3);

  edited = false;
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "novo" } });
  await screen.findByText("Nenhum resultado.");
  edited = true;
  act(() => changed({ payload: 1 }));
  await screen.findByText("src/novo.ts", {}, { timeout: 3000 });
  expect((search as HTMLInputElement).value).toBe("novo");
});

function OpenFile() {
  const ws = useProjects(true, () => {});
  if (!ws.current) return <button onClick={() => ws.open(1)}>Abrir</button>;
  if (!ws.file)
    return (
      <button onClick={() => ws.show("app/Http/UserController.php")}>
        Ver arquivo
      </button>
    );
  return <Preview ws={ws} />;
}

it("abre código só leitura com números de linha e busca sem substituir", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "list_projects") return [{ id: 1, name: "Projeto" }];
    if (cmd === "read_file")
      return "<?php\nclass UserController {\n  function x() { return User::query()->first(); }\n}\n";
  });
  const { container } = render(<OpenFile />);
  fireEvent.click(screen.getByText("Abrir"));
  fireEvent.click(await screen.findByText("Ver arquivo"));
  const content = await screen.findByLabelText(
    "Visualizar app/Http/UserController.php",
  );
  expect(content.getAttribute("aria-readonly")).toBe("true");
  expect(container.querySelector(".cm-lineNumbers")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Buscar/ }));
  expect(container.querySelector(".cm-search")).toBeTruthy();
  // Só leitura: a busca não oferece substituir.
  expect(container.querySelector(".cm-search [name=replace]")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Fechar arquivo" }));
  expect(screen.getByText("Ver arquivo")).toBeTruthy();
});
