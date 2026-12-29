// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DeviceFrame } from "./DeviceFrame";
import { defaults, devices } from "./registry";

it.each([false, true])(
  "atualiza hora e data à meia-noite (janela destacada = %s)",
  (float) => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 900));
      const ipad = devices.find((device) => device.id === "ipad-mini")!;
      const view = render(
        <>
          <DeviceFrame settings={defaults} float={float}>
            {null}
          </DeviceFrame>
          <DeviceFrame settings={{ ...defaults, profile: ipad }} float={float}>
            {null}
          </DeviceFrame>
        </>,
      );
      const [phone, tablet] = view.container.querySelectorAll(
        ".phoneStatus strong",
      );
      expect(phone.textContent).toBe("23:59");
      expect(tablet.textContent).toMatch(/23:59.*31 de dez/);
      act(() => vi.advanceTimersByTime(100));
      expect(phone.textContent).toBe("00:00");
      expect(tablet.textContent).toMatch(/00:00.*1 de jan/);
      view.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  },
);

it("desenha o MacBook com base e barras do macOS só no modo navegador", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  try {
    const macbook = devices.find((device) => device.form === "laptop")!;
    const s = { ...defaults, profile: macbook, wide: true };
    const view = render(<DeviceFrame settings={s}>{null}</DeviceFrame>);
    const lid = view.container.querySelector(".handset") as HTMLElement;
    expect(lid.dataset.form).toBe("laptop");
    expect(lid.dataset.wide).toBe("false");
    expect(lid.querySelector(".laptopBase")).not.toBeNull();
    expect(lid.querySelector(".desktop .macMenu")).not.toBeNull();
    expect(lid.querySelector(".phoneStatus, .gesture")).toBeNull();
    view.rerender(
      <DeviceFrame settings={{ ...s, mode: "fullscreen" }}>{null}</DeviceFrame>,
    );
    expect(lid.querySelector(".desktop")).toBeNull();
    view.rerender(
      <DeviceFrame settings={{ ...s, skin: "screen" }}>{null}</DeviceFrame>,
    );
    expect(lid.querySelector(".laptopBase")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

function observe() {
  // O jsdom não tem PointerEvent: sem ele o evento perde as coordenadas.
  vi.stubGlobal(
    "PointerEvent",
    class extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
}

it("mostra a URL na barra e redimensiona a janela do navegador", () => {
  observe();
  try {
    const air = devices.find((d) => d.id === "macbook-air-m1")!;
    const onWindow = vi.fn();
    const s = {
      ...defaults,
      profile: air,
      zoom: 0.5,
      url: "http://localhost:5173/painel",
    };
    const view = render(
      <DeviceFrame settings={s} onWindow={onWindow}>
        {null}
      </DeviceFrame>,
    );
    expect(view.container.querySelector(".macToolbar span")!.textContent).toBe(
      "localhost:5173/painel",
    );
    const handle = view.getByLabelText("Redimensionar a janela do navegador");
    handle.setPointerCapture = () => {};
    fireEvent.pointerDown(handle, { clientX: 500, clientY: 400, pointerId: 1 });
    // Na escala de 50%, 100 px de arraste são 200 px da tela.
    fireEvent.pointerMove(handle, { clientX: 400, clientY: 300, pointerId: 1 });
    expect(view.getByRole("status").textContent).toBe("1240 × 624");
    fireEvent.pointerUp(handle, { clientX: 400, clientY: 300, pointerId: 1 });
    expect(onWindow).toHaveBeenCalledWith([1240, 676]);
    fireEvent.doubleClick(handle);
    expect(onWindow).toHaveBeenLastCalledWith(null);
    // A janela menor deixa ver a área de trabalho.
    view.rerender(
      <DeviceFrame settings={{ ...s, window: [1000, 600] }}>
        {null}
      </DeviceFrame>,
    );
    const viewport = view.container.querySelector(
      ".labViewport",
    ) as HTMLElement;
    expect(viewport.style.right).toBe("440px");
    expect(viewport.style.top).toBe("76px");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("desenha Windows com abas, barra de tarefas e o teclado virtual no celular", () => {
  observe();
  try {
    const win = devices.find((d) => d.id === "windows-hd")!;
    const view = render(
      <DeviceFrame settings={{ ...defaults, profile: win }}>
        {null}
      </DeviceFrame>,
    );
    expect(view.container.querySelector(".winTaskbar")).not.toBeNull();
    expect(view.container.querySelector(".winTab")!.textContent).toBe(
      "Nova guia",
    );
    const send = vi.fn();
    view.rerender(
      <DeviceFrame settings={{ ...defaults, typing: true }} send={send}>
        {null}
      </DeviceFrame>,
    );
    const keyboard = view.container.querySelector(
      ".virtualKeyboard",
    ) as HTMLElement;
    expect(keyboard.style.height).toBe("336px");
    expect(view.container.querySelector(".gesture")).toBeNull();
    fireEvent.click(view.getByLabelText("q"));
    fireEvent.click(view.getByLabelText("⌫"));
    expect(send.mock.calls.map(([a]) => a)).toEqual([
      { type: "key", key: "q", down: true, modifiers: 0 },
      { type: "key", key: "q", down: false, modifiers: 0 },
      { type: "key", key: "Backspace", down: true, modifiers: 0 },
      { type: "key", key: "Backspace", down: false, modifiers: 0 },
    ]);
    // Maiúscula vale para uma letra; 123, #+= e ABC trocam as teclas.
    send.mockClear();
    for (const label of ["⇧", "Q", "w", "123", "7", "#+=", "€", "ABC", "e"])
      fireEvent.click(view.getByLabelText(label));
    expect(
      send.mock.calls
        .filter(([a]) => a.down)
        .map(([a]) => [a.key, a.modifiers]),
    ).toEqual([
      ["Q", 8],
      ["w", 0],
      ["7", 0],
      ["€", 0],
      ["e", 0],
    ]);
    // Sem sessão, as teclas ficam desativadas; com o teclado desligado, some.
    view.rerender(
      <DeviceFrame settings={{ ...defaults, typing: true, keyboard: "off" }}>
        {null}
      </DeviceFrame>,
    );
    expect(view.container.querySelector(".virtualKeyboard")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
