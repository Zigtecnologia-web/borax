import { trm } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { metrics, type Settings } from "./registry";

/** Eventos de uma sessão do Device Lab, nos dois motores. */
export type LabEvent =
  | { kind: "frame"; value: string; frame: number }
  | { kind: "loaded" | "capture" | "notice" | "error"; value?: string }
  | { kind: "log"; level: LogLevel; text: string; source: string }
  | { kind: "focus"; value: boolean }
  | { kind: "scroll"; value: number }
  | { kind: "navigated"; value: string };
export type LogLevel = "error" | "warning" | "info" | "log" | "debug";
export type Status = "idle" | "loading" | "ready" | "error";

let sequence = 0;
/** Identificador único entre todas as sessões, principal e comparação. */
export function nextSession() {
  return ++sequence;
}

/**
 * Sessão de um aparelho da comparação. Abre a URL, mostra os quadros e
 * reaplica o perfil quando ele muda. Encerra ao desmontar.
 */
export function useLabSession(
  settings: Settings,
  slot: number,
  project: number | null,
  on: {
    scroll?: (fraction: number) => void;
    navigated?: (url: string) => void;
  } = {},
) {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [url, setUrl] = useState("");
  const screen = useRef<HTMLImageElement>(null);
  const id = useRef(0);
  const handlers = useRef(on);
  handlers.current = on;
  const view = metrics(settings);
  const geometry = JSON.stringify(view);
  const send = (action: object) =>
    id.current
      ? invoke("lab_input", { id: id.current, action }).catch(() => {})
      : Promise.resolve();
  function stop() {
    if (id.current) void invoke("lab_stop", { id: id.current }).catch(() => {});
    id.current = 0;
    screen.current?.removeAttribute("src");
    setStatus("idle");
  }
  async function start(address: string) {
    stop();
    if (!address) return;
    const current = nextSession();
    id.current = current;
    setStatus("loading");
    setMessage("");
    setUrl(address);
    const events = new Channel<LabEvent>();
    events.onmessage = (event) => {
      if (id.current !== current) return;
      switch (event.kind) {
        case "frame":
          if (screen.current)
            screen.current.src = "data:image/jpeg;base64," + event.value;
          void invoke("lab_input", {
            id: current,
            action: { type: "ack", frame: event.frame },
          }).catch(() => {});
          break;
        case "loaded":
          setStatus("ready");
          break;
        case "notice":
          setMessage(trm(event.value ?? ""));
          break;
        case "scroll":
          handlers.current.scroll?.(event.value);
          break;
        case "navigated":
          setUrl(event.value);
          handlers.current.navigated?.(event.value);
          break;
        case "error":
          void invoke("lab_stop", { id: current }).catch(() => {});
          id.current = 0;
          setStatus("error");
          setMessage(trm(event.value ?? "Falha no Device Lab."));
      }
    };
    try {
      await invoke("lab_start", {
        id: current,
        address,
        metrics: view,
        events,
        slot,
        engine: settings.engine,
        project,
      });
    } catch (e) {
      if (id.current !== current) return;
      id.current = 0;
      setStatus("error");
      setMessage(trm(String(e)));
    }
  }
  useEffect(() => {
    void send({ type: "resize", metrics: view });
  }, [geometry]);
  useEffect(() => stop, []);
  return { status, message, url, screen, view, send, start, stop };
}
