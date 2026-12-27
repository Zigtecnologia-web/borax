// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
} from "@testing-library/react";
import { ConversationMeter, elapsed } from "./ConversationMeter";
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const props = {
  busy: false,
  compacting: false,
  onCompact: vi.fn(),
  onNew: vi.fn(),
};
const openMeter = () =>
  fireEvent.click(screen.getByRole("button", { name: /^Contexto/ }));
const session = {
  started_at: 100,
  context_used: 300,
  context_limit: 1000,
  resumable: true,
};
it("mede desde o primeiro envio com pausas e mais de um dia", () => {
  vi.useFakeTimers();
  vi.setSystemTime(102000);
  render(<ConversationMeter {...props} session={session} />);
  openMeter();
  screen.getByText("00:00:02");
  act(() => vi.advanceTimersByTime(1000));
  screen.getByText("00:00:03");
  expect(elapsed(90000)).toBe("25:00:00");
});
it.each([
  [749, "Pode continuar"],
  [750, "Recomendo compactar"],
  [900, "Inicie nova conversa"],
  [null, "Sem medição"],
] as const)("orienta pelo contexto em %s tokens", (context_used, text) => {
  render(
    <ConversationMeter {...props} session={{ ...session, context_used }} />,
  );
  const ring = screen.getByRole("button", { name: /^Contexto/ });
  expect(ring.getAttribute("data-tip")).toContain(text);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(ring);
  screen.getByText(text, { selector: ".advice" });
  expect(props.onCompact).not.toHaveBeenCalled();
});
it("só compacta por ação explícita", () => {
  render(<ConversationMeter {...props} session={session} />);
  openMeter();
  fireEvent.click(screen.getByText("Compactar"));
  expect(props.onCompact).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("mostra o avanço antes do fim e preserva avisos enquanto gera", () => {
  const current = { ...session, context_live: true, context_used: 749 };
  const { rerender } = render(
    <ConversationMeter {...props} busy session={current} />,
  );
  openMeter();
  screen.getByText("≈ 749 tokens");
  screen.getByText("Ao vivo");
  rerender(
    <ConversationMeter
      {...props}
      busy
      session={{ ...current, context_used: 751 }}
    />,
  );
  screen.getByText("≈ 751 tokens");
  screen.getByText("Recomendo compactar");
  rerender(
    <ConversationMeter
      {...props}
      session={{ ...session, context_used: 760 }}
    />,
  );
  expect(screen.queryByText(/≈/)).toBeNull();
  screen.getByText("76%", { selector: "b" });
  screen.getByText("240 livres", { exact: false });
});
it("mostra tokens sem inventar uma porcentagem antes de conhecer o limite", () => {
  render(
    <ConversationMeter
      {...props}
      busy
      session={{ ...session, context_live: true, context_limit: null }}
    />,
  );
  openMeter();
  screen.getByText("≈ 300 tokens");
  expect(document.querySelector(".contextValue b")).toBeNull();
});
it("mostra o uso no anel e fecha o painel com Escape", () => {
  render(<ConversationMeter {...props} session={session} />);
  const ring = screen.getByRole("button", {
    name: "Contexto 30% · Pode continuar",
  });
  const fill = document.querySelector(".ringFill")!;
  expect(fill.getAttribute("stroke-dasharray")).toBe("30 100");
  fireEvent.click(ring);
  expect(ring.getAttribute("aria-expanded")).toBe("true");
  screen.getByText("Usado");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
