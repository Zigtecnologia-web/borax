import {
  resolveLanguage,
  setLanguage,
  tr,
  type Language,
  type LanguageChoice,
} from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";

export type Panel = { visible: boolean; width: number };
export type NavGroup = "workspace" | "development" | "testing";
export type Mode = "manual" | "auto" | "acceptEdits" | "workspaceWrite";
export interface Preferences {
  models?: { agent: "claude" | "codex"; claude?: string; codex?: string };
  hideBori?: boolean;
  hideChanges?: boolean;
  ignoreShellKeys?: boolean;
  /** Eventos que viram notificação do sistema; ausente = todos (ADR 107). */
  notifications?: { approvals?: boolean; done?: boolean; failed?: boolean };
  claude?: Mode;
  codex?: Mode;
  mcpProfile?: string;
  collapsed?: Partial<Record<NavGroup, boolean>>;
  /** Idioma da interface; ausente = seguir o sistema (ADR 118). */
  language?: LanguageChoice;
  theme: "system" | "light" | "dark";
  density: "minimal" | "balanced" | "dense";
  left: Panel;
  right: Panel;
}

/** Último idioma usado, para abrir já traduzido e valer na janela do aparelho. */
export const languageKey = "borax.language";
let informed: Language = "pt";
/** Aplica o idioma na tela e avisa o Rust, que escreve diálogos e notificações. */
export function applyLanguage(choice?: LanguageChoice) {
  const next = resolveLanguage(choice);
  setLanguage(next);
  try {
    localStorage.setItem(languageKey, next);
  } catch {
    /* Sem armazenamento local, o idioma vem das preferências. */
  }
  if (next === informed) return;
  informed = next;
  void invoke("set_language", { language: next }).catch(() => {
    informed = next === "en" ? "pt" : "en";
  });
}

export function usePreferences() {
  const [prefs, set] = useState<Preferences>();
  const [error, fail] = useState("");
  const [pending, queue] = useState<{ value: Preferences; delay: number }>();
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    invoke<Preferences>("get_preferences")
      .then((saved) => {
        applyLanguage(saved.language);
        set(saved);
      })
      .catch(() =>
        fail(
          tr(
            "Não foi possível carregar as preferências. Abra o aplicativo pelo Tauri.",
          ),
        ),
      );
  }, []);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    const timer = setTimeout(() => {
      writes.current = writes.current
        .then(() =>
          invoke<void>("save_preferences", { preferences: pending.value }),
        )
        .then(() => {
          if (active) fail("");
        })
        .catch(() => {
          if (active) fail(tr("Não foi possível salvar as preferências."));
        });
    }, pending.delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pending]);
  function update(patch: Partial<Preferences>) {
    if (prefs) {
      const value = { ...prefs, ...patch };
      if ("language" in patch) applyLanguage(value.language);
      set(value);
      queue({ value, delay: patch.left || patch.right ? 120 : 0 });
    }
  }
  return { prefs, update, error };
}
