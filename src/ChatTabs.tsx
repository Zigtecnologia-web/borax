import { tr } from "./i18n";
import { CloseButton } from "./CloseButton";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { CircleAlert, LoaderCircle, Plus, ShieldQuestion } from "lucide-react";
import { Chat, type ChatPosition } from "./Chat";
import type { Project } from "./workspace";
import type { Preferences } from "./preferences";

/** Limite de abas por projeto: cada aba mantém um chat montado (ADR 098). */
export const MAX_CHAT_TABS = 6;

type Status = "running" | "permission" | "done" | "failed" | "stopped";
type SessionRow = { id: number; title: string; status: Status };
export type ChatTab = { key: number; position?: ChatPosition };
export type ChatTabsState = { tabs: ChatTab[]; active: number; next: number };

/** Abre o pedido vindo do Início, de Tarefas ou da página do projeto. */
export function openRequest(
  state: ChatTabsState | undefined,
  request: ChatPosition | undefined,
): ChatTabsState {
  const base = state ?? { tabs: [], active: 0, next: 1 };
  if (!request) {
    if (base.tabs.length) return base;
    return {
      tabs: [{ key: base.next }],
      active: base.next,
      next: base.next + 1,
    };
  }
  const existing =
    request.session !== null && !request.task
      ? base.tabs.find((t) => t.position?.session === request.session)
      : undefined;
  if (existing) return { ...base, active: existing.key };
  const tab = { key: base.next, position: request };
  // No limite, o pedido ocupa a aba ativa em vez de abrir outra.
  const tabs =
    base.tabs.length >= MAX_CHAT_TABS
      ? base.tabs.map((t) => (t.key === base.active ? tab : t))
      : [...base.tabs, tab];
  return { tabs, active: tab.key, next: base.next + 1 };
}

export function closeTab(state: ChatTabsState, key: number): ChatTabsState {
  const index = state.tabs.findIndex((t) => t.key === key);
  if (index < 0) return state;
  const tabs = state.tabs.filter((t) => t.key !== key);
  if (!tabs.length) return openRequest({ ...state, tabs }, undefined);
  const active =
    state.active === key
      ? tabs[Math.min(index, tabs.length - 1)].key
      : state.active;
  return { ...state, tabs, active };
}

const finished = (status?: Status) =>
  status === "done" || status === "failed" || status === "stopped";

export function ChatTabs({
  store,
  positions,
  project,
  prefs,
  update,
  openConnections,
}: {
  store: Map<number, ChatTabsState>;
  positions: Map<number, ChatPosition>;
  project: Project;
  prefs?: Preferences;
  update?: (v: Partial<Preferences>) => void;
  openConnections?: () => void;
}) {
  const [state, setState] = useState<ChatTabsState>(() =>
    openRequest(store.get(project.id), positions.get(project.id)),
  );
  // O pedido vale uma vez; as abas guardam a posição de cada conversa.
  useEffect(() => {
    positions.delete(project.id);
  }, [positions, project.id]);
  useEffect(() => {
    store.set(project.id, state);
  }, [store, project.id, state]);

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [unseen, setUnseen] = useState<Set<number>>(new Set());
  const previous = useRef(new Map<number, Status>());
  const shown = useRef(new Set<number>());
  const activeSession = state.tabs.find((t) => t.key === state.active)?.position
    ?.session;
  shown.current = new Set(activeSession ? [activeSession] : []);
  useEffect(() => {
    let live = true;
    const load = () =>
      invoke<SessionRow[]>("list_sessions", { project: project.id })
        .then((rows) => {
          if (!live || !Array.isArray(rows)) return;
          const done: number[] = [];
          for (const row of rows) {
            const before = previous.current.get(row.id);
            if (
              (before === "running" || before === "permission") &&
              finished(row.status) &&
              !shown.current.has(row.id)
            )
              done.push(row.id);
            previous.current.set(row.id, row.status);
          }
          if (done.length) setUnseen((old) => new Set([...old, ...done]));
          setSessions(rows);
        })
        .catch(() => {});
    const listener = listen<[number, number]>("chat-change", (event) => {
      if (live && event.payload[0] === project.id) void load();
    });
    listener.then(load).catch(() => {});
    return () => {
      live = false;
      listener.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [project.id]);
  useEffect(() => {
    if (activeSession && unseen.has(activeSession))
      setUnseen((old) => {
        const rest = new Set(old);
        rest.delete(activeSession);
        return rest;
      });
  }, [activeSession, unseen]);

  function track(key: number, position: ChatPosition) {
    setState((old) => {
      const tab = old.tabs.find((t) => t.key === key);
      if (
        !tab ||
        (tab.position?.session === position.session &&
          tab.position?.agent === position.agent &&
          !tab.position?.task)
      )
        return old;
      return {
        ...old,
        tabs: old.tabs.map((t) => (t.key === key ? { key, position } : t)),
      };
    });
  }
  function claim(key: number, session: number) {
    const other = state.tabs.find(
      (t) => t.key !== key && t.position?.session === session,
    );
    if (other) setState((old) => ({ ...old, active: other.key }));
    return !!other;
  }
  const full = state.tabs.length >= MAX_CHAT_TABS;
  function add() {
    if (full) return;
    setState((old) =>
      openRequest(old, {
        session: null,
        agent: prefs?.models?.agent ?? "claude",
      }),
    );
  }

  return (
    <div className="chatTabs">
      <div
        className="chatTabBar"
        role="tablist"
        aria-label={tr("Conversas abertas")}
      >
        {state.tabs.map((tab, i) => {
          const id = tab.position?.session;
          const row = id ? sessions.find((s) => s.id === id) : undefined;
          const label =
            row?.title ?? (id ? tr("Conversa") : tr("Nova conversa"));
          const chosen = tab.key === state.active;
          const note =
            row?.status === "permission"
              ? tr("Aguardando decisão")
              : row?.status === "running"
                ? tr("Processando")
                : row?.status === "failed"
                  ? tr("Com erro")
                  : id && unseen.has(id)
                    ? tr("Resposta nova")
                    : "";
          return (
            <div key={tab.key} className={chosen ? "chosen" : ""}>
              <button
                role="tab"
                id={"chat-tab-" + tab.key}
                aria-selected={chosen}
                aria-controls={"chat-panel-" + tab.key}
                title={note ? label + " · " + note : label}
                onClick={() => setState((old) => ({ ...old, active: tab.key }))}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                  const step = e.key === "ArrowRight" ? 1 : -1;
                  const n = state.tabs.length;
                  const next = state.tabs[(i + step + n) % n];
                  setState((old) => ({ ...old, active: next.key }));
                  document.getElementById("chat-tab-" + next.key)?.focus();
                }}
              >
                {row?.status === "permission" ? (
                  <ShieldQuestion className="tabState waiting" aria-hidden />
                ) : row?.status === "running" ? (
                  <LoaderCircle className="tabState running" aria-hidden />
                ) : row?.status === "failed" ? (
                  <CircleAlert className="tabState failed" aria-hidden />
                ) : (
                  id &&
                  unseen.has(id) && <span className="tabDot" aria-hidden />
                )}
                <span className="truncate">{label}</span>
                {note && <span className="srOnly"> · {note}</span>}
              </button>
              <CloseButton
                className="tabClose"
                label={tr("Fechar aba {0}", label)}
                hint={tr("Fechar aba (a conversa continua em Conversas)")}
                onClick={() => setState((old) => closeTab(old, tab.key))}
              />
            </div>
          );
        })}
        <button
          className="icon"
          disabled={full}
          aria-label={tr("Nova aba de conversa")}
          title={
            full
              ? tr(
                  "Limite de {0} abas. Feche uma para abrir outra.",
                  MAX_CHAT_TABS,
                )
              : tr("Nova aba de conversa")
          }
          onClick={add}
        >
          <Plus />
        </button>
      </div>
      {state.tabs.map((tab) => (
        <div
          key={tab.key}
          role="tabpanel"
          id={"chat-panel-" + tab.key}
          aria-labelledby={"chat-tab-" + tab.key}
          className="chatTabPanel"
          hidden={tab.key !== state.active}
        >
          <Chat
            position={tab.position}
            onPosition={(p) => track(tab.key, p)}
            claim={(session) => claim(tab.key, session)}
            visible={tab.key === state.active}
            project={project}
            prefs={prefs}
            update={update}
            openConnections={openConnections}
          />
        </div>
      ))}
    </div>
  );
}
