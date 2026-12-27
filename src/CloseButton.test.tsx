// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CloseButton } from "./CloseButton";

afterEach(cleanup);

it("mostra só o ícone e leva o rótulo para a acessibilidade e a dica", () => {
  const onClick = vi.fn();
  render(<CloseButton label="Fechar arquivo" onClick={onClick} />);
  const button = screen.getByRole("button", { name: "Fechar arquivo" });
  expect(button.textContent).toBe("");
  expect(button.querySelector("svg")).not.toBeNull();
  expect(button.title).toBe("Fechar arquivo");
  expect(button.className).toBe("icon closeButton");
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledOnce();
});

it("aceita dica própria, classe do contexto e estado desativado", () => {
  render(
    <CloseButton
      className=""
      hint="Fechar (Esc)"
      disabled
      onClick={() => {}}
    />,
  );
  const button = screen.getByRole("button", { name: "Fechar" });
  expect(button.title).toBe("Fechar (Esc)");
  expect(button.className).toBe("closeButton");
  expect(button).toHaveProperty("disabled", true);
});
