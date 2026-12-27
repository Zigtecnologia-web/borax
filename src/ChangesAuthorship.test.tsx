// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { Changes } from "./Changes";

vi.mock("@tauri-apps/api/event", () => ({
  listen: async () => () => {},
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const item = (path: string, uncertain: boolean) => ({
  path,
  repository: null,
  kind: "Modificado",
  added: 1,
  removed: 0,
  conflict: false,
  undone: false,
  uncertain,
});

it("marca como de autoria incerta só os arquivos sem edição do agente", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "list_reviews")
      return [
        {
          id: 1,
          session: 1,
          subdir: "",
          agent: "claude",
          request: "Atualize o texto",
          at: 1,
          summary: {
            count: 2,
            added: 2,
            removed: 0,
            partial: false,
            overlap: false,
            undone: 0,
          },
        },
      ];
    if (cmd === "review_files")
      return [item("a.ts", false), item("b.ts", true)];
    return null;
  });
  render(<Changes project={1} />);
  expect(await screen.findByText("Autoria incerta")).toBeTruthy();
  expect(screen.getAllByText("Autoria incerta")).toHaveLength(1);
  const flagged = screen.getByText("Autoria incerta").closest("button");
  expect(flagged?.textContent).toContain("b.ts");
});
