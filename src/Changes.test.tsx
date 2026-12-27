import { expect, it } from "vitest";
import { unified, lineSummary } from "./Changes";
it("agrupa remoções antes das adições e preserva o contexto após uma inserção", () => {
  const result = unified({
    before: "a\nb\nc\n",
    after: "a\nx\ny\nc\n",
    edits: [[1, 2, 1, 3]],
  });
  expect(result.rows).toEqual([
    { a: 0, b: 0, change: false },
    { a: 1, change: true },
    { b: 1, change: true },
    { a: undefined, b: 2, change: true },
    { a: 2, b: 3, change: false },
  ]);
});
it("diferencia uma linha em branco de um arquivo vazio", () => {
  expect(
    unified({ before: "", after: "\n", edits: [[0, 0, 0, 1]] }).rows,
  ).toEqual([{ a: undefined, b: 0, change: true }]);
  expect(
    unified({ before: "x", after: "", edits: [[0, 1, 0, 0]] }).rows,
  ).toEqual([{ a: 0, b: undefined, change: true }]);
});
it("omite contagens vazias e distingue singular e plural", () => {
  expect(lineSummary({ added: 18, removed: 0 })).toBe("18 linhas adicionadas");
  expect(lineSummary({ added: 0, removed: 1 })).toBe("1 linha removida");
  expect(lineSummary({ added: 1, removed: 2 })).toBe(
    "1 linha adicionada · 2 linhas removidas",
  );
  expect(lineSummary({ added: 0, removed: 0 })).toBe("");
});
