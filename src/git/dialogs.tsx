import { tr, trm } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Search, Sparkles } from "lucide-react";
import { CloseButton } from "../CloseButton";
import type { Agent } from "../recent";
import type { Task } from "../Tasks";
import {
  branchName,
  describeTask,
  search,
  type Branch,
  type Repo,
  type Row,
} from "./model";

const Reading = lazy(() =>
  import("../Document").then((module) => ({ default: module.Reading })),
);

export function Dialog({
  title,
  close,
  busy = false,
  children,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="gitDialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="gitDialogHead">
        <strong>{title}</strong>
        <CloseButton disabled={busy} onClick={close} />
      </div>
      {children}
    </dialog>
  );
}

export type Step = { label: string; run: () => Promise<unknown> };
/** Explica o que vai acontecer antes de mudar o repositório. */
export function Confirm({
  title,
  children,
  steps,
  close,
  done,
}: {
  title: string;
  children: ReactNode;
  steps: Step[];
  close: () => void;
  done: () => void;
}) {
  const [busy, work] = useState("");
  const [error, fail] = useState("");
  return (
    <Dialog title={title} close={close} busy={!!busy}>
      {children}
      {error && (
        <p role="alert" className="gitAlert">
          {trm(error)}
        </p>
      )}
      <div className="gitActions">
        <button className="action" disabled={!!busy} onClick={close}>
          {tr("Cancelar")}
        </button>
        {steps.map((step, i) => (
          <button
            key={step.label}
            className={"action" + (i === steps.length - 1 ? " primary" : "")}
            disabled={!!busy}
            onClick={async () => {
              work(step.label);
              fail("");
              try {
                await step.run();
                done();
              } catch (e) {
                fail(trm(String(e)));
                work("");
              }
            }}
          >
            {busy === step.label ? tr("Aguarde…") : step.label}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export type Ask = {
  kind: "message" | "review" | "commit" | "branch" | "pull";
  title: string;
  repo: string;
  target?: string;
  against?: string;
  paths?: string[];
  use?: (text: string) => void;
};
/** Pede um texto ao agente depois de mostrar o que será enviado (ADR 046). */
export function AskAgent({
  project,
  ask,
  preferred,
  close,
}: {
  project: number;
  ask: Ask;
  preferred: Agent;
  close: () => void;
}) {
  const [agent, choose] = useState(preferred);
  const [preview, prepare] = useState("");
  const [text, show] = useState("");
  const [busy, work] = useState(false);
  const [error, fail] = useState("");
  const args = useMemo(
    () => ({
      project,
      repo: ask.repo,
      kind: ask.kind,
      target: ask.target ?? "",
      against: ask.against ?? "",
      paths: ask.paths ?? [],
    }),
    [project, ask],
  );
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    invoke<string>("git_ai_preview", args)
      .then((value) => live.current && prepare(value))
      .catch((e) => live.current && fail(trm(String(e))));
    return () => {
      live.current = false;
    };
  }, [args]);
  return (
    <Dialog title={ask.title} close={close} busy={busy}>
      <p>
        {tr(
          "O agente recebe os nomes dos arquivos e trechos das mudanças, pela sua conta. Ele não altera nada.",
        )}
      </p>
      <details>
        <summary>{tr("Conferir conteúdo do envio")}</summary>
        <pre>{preview || tr("Preparando…")}</pre>
      </details>
      <div className="gitActions">
        <select
          aria-label={tr("Agente")}
          value={agent}
          disabled={busy}
          onChange={(e) => choose(e.target.value as Agent)}
        >
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
        </select>
        <button
          className={"action" + (text ? "" : " primary")}
          disabled={busy || !preview}
          onClick={async () => {
            work(true);
            fail("");
            try {
              const value = await invoke<string>("git_ai", {
                ...args,
                agent,
                preview,
              });
              if (live.current) show(value);
            } catch (e) {
              if (live.current) fail(trm(String(e)));
            } finally {
              if (live.current) work(false);
            }
          }}
        >
          <Sparkles />
          {busy
            ? tr("Lendo as mudanças…")
            : text
              ? tr("Pedir de novo")
              : tr("Pedir ao agente")}
        </button>
      </div>
      {error && (
        <p role="alert" className="gitAlert">
          {trm(error)}
        </p>
      )}
      {text && (
        <>
          <div className="gitAnswer">
            {ask.use ? (
              <pre>{text}</pre>
            ) : (
              <Suspense fallback={<p>{text}</p>}>
                <Reading source={text} />
              </Suspense>
            )}
          </div>
          {ask.use && (
            <div className="gitActions">
              <button
                className="action primary"
                onClick={() => {
                  ask.use!(text.trim());
                  close();
                }}
              >
                {tr("Usar este texto")}
              </button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

const taskLabel = (t: Task) =>
  (t.body.jira ? t.body.jira.key + " · " : "") + t.body.title;

/** Escolhe a tarefa de uma branch. */
export function LinkTask({
  row,
  tasks,
  save,
  close,
}: {
  row: Row;
  tasks: Task[];
  save: (task: number | null) => void;
  close: () => void;
}) {
  const [query, find] = useState("");
  const found = search(
    tasks.filter((t) => query || !t.body.done),
    query,
    describeTask,
  );
  return (
    <Dialog title={tr("De qual tarefa é esta branch?")} close={close}>
      <p>
        <code>{row.branch.name}</code>
      </p>
      <label className="gitSearch">
        <Search aria-hidden="true" />
        <input
          autoFocus
          type="search"
          aria-label={tr("Buscar tarefa")}
          placeholder={tr("Código ou título da tarefa")}
          value={query}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <div className="gitChoices">
        {found.slice(0, 40).map((t) => (
          <button
            key={t.id}
            aria-pressed={row.task?.id === t.id}
            onClick={() => save(t.id)}
          >
            {taskLabel(t)}
          </button>
        ))}
        {!found.length && (
          <p>
            {tasks.length
              ? tr("Nenhuma tarefa encontrada.")
              : tr("Crie ou importe tarefas na página Tarefas.")}
          </p>
        )}
      </div>
      {row.how === "manual" && (
        <div className="gitActions">
          <button className="action" onClick={() => save(null)}>
            {tr("Remover vínculo")}
          </button>
        </div>
      )}
    </Dialog>
  );
}

/** Cria a branch já com o código da tarefa no nome. */
export function NewBranch({
  project,
  repos,
  initialRepo,
  tasks,
  task: initial,
  close,
  done,
}: {
  project: number;
  repos: Repo[];
  initialRepo: string;
  tasks: Task[];
  task?: Task;
  close: () => void;
  done: (name: string) => void;
}) {
  const ready = repos.filter((r) => r.data);
  const [path, pick] = useState(initialRepo);
  const repo = ready.find((r) => r.path === path) ?? ready[0];
  const data = repo?.data;
  const suggest = (task?: Task) =>
    branchName(task, (data?.branches ?? []) as Branch[]);
  const [task, choose] = useState(initial);
  const [name, rename] = useState(() => suggest(initial));
  const [chosen, start] = useState("");
  const from = chosen || data?.base || "";
  return (
    <Confirm
      title={tr("Nova branch")}
      close={close}
      done={() => done(name.trim())}
      steps={[
        {
          label: tr("Criar e abrir"),
          run: async () => {
            await invoke("git_create", {
              project,
              repo: repo?.path ?? "",
              name: name.trim(),
              from,
            });
            if (task)
              await invoke("git_link", {
                project,
                repo: repo?.path ?? "",
                branch: name.trim(),
                task: task.id,
              });
          },
        },
      ]}
    >
      <p>
        {tr(
          "Uma branch separa o trabalho de uma tarefa. O código dela entra no nome, para você achar depois.",
        )}
      </p>
      <div className="gitForm">
        {ready.length > 1 && (
          <label>
            {tr("Repositório")}
            <select
              value={repo?.path}
              onChange={(e) => {
                pick(e.target.value);
                start("");
              }}
            >
              {ready.map((r) => (
                <option key={r.path} value={r.path}>
                  {r.path || tr("Raiz do projeto")}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {tr("Tarefa")}
          <select
            value={task?.id ?? ""}
            onChange={(e) => {
              const next = tasks.find((t) => t.id === Number(e.target.value));
              if (!name || name === suggest(task)) rename(suggest(next));
              choose(next);
            }}
          >
            <option value="">{tr("Sem tarefa")}</option>
            {tasks
              .filter((t) => !t.body.done || t.id === task?.id)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {taskLabel(t)}
                </option>
              ))}
          </select>
        </label>
        <label>
          {tr("Nome")}
          <input
            value={name}
            spellCheck={false}
            autoCapitalize="off"
            placeholder="feature/ME-142-titulo"
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <label>
          {tr("Começar a partir de")}
          <select value={from} onChange={(e) => start(e.target.value)}>
            {data?.bases.map((b) => (
              <option key={b}>{b}</option>
            ))}
            {data?.current && !data.bases.includes(data.current) && (
              <option>{data.current}</option>
            )}
          </select>
        </label>
      </div>
    </Confirm>
  );
}

/** Título e descrição do pull request, com ajuda opcional do agente. */
export function NewPull({
  project,
  row,
  help,
  close,
  done,
}: {
  project: number;
  row: Row;
  help: (use: (text: string) => void) => void;
  close: () => void;
  done: () => void;
}) {
  const base = row.repo.data?.base ?? "";
  const [title, name] = useState(
    row.task ? taskLabel(row.task).replace(" · ", " ") : row.branch.subject,
  );
  const [body, write] = useState("");
  return (
    <Confirm
      title={tr("Abrir pull request")}
      close={close}
      done={done}
      steps={[
        {
          label: tr("Abrir pull request"),
          run: () =>
            invoke("git_pull_create", {
              project,
              repo: row.repo.path,
              branch: row.branch.name,
              base,
              title,
              body,
            }),
        },
      ]}
    >
      <p>
        {tr("Pede ao time para revisar")} <code>{row.branch.name}</code>{" "}
        {tr("e juntar na")} <b>{base}</b>
        {tr(". Fica visível no GitHub.")}
      </p>
      <div className="gitForm">
        <label>
          {tr("Título")}
          <input value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <label>
          {tr("Descrição")}
          <textarea
            rows={7}
            value={body}
            placeholder={tr("O que muda e como conferir")}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <button
          className="action"
          onClick={() =>
            help((text) => {
              const [first, ...rest] = text.split("\n");
              name(first.replace(/^#+\s*/, "").trim());
              write(rest.join("\n").trim());
            })
          }
        >
          <Sparkles />
          {tr("Escrever com o agente")}
        </button>
      </div>
    </Confirm>
  );
}
