// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { RefreshIcon } from "./RefreshIcon";

afterEach(cleanup);

const iterate = (el: Element) => fireEvent.animationIteration(el);

it("fica parado sem atualização em andamento", () => {
  const { container } = render(<RefreshIcon />);
  const svg = container.querySelector("svg")!;
  expect(svg.classList.contains("refreshSpin")).toBe(false);
  expect(svg.getAttribute("aria-hidden")).toBe("true");
});

it("gira durante a atualização e completa a volta antes de parar", () => {
  const { container, rerender } = render(<RefreshIcon spinning size={14} />);
  const svg = container.querySelector("svg")!;
  expect(svg.classList.contains("refreshSpin")).toBe(true);
  iterate(svg);
  expect(svg.classList.contains("refreshSpin")).toBe(true);
  rerender(<RefreshIcon spinning={false} size={14} />);
  expect(svg.classList.contains("refreshSpin")).toBe(true);
  iterate(svg);
  expect(svg.classList.contains("refreshSpin")).toBe(false);
});

it("mostra uma volta inteira mesmo quando a atualização é instantânea", () => {
  const { container, rerender } = render(<RefreshIcon />);
  rerender(<RefreshIcon spinning />);
  rerender(<RefreshIcon spinning={false} />);
  const svg = container.querySelector("svg")!;
  expect(svg.classList.contains("refreshSpin")).toBe(true);
  iterate(svg);
  expect(svg.classList.contains("refreshSpin")).toBe(false);
});
