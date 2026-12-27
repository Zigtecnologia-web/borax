// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import { createElement } from "react";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { ReplyForm } from "./ReplyForm";
afterEach(cleanup);
it("usa os metadados, aceita outro valor e envia só por ação explícita", () => {
  const reply = vi.fn();
  render(
    createElement(ReplyForm, {
      reply,
      disabled: false,
      fields: [
        {
          id: "x",
          label: "一",
          custom: true,
          multiple: false,
          options: [{ label: "A", description: "etc" }],
        },
        {
          id: "y",
          label: "二",
          custom: false,
          multiple: true,
          options: ["B", "C"].map((label) => ({ label, description: "" })),
        },
      ],
    }),
  );
  fireEvent.click(screen.getByRole("radio"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "自由" } });
  expect((screen.getByRole("radio") as HTMLInputElement).checked).toBe(false);
  for (const el of screen.getAllByRole("checkbox")) fireEvent.click(el);
  expect(reply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Enviar respostas"));
  expect(reply).toHaveBeenCalledWith([["自由"], ["B", "C"]]);
});
