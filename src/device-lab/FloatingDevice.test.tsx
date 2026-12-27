// @vitest-environment jsdom
// Verificação simulada: IPC e eventos do Tauri substituídos. A janela real,
// transparente e sem bordas, só existe no aplicativo empacotado.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { FloatingDevice, step, type Shown } from "./FloatingDevice";
import { Tooltips } from "../Tooltips";
import { devices } from "./registry";

const listeners: Record<string, (event: { payload: unknown }) => void> = {};
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "device" }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, fn: (e: { payload: unknown }) => void) => {
    listeners[name] = fn;
    return () => delete listeners[name];
  }),
}));
// jsdom não implementa PointerEvent; MouseEvent fornece as coordenadas.
globalThis.PointerEvent ??= class extends MouseEvent {
  pointerId = 1;
} as unknown as typeof PointerEvent;
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver;

const shown: Shown = {
  view: {
    profile: "pixel",
    wide: false,
    touch: true,
    safe: false,
    grid: false,
    mode: "browser",
    width: 412,
    height: 923,
    bezel: 13,
    base: [0, 0],
    scaled: 0,
    window: null,
    keyboard: false,
    url: "",
    skin: "realistic",
    finish: 0,
    status: "ready",
    session: 4,
    message: "",
  },
  scale: 0.75,
  pinned: true,
};
const calls = (cmd: string) =>
  vi.mocked(invoke).mock.calls.filter(([c]) => c === cmd);

beforeEach(() => {
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "lab_float_state"
      ? shown
      : cmd === "lab_frame"
        ? "QUJD"
        : undefined,
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("mostra a dica do aparelho flutuante e fecha ao retirar o ponteiro", async () => {
  const { container } = render(
    <>
      <FloatingDevice />
      <Tooltips />
    </>,
  );
  await act(async () => {});
  expect(container.querySelector("button[title]")).toBeNull();
  const pin = screen.getByLabelText("Soltar do topo");
  fireEvent.mouseOver(pin);
  expect(screen.getByRole("tooltip").textContent).toBe("Soltar do topo");
  fireEvent.mouseOut(pin);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("mostra só o aparelho, com o último quadro, e confirma os novos", async () => {
  const { container } = render(<FloatingDevice />);
  await act(async () => {});
  const handset = container.querySelector(".handset")!;
  expect(handset.getAttribute("data-model")).toBe("pixel");
  expect(handset.hasAttribute("data-tauri-drag-region")).toBe(true);
  expect(container.querySelector(".labStage")!.hasAttribute("data-float")).toBe(
    true,
  );
  // Sem a folga do palco: a tela da janela é a própria moldura.
  expect(
    (container.querySelector(".labCanvas") as HTMLElement).style.width,
  ).toBe(`${(devices[3].width + 26) * 0.75}px`);
  const img = screen.getByLabelText("Tela da aplicação");
  expect(img.getAttribute("src")).toBe("data:image/jpeg;base64,QUJD");

  act(() => listeners["lab-frame"]({ payload: { value: "WFla", frame: 9 } }));
  expect(img.getAttribute("src")).toBe("data:image/jpeg;base64,WFla");
  expect(calls("lab_float_ack").at(-1)![1]).toEqual({ frame: 9 });

  img.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 206, height: 400 }) as DOMRect;
  img.setPointerCapture = () => {};
  fireEvent.pointerDown(img, { clientX: 103, clientY: 200, buttons: 1 });
  expect(calls("lab_input").at(-1)![1]).toMatchObject({
    id: 4,
    action: { type: "pointer", phase: "down", x: 206 },
  });
});

it("ajusta zoom, fixação e recolhe pela barra da janela", async () => {
  render(<FloatingDevice />);
  await act(async () => {});
  fireEvent.click(screen.getByLabelText("Aumentar aparelho"));
  expect(calls("lab_float_zoom").at(-1)![1]).toEqual({ scale: 0.9 });
  fireEvent.click(screen.getByLabelText("Soltar do topo"));
  expect(calls("lab_float_pin").at(-1)![1]).toEqual({ pinned: false });
  fireEvent.click(screen.getByLabelText("Recolher para o Device Lab"));
  expect(calls("lab_float_close")).toHaveLength(1);

  act(() =>
    listeners["lab-float"]({
      payload: {
        ...shown,
        view: { ...shown.view, status: "idle", session: 0 },
      },
    }),
  );
  screen.getByText("Abra uma aplicação no Device Lab.");
});

it("limita o zoom aos degraus disponíveis", () => {
  expect(step(0.75, 1)).toBe(0.9);
  expect(step(0.75, -1)).toBe(0.6);
  expect(step(0.42, -1)).toBe(0.4);
  expect(step(1.25, 1)).toBeUndefined();
  expect(step(0.4, -1)).toBeUndefined();
});

it("troca o acabamento e remove a moldura sem perder o quadro", async () => {
  const { container } = render(<FloatingDevice />);
  await act(async () => {});
  const frame = container.querySelector<HTMLElement>(".handset")!;
  const image = screen.getByLabelText("Tela da aplicação");
  function update(skin: Shown["view"]["skin"], bezel: number) {
    act(() =>
      listeners["lab-float"]({
        payload: { ...shown, view: { ...shown.view, finish: 1, skin, bezel } },
      }),
    );
  }
  expect(container.querySelector(".metalEdge")).toBeTruthy();
  update("minimal", 13);
  expect(frame.style.getPropertyValue("--metal")).toBe(
    devices[3].finishes[1][1],
  );
  expect(container.querySelector(".metalEdge")).toBeNull();
  update("screen", 0);
  expect(container.querySelector(".hardware")).toBeNull();
  expect(frame.style.width).toBe("412px");
  expect(screen.getByLabelText("Tela da aplicação")).toBe(image);
  expect(image.getAttribute("src")).toBe("data:image/jpeg;base64,QUJD");
});
