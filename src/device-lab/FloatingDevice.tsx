import { tr, trm, useLanguage } from "../i18n";
import { LabButton } from "./LabButton";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Minimize2,
  Pin,
  PinOff,
  Smartphone,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { DeviceFrame } from "./DeviceFrame";
import { LabScreen } from "./LabScreen";
import {
  defaults,
  devices,
  metrics,
  type Mode,
  type Settings,
} from "./registry";

export interface Shown {
  view: {
    profile: string;
    wide: boolean;
    touch: boolean;
    safe: boolean;
    grid: boolean;
    mode: Mode;
    skin: Settings["skin"];
    finish: number;
    width: number;
    height: number;
    bezel: number;
    /** Base do notebook: [sobra lateral, altura]. */
    base: [number, number];
    scaled: number;
    window: [number, number] | null;
    keyboard: boolean;
    url: string;
    status: "idle" | "loading" | "ready" | "error";
    session: number;
    message: string;
  };
  scale: number;
  pinned: boolean;
}
export const steps = [0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25];
/** Próximo degrau de zoom a partir da escala atual, ou undefined no limite. */
export function step(scale: number, direction: 1 | -1) {
  return direction > 0
    ? steps.find((s) => s > scale + 0.001)
    : [...steps].reverse().find((s) => s < scale - 0.001);
}

export function isFloatingWindow() {
  try {
    return getCurrentWindow().label === "device";
  } catch {
    return false;
  }
}

const jpeg = (data: string) => "data:image/jpeg;base64," + data;

/** Conteúdo da janela flutuante: apenas o aparelho, do tamanho da moldura. */
export function FloatingDevice() {
  useLanguage();
  const [shown, setShown] = useState<Shown | null>(null);
  const screen = useRef<HTMLImageElement>(null);
  const latest = useRef("");
  useEffect(() => {
    const show = (src: string) => {
      latest.current = src;
      if (screen.current) screen.current.src = src;
    };
    const subscriptions = [
      listen<Shown>("lab-float", (e) => setShown(e.payload)),
      listen<{ value: string; frame: number }>("lab-frame", ({ payload }) => {
        show(jpeg(payload.value));
        void invoke("lab_float_ack", { frame: payload.frame }).catch(() => {});
      }),
    ];
    // Lê o estado só depois de escutar, para não perder atualizações.
    void Promise.all(subscriptions)
      .then(async () => {
        setShown(await invoke<Shown | null>("lab_float_state"));
        const data = await invoke<string | null>("lab_frame");
        if (data) show(jpeg(data));
      })
      .catch(() => {});
    return () => {
      for (const s of subscriptions)
        void s.then((off) => off()).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (screen.current && latest.current && !screen.current.getAttribute("src"))
      screen.current.src = latest.current;
  }, [shown]);
  if (!shown) return null;

  const { view: v, scale, pinned } = shown;
  const settings: Settings = {
    ...defaults,
    profile: devices.find((d) => d.id === v.profile) ?? devices[0],
    wide: v.wide,
    touch: v.touch,
    safe: v.safe,
    grid: v.grid,
    mode: v.mode,
    skin: v.skin,
    finishes: { [v.profile]: v.finish },
    zoom: scale,
    scaled: v.scaled ?? -1,
    window: v.window ?? null,
    keyboard: v.keyboard ? "on" : "off",
    typing: !!v.keyboard,
    url: v.url ?? "",
  };
  const send = (action: object) =>
    v.session
      ? invoke("lab_input", { id: v.session, action }).catch(() => {})
      : Promise.resolve();
  const zoom = (direction: 1 | -1) => {
    const next = step(scale, direction);
    if (next) void invoke("lab_float_zoom", { scale: next }).catch(() => {});
  };
  const active = v.status === "loading" || v.status === "ready";
  return (
    <div className="floatDevice" data-tauri-drag-region>
      <DeviceFrame settings={settings} float send={active ? send : undefined}>
        <LabScreen
          screen={screen}
          view={metrics(settings)}
          active={active}
          send={send}
        />
        {v.status !== "ready" && (
          <div className="labState" data-status={v.status} role="status">
            <Smartphone />
            <p>
              {v.status === "loading"
                ? tr("Carregando…")
                : v.status === "error"
                  ? trm(v.message) || tr("Falha no Device Lab.")
                  : tr("Abra uma aplicação no Device Lab.")}
            </p>
          </div>
        )}
      </DeviceFrame>
      <div
        className="floatControls"
        role="toolbar"
        aria-label={tr("Janela do aparelho")}
      >
        <LabButton
          type="button"
          aria-label={tr("Diminuir aparelho")}
          disabled={!step(scale, -1)}
          onClick={() => zoom(-1)}
        >
          <ZoomOut />
        </LabButton>
        <LabButton
          type="button"
          aria-label={tr("Aumentar aparelho")}
          disabled={!step(scale, 1)}
          onClick={() => zoom(1)}
        >
          <ZoomIn />
        </LabButton>
        <LabButton
          type="button"
          aria-label={
            pinned ? tr("Soltar do topo") : tr("Manter sempre no topo")
          }
          aria-pressed={pinned}
          onClick={() =>
            void invoke("lab_float_pin", { pinned: !pinned }).catch(() => {})
          }
        >
          {pinned ? <Pin /> : <PinOff />}
        </LabButton>
        <LabButton
          type="button"
          aria-label={tr("Recolher para o Device Lab")}
          onClick={() => void invoke("lab_float_close").catch(() => {})}
        >
          <Minimize2 />
        </LabButton>
      </div>
    </div>
  );
}
