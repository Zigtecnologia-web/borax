import { expect, it } from "vitest";
import { diagnose, type Overview } from "./ProjectOverview";

const base: Overview["harness"] = {
  instructions: [
    { path: "AGENTS.md", tokens: 220, agents: ["claude", "codex"] },
  ],
  nested: 0,
  global: [
    { path: "~/.claude/CLAUDE.md", agent: "claude", tokens: 209 },
    { path: "~/.codex/AGENTS.md", agent: "codex", tokens: 0 },
  ],
  documents: [{ path: "docs/SPEC.md", exists: true }],
  claude: {
    instructions: ["AGENTS.md"],
    permissions: null,
    mcp: 0,
    mcpGlobal: false,
    extras: 0,
  },
  codex: {
    instructions: ["AGENTS.md"],
    permissions: null,
    mcp: 2,
    mcpGlobal: true,
    extras: null,
  },
  hooks: 0,
  broad: false,
  checks: [
    { kind: "tests", tools: ["Vitest", "cargo test"] },
    { kind: "format", tools: ["cargo fmt"] },
  ],
  verifyTold: true,
  ci: [],
};
const levels = (items: { level: string; title: string }[]) =>
  items.map((i) => `${i.level}:${i.title}`);

it("classifica o harness do BÓRAX como no protótipo", () => {
  const d = diagnose(base);
  expect(levels(d.instructions)).toEqual([
    "ok:AGENTS.md",
    "info:Instruções globais do Mac",
    "ok:Documentos citados",
  ]);
  expect(d.instructions[1].detail).toBe(
    "~/.claude/CLAUDE.md (~209 tokens) · ~/.codex/AGENTS.md (vazio)",
  );
  expect(levels(d.permissions)).toEqual([
    "warn:Nenhuma permissão de projeto",
    "ok:Nenhum hook",
    "info:Nenhum servidor MCP do projeto",
  ]);
  expect(d.permissions[2].detail).toBe("Só os 2 globais do Codex valem aqui");
  expect(levels(d.verification)).toEqual([
    "ok:Testes e formatação",
    "ok:As instruções mandam verificar",
    "bad:Sem CI",
  ]);
});

it("aponta o que falta e o que é arriscado", () => {
  const d = diagnose({
    ...base,
    instructions: [],
    documents: [{ path: "FALTA.md", exists: false }],
    claude: { ...base.claude, permissions: "3 liberadas · 0 bloqueadas" },
    broad: true,
    hooks: 2,
    checks: [{ kind: "lint", tools: ["ESLint"] }],
    ci: ["GitHub Actions"],
  });
  expect(levels(d.instructions)).toEqual([
    "bad:Nenhuma instrução para agentes",
    "info:Instruções globais do Mac",
    "warn:1 documento citado não existe",
  ]);
  expect(levels(d.permissions)).toEqual([
    "ok:Permissões do Claude Code",
    "warn:Terminal liberado sem aprovação",
    "info:2 hooks configurados",
    "info:Nenhum servidor MCP do projeto",
  ]);
  expect(levels(d.verification)).toEqual([
    "ok:Lint",
    "warn:Sem testes automáticos",
    "ok:CI: GitHub Actions",
  ]);
});
