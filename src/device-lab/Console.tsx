import { useEffect, useRef, useState } from "react";
import type { LogLevel } from "./session";

export interface LogEntry {
  level: LogLevel;
  text: string;
  source: string;
  time: number;
}
type Filter = "all" | "error" | "warning";

/** Console da página no aparelho: mensagens, exceções e falhas de rede. */
export function Console({
  logs,
  clear,
}: {
  logs: LogEntry[];
  clear: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const list = useRef<HTMLOListElement>(null);
  const shown = logs.filter(
    (l) =>
      filter === "all" ||
      l.level === filter ||
      (filter === "warning" && l.level === "error"),
  );
  // Acompanha as mensagens novas enquanto a lista está no fim.
  useEffect(() => {
    const el = list.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 60)
      el.scrollTop = el.scrollHeight;
  }, [shown.length]);
  const count = (level: LogLevel) =>
    logs.filter((l) => l.level === level).length;
  return (
    <section className="labConsole" aria-label="Console da página">
      <header>
        <strong>Console</strong>
        <span>
          {count("error")} erros · {count("warning")} avisos
        </span>
        <select
          aria-label="Filtrar console"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
        >
          <option value="all">Tudo</option>
          <option value="warning">Erros e avisos</option>
          <option value="error">Só erros</option>
        </select>
        <button type="button" onClick={clear} disabled={!logs.length}>
          Limpar
        </button>
      </header>
      <ol ref={list}>
        {shown.length === 0 && <li className="empty">Nenhuma mensagem.</li>}
        {shown.map((l, i) => (
          <li key={i} data-level={l.level}>
            <time>
              {new Date(l.time).toLocaleTimeString("pt-BR", {
                hourCycle: "h23",
              })}
            </time>
            <span>{l.text}</span>
            {l.source && <small>{l.source}</small>}
          </li>
        ))}
      </ol>
    </section>
  );
}
