import { tr, locale } from "./i18n";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  CircleAlert,
  LoaderCircle,
  MessageSquare,
  Plus,
  Search,
  ShieldQuestion,
} from "lucide-react";

export type PickerSession = {
  id: number;
  title: string;
  agent: string;
  status: string;
  archived: boolean;
  started_at?: number;
  subdir?: string;
  queued?: unknown[];
};

const busy = (status: string) =>
  status === "running" || status === "permission";
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function when(seconds?: number) {
  if (!seconds) return "";
  const date = new Date(seconds * 1000);
  const today = new Date();
  const days = Math.round(
    (new Date(today.toDateString()).getTime() -
      new Date(date.toDateString()).getTime()) /
      86_400_000,
  );
  const time = date.toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (days === 0) return tr("Hoje, {0}", time);
  if (days === 1) return tr("Ontem, {0}", time);
  return date.toLocaleDateString(locale(), {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}

function StateIcon({ session }: { session?: PickerSession }) {
  if (!session) return <Plus className="pickState" aria-hidden />;
  if (session.archived)
    return <Archive className="pickState muted" aria-hidden />;
  if (session.status === "running")
    return <LoaderCircle className="pickState running" aria-hidden />;
  if (session.status === "permission")
    return <ShieldQuestion className="pickState waiting" aria-hidden />;
  if (session.status === "failed")
    return <CircleAlert className="pickState failed" aria-hidden />;
  return <MessageSquare className="pickState muted" aria-hidden />;
}

/** Seletor de conversas com pesquisa (substitui o select nativo). */
export function SessionPicker({
  sessions,
  selected,
  disabled,
  agents,
  labels,
  onPick,
}: {
  sessions: PickerSession[];
  selected: number | null | undefined;
  disabled?: boolean;
  agents: Record<string, string>;
  labels: Record<string, string>;
  onPick: (session: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const current = sessions.find((s) => s.id === selected);

  const q = normalize(query.trim());
  const matches = sessions.filter(
    (s) =>
      !q ||
      normalize(
        s.title + " " + (agents[s.agent] ?? "") + " " + (s.subdir ?? ""),
      ).includes(q),
  );
  const groups: [string, PickerSession[]][] = (
    [
      [
        tr("Em andamento"),
        matches.filter((s) => !s.archived && busy(s.status)),
      ],
      [tr("Recentes"), matches.filter((s) => !s.archived && !busy(s.status))],
      [tr("Encerradas"), matches.filter((s) => s.archived)],
    ] as [string, PickerSession[]][]
  ).filter(([, rows]) => rows.length);
  // A primeira opção, sem pesquisa, é a conversa nova.
  const items: (PickerSession | null)[] = [
    ...(q ? [] : [null]),
    ...groups.flatMap(([, rows]) => rows),
  ];
  const optionId = (i: number) => id + "-opt-" + i;

  function show() {
    if (disabled) return;
    setQuery("");
    // Sem pesquisa, a ordem é: nova conversa, em andamento, recentes, encerradas.
    const ordered = [
      ...sessions.filter((s) => !s.archived && busy(s.status)),
      ...sessions.filter((s) => !s.archived && !busy(s.status)),
      ...sessions.filter((s) => s.archived),
    ];
    setCursor(1 + ordered.findIndex((s) => s.id === selected));
    setOpen(true);
  }
  function close(focus = true) {
    setOpen(false);
    if (focus) trigger.current?.focus();
  }
  function pick(item: PickerSession | null) {
    close();
    onPick(item ? item.id : null);
  }

  useLayoutEffect(() => {
    if (open) search.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  useEffect(() => {
    if (open)
      document.getElementById(optionId(cursor))?.scrollIntoView?.({
        block: "nearest",
      });
  }, [open, cursor]);

  const meta = (s: PickerSession) =>
    [
      agents[s.agent] ?? s.agent,
      s.archived
        ? tr("Encerrada")
        : s.status !== "done"
          ? labels[s.status]
          : "",
      s.queued?.length ? tr("{0} na fila", s.queued.length) : "",
      s.subdir ? s.subdir + "/" : "",
      when(s.started_at),
    ]
      .filter(Boolean)
      .join(" · ");

  let index = q ? 0 : 1;
  return (
    <div className="sessionPicker" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="pickTrigger"
        disabled={disabled}
        aria-label={tr("Histórico de conversas")}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-describedby={id + "-current"}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            show();
          }
        }}
      >
        <StateIcon session={current} />
        <span className="pickText" id={id + "-current"}>
          <strong className="truncate">
            {current?.title ?? tr("Nova conversa")}
          </strong>
          <small className="truncate">
            {current
              ? meta(current)
              : sessions.length
                ? tr(
                    "{0}{1} no histórico",
                    sessions.length,
                    sessions.length === 1 ? tr(" conversa") : tr(" conversas"),
                  )
                : tr("Nenhuma conversa ainda")}
          </small>
        </span>
        <ChevronDown className="pickChevron" aria-hidden />
      </button>
      {open && (
        <div className="pickPopover">
          <label className="pickSearch">
            <Search aria-hidden />
            <input
              ref={search}
              role="combobox"
              aria-label={tr("Pesquisar conversas")}
              aria-expanded
              aria-controls={id + "-list"}
              aria-activedescendant={
                items.length ? optionId(cursor) : undefined
              }
              aria-autocomplete="list"
              placeholder={tr("Pesquisar por título, agente ou pasta")}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (!items.length) return;
                  const step = e.key === "ArrowDown" ? 1 : -1;
                  setCursor((c) => (c + step + items.length) % items.length);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (items[cursor] !== undefined) pick(items[cursor]);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  close();
                } else if (e.key === "Tab") close(false);
              }}
            />
          </label>
          <div
            className="pickList"
            id={id + "-list"}
            role="listbox"
            aria-label={tr("Conversas")}
          >
            {!q && (
              <div
                role="option"
                id={optionId(0)}
                aria-selected={selected === null}
                className={"pickOption" + (cursor === 0 ? " active" : "")}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setCursor(0)}
                onClick={() => pick(null)}
              >
                <StateIcon />
                <span className="pickText">
                  <strong>{tr("Nova conversa")}</strong>
                  <small>{tr("Começar do zero neste projeto")}</small>
                </span>
                {selected === null && (
                  <Check className="pickCheck" aria-hidden />
                )}
              </div>
            )}
            {groups.map(([group, rows]) => (
              <div role="group" aria-label={group} key={group}>
                <div className="pickGroup" aria-hidden>
                  {group}
                  <span>{rows.length}</span>
                </div>
                {rows.map((s) => {
                  const i = index++;
                  return (
                    <div
                      role="option"
                      key={s.id}
                      id={optionId(i)}
                      aria-selected={s.id === selected}
                      className={
                        "pickOption" +
                        (cursor === i ? " active" : "") +
                        (s.archived ? " archived" : "")
                      }
                      title={s.title}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => setCursor(i)}
                      onClick={() => pick(s)}
                    >
                      <StateIcon session={s} />
                      <span className="pickText">
                        <strong className="truncate">{s.title}</strong>
                        <small className="truncate">{meta(s)}</small>
                      </span>
                      {s.id === selected && (
                        <Check className="pickCheck" aria-hidden />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {q && !items.length && (
              <div className="pickEmpty" role="status">
                {tr("Nenhuma conversa encontrada para “{0}”.", query.trim())}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
