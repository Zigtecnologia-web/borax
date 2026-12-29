// @vitest-environment jsdom
// Verificação simulada: IPC e Chromium substituídos. A emulação real está em
// src-tauri/src/lab/tests.rs (lab_chromium).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { configure } from "./useEnvironment";
import { DeviceLab, IDLE } from "./DeviceLab";
import { SettingsPanel } from "./SettingsPanel";
import { defaults, devices, metrics, type Settings } from "./registry";

const channels: { onmessage?: (event: unknown) => void }[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage?: (event: unknown) => void;
    constructor() {
      channels.push(this);
    }
  },
}));
const listeners: Record<string, (event: { payload: unknown }) => void> = {};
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

function Lab() {
  const [settings, set] = useState<Settings>(defaults);
  return (
    <DeviceLab
      settings={settings}
      change={(patch) => set((s) => ({ ...s, ...patch }))}
      project={7}
    />
  );
}
function enterUrl() {
  fireEvent.change(screen.getByLabelText("URL local"), {
    target: { value: "http://localhost:5173" },
  });
}
const calls = (cmd: string) =>
  vi.mocked(invoke).mock.calls.filter(([c]) => c === cmd);

beforeEach(() => {
  channels.length = 0;
  localStorage.clear();
  vi.mocked(invoke).mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("inicia com o viewport do perfil, gira na mesma sessão e encerra ao sair", async () => {
  const { unmount } = render(<Lab />);
  fireEvent.change(screen.getByLabelText("URL local"), {
    target: { value: "http://localhost:3000" },
  });
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  const [, start] = calls("lab_start")[0] as [string, Record<string, any>];
  // Modo navegador: o viewport exclui a barra de status e o indicador.
  const [top, , bottom] = devices[0].portrait;
  const [w, h] = [devices[0].width, devices[0].height - top - bottom];
  expect(start).toMatchObject({
    address: "http://localhost:3000",
    metrics: {
      width: w,
      height: h,
      sw: devices[0].width,
      sh: devices[0].height,
      dpr: devices[0].dpr,
      touch: true,
      top: 0,
    },
  });
  screen.getByText("Carregando http://localhost:3000…");
  act(() => channels[0].onmessage!({ kind: "loaded" }));
  expect(screen.queryByRole("status")).toBeNull();

  fireEvent.click(screen.getByLabelText("Girar para paisagem"));
  expect(calls("lab_input").at(-1)![1]).toMatchObject({
    id: start.id,
    action: {
      type: "resize",
      metrics: metrics({ ...defaults, wide: true }),
    },
  });
  expect(calls("lab_start")).toHaveLength(1);

  unmount();
  expect(invoke).toHaveBeenCalledWith("lab_stop", { id: start.id });
  expect(JSON.parse(localStorage.getItem("borax.lab.urls")!)).toEqual([
    "http://localhost:3000",
  ]);
});

it("converte o toque para coordenadas lógicas com qualquer zoom", async () => {
  render(<Lab />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  act(() => channels[0].onmessage!({ kind: "loaded" }));
  const img = screen.getByLabelText("Tela da aplicação");
  img.getBoundingClientRect = () =>
    ({ left: 100, top: 50, width: 201, height: 389 }) as DOMRect;
  img.setPointerCapture = () => {};
  fireEvent.pointerDown(img, { clientX: 200.5, clientY: 268.5, buttons: 1 });
  expect(calls("lab_input").at(-1)![1]).toMatchObject({
    action: { type: "pointer", phase: "down", x: 201, y: 437, pressed: true },
  });
});

it("usa o mesmo botão para abrir e encerrar durante e após a carga", async () => {
  render(<Lab />);
  enterUrl();
  const button = screen.getByLabelText("Abrir aplicação");
  expect(screen.queryByLabelText("Encerrar sessão")).toBeNull();
  for (const loaded of [false, true]) {
    fireEvent.click(button);
    await act(async () => {});
    if (loaded) act(() => channels.at(-1)!.onmessage!({ kind: "loaded" }));
    expect(screen.getByLabelText("Encerrar sessão")).toBe(button);
    expect(screen.queryByLabelText("Abrir aplicação")).toBeNull();
    fireEvent.click(button);
    expect(screen.getByLabelText("Abrir aplicação")).toBe(button);
  }
  expect(calls("lab_start")).toHaveLength(2);
  // Encerrar pelo botão também apaga o login guardado.
  expect(calls("lab_stop").map(([, a]) => (a as any).forget)).toEqual([
    true,
    true,
  ]);
});

it("mostra o erro, libera a sessão e ignora eventos antigos", async () => {
  render(<Lab />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  const id = (calls("lab_start")[0][1] as { id: number }).id;
  act(() =>
    channels[0].onmessage!({ kind: "error", value: "Falha de conexão." }),
  );
  screen.getByText("Falha de conexão.");
  expect(invoke).toHaveBeenCalledWith("lab_stop", { id });
  act(() => channels[0].onmessage!({ kind: "loaded" }));
  screen.getByText("Falha de conexão.");
  expect(screen.queryByLabelText("Encerrar sessão")).toBeNull();
  screen.getByLabelText("Abrir aplicação");
});

it("salva a captura sem moldura pelo Rust com o projeto ativo", async ({
  onTestFinished,
}) => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });
  render(<Lab />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  act(() => channels[0].onmessage!({ kind: "loaded" }));
  vi.mocked(invoke).mockResolvedValue(true);
  fireEvent.click(screen.getByLabelText("Capturar tela"));
  const framed = screen.getByLabelText(
    "Incluir moldura do dispositivo",
  ) as HTMLInputElement;
  expect(framed.checked).toBe(true);
  fireEvent.click(framed);
  fireEvent.click(screen.getByText("Capturar"));
  expect(calls("lab_input").at(-1)![1]).toMatchObject({
    action: { type: "capture" },
  });
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await act(async () =>
    channels[0].onmessage!({ kind: "capture", value: "iVBOR" }),
  );
  expect(invoke).toHaveBeenCalledWith("lab_save", {
    data: "iVBOR",
    project: 7,
  });
  screen.getByText("Captura salva.");
  act(() => vi.advanceTimersByTime(2999));
  screen.getByText("Captura salva.");
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("Captura salva.")).toBeNull();
});

it("retira os avisos sozinho e mantém a falha da sessão", async ({
  onTestFinished,
}) => {
  const xcode =
    "O Simulador do iOS requer o Xcode completo, com um simulador de iPhone ou iPad.";
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "lab_open_simulator") throw xcode;
    if (cmd === "lab_start") throw "Servidor fora do ar.";
    return null;
  });
  render(<Lab />);
  fireEvent.change(screen.getByLabelText("URL local"), {
    target: { value: "http://localhost:3000" },
  });
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await act(async () =>
    fireEvent.click(screen.getByLabelText("Abrir aplicação")),
  );
  screen.getByText("Servidor fora do ar.");
  const simulator = () =>
    act(async () =>
      fireEvent.click(screen.getByLabelText("Abrir no Simulador do iOS")),
    );
  await simulator();
  act(() => vi.advanceTimersByTime(4000));
  // Repetir o aviso reinicia o prazo.
  await simulator();
  act(() => vi.advanceTimersByTime(5999));
  screen.getByText(xcode);
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText(xcode)).toBeNull();
  screen.getByText("Servidor fora do ar.");
});

it("compartilha na rede com QR Code e encerra ao parar e ao sair", async ({
  onTestFinished,
}) => {
  // JSDOM não implementa a abertura nativa de dialog.
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  });
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "lab_share"
      ? { url: "http://192.168.0.12:51234/__borax/abc", qr: "<svg></svg>" }
      : undefined,
  );
  const { unmount } = render(<Lab />);
  fireEvent.change(screen.getByLabelText("URL local"), {
    target: { value: "http://localhost:5173/app" },
  });
  fireEvent.click(screen.getByLabelText("Compartilhar na rede local"));
  const modal = await screen.findByRole("dialog", { name: "Abrir no celular" });
  expect(invoke).toHaveBeenCalledWith("lab_share", {
    address: "http://localhost:5173/app",
  });
  expect(modal.querySelector("img")?.src).toBe(
    "data:image/svg+xml;utf8,%3Csvg%3E%3C%2Fsvg%3E",
  );
  expect(
    screen.queryByRole("complementary", { name: "Abrir no celular" }),
  ).toBeNull();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  await act(async () => fireEvent.click(screen.getByText("Copiar link")));
  expect(modal.contains(screen.getByText("Link copiado."))).toBe(true);
  expect(writeText).toHaveBeenCalledWith(
    "http://192.168.0.12:51234/__borax/abc",
  );
  fireEvent.click(screen.getByText("Parar"));
  expect(calls("lab_unshare")).toHaveLength(1);
  expect(modal.isConnected).toBe(false);

  unmount();
  expect(calls("lab_unshare")).toHaveLength(2);
});

it("mostra o motivo quando não há rede local", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "lab_share") throw "Nenhuma rede local encontrada.";
  });
  render(<Lab />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Compartilhar na rede local"));
  await screen.findByText("Nenhuma rede local encontrada.");
});

it("destaca o aparelho em janela flutuante e acompanha as mudanças", async () => {
  render(<Lab />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  const [, start] = calls("lab_start")[0] as [string, Record<string, any>];
  act(() => channels[0].onmessage!({ kind: "loaded" }));

  fireEvent.click(
    screen.getByLabelText("Destacar aparelho em janela flutuante"),
  );
  await act(async () => {});
  const [, open] = calls("lab_float")[0] as [string, Record<string, any>];
  expect(open.view).toEqual({
    profile: devices[0].id,
    wide: false,
    touch: true,
    safe: false,
    grid: false,
    mode: "browser",
    width: devices[0].width,
    height: devices[0].height,
    bezel: 13,
    base: [0, 0],
    scaled: 0,
    window: null,
    keyboard: false,
    url: start.address,
    skin: "realistic",
    finish: 0,
    status: "ready",
    session: start.id,
    message: "",
  });
  expect(open.scale).toBeGreaterThanOrEqual(0.4);
  expect(open.scale).toBeLessThanOrEqual(1);
  screen.getByText("O aparelho está em uma janela flutuante.");
  expect(screen.getByLabelText("Tela da aplicação").hidden).toBe(true);

  // Girar na barra principal reenquadra a janela, sem nova sessão.
  fireEvent.click(screen.getByLabelText("Girar para paisagem"));
  await act(async () => {});
  expect(calls("lab_float").at(-1)![1]).toMatchObject({
    view: { wide: true, width: devices[0].height, height: devices[0].width },
    scale: null,
  });
  expect(calls("lab_start")).toHaveLength(1);

  // Ao fechar a janela, a tela volta com o último quadro.
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "lab_frame" ? "QUFB" : undefined,
  );
  await act(async () => listeners["lab-float-closed"]({ payload: null }));
  expect(
    screen.queryByText("O aparelho está em uma janela flutuante."),
  ).toBeNull();
  const img = screen.getByLabelText("Tela da aplicação") as HTMLImageElement;
  expect(img.hidden).toBe(false);
  expect(img.getAttribute("src")).toBe("data:image/jpeg;base64,QUFB");
});

it("recolhe a janela flutuante pelo mesmo botão e ao sair", async () => {
  const { unmount } = render(<Lab />);
  fireEvent.click(
    screen.getByLabelText("Destacar aparelho em janela flutuante"),
  );
  await act(async () => {});
  fireEvent.click(screen.getByLabelText("Recolher aparelho para o Device Lab"));
  expect(calls("lab_float_close")).toHaveLength(1);
  unmount();
  expect(calls("lab_float_close")).toHaveLength(2);
});

it("pausa os quadros com o Lab oculto, exceto com o aparelho destacado", async () => {
  function Page({ visible }: { visible: boolean }) {
    const [settings, set] = useState<Settings>(defaults);
    return (
      <DeviceLab
        visible={visible}
        settings={settings}
        change={(patch) => set((s) => ({ ...s, ...patch }))}
      />
    );
  }
  const { rerender } = render(<Page visible />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  const cast = () =>
    calls("lab_input")
      .map(([, a]) => (a as any).action)
      .filter((a) => a.type === "screencast");
  rerender(<Page visible={false} />);
  expect(cast().at(-1)).toEqual({ type: "screencast", on: false });
  rerender(<Page visible />);
  expect(cast().at(-1)).toEqual({ type: "screencast", on: true });

  fireEvent.click(
    screen.getByLabelText("Destacar aparelho em janela flutuante"),
  );
  await act(async () => {});
  const before = cast().length;
  rerender(<Page visible={false} />);
  expect(cast()).toHaveLength(before);
});

it("encerra o Chromium após o tempo ocioso e reabre a URL ao voltar", async () => {
  vi.useFakeTimers();
  try {
    function Page({ visible }: { visible: boolean }) {
      const [settings, set] = useState<Settings>(defaults);
      return (
        <DeviceLab
          visible={visible}
          settings={settings}
          change={(patch) => set((s) => ({ ...s, ...patch }))}
        />
      );
    }
    const { rerender } = render(<Page visible />);
    fireEvent.change(screen.getByLabelText("URL local"), {
      target: { value: "http://localhost:4000" },
    });
    fireEvent.click(screen.getByLabelText("Abrir aplicação"));
    await act(async () => {});
    const [, first] = calls("lab_start")[0] as [string, Record<string, any>];

    rerender(<Page visible={false} />);
    act(() => vi.advanceTimersByTime(IDLE - 1000));
    expect(calls("lab_stop")).toHaveLength(0);
    // Voltar antes do prazo cancela o encerramento.
    rerender(<Page visible />);
    rerender(<Page visible={false} />);
    act(() => vi.advanceTimersByTime(IDLE - 1000));
    expect(calls("lab_stop")).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1000));
    expect(invoke).toHaveBeenCalledWith("lab_stop", { id: first.id });

    rerender(<Page visible />);
    await act(async () => {});
    expect(calls("lab_start")).toHaveLength(2);
    expect(calls("lab_start")[1][1]).toMatchObject({
      address: "http://localhost:4000",
    });
  } finally {
    vi.useRealTimers();
  }
});

const fixtureApp = (name = "dev", directory = "/fixture/web") => ({
  directory,
  label: directory.split("/").at(-1)!,
  manager: "npm",
  framework: "Vite",
  scripts: [name],
  suggested: name,
});
const catalog = (name = "dev") => ({
  applications: [fixtureApp(name)],
  links: [],
  warnings: [],
  choices: [],
});

it("inicia uma nova instância do projeto e só abre a porta do grupo criado", async () => {
  let launched = false;
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "dev_catalog") return catalog();
    if (cmd === "dev_script") {
      launched = true;
      return 801;
    }
    if (cmd === "dev_servers")
      return {
        instances: launched
          ? [{ project: 7, pid: 801, name: "dev", running: true, port: 5175 }]
          : [],
        listeners: [
          {
            project: 7,
            url: "http://localhost:5173",
            pid: 800,
            port: 5173,
            owner: null,
          },
          {
            project: 7,
            url: "http://localhost:5174",
            pid: 802,
            port: 5174,
            owner: 799,
          },
          ...(launched
            ? [
                {
                  project: 7,
                  url: "http://localhost:5175",
                  pid: 803,
                  port: 5175,
                  owner: 801,
                },
              ]
            : []),
        ],
      };
  });
  render(<Lab />);
  const start = await screen.findByText("Iniciar servidor");
  expect(calls("lab_start")).toHaveLength(0);
  fireEvent.click(start);
  await screen.findByText("Carregando http://localhost:5175…");
  expect(calls("dev_script")[0][1]).toEqual({
    request: { project: 7, name: "dev", directory: "/fixture/web", port: null },
  });
  expect(calls("lab_start")).toHaveLength(1);
  expect(calls("lab_start")[0][1]).toMatchObject({
    address: "http://localhost:5175",
  });
});

it("cancelar o script não abre o servidor existente", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "dev_catalog"
      ? catalog("start")
      : cmd === "dev_servers"
        ? {
            instances: [],
            listeners: [
              { project: 7, url: "http://localhost:3000", pid: 10, port: 3000 },
            ],
          }
        : null,
  );
  render(<Lab />);
  fireEvent.click(await screen.findByText("Iniciar servidor"));
  await act(async () => {});
  expect(calls("dev_script")).toHaveLength(1);
  expect(calls("lab_start")).toHaveLength(0);
});

it("protege portas externas e restringe o controle à instância escolhida", async ({
  onTestFinished,
}) => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  });
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "dev_catalog") return catalog("serve");
    if (cmd === "dev_servers")
      return {
        listeners: [
          {
            project: 7,
            pid: 123,
            port: 6100,
            url: "http://localhost:6100",
            program: "node",
          },
        ],
        instances: [
          {
            project: 7,
            pid: 120,
            name: "dev",
            running: true,
            port: 5173,
            preferred: null,
            directory: "/fixture/web",
            manager: "npm",
          },
        ],
      };
  });
  render(<Lab />);
  fireEvent.click(screen.getByLabelText("Gerenciar servidores"));
  await screen.findByRole("dialog", { name: "Servidores" });
  expect(screen.queryByText("npm run preview")).toBeNull();
  await screen.findByText("http://localhost:6100");
  expect(
    screen.queryByRole("button", { name: /^Abrir$|^Iniciar ambiente/ }),
  ).toBeNull();
  for (const [label, cmd, params] of [
    ["Parar", "dev_script", { project: 7, name: "dev", stop: 120 }],
    ["Reiniciar", "dev_script", { project: 7, name: "dev", restart: 120 }],
    ["Iniciar", "dev_script", { project: 7, name: "serve" }],
  ] as const) {
    const button = screen.getByRole("button", { name: label });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(cmd, {
        request: { ...params, directory: "/fixture/web", port: null },
      }),
    );
  }
});

it("exige revisão quando uma aplicação salva desaparece", () => {
  const result = configure({
    ...catalog(),
    choices: [
      {
        directory: "/missing",
        name: "dev",
        target: true,
        selected: true,
        port: null,
      },
    ],
  });
  expect(result.missing).toBe(true);
  expect(result.entries.every((e) => !e.selected)).toBe(true);
});

it.each([true, false])(
  "aguarda cada porta e respeita confirmação do segundo serviço (%s)",
  async (approved) => {
    const started: number[] = [];
    const apps = [fixtureApp("start:dev", "/other/api"), fixtureApp()];
    const steps = apps.map((a, i) => ({
      directory: a.directory,
      name: a.suggested,
      selected: true,
      target: i === 0,
      port: 5100 + i,
    }));
    const callsInOrder: string[] = [];
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "dev_catalog")
        return { ...catalog(), applications: apps, choices: steps };
      if (cmd === "dev_script") {
        const { request } = args as { request: { directory: string } };
        callsInOrder.push(request.directory);
        if (started.length === 1 && !approved) return null;
        started.push(500 + started.length);
        return started.at(-1);
      }
      if (cmd === "dev_servers") {
        if (started.length) callsInOrder.push("porta");
        return {
          instances: started.map((pid, i) => ({
            project: 7,
            pid,
            running: true,
            port: 5100 + i,
          })),
          listeners: started.map((pid, i) => ({
            project: 7,
            owner: pid,
            url: "http://localhost:" + (5100 + i),
            port: 5100 + i,
          })),
        };
      }
    });
    render(<Lab />);
    fireEvent.click(await screen.findByText("Iniciar ambiente"));
    await act(async () => {});
    expect(callsInOrder.slice(0, 3)).toEqual([
      "/other/api",
      "porta",
      "/fixture/web",
    ]);
    if (approved) {
      expect(calls("lab_start")).toHaveLength(1);
      expect(calls("lab_start")[0][1]).toMatchObject({
        address: "http://localhost:5100",
      });
    } else {
      expect(calls("lab_start")).toHaveLength(0);
      screen.getByText(/Inicialização cancelada/);
    }
  },
);

it("avisa sobre disputa de porta e não reutiliza um processo externo", async () => {
  let launched = false;
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd === "dev_catalog") return catalog();
    if (cmd === "dev_script") {
      launched = true;
      return 34;
    }
    if (cmd === "dev_servers")
      return {
        listeners: [
          { project: 7, pid: 999, port: 3000, url: "http://localhost:3000" },
        ],
        instances: launched
          ? [
              {
                project: 7,
                pid: 34,
                port: 3000,
                running: false,
                conflict: true,
              },
            ]
          : [],
      };
  });
  render(<Lab />);
  fireEvent.click(await screen.findByText("Iniciar servidor"));
  await screen.findByText(/Porta em uso/);
  expect(calls("lab_start")).toHaveLength(0);
  expect(calls("dev_script")).toHaveLength(1);
});

function LabWithPanel() {
  const [settings, set] = useState<Settings>(defaults);
  const change = (patch: Partial<Settings>) => set((s) => ({ ...s, ...patch }));
  return (
    <>
      <DeviceLab settings={settings} change={change} project={7} />
      <SettingsPanel settings={settings} change={change} />
    </>
  );
}

it("mostra o console, abre o teclado ao focar e reabre ao trocar o motor", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "lab_webkit_ready" ? true : undefined,
  );
  render(<LabWithPanel />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  const [, first] = calls("lab_start")[0] as [string, Record<string, any>];
  expect(first).toMatchObject({ slot: 0, engine: "chromium" });
  const channel = channels.at(-1)!;
  act(() => {
    channel.onmessage!({ kind: "loaded" });
    channel.onmessage!({
      kind: "log",
      level: "error",
      text: "ReferenceError: x",
      source: "app.js:3",
    });
    channel.onmessage!({ kind: "log", level: "log", text: "oi", source: "" });
  });
  const button = screen.getByLabelText("Abrir console");
  expect(button.dataset.errors).toBe("1");
  fireEvent.click(button);
  screen.getByText("1 erros · 0 avisos");
  screen.getByText("ReferenceError: x");
  screen.getByText("app.js:3");
  fireEvent.change(screen.getByLabelText("Filtrar console"), {
    target: { value: "error" },
  });
  expect(screen.queryByText("oi")).toBeNull();

  // Foco num campo: o teclado abre e a página encolhe na mesma sessão.
  act(() => channel.onmessage!({ kind: "focus", value: true }));
  const resize = calls("lab_input").filter(
    ([, a]) => (a as any).action.type === "resize",
  );
  const last = (resize.at(-1)![1] as any).action.metrics;
  const closed = metrics(defaults);
  expect(last.height).toBe(closed.height - 336 + 34);
  expect(document.querySelector(".virtualKeyboard")).not.toBeNull();
  // A navegação dentro da aplicação atualiza o endereço da sessão.
  act(() =>
    channel.onmessage!({
      kind: "navigated",
      value: "http://localhost:5173/conta",
    }),
  );

  // Trocar o motor reabre a página atual no WebKit.
  fireEvent.change(screen.getByLabelText("Motor"), {
    target: { value: "webkit" },
  });
  await act(async () => {});
  const [, second] = calls("lab_start").at(-1) as [string, Record<string, any>];
  expect(second).toMatchObject({
    engine: "webkit",
    address: "http://localhost:5173/conta",
  });
  expect(calls("lab_stop").some(([, a]) => (a as any).id === first.id)).toBe(
    true,
  );
});

it("envia as condições do ambiente e abre o Simulador do iOS", async () => {
  render(<LabWithPanel />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Aparência"), {
    target: { value: "dark" },
  });
  fireEvent.change(screen.getByLabelText("Rede"), { target: { value: "3g" } });
  fireEvent.change(screen.getByLabelText("Localização"), {
    target: { value: "salvador" },
  });
  const resize = calls("lab_input").filter(
    ([, a]) => (a as any).action.type === "resize",
  );
  expect((resize.at(-1)![1] as any).action.metrics.env).toMatchObject({
    scheme: "dark",
    network: "3g",
    geo: [-12.9711, -38.5108],
  });
  fireEvent.click(screen.getByLabelText("Abrir no Simulador do iOS"));
  expect(calls("lab_open_simulator")[0][1]).toEqual({
    address: "http://localhost:5173",
    device: "iPhone 16 Pro",
  });
  // Notebooks não têm teclado virtual nem Simulador do iOS.
  fireEvent.change(screen.getAllByLabelText("Aparelho")[0], {
    target: { value: "windows-hd" },
  });
  expect(screen.queryByLabelText("Abrir no Simulador do iOS")).toBeNull();
  expect(screen.queryByLabelText("Teclado virtual")).toBeNull();
  screen.getByLabelText("Redimensionar a janela do navegador");
});

it("compara três aparelhos e espelha rolagem e navegação do aparelho em uso", async () => {
  render(<Lab />);
  enterUrl();
  fireEvent.click(screen.getByLabelText("Abrir aplicação"));
  await act(async () => {});
  const [, main] = calls("lab_start")[0] as [string, Record<string, any>];
  fireEvent.click(screen.getByLabelText("Comparar aparelhos"));
  await act(async () => {});
  expect(calls("lab_stop").some(([, a]) => (a as any).id === main.id)).toBe(
    true,
  );
  const starts = calls("lab_start").slice(1) as [string, Record<string, any>][];
  expect(starts.map(([, a]) => a.slot)).toEqual([1, 2, 3]);
  expect(new Set(starts.map(([, a]) => a.id)).size).toBe(3);
  expect(starts.map(([, a]) => a.metrics.mobile)).toEqual([true, true, false]);
  const [phone, tablet, laptop] = channels.slice(-3);
  // O celular em uso rola: os outros acompanham; o eco deles é ignorado.
  const cells = document.querySelectorAll(".compareCell");
  fireEvent.pointerDown(cells[0]);
  act(() => phone.onmessage!({ kind: "scroll", value: 0.5 }));
  act(() => tablet.onmessage!({ kind: "scroll", value: 0.5 }));
  const mirrored = (type: string) =>
    calls("lab_input").filter(([, a]) => (a as any).action.type === type);
  expect(mirrored("scrollTo").map(([, a]) => (a as any).id)).toEqual([
    starts[1][1].id,
    starts[2][1].id,
  ]);
  act(() =>
    phone.onmessage!({ kind: "navigated", value: "http://localhost:5173/b" }),
  );
  expect(mirrored("navigate")).toHaveLength(2);
  // Quem já está na página não navega de novo.
  act(() =>
    laptop.onmessage!({ kind: "navigated", value: "http://localhost:5173/b" }),
  );
  expect(mirrored("navigate")).toHaveLength(2);
  // Trocar um aparelho mantém a sessão, e com ela a página e o login.
  fireEvent.change(screen.getByLabelText("Aparelho 1 da comparação"), {
    target: { value: "ipad-mini" },
  });
  await act(async () => {});
  expect(calls("lab_start")).toHaveLength(4);
  expect(calls("lab_input").at(-1)![1]).toMatchObject({
    id: starts[0][1].id,
    action: { type: "resize", metrics: { width: 744 } },
  });
  fireEvent.click(screen.getByLabelText("Voltar a um aparelho"));
  await act(async () => {});
  const back = calls("lab_start").at(-1)![1] as Record<string, any>;
  expect(back).toMatchObject({ slot: 0, address: "http://localhost:5173" });
  expect(calls("lab_stop").some(([, a]) => (a as any).forget)).toBe(false);
});
