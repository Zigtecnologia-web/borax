// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { siClaude } from "simple-icons";
import { AgentLogo } from "./AgentLogo";

afterEach(cleanup);

it("mostra a marca da Anthropic para o Claude Code, na cor da marca", () => {
  const { container } = render(<AgentLogo agent="claude" />);
  const svg = container.querySelector("svg")!;
  expect(svg.getAttribute("aria-hidden")).toBe("true");
  expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
  expect(svg.querySelector("path")!.getAttribute("d")).toBe(siClaude.path);
  expect(svg.style.fill).toBe("#" + siClaude.hex);
});

it("mostra a marca da OpenAI para o Codex, na cor do texto do tema", () => {
  const { container } = render(<AgentLogo agent="codex" />);
  const svg = container.querySelector("svg")!;
  expect(svg.dataset.agentLogo).toBe("codex");
  expect(svg.getAttribute("viewBox")).toBe("0 0 36 36");
  expect(svg.querySelector("path")!.getAttribute("d")).toMatch(/^M13\.8076/);
  expect(svg.style.fill).toBe("var(--color-text-primary)");
});
