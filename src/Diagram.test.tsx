// @vitest-environment jsdom
// Simulated: Mermaid is replaced by a stub here; tests/diagram.mjs draws real diagrams in a browser.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

const calls = vi.hoisted(() => ({
  render: vi.fn(),
  initialize: vi.fn(),
  register: vi.fn(),
}));
vi.mock("mermaid", () => ({
  default: {
    initialize: calls.initialize,
    registerLayoutLoaders: calls.register,
    render: calls.render,
  },
}));
vi.mock("@mermaid-js/layout-elk", () => ({ default: [{ name: "elk" }] }));

import { Reading } from "./Document";
import {
  forgetDiagrams,
  MAX_DIAGRAM,
  pickInDiagram,
  turnDown,
} from "./Diagram";
import { ReadingActionsContext, filePath } from "./readingActions";
import { describeError } from "./diagramTools";

const invokes = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokes }));

const block = (body: string) => "```mermaid\n" + body + "\n```\n";

beforeEach(() => {
  vi.useFakeTimers();
  forgetDiagrams();
  calls.render.mockReset();
  calls.render.mockResolvedValue({
    width: 10,
    svg: '<svg viewBox="0 0 10 10"><a href="https://example.com"><text>Nó A</text></a></svg>',
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
}

it("desenha blocos mermaid com tema do app, ELK e segurança estrita", async () => {
  const { container } = render(
    <Reading source={block("flowchart LR\n A-->B")} />,
  );
  // Before drawing, a placeholder stands in: Mermaid's text never shows.
  expect(container.querySelector("pre")).toBeNull();
  screen.getByRole("status");
  expect(container.querySelector(".diagramLoading")?.textContent).toBe(
    "Desenhando diagrama…",
  );
  await settle();
  expect(container.querySelector(".diagramLoading")).toBeNull();
  expect(calls.initialize).toHaveBeenCalledWith(
    expect.objectContaining({
      securityLevel: "stricter",
      imageLabels: false,
      startOnLoad: false,
    }),
  );
  expect(calls.register).toHaveBeenCalledWith([{ name: "elk" }]);
  const [, source, options] = calls.render.mock.calls[0];
  expect(source).toBe("flowchart LR\n A-->B");
  expect(options.config).toMatchObject({ theme: "base", layout: "elk" });
  expect(options.config.themeVariables).toHaveProperty("primaryTextColor");
  expect(container.querySelector(".diagram")?.getAttribute("data-state")).toBe(
    "drawn",
  );
  expect(container.querySelector(".diagramPicture svg")).not.toBeNull();
  expect(container.querySelector("pre")).toBeNull();
});

it("alterna entre diagrama e código", async () => {
  const { container } = render(
    <Reading source={block("flowchart TB\n A-->B")} />,
  );
  await settle();
  fireEvent.click(screen.getByLabelText("Ver código"));
  expect(container.querySelector("pre code")?.textContent).toContain("A-->B");
  expect(container.querySelector<HTMLElement>(".diagramPicture")?.hidden).toBe(
    true,
  );
  fireEvent.click(screen.getByLabelText("Ver diagrama"));
  expect(container.querySelector("pre")).toBeNull();
});

it("links dentro do diagrama não navegam", async () => {
  const { container } = render(
    <Reading source={block("flowchart LR\n A-->B")} />,
  );
  await settle();
  const link = container.querySelector(".diagramPicture a")!;
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  link.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
});

it("mostra o código quando o diagrama é inválido", async () => {
  calls.render.mockRejectedValue(new Error("Parse error"));
  const { container } = render(<Reading source={block("flowchart ->")} />);
  await settle();
  screen.getByText(/Não foi possível desenhar este diagrama/);
  expect(container.querySelector("pre code")?.textContent).toBe("flowchart ->");
});

it("não desenha blocos grandes demais", async () => {
  const big = "flowchart LR\n" + "A-->B\n".repeat(MAX_DIAGRAM / 6 + 1);
  render(<Reading source={block(big)} />);
  await settle();
  expect(calls.render).not.toHaveBeenCalled();
  screen.getByText(/grande demais/);
});

it("espera o texto parar de mudar antes de desenhar", async () => {
  const { rerender } = render(<Reading source={block("flowchart LR\n A")} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  rerender(<Reading source={block("flowchart LR\n A-->B")} />);
  await settle();
  expect(calls.render).toHaveBeenCalledTimes(1);
  expect(calls.render.mock.calls[0][1]).toBe("flowchart LR\n A-->B");
});

it("enquanto a resposta escreve o bloco, mostra o carregando e não o código", async () => {
  const { container, rerender } = render(
    <Reading source={"Veja:\n\n```mermaid\nflowchart LR\n A-->"} />,
  );
  await settle();
  expect(calls.render).not.toHaveBeenCalled();
  expect(container.querySelector("pre")).toBeNull();
  expect(container.querySelector(".diagramLoading")?.textContent).toBe(
    "Gerando diagrama…",
  );
  rerender(<Reading source={"Veja:\n\n" + block("flowchart LR\n A-->B")} />);
  await settle();
  expect(calls.render).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".diagramPicture svg")).not.toBeNull();
});

it("um bloco que nunca fecha é desenhado depois de um tempo parado", async () => {
  render(<Reading source={"```mermaid\nflowchart LR\n A-->B"} />);
  await settle();
  expect(calls.render).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2500);
  });
  expect(calls.render).toHaveBeenCalledTimes(1);
});

it("redesenhar a tela não volta a mostrar o código nem desenha de novo", async () => {
  const source = block("flowchart LR\n A-->B");
  const { container, rerender } = render(<Reading source={source} />);
  await settle();
  // A re-render around the reply (click, scroll, typing) keeps the same picture.
  rerender(<Reading source={source} className="outra" />);
  expect(container.querySelector("pre")).toBeNull();
  expect(container.querySelector(".diagramPicture svg")).not.toBeNull();
  cleanup();
  // Shown again from scratch (new tab, list re-mounted): drawn at once from the cache.
  const again = render(<Reading source={source} />);
  expect(again.container.querySelector("pre")).toBeNull();
  expect(again.container.querySelector(".diagramLoading")).toBeNull();
  expect(again.container.querySelector(".diagramPicture svg")).not.toBeNull();
  expect(calls.render).toHaveBeenCalledTimes(1);
});

it("clicar numa caixa destaca ela, suas setas e rótulos; clicar de novo limpa", async () => {
  calls.render.mockResolvedValue({
    width: 10,
    svg:
      '<svg viewBox="0 0 10 10"><g class="edgePaths">' +
      '<g class="edge" data-id="L_A_B_0" data-ast="e:A&gt;B"><path></path></g>' +
      '<g class="edge" data-id="L_B_C_0" data-ast="e:B&gt;C"><path></path></g></g>' +
      '<g class="edgeLabels"><g class="edgeLabel" data-id="L_A_B_0"><text>sim</text></g></g>' +
      '<g class="nodes"><g class="node" data-ast="n:A"><rect></rect><text>Um</text></g>' +
      '<g class="node" data-ast="n:B"><rect></rect><text>Dois</text></g>' +
      '<g class="node" data-ast="n:C"><rect></rect><text>Tres</text></g></g></svg>',
  });
  const { container } = render(
    <Reading source={block("flowchart LR\n A-->B-->C")} />,
  );
  await settle();
  const frame = container.querySelector<HTMLElement>(".diagramPicture")!;
  const picked = () =>
    [...frame.querySelectorAll(".isPicked")].map(
      (e) => e.getAttribute("data-ast") ?? "label:" + e.getAttribute("data-id"),
    );
  fireEvent.click(screen.getByText("Um"));
  expect(picked()).toEqual(["e:A>B", "label:L_A_B_0", "n:A"]);
  expect(frame.dataset.picking).toBe("true");
  expect(frame.querySelector(".isNear")?.getAttribute("data-ast")).toBe("n:B");
  fireEvent.click(frame.querySelector('[data-ast="e:B>C"] path')!);
  expect(picked()).toEqual(["e:B>C", "n:B", "n:C"]);
  fireEvent.click(frame.querySelector('[data-ast="e:B>C"] path')!);
  expect(picked()).toEqual([]);
  expect(frame.dataset.picking).toBeUndefined();
  fireEvent.click(screen.getByText("Dois"));
  fireEvent.click(frame.querySelector("svg")!);
  expect(picked()).toEqual([]);
});

it("pickInDiagram ignora cliques fora das peças", () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  expect(pickInDiagram(svg, svg)).toBe(false);
  expect(pickInDiagram(svg, null)).toBe(false);
});

it("outras linguagens continuam como código", () => {
  const { container } = render(<Reading source={"```js\nconst a = 1;\n```"} />);
  expect(container.querySelector(".diagram")).toBeNull();
  expect(container.querySelector("pre code")?.textContent).toBe("const a = 1;");
});

it("gira para baixo um fluxograma largo demais", async () => {
  calls.render
    .mockResolvedValueOnce({ width: 5000, svg: '<svg data-dir="lr"></svg>' })
    .mockResolvedValueOnce({ width: 300, svg: '<svg data-dir="tb"></svg>' });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 700,
  });
  try {
    const { container } = render(
      <Reading source={block("flowchart LR\n A-->B")} />,
    );
    await settle();
    expect(calls.render.mock.calls[1][1]).toBe("flowchart TB\n A-->B");
    expect(container.querySelector('svg[data-dir="tb"]')).not.toBeNull();
  } finally {
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  }
});

it.each([
  ["flowchart LR\n A-->B", "flowchart TB\n A-->B"],
  [
    "---\nconfig:\n  layout: elk\n---\ngraph RL\n A",
    "---\nconfig:\n  layout: elk\n---\ngraph TB\n A",
  ],
  ["flowchart TB\n subgraph X\n direction LR\n end", null],
  ["sequenceDiagram\n A->>B: oi", null],
])("turnDown(%j)", (source, expected) => {
  expect(turnDown(source)).toBe(expected);
});

it("caixas com caminho de arquivo abrem o arquivo", async () => {
  calls.render.mockResolvedValue({
    width: 10,
    svg: '<svg viewBox="0 0 10 10"><g class="node" data-id="A"><rect/><text>src/Chat.tsx</text></g><g class="node" data-id="B"><rect/><text>Banco</text></g></svg>',
  });
  const openFile = vi.fn();
  const { container } = render(
    <ReadingActionsContext.Provider value={{ openFile }}>
      <Reading source={block("flowchart TB\n A[src/Chat.tsx]-->B[Banco]")} />
    </ReadingActionsContext.Provider>,
  );
  await settle();
  const nodes = container.querySelectorAll(".diagramPicture g.node");
  expect(nodes[0].classList.contains("fileNode")).toBe(true);
  expect(nodes[1].classList.contains("fileNode")).toBe(false);
  fireEvent.click(nodes[0]);
  expect(openFile).toHaveBeenCalledWith("src/Chat.tsx");
  fireEvent.keyDown(nodes[0], { key: "Enter" });
  expect(openFile).toHaveBeenCalledTimes(2);
});

it("sem projeto, as caixas não viram links", async () => {
  calls.render.mockResolvedValue({
    width: 10,
    svg: '<svg viewBox="0 0 10 10"><g class="node"><rect/><text>src/Chat.tsx</text></g></svg>',
  });
  const { container } = render(<Reading source={block("flowchart TB\n A")} />);
  await settle();
  expect(container.querySelector(".fileNode")).toBeNull();
});

it("o erro mostra o motivo e pede correção ao agente no chat", async () => {
  calls.render.mockRejectedValue(
    new Error(
      "Error at line 3, column 7: Expected a node id, got `>`.\n3 | B -->> C",
    ),
  );
  const ask = vi.fn();
  render(
    <ReadingActionsContext.Provider value={{ ask }}>
      <Reading source={block("flowchart TB\n A --> \n B -->> C")} />
    </ReadingActionsContext.Provider>,
  );
  await settle();
  screen.getByText(/line 3, column 7: Expected a node id/);
  fireEvent.click(screen.getByText("Pedir correção ao agente"));
  const text = ask.mock.calls[0][0] as string;
  expect(text).toContain("Expected a node id");
  expect(text).toContain("```mermaid\nflowchart TB\n A --> \n B -->> C\n```");
});

it("no visualizador de arquivos não há pedido ao agente", async () => {
  calls.render.mockRejectedValue(new Error("Parse error"));
  render(<Reading source={block("flowchart ->")} />);
  await settle();
  expect(screen.queryByText("Pedir correção ao agente")).toBeNull();
});

it("aponta diagramas densos e permite pedir ajuste", async () => {
  const nodes = Array.from(
    { length: 16 },
    (_, i) => `<g class="node" data-id="N${i}"><rect/><text>N${i}</text></g>`,
  ).join("");
  calls.render.mockResolvedValue({
    width: 10,
    svg: `<svg viewBox="0 0 10 10">${nodes}</svg>`,
  });
  const ask = vi.fn();
  render(
    <ReadingActionsContext.Provider value={{ ask }}>
      <Reading source={block("flowchart TB\n A")} />
    </ReadingActionsContext.Provider>,
  );
  await settle();
  screen.getByText(/16 caixas num só desenho/);
  fireEvent.click(screen.getByText("Pedir ajuste ao agente"));
  expect(ask.mock.calls[0][0]).toContain("16 caixas");
});

it("salva SVG pelo comando nativo e copia o código", async () => {
  invokes.mockResolvedValue(true);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  const fetchMock = vi.fn().mockResolvedValue({
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  });
  vi.stubGlobal("fetch", fetchMock);
  try {
    render(<Reading source={block("flowchart TB\n A-->B")} />);
    await settle();
    fireEvent.click(screen.getByLabelText("Copiar código"));
    expect(writeText).toHaveBeenCalledWith("flowchart TB\n A-->B");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Salvar como SVG"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(invokes).toHaveBeenCalledWith(
      "save_diagram",
      expect.objectContaining({ format: "svg" }),
    );
    const data = invokes.mock.calls[0][1].data as string;
    expect(data.startsWith("<svg")).toBe(true);
    expect(data).toContain("@font-face");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("amplia o diagrama e fecha com Esc", async () => {
  render(<Reading source={block("flowchart TB\n A-->B")} />);
  await settle();
  // The viewer loads as its own chunk: wait for it on real timers.
  vi.useRealTimers();
  fireEvent.click(screen.getByLabelText("Ampliar"));
  const dialog = await screen.findByRole("dialog", {
    name: "Diagrama ampliado",
  });
  expect(dialog.querySelector("svg")).not.toBeNull();
  const level = () =>
    dialog.querySelector(".diagramViewerBar span")?.textContent;
  const before = level();
  fireEvent.click(screen.getByLabelText("Aumentar"));
  expect(level()).not.toBe(before);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each([
  ["src/Chat.tsx", "src/Chat.tsx"],
  ["src-tauri/src/chat.rs:120", "src-tauri/src/chat.rs"],
  ["`docs/adr/090-diagramas-mermaid.md`", "docs/adr/090-diagramas-mermaid.md"],
  ["chat.rs", null],
  ["/etc/passwd", null],
  ["../segredo.txt", null],
  ["src/../x.ts", null],
  ["Banco de dados", null],
  ["https://example.com/a.js", null],
])("filePath(%j)", (label, expected) => {
  expect(filePath(label)).toBe(expected);
});

it("resume o erro do Mermaid em uma linha", () => {
  expect(describeError(new Error("Error at line 2: X\n2 | a\n  ^"))).toBe(
    "Error at line 2: X",
  );
});
