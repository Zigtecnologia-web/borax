// @vitest-environment jsdom
import { expect, it } from "vitest";
import { savedView } from "./Tasks";
import { fold } from "./TaskStatus";

it("lê os filtros guardados e descarta valores inválidos", () => {
  expect(savedView(7)).toEqual({
    who: "me",
    filter: "Ativas",
    source: "Todas",
    owner: "Agentes",
    kind: "",
    epic: "",
  });
  localStorage.setItem(
    "borax.tasks.view.7",
    JSON.stringify({
      who: "712020:abc-1",
      filter: "Concluídas",
      source: "Jira",
      owner: "Codex",
      kind: "story",
      epic: "ME-28",
    }),
  );
  expect(savedView(7)).toMatchObject({ who: "712020:abc-1", kind: "story", epic: "ME-28" });
  localStorage.setItem(
    "borax.tasks.view.7",
    JSON.stringify({ who: 'x" OR 1=1', filter: "Outra", kind: "bug", epic: "ME-28 OR" }),
  );
  expect(savedView(7)).toMatchObject({ who: "me", filter: "Ativas", kind: "", epic: "" });
  localStorage.setItem("borax.tasks.view.7", "{");
  expect(savedView(7).who).toBe("me");
});

it("busca nos menus sem acento e sem caixa", () => {
  expect(fold("  Homologação ")).toBe("homologacao");
  expect(fold("PARA HOMOLOGAR").includes(fold("homol"))).toBe(true);
});
