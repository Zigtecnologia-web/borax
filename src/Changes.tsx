import {
  createContext,
  lazy,
  Suspense,
  useMemo,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileDiff,
  FilePlus2,
  FileMinus2,
  FilePenLine,
  Sparkles,
  X,
} from "lucide-react";
import "./changes.css";

type Counts = { added: number; removed: number };
export type Summary = Counts & {
  count: number;
  partial: boolean;
  overlap: boolean;
  undone: number;
};
type Run = {
  id: number;
  session: number;
  subdir: string;
  agent: "claude" | "codex";
  request: string;
  at: number;
  summary: Summary;
};
type Item = Counts & {
  path: string;
  repository: string | null;
  kind: "Novo" | "Modificado" | "Excluído";
  conflict: boolean;
  undone: boolean;
  uncertain: boolean;
};
type Diff = {
  before: string;
  after: string;
  edits: [number, number, number, number][];
};
export type Target = { id: number };
export const OpenChanges = createContext<((target: Target) => void) | null>(
  null,
);

const DiffCode = lazy(() => import("./DiffCode"));
const Code = lazy(() => import("./Code"));
const actions = {
  Novo: {
    label: "Arquivo criado",
    icon: FilePlus2,
  },
  Modificado: {
    label: "Arquivo modificado",
    icon: FilePenLine,
  },
  Excluído: {
    label: "Arquivo excluído",
    icon: FileMinus2,
  },
};
export function lineSummary({ added, removed }: Counts) {
  return [
    added === 1
      ? "1 linha adicionada"
      : added
        ? added + " linhas adicionadas"
        : "",
    removed === 1
      ? "1 linha removida"
      : removed
        ? removed + " linhas removidas"
        : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
const amount = (n: number) => (n === 1 ? "1 arquivo" : n + " arquivos");
export function ChangeBar({ id, summary }: { id: number; summary: Summary }) {
  const open = useContext(OpenChanges);
  if (!open) return null;
  const { undone } = summary;
  return (
    <div className="changeBar">
      <FileDiff aria-hidden="true" />
      <strong>
        {summary.partial ? "Revisão parcial · " : ""}
        {amount(summary.count)}
      </strong>

      <button onClick={() => open({ id })}>Ver alterações</button>
      {undone > 0 && (
        <span>
          Revertidos · {undone}/{summary.count}
        </span>
      )}
    </div>
  );
}
function Dialog({
  title,
  children,
  close,
  wide = false,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"reviewDialog" + (wide ? " wide" : "")}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="reviewHead">
        <strong>{title}</strong>
        <button
          className="icon"
          disabled={busy}
          aria-label="Fechar e voltar"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function lines(text: string) {
  const rows = text.split("\n");
  if (rows.at(-1) === "") rows.pop();
  return rows;
}
export function unified({ before, after, edits }: Diff) {
  const old = lines(before),
    next = lines(after);
  const rows: { a?: number; b?: number; change: boolean }[] = [];
  let i = 0,
    j = 0;
  for (const [a, b, x, y] of edits) {
    while (i < a && j < x) rows.push({ a: i++, b: j++, change: false });
    while (i < b) rows.push({ a: i++, change: true });
    while (j < y) rows.push({ b: j++, change: true });
  }
  while (i < old.length || j < next.length)
    rows.push({
      a: i < old.length ? i++ : undefined,
      b: j < next.length ? j++ : undefined,
      change: false,
    });
  return {
    rows,
    old,
    next,
    oldNoNewline: !!before && !before.endsWith("\n"),
    newNoNewline: !!after && !after.endsWith("\n"),
  };
}
function Comparison({
  project,
  id,
  index,
  file,
}: {
  file: Item;
  project: number;
  id: number;
  index: number;
}) {
  const [view, set] = useState<Diff>();
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    invoke<Diff>("review_diff", { project, id, index })
      .then((diff) => {
        if (live) set(diff);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [project, id, index]);
  if (!view) return <p role="status">{error || "Carregando comparação…"}</p>;
  const language = file.path.split(".").pop()?.toLowerCase() ?? "";
  if (file.kind === "Modificado")
    return <UnifiedDiff diff={view} language={language} />;
  const source = file.kind === "Novo" ? view.after : view.before;
  return (
    <div className="preview reviewSource" tabIndex={0}>
      {source ? (
        <Suspense fallback={<p>Carregando código…</p>}>
          <Code
            minimal
            source={source.replace(/\r?\n$/, "")}
            language={language}
          />
        </Suspense>
      ) : (
        <p>Arquivo vazio.</p>
      )}
    </div>
  );
}
function UnifiedDiff({ diff, language }: { diff: Diff; language: string }) {
  const [page, go] = useState(0);
  const [all, toggle] = useState(false);
  const view = useMemo(() => unified(diff), [diff]);
  const { rows } = view;
  const context = useMemo(
    () =>
      rows.length <= 40
        ? rows
        : rows.filter(
            (r, i) =>
              r.change ||
              rows.slice(Math.max(0, i - 3), i + 4).some((line) => line.change),
          ),
    [rows],
  );
  const visible = all ? rows : context;
  const size = 300;
  return (
    <>
      {(context.length < rows.length || visible.length > size) && (
        <div className="reviewControls">
          {context.length < rows.length && (
            <button
              className="action"
              aria-pressed={all}
              onClick={() => {
                toggle(!all);
                go(0);
              }}
            >
              {all ? "Mostrar só mudanças" : "Mostrar arquivo inteiro"}
            </button>
          )}
          {visible.length > size && (
            <>
              <button
                className="icon"
                aria-label="Trecho anterior"
                disabled={!page}
                onClick={() => go(page - 1)}
              >
                <ChevronLeft />
              </button>
              {page + 1} / {Math.ceil(visible.length / size)}
              <button
                className="icon"
                aria-label="Próximo trecho"
                disabled={(page + 1) * size >= visible.length}
                onClick={() => go(page + 1)}
              >
                <ChevronRight />
              </button>
            </>
          )}
        </div>
      )}
      <Suspense fallback={<p>Carregando código…</p>}>
        <DiffCode
          view={view}
          language={language}
          visible={visible}
          start={page * size}
          size={size}
        />
      </Suspense>
      {!rows.length && <p>Arquivo vazio.</p>}
    </>
  );
}
function Suggest({
  defaultAgent,
  project,
  id,
  close,
}: {
  project: number;
  id: number;
  defaultAgent: string;
  close: () => void;
}) {
  const [preview, prepare] = useState("");
  useEffect(() => {
    let live = true;
    invoke<string>("review_message_preview", { project, id })
      .then((value) => {
        if (live) prepare(value);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [project, id]);
  const [agent, select] = useState(defaultAgent),
    [text, set] = useState<string>(),
    [error, fail] = useState(""),
    [busy, work] = useState(false),
    [copied, copy] = useState(false);
  async function generate() {
    work(true);
    fail("");
    copy(false);
    try {
      set(
        await invoke<string>("review_message", { project, id, agent, preview }),
      );
    } catch (e) {
      fail(String(e));
    } finally {
      work(false);
    }
  }
  return (
    <Dialog title="Mensagem de commit" close={close} busy={busy}>
      <p>
        O agente receberá nomes de arquivos e trechos das alterações ainda não
        desfeitas desta execução. O envio usa sua conta. Nenhum commit será
        criado.
      </p>
      <details>
        <summary>Conferir conteúdo do envio</summary>
        <pre>{preview}</pre>
      </details>
      <div className="reviewControls">
        <select
          disabled={busy}
          aria-label="Agente para sugestão"
          value={agent}
          onChange={(e) => select(e.target.value)}
        >
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
        </select>
        <button
          className="action primary"
          disabled={busy || !preview}
          onClick={generate}
        >
          {busy ? "Gerando…" : "Gerar sugestão"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {text !== undefined && (
        <>
          <textarea
            aria-label="Mensagem sugerida"
            value={text}
            rows={6}
            onChange={(e) => {
              set(e.target.value);
              copy(false);
            }}
          />
          <button
            className="action"
            onClick={() =>
              navigator.clipboard
                .writeText(text)
                .then(() => copy(true))
                .catch(() => fail("Selecione e copie a mensagem manualmente."))
            }
          >
            {copied ? "Copiada" : "Copiar mensagem"}
          </button>
        </>
      )}
    </Dialog>
  );
}
function RunFiles({
  project,
  run,
  revision,
}: {
  project: number;
  run: Run;
  revision: number;
}) {
  const { id, summary } = run;
  const [items, set] = useState<Item[]>(),
    [error, fail] = useState("");
  const [index, show] = useState<number>(),
    [suggest, generate] = useState(false);
  useEffect(() => {
    let live = true;
    invoke<Item[]>("review_files", { project, id })
      .then((data) => {
        if (!live) return;
        set(data);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [project, id, revision]);
  if (!items) return <p role="status">{error || "Conferindo arquivos…"}</p>;
  const remaining = items.filter((f) => !f.undone);
  const git =
    remaining[0]?.repository != null &&
    remaining.every((f) => f.repository === remaining[0].repository);
  const current = index === undefined ? undefined : items[index];
  return (
    <>
      {summary.partial && (
        <p role="alert">Apenas parte das alterações foi registrada.</p>
      )}
      {summary.overlap && (
        <p role="alert">
          Esta revisão pode incluir mudanças de pedidos simultâneos.
        </p>
      )}
      {error && <p role="alert">{error}</p>}

      <div className="reviewList">
        {items.map((file, i) => {
          const { icon: Icon, label } = actions[file.kind];
          const name = file.path.split("/").pop()!;
          return (
            <button
              className="reviewItem"
              key={file.path}
              title={file.path}
              onClick={() => show(i)}
            >
              <span className="reviewName">
                <Icon aria-hidden="true" />
                {name}
                <ChevronRight aria-hidden="true" />
              </span>
              {name !== file.path && (
                <small>{file.path.slice(0, -name.length)}</small>
              )}
              <small>
                {[label, lineSummary(file)].filter(Boolean).join(" · ")}
              </small>
              {file.undone ? (
                <small>Desfeito</small>
              ) : file.conflict ? (
                <small className="warning">
                  Mudou depois ou está indisponível
                </small>
              ) : null}
              {file.uncertain && (
                <small
                  className="warning"
                  title="O agente não registrou edição deste arquivo no turno. Pode ter vindo de um comando, de outra pessoa ou de outro programa."
                >
                  Autoria incerta
                </small>
              )}
            </button>
          );
        })}
      </div>
      {git && (
        <button className="reviewLink" onClick={() => generate(true)}>
          <Sparkles />
          Mensagem de commit
        </button>
      )}
      {suggest && (
        <Suggest
          defaultAgent={run.agent}
          project={project}
          id={id}
          close={() => generate(false)}
        />
      )}
      {current && index !== undefined && (
        <Dialog wide title={current.path} close={() => show(undefined)}>
          <div className="reviewMeta">{run.request}</div>
          <div className="reviewControls">
            <strong>{actions[current.kind].label}</strong>
            {lineSummary(current) && <span>· {lineSummary(current)}</span>}
            {items.length > 1 && (
              <>
                <button
                  className="icon"
                  aria-label="Arquivo anterior"
                  disabled={!index}
                  onClick={() => show(index - 1)}
                >
                  <ChevronLeft />
                </button>
                {index + 1} de {items.length}
                <button
                  className="icon"
                  aria-label="Próximo arquivo"
                  disabled={index === items.length - 1}
                  onClick={() => show(index + 1)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <Comparison
            key={index}
            project={project}
            id={id}
            index={index}
            file={current}
          />
          {current.undone ? (
            <small>Desfeito</small>
          ) : current.conflict ? (
            <small>O arquivo mudou depois ou está indisponível.</small>
          ) : null}
        </Dialog>
      )}
    </>
  );
}
export function Changes({
  project,
  target,
}: {
  project: number;
  target?: Target;
}) {
  const [runs, list] = useState<Run[]>(),
    [error, fail] = useState(""),
    [id, select] = useState(target?.id),
    [revision, reload] = useState(0);

  useEffect(() => {
    let live = true;
    invoke<Run[]>("list_reviews", { project })
      .then((data) => {
        if (live) {
          list(data.filter((run) => run.summary.count > 0));
          fail("");
        }
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [project, revision]);
  useEffect(() => {
    const off = listen<number>("reviews-change", (e) => {
      if (e.payload === project) reload((n) => n + 1);
    });
    return () => {
      void off.then((f) => f());
    };
  }, [project]);
  const run = id ? runs?.find((r) => r.id === id) : runs?.[0];
  const date = (r: Run) =>
    new Date(r.at * 1000).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <div className="reviewPanel">
      {error && <p role="alert">{error}</p>}

      {!runs?.length ? (
        <p>
          {runs
            ? "As mudanças de código e texto aparecerão aqui após uma execução."
            : "Carregando…"}
        </p>
      ) : (
        <>
          {(runs.length > 1 || !run) && (
            <div className="reviewHistory">
              <span>
                {run ? "Pedido de " + date(run) : "Escolha um pedido"}
              </span>
              <ChevronDown />
              <select
                aria-label="Pedido"
                value={run?.id ?? ""}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  select(next === runs[0].id ? undefined : next);
                }}
              >
                {!run && (
                  <option disabled value="">
                    Escolha um pedido
                  </option>
                )}
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {date(r)} · {r.request.slice(0, 90)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {run ? (
            <>
              <strong className="reviewTitle" title={run.request}>
                {run.request}
              </strong>
              <small>
                {run.agent === "codex" ? "Codex" : "Claude Code"}
                {runs.length === 1 && " · " + date(run)}
                {run.subdir && " · " + run.subdir}
              </small>
              <RunFiles
                key={run.id}
                project={project}
                run={run}
                revision={revision}
              />
            </>
          ) : (
            <p>Execução fora do histórico disponível.</p>
          )}
        </>
      )}
    </div>
  );
}
