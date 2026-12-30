import { tr } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useSyncExternalStore } from "react";

export const agentNames = { claude: "Claude Code", codex: "OpenAI Codex" };
export type AgentId = keyof typeof agentNames;
export type AgentState =
  "missing" | "needs_node" | "outdated" | "login" | "ready" | "unknown";
export type Availability = {
  agent: AgentId;
  state?: AgentState;
  installed: boolean;
  authenticated: boolean | null;
  path?: string | null;
  version?: string | null;
  verified?: string;
  update_recommended?: boolean;
  alternatives?: string[];
  auth_source?: string | null;
  commands?: { install: string; update: string; login: string };
};
export type SetupAction = "install" | "update" | "login";

/** Estado da linha, inclusive para respostas antigas sem `state`. */
export function stateOf(row?: Availability): AgentState | undefined {
  if (!row) return undefined;
  if (row.state) return row.state;
  if (!row.installed) return "missing";
  if (row.authenticated === true) return "ready";
  return row.authenticated === false ? "login" : "unknown";
}
export function isReady(row?: Availability) {
  return stateOf(row) === "ready";
}
/** Ação principal que leva a linha ao estado pronto. */
export function nextAction(row?: Availability): SetupAction | undefined {
  switch (stateOf(row)) {
    case "missing":
    case "needs_node":
      return "install";
    case "outdated":
      return "update";
    case "login":
      return "login";
    default:
      return undefined;
  }
}
export const actionLabels: Record<SetupAction, string> = {
  install: "Instalar",
  update: "Atualizar",
  login: "Entrar",
};

type Snapshot = {
  rows?: Availability[];
  lastFailure?: Partial<
    Record<
      AgentId,
      { id: number; reason: "login" | "revoked"; resolved: boolean }
    >
  >;
  error: string;
  checking: boolean;
};
let snapshot: Snapshot = { error: "", checking: false };
let pending: Promise<void> | undefined;
let lastFull = 0;
const listeners = new Set<() => void>();
function publish(patch: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}
/**
 * Consulta os CLIs. `refresh` relê o shell de login, para achar um CLI
 * instalado com o aplicativo aberto.
 */
export function refreshAgents(refresh = false): Promise<void> {
  if (pending) return pending;
  if (refresh) lastFull = Date.now();
  publish({ checking: true });
  pending = invoke<Availability[]>("agent_status", { refresh })
    .then((rows) => {
      publish({
        rows: Array.isArray(rows) ? rows : undefined,
        error: "",
        checking: false,
      });
    })
    .catch(() => {
      publish({ error: tr("Falha ao verificar os CLIs."), checking: false });
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
export function noteLoginFailure(
  agent: AgentId,
  id: number,
  reason: "login" | "revoked",
) {
  if ((snapshot.lastFailure?.[agent]?.id ?? 0) >= id) return;
  publish({
    lastFailure: {
      ...snapshot.lastFailure,
      [agent]: { id, reason, resolved: false },
    },
  });
}
// O foco do navegador pode ter iniciado uma consulta antes do fim do OAuth.
export async function verifyLogin(agent: AgentId) {
  const failure = snapshot.lastFailure?.[agent];
  if (pending) await pending;
  await refreshAgents(true);
  const verified =
    !snapshot.error &&
    isReady(snapshot.rows?.find((row) => row.agent === agent));
  if (verified && failure && snapshot.lastFailure?.[agent] === failure) {
    publish({
      lastFailure: {
        ...snapshot.lastFailure,
        [agent]: { ...failure, resolved: true },
      },
    });
  }
  return verified;
}
/** Somente para testes: esquece a última consulta. */
export function resetAgents() {
  snapshot = { error: "", checking: false };
  pending = undefined;
  lastFull = 0;
}
let focusInstalled = false;
function installFocus() {
  if (focusInstalled || typeof window === "undefined") return;
  focusInstalled = true;
  // Quem acabou de instalar ou entrar pelo Terminal volta e já vê o estado.
  window.addEventListener("focus", () => {
    if (snapshot.rows && Date.now() - lastFull > 20000)
      void refreshAgents(true);
  });
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function useAgents(enabled = true) {
  const state = useSyncExternalStore(subscribe, () => snapshot);
  useEffect(() => {
    if (!enabled) return;
    installFocus();
    if (!snapshot.rows && !pending) void refreshAgents();
  }, [enabled]);
  return {
    ...state,
    recheck: () => void refreshAgents(true),
  };
}
