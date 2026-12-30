import { tr } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { ChatPosition } from "./Chat";
import { group, type Task } from "./Tasks";

/** Conversas e tarefas recentes, compartilhadas pelo Início e pela página do projeto. */
export type Agent = ChatPosition["agent"];
export type Session = {
  id: number;
  agent: Agent;
  title: string;
  archived: boolean;
  status: "running" | "permission" | "done" | "failed" | "stopped";
};
export const states: Partial<Record<Session["status"], string>> = {
  running: "Em execução",
  permission: "Aguardando sua aprovação",
  failed: "Falhou",
};
export const agentNames: Record<Agent, string> = {
  claude: "Claude Code",
  codex: "Codex",
};

export function localDay() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function when(task: Task, today: string) {
  const day = task.body.planned || task.body.due;
  const g = group(task.body, today);
  if (g === 1) return tr("Atrasada");
  if (g === 2) return tr("Para hoje");
  if (!day) return tr("Sem data");
  const [y, m, d] = day.split("-");
  return tr("Para {0}/{1}", d, m) + (y === today.slice(0, 4) ? "" : `/${y}`);
}

/** Conversas não arquivadas e tarefas em aberto do projeto, as mais urgentes primeiro. */
export function useRecent(project?: number, limit = 3) {
  const [data, set] = useState<{ sessions: Session[]; tasks: Task[] }>();
  useEffect(() => {
    set(undefined);
    if (project === undefined) return;
    let live = true;
    Promise.all([
      invoke<Session[]>("list_sessions", { project }).catch(() => []),
      invoke<Task[]>("list_tasks", { project }).catch(() => []),
    ]).then(([sessions, tasks]) => {
      if (!live) return;
      const today = localDay();
      set({
        sessions: (sessions ?? []).filter((s) => !s.archived).slice(0, limit),
        tasks: (tasks ?? [])
          .filter((t) => !t.body.done)
          .sort(
            (a, b) =>
              group(a.body, today) - group(b.body, today) ||
              (a.body.planned || a.body.due || "9").localeCompare(
                b.body.planned || b.body.due || "9",
              ),
          )
          .slice(0, limit),
      });
    });
    return () => {
      live = false;
    };
  }, [project, limit]);
  return data;
}

export function Row({
  icon,
  title,
  detail,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button className="row" disabled={disabled} onClick={onClick}>
      <span className="tile">{icon}</span>
      <span className="truncate">
        <strong className="truncate">{title}</strong>
        <small className="truncate">{detail}</small>
      </span>
      <ChevronRight />
    </button>
  );
}
