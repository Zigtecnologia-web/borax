// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Tooltips } from "./Tooltips";

afterEach(cleanup);

const tip = () => screen.queryByRole("tooltip")?.textContent ?? null;

it("usa a mesma dica para data-tip, title e botões só com ícone", () => {
  render(
    <>
      <button data-tip="Dica explícita">A</button>
      <button title="Pasta da conversa">
        <svg />
      </button>
      <button aria-label="Anexar arquivos">
        <svg />
      </button>
      <button aria-label="Enviar">Enviar</button>
      <Tooltips />
    </>,
  );
  fireEvent.mouseOver(screen.getByText("A"));
  expect(tip()).toBe("Dica explícita");

  const folder = screen.getByTitle("Pasta da conversa");
  fireEvent.mouseOver(folder.querySelector("svg")!);
  expect(tip()).toBe("Pasta da conversa");
  // O balão nativo sai; o nome acessível fica.
  expect(folder.hasAttribute("title")).toBe(false);
  expect(folder.getAttribute("aria-label")).toBe("Pasta da conversa");

  fireEvent.mouseOver(screen.getByLabelText("Anexar arquivos"));
  expect(tip()).toBe("Anexar arquivos");

  // Botão com texto visível não repete o próprio nome.
  fireEvent.mouseOver(screen.getByText("Enviar"));
  expect(tip()).toBeNull();
});

it("some ao sair, ao clicar, com Esc e quando a lista está aberta", () => {
  render(
    <>
      <button aria-label="Modelo">
        <svg />
      </button>
      <button aria-label="Agente" aria-expanded="true">
        <svg />
      </button>
      <Tooltips />
    </>,
  );
  const model = screen.getByLabelText("Modelo");
  fireEvent.mouseOver(model);
  expect(tip()).toBe("Modelo");
  fireEvent.mouseOut(model);
  expect(tip()).toBeNull();

  fireEvent.mouseOver(model);
  fireEvent.mouseDown(model);
  expect(tip()).toBeNull();

  fireEvent.mouseOver(model);
  fireEvent.keyDown(model, { key: "Escape" });
  expect(tip()).toBeNull();

  fireEvent.mouseOver(screen.getByLabelText("Agente"));
  expect(tip()).toBeNull();
});

it("abre dentro da área do tema para usar as cores dele", () => {
  render(
    <div className="studio" data-theme="light">
      <button aria-label="Atualizar">
        <svg />
      </button>
      <Tooltips />
    </div>,
  );
  fireEvent.mouseOver(screen.getByLabelText("Atualizar"));
  expect(screen.getByRole("tooltip").closest(".studio")).not.toBeNull();
});

it("abre à direita dentro de data-tip-side=right", () => {
  render(
    <>
      <nav data-tip-side="right">
        <button aria-label="Conversas">
          <svg />
        </button>
      </nav>
      <Tooltips />
    </>,
  );
  fireEvent.mouseOver(screen.getByLabelText("Conversas"));
  expect(screen.getByRole("tooltip").dataset.side).toBe("right");
});
