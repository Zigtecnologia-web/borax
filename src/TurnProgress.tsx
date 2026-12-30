import { tr, trm } from "./i18n";
import { useEffect, useState, useId } from "react";
import { stripAudioBrief } from "./voice";
import { Bori, type Pose } from "./Bori";
import { ChevronDown, Network } from "lucide-react";

const actions = {
  read: ["Lendo arquivo", "Leitura de arquivo"],
  search: ["Pesquisando no projeto", "Pesquisa no projeto"],
  edit: ["Editando arquivo", "Edição de arquivo"],
  command: ["Executando comando", "Execução de comando"],
  test: ["Rodando testes", "Execução de testes"],
  check: ["Verificando alterações", "Verificação de alterações"],
  web: ["Pesquisando na web", "Pesquisa na web"],
  tool: ["Trabalhando", "Ferramenta"],
  delegate: ["Coordenando tarefas", "Chamada de coordenação"],
} as const;
type Action = keyof typeof actions;
type Phase =
  "start" | "done" | "failed" | "denied" | "approved" | "notice" | "cancelled";
type Activity = {
  file?: string;
  id: string | null;
  action: Action;
  phase: Phase;
  at: number;
};
type WorkerState =
  "starting" | "running" | "done" | "failed" | "stopped" | "unknown";
type Worker = {
  title?: string | null;
  events: {
    state: WorkerState;
    at: number;
    action?: Action;
    detail?: string;
  }[];
};
export type Block = {
  worker?: Worker;
  // "plan" carries the plan Claude handed over in a planning turn (ADR 050).
  kind: "assistant" | "activity" | "plan" | "image_notice";
  text: string;
  streaming?: boolean;
  activity?: Activity;
};
type Row = {
  file?: string;
  action: Action;
  phase: Phase | "unknown";
  at?: number;
  parts: string[];
};
type Entry = {
  status: "running" | "permission" | "stopped" | "failed" | "done";
  blocks: Block[];
  started_at?: number;
  finished_at?: number | null;
  permission: { fields?: unknown } | null;
};
export function timeline(blocks: Block[]) {
  const rows: Row[] = [];
  const known = new Map<string, Row>();
  let anonymous: Row | undefined;
  for (const block of blocks) {
    if (block.worker) continue;
    // Without an id, only the latest event can indicate ongoing work.
    if (anonymous) {
      anonymous.phase = "unknown";
      anonymous = undefined;
    }
    if (block.kind !== "activity") continue;
    const event = block.activity;
    const prev = event?.id ? known.get(event.id) : undefined;
    if (!prev || !event) {
      const row: Row = {
        action: event?.action ?? "tool",
        phase: event?.phase ?? "notice",
        at: event?.at,
        file: event?.file,
        parts: [block.text],
      };
      rows.push(row);
      if (event?.id) known.set(event.id, row);
      else if (row.phase === "start") anonymous = row;
      continue;
    }
    if (!prev.parts.includes(block.text)) prev.parts.push(block.text);
    if (event.file) prev.file = event.file;
    if (event.action !== "tool" && event.phase === "start")
      prev.action = event.action;
    // A late start must never reopen a finished or denied action.
    if (prev.phase === "start" || prev.phase === "approved") {
      if (event.phase !== "approved" || prev.phase !== "start")
        prev.phase = event.phase;
    }
  }
  return rows;
}
const workerLabels = {
  starting: "Iniciando",
  running: "Em execução",
  done: "Concluído",
  failed: "Falhou",
  stopped: "Interrompido",
  unknown: "Sem confirmação",
};
function workersOf(entry: Entry) {
  const live = entry.status === "running" || entry.status === "permission";
  return entry.blocks.flatMap(({ worker }) => {
    const latest = worker?.events.at(-1);
    if (!worker || !latest) return [];
    const unfinished =
      latest.state === "starting" || latest.state === "running";
    const state: WorkerState = !live && unfinished ? "unknown" : latest.state;
    return [
      {
        ...worker,
        state,
        action: state === "running" ? latest.action : undefined,
      },
    ];
  });
}
function countLabel(n: number) {
  return n === 1 ? tr("1 subagente") : tr("{0} subagentes", n);
}
function WorkerList({
  workers,
  start,
}: {
  workers: ReturnType<typeof workersOf>;
  start?: number;
}) {
  const [open, setOpen] = useState(false);
  const counts = workers.reduce(
    (a, w) => {
      a[w.state]++;
      return a;
    },
    { running: 0, done: 0, starting: 0, failed: 0, stopped: 0, unknown: 0 },
  );
  const summary = [
    counts.running && tr("{0} em execução", counts.running),
    counts.starting && tr("{0} iniciando", counts.starting),
    counts.done &&
      (counts.done === 1
        ? tr("1 concluído")
        : tr("{0} concluídos", counts.done)),
    counts.failed &&
      (counts.failed === 1 ? tr("1 falha") : tr("{0} falhas", counts.failed)),
    counts.stopped &&
      (counts.stopped === 1
        ? tr("1 interrompido")
        : tr("{0} interrompidos", counts.stopped)),
    counts.unknown && tr("{0} sem confirmação", counts.unknown),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <details
      className="workerList"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <Network size={15} aria-hidden="true" />
        <strong>{countLabel(workers.length)}</strong>
        <span>{summary}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      {open &&
        workers.map((w, i) => (
          <details className="workerRow" key={i}>
            <summary>
              <span>
                {tr("Subagente {0}", i + 1)}
                {w.title && " · " + w.title}
              </span>
              <span data-state={w.state}>
                {tr(w.action ? actions[w.action][0] : workerLabels[w.state])}
              </span>
            </summary>
            <ol>
              {w.events.map((e, j) => (
                <li key={j}>
                  {start !== undefined && (
                    <span className="turnClock">{duration(e.at - start)}</span>
                  )}
                  {e.action
                    ? tr(actions[e.action][1])
                    : e.detail
                      ? tr("Detalhes")
                      : tr(workerLabels[e.state])}
                  {e.detail && <pre>{stripAudioBrief(e.detail)}</pre>}
                </li>
              ))}
            </ol>
          </details>
        ))}
    </details>
  );
}
export function describeTurn(
  entry: Entry,
  rows: Row[],
  workers = workersOf(entry),
): { pose: Pose | null; text: string } {
  if (entry.status === "failed") return { pose: "error", text: tr("Com erro") };
  if (entry.status === "stopped")
    return { pose: null, text: tr("Interrompida") };
  if (entry.status === "done")
    return { pose: "done", text: tr("Trabalho concluído") };
  if (entry.permission || entry.status === "permission")
    return {
      pose: "attention",
      text: entry.permission?.fields
        ? tr("Aguardando resposta")
        : tr("Aguardando decisão"),
    };
  const running = workers.filter((w) => w.state === "running").length;
  const starting = workers.filter((w) => w.state === "starting").length;
  if (running)
    return {
      pose: "working",
      text: tr("Coordenando {0}", countLabel(running)),
    };
  if (starting)
    return { pose: "working", text: tr("Iniciando {0}", countLabel(starting)) };
  const active = rows.filter(
    (r) => r.phase === "start" && !(workers.length && r.action === "delegate"),
  );
  const last = entry.blocks.filter((b) => !b.worker).at(-1);
  if (active.length || (last?.kind === "activity" && !last.activity)) {
    return {
      pose: "working",
      text: tr(actions[active.length === 1 ? active[0].action : "tool"][0]),
    };
  }
  return {
    pose: "thinking",
    text: last?.streaming ? tr("Respondendo") : tr("Pensando"),
  };
}
export function duration(seconds: number) {
  const n = Math.max(0, Math.floor(seconds));
  const pad = (x: number) => String(x).padStart(2, "0");
  return (
    (n >= 3600 ? Math.floor(n / 3600) + ":" : "") +
    pad(Math.floor(n / 60) % 60) +
    ":" +
    pad(n % 60)
  );
}
function Elapsed({ start, end }: { start: number; end?: number }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (end !== undefined) return;
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, [end]);
  return (
    <span className="turnClock" title={tr("Tempo total do turno")}>
      {duration((end ?? now) - start)}
    </span>
  );
}
const results = {
  unknown: "Sem resultado",
  done: "Concluída",
  failed: "Falhou",
  denied: "Recusada",
  approved: "Autorizada",
  cancelled: "Cancelada",
  notice: "",
};
function rowTitle(row: Row, live: boolean, waiting: boolean) {
  if (row.phase === "notice") return trm(row.parts[0].split("\n", 1)[0]);
  const [verb, name] = actions[row.action].map((s) => tr(s));
  const file = row.file ? " · " + row.file : "";
  if (row.phase === "start")
    return (
      (waiting ? name : live ? verb : tr("{0} · Sem resultado", name)) + file
    );
  return name + file + " · " + tr(results[row.phase]);
}
export function TurnProgress({
  entry,
  showPose,
  command,
}: {
  entry: Entry;
  showPose: boolean;
  command?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const rows = timeline(entry.blocks);
  const workers = workersOf(entry);
  const { pose, text } = describeTurn(entry, rows, workers);
  const active = pose === "working" || pose === "thinking";
  const live = active || pose === "attention";
  const start = entry.started_at;
  const end = entry.finished_at ?? undefined;
  return (
    <>
      <div className="turnProgress">
        {(entry.status !== "done" || showPose) && (
          <small className="runState" role="status">
            {showPose && pose && <Bori pose={pose} />}
            {active ? (
              <span>
                {text}
                <span className="runDots" aria-hidden="true">
                  <span>.</span>
                  <span>.</span>
                  <span>.</span>
                </span>
                {command && ` · ${command}`}
              </span>
            ) : (
              text
            )}
          </small>
        )}
        {start !== undefined && (live || end !== undefined) && (
          <Elapsed start={start} end={end} />
        )}
        {rows.length > 0 && (
          <button
            type="button"
            className="activityToggle"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDown size={14} aria-hidden="true" />
            {rows.length === 1
              ? tr("1 atividade")
              : tr("{0} atividades", rows.length)}
          </button>
        )}
      </div>
      {workers.length > 0 && <WorkerList workers={workers} start={start} />}
      {rows.length > 0 && (
        <ol className="activityList" id={id} hidden={!expanded}>
          {expanded &&
            rows.map((r, i) => (
              <li key={i}>
                <details className="tool">
                  <summary data-phase={r.phase}>
                    {start !== undefined && r.at !== undefined && (
                      <span className="turnClock">
                        {duration(r.at - start)}
                      </span>
                    )}
                    {rowTitle(r, live, pose === "attention")}
                  </summary>
                  {r.parts.map((part, j) => (
                    <pre key={j}>{trm(part)}</pre>
                  ))}
                </details>
              </li>
            ))}
        </ol>
      )}
    </>
  );
}
