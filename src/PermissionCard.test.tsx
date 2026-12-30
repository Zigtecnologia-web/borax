// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PermissionCard, readable, type Card } from "./PermissionCard";
import { ReplyForm, type Field } from "./ReplyForm";
afterEach(cleanup);
const card: Card = {
  kind: "mail",
  details: [],
  title: "Enviar este e-mail?",
  connection: "Gmail",
  confirm: "Enviar e-mail",
  remember: false,
  rows: [
    { label: "Para", style: "people", items: ["ana@example.com", "b@x.com"] },
    {
      label: "Mensagem",
      style: "html",
      items: ['<p>Olá</p><a href="https://x.test">clique</a>'],
    },
  ],
};
function show(over: Partial<Card>, waiting = 0) {
  const decide = vi.fn();
  render(
    <PermissionCard
      pending={{ key: "k", detail: "{}", waiting, card: { ...card, ...over } }}
      disabled={false}
      decide={decide}
    />,
  );
  return decide;
}
it("mostra o e-mail em campos e só envia no clique", () => {
  const decide = show({}, 2);
  for (const text of [
    "Gmail",
    "ana@example.com",
    "b@x.com",
    "Mais 2 pedidos aguardando",
  ])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText("Permitir nesta conversa")).toBeNull();
  expect(decide).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Enviar e-mail"));
  expect(decide).toHaveBeenCalledWith(true);
});
it("mostra HTML como texto, com o destino dos links", () => {
  expect(
    readable(
      '<style>p{}</style><p>Olá</p><a href="https://x.test">clique</a><script>1</script>',
    ),
  ).toBe("Olá\nclique (https://x.test)");
});
it("recolhe o que é técnico", () => {
  show({ details: [{ label: "Rastreio", style: "text", items: ["Sim"] }] });
  expect(screen.getByText("Rastreio").closest("details")!.open).toBe(false);
});
it("oferece a permissão por conversa quando o pedido aceita", () => {
  const decide = show({ remember: true });
  fireEvent.click(screen.getByText("Permitir nesta conversa"));
  expect(decide).toHaveBeenCalledWith(true, true);
});
it("formulário MCP usa sugestões, tipos e campos opcionais", () => {
  const reply = vi.fn();
  const base = { options: [], multiple: false, custom: true };
  const fields: Field[] = [
    { ...base, id: "n", label: "Cópias", kind: "integer", min: 1 },
    { ...base, id: "d", label: "Quando", kind: "dateTime" },
    { ...base, id: "o", label: "Nota", kind: "text", optional: true },
    {
      ...base,
      id: "b",
      label: "Avisar",
      custom: false,
      initial: ["Sim"],
      options: ["Sim", "Não"].map((label) => ({ label, description: "" })),
    },
  ];
  render(
    <ReplyForm
      fields={fields}
      card={{ ...card, title: "Dados" }}
      disabled={false}
      reply={reply}
    />,
  );
  const count = screen.getByLabelText("Cópias") as HTMLInputElement;
  expect([count.type, count.min]).toEqual(["number", "1"]);
  const send = screen.getByText("Enviar respostas") as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.change(count, { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Quando"), {
    target: { value: "2026-12-30T10:00" },
  });
  expect(screen.getByLabelText("Nota (opcional)")).toBeTruthy();
  fireEvent.click(send);
  expect(reply).toHaveBeenCalledWith([
    ["2"],
    [new Date("2026-12-30T10:00").toISOString()],
    [],
    ["Sim"],
  ]);
});
