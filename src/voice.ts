import { tr, trm } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";

// Contrato IPC do Voice Engine (src-tauri/src/voice). A interface nunca
// executa a síntese: apenas lê o estado e envia comandos validados no Rust.
export const voiceStates = [
  "disabled",
  "idle",
  "queued",
  "speaking",
  "muted",
  "error",
] as const;
export type VoiceState = (typeof voiceStates)[number];
export interface VoiceStatus {
  state: VoiceState;
  provider: string;
  problem: string | null;
  queued: number;
  hasLast: boolean;
}
export interface VoiceSettings {
  enabled: boolean;
  muted: boolean;
  readSummaries: boolean;
  readNotifications: boolean;
  readQuestions: boolean;
  readExecutionResults: boolean;
  language: string;
  voice: string;
  speakingRate: number;
  volume: number;
  autoSpeak: boolean;
}
export interface VoiceInfo {
  id: string;
  name: string;
  language: string;
}
export type VoiceAction =
  | "enable"
  | "disable"
  | "mute"
  | "unmute"
  | "stop"
  | "repeat"
  | "retry"
  | "test";
export const DEFAULT_VOICE = "system-default";

export function isVoiceStatus(value: unknown): value is VoiceStatus {
  const v = value as Partial<VoiceStatus> | null;
  return (
    !!v &&
    typeof v === "object" &&
    voiceStates.includes(v.state as VoiceState) &&
    typeof v.queued === "number" &&
    typeof v.hasLast === "boolean"
  );
}
function isVoiceSettings(value: unknown): value is VoiceSettings {
  const v = value as Partial<VoiceSettings> | null;
  return (
    !!v &&
    typeof v === "object" &&
    typeof v.enabled === "boolean" &&
    typeof v.muted === "boolean" &&
    typeof v.language === "string" &&
    typeof v.speakingRate === "number"
  );
}

/** Oculta o bloco AUDIO_BRIEF, inclusive enquanto ele chega incompleto.
 * O texto gravado permanece intacto. */
export function stripAudioBrief(text: string) {
  return text
    .replace(
      /(?:^|\n)[ \t]*(?:(?:```|~~~)[\w-]*[ \t]*\n[ \t]*)?(?:\*\*)?AUDIO_BRIEF:(?:\*\*)?[ \t]*(?:\n[\s\S]*?)?(?:\n[ \t]*(?:\*\*)?END_AUDIO_BRIEF(?:\*\*)?[ \t]*(?:\n[ \t]*(?:```|~~~)[ \t]*)?(?=\n|$)|$)/g,
      "",
    )
    .trimEnd();
}

function message(error: unknown) {
  return typeof error === "string" ? trm(error) : tr("A voz não respondeu.");
}

export function useVoice(ready: boolean) {
  const [status, setStatus] = useState<VoiceStatus>();
  const [settings, setSettings] = useState<VoiceSettings>();
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const [st, se] = await Promise.all([
      invoke<unknown>("voice_status"),
      invoke<unknown>("voice_settings"),
    ]);
    if (isVoiceStatus(st)) setStatus(st);
    if (isVoiceSettings(se)) setSettings(se);
  }, []);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    refresh().catch(() => {});
    const stop = listen<unknown>("voice-state", (event) => {
      if (live && isVoiceStatus(event.payload)) setStatus(event.payload);
    });
    stop.catch(() => {});
    return () => {
      live = false;
      stop.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [ready, refresh]);
  async function control(action: VoiceAction) {
    try {
      const next = await invoke<unknown>("voice_control", { action });
      if (isVoiceStatus(next)) setStatus(next);
      setError("");
      if (["enable", "disable", "mute", "unmute"].includes(action))
        await refresh();
    } catch (e) {
      setError(message(e));
    }
  }
  async function save(next: VoiceSettings) {
    setSettings(next);
    try {
      const st = await invoke<unknown>("voice_save", { settings: next });
      if (isVoiceStatus(st)) setStatus(st);
      setError("");
    } catch (e) {
      setError(message(e));
      await refresh().catch(() => {});
    }
  }
  return {
    status,
    settings,
    error,
    control,
    save,
    dismiss: () => setError(""),
  };
}
export type Voice = ReturnType<typeof useVoice>;
