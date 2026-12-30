import { tr } from "../i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRightLeft,
  Copy,
  Ellipsis,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  History,
  Link2,
  Plus,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import type { Task } from "../Tasks";
import {
  ago,
  describeGroup,
  describeTask,
  period,
  reviewUrl,
  search,
  stageOf,
  type Group,
  type Row,
} from "./model";
import { Track } from "./Track";

export type RowAction =
  | "switch"
  | "push"
  | "pull"
  | "copy"
  | "uncopy"
  | "chat"
  | "explain"
  | "link"
  | "history";
type Props = {
  groups: Group[];
  tasks: Task[];
  many: boolean;
  query: string;
  find: (query: string) => void;
  act: (action: RowAction, row: Row) => void;
  accept: (row: Row, task: Task) => void;
  browse: (url: string) => void;
  create: (task?: Task) => void;
};

const filters = {
  "Falta subir": (r: Row) => !stageOf(r).done,
  "Só neste computador": (r: Row) => stageOf(r).waiting && !stageOf(r).done,
  "Sem tarefa": (r: Row) => !r.task && !r.key,
  "Já subiram": (r: Row) => stageOf(r).done,
  Todas: () => true,
};
type Filter = keyof typeof filters;

/** Fecha ao escolher, clicar fora ou apertar Esc. No WebKit, botões não recebem
 * foco com o clique, então o foco não serve para saber quando fechar. */
function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, toggle] = useState(false);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <details
      className="gitMenu"
      ref={ref}
      open={open}
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary aria-label={label} title={tr("Mais ações")}>
        <Ellipsis />
      </summary>
      <div onClick={() => toggle(false)}>{children}</div>
    </details>
  );
}

function BranchRow({ row, many, act, accept, browse }: Props & { row: Row }) {
  const { branch: b, repo } = row;
  const stage = stageOf(row);
  const web = repo.data?.web;
  const base = repo.data?.base;
  const others = b.within.filter((name) => name !== base);
  const pushable = b.local && !!repo.data?.remote && stage.waiting;
  return (
    <div className="gitRow" data-current={row.current || undefined}>
      <div className="gitRowHead">
        <GitBranch aria-hidden="true" />
        <code title={b.name}>{b.name}</code>
        {row.current && (
          <span className="gitTag here">{tr("Você está aqui")}</span>
        )}
        {b.copy && <span className="gitTag">{tr("Cópia isolada")}</span>}
        {!b.local && <span className="gitTag">{tr("Só no remoto")}</span>}
        {many && <span className="gitTag">{repo.path || tr("raiz")}</span>}
      </div>
      <Track row={row} />
      <p className="gitState">
        {stage.text}
        {others.length > 0 && !stage.done && (
          <> {tr("Já está em {0}.", others.join(", "))}</>
        )}{" "}
        <small>
          {ago(b.at)} · {b.author}
        </small>
      </p>
      {row.guess && (
        <p className="gitGuess">
          {tr("Parece ser de")} <b>{describeTask(row.guess).text.trim()}</b>
          <button className="link" onClick={() => accept(row, row.guess!)}>
            {tr("Confirmar")}
          </button>
        </p>
      )}
      <div className="gitActions start">
        {!stage.done &&
          (pushable ? (
            <button className="action primary" onClick={() => act("push", row)}>
              <Upload />
              {tr("Enviar ao remoto")}
            </button>
          ) : stage.open ? (
            <button
              className="action primary"
              onClick={() => browse(stage.open!.url)}
            >
              <ExternalLink />
              {tr("Ver pull request")}
            </button>
          ) : b.remote && base && repo.pulls?.state === "ok" ? (
            <button className="action primary" onClick={() => act("pull", row)}>
              <GitPullRequest />
              {tr("Pedir para subir")}
            </button>
          ) : b.remote && base && web ? (
            <button
              className="action primary"
              onClick={() => browse(reviewUrl(web, base, b.name))}
            >
              <ExternalLink />
              {tr("Pedir para subir")}
            </button>
          ) : null)}
        {!row.current && !b.copy && !b.elsewhere && (
          <button className="action" onClick={() => act("switch", row)}>
            <ArrowRightLeft />
            {tr("Trocar para esta")}
          </button>
        )}
        {b.copy && (
          <button className="action" onClick={() => act("chat", row)}>
            <Sparkles />
            {tr("Conversar na cópia")}
          </button>
        )}
        <Menu label={tr("Mais ações de {0}", b.name)}>
          <button onClick={() => act("explain", row)}>
            <Sparkles />
            {tr("Explicar com o agente")}
          </button>
          <button onClick={() => act("history", row)}>
            <History />
            {tr("Ver commits")}
          </button>
          <button onClick={() => act("link", row)}>
            <Link2 />
            {row.task ? tr("Trocar tarefa") : tr("Vincular tarefa")}
          </button>
          {b.copy ? (
            <button onClick={() => act("uncopy", row)}>
              <Copy />
              {tr("Remover cópia isolada")}
            </button>
          ) : (
            !row.current &&
            !b.elsewhere && (
              <button onClick={() => act("copy", row)}>
                <Copy />
                {tr("Abrir cópia para um agente")}
              </button>
            )
          )}
        </Menu>
      </div>
    </div>
  );
}

function GroupCard(props: Props & { group: Group }) {
  const { group } = props;
  const jira = group.task?.body.jira;
  return (
    <section
      className="gitCard"
      aria-label={group.key ?? group.task?.body.title}
    >
      {(group.task || group.key) && (
        <header>
          {group.key && <b className="gitKey">{group.key}</b>}
          <strong>
            {group.task?.body.title ?? tr("Tarefa ainda não importada")}
          </strong>
          {jira && <span className="gitTag">{jira.status}</span>}
        </header>
      )}
      {group.rows.map((row) => (
        <BranchRow
          {...props}
          key={row.repo.path + ":" + row.branch.name}
          row={row}
        />
      ))}
    </section>
  );
}

/** Página inicial do Git: encontra a branch a partir da tarefa. */
export function Finder(props: Props) {
  const { groups, tasks, query, find, create } = props;
  const [filter, choose] = useState<Filter>("Falta subir");
  const [count, more] = useState(30);
  const searching = !!query.trim();
  const narrow = (f: Filter) =>
    groups
      .map((g) => ({ ...g, rows: g.rows.filter(filters[f]) }))
      .filter((g) => g.rows.length);
  const shown = searching
    ? search(groups, query, describeGroup)
    : narrow(filter);
  const owned = new Set(groups.map((g) => g.task?.id));
  const missing = searching
    ? search(
        tasks.filter((t) => !owned.has(t.id)),
        query,
        describeTask,
      ).slice(0, 5)
    : [];
  const visible = shown.slice(0, count);
  return (
    <>
      <label className="gitSearch big">
        <Search aria-hidden="true" />
        <input
          type="search"
          aria-label={tr("Encontrar a branch de uma tarefa")}
          placeholder={tr(
            "Qual tarefa você precisa subir? Cole o código, o link ou a mensagem",
          )}
          value={query}
          onChange={(e) => {
            find(e.target.value);
            more(30);
          }}
        />
      </label>
      {!searching && (
        <div
          className="gitFilters"
          role="group"
          aria-label={tr("Filtrar branches")}
        >
          {(Object.keys(filters) as Filter[]).map((f) => (
            <button
              key={f}
              aria-pressed={f === filter}
              onClick={() => {
                choose(f);
                more(30);
              }}
            >
              {tr(f)} <b>{narrow(f).reduce((n, g) => n + g.rows.length, 0)}</b>
            </button>
          ))}
        </div>
      )}
      {!shown.length && !missing.length && (
        <div className="gitEmpty">
          <GitBranch />
          <h3>
            {searching ? tr("Nenhuma branch encontrada") : tr("Nada por aqui")}
          </h3>
          <p>
            {searching
              ? tr(
                  "Tente só o código ou uma palavra do título. Se a branch é de outra pessoa, use Buscar novidades.",
                )
              : tr("Nenhuma branch neste filtro.")}
          </p>
        </div>
      )}
      {visible.map((group, i) => {
        const label = period(group.at);
        return (
          <div key={group.id}>
            {!searching && (i === 0 || period(visible[i - 1].at) !== label) && (
              <h2 className="gitPeriod">{label}</h2>
            )}
            <GroupCard {...props} group={group} />
          </div>
        );
      })}
      {shown.length > count && (
        <button className="action" onClick={() => more(count + 30)}>
          {tr("Ver mais")}
        </button>
      )}
      {missing.length > 0 && (
        <>
          <h2 className="gitPeriod">{tr("Tarefas sem branch")}</h2>
          {missing.map((t) => (
            <section className="gitCard" key={t.id}>
              <header>
                {t.body.jira && <b className="gitKey">{t.body.jira.key}</b>}
                <strong>{t.body.title}</strong>
                <button className="action" onClick={() => create(t)}>
                  <Plus />
                  {tr("Criar branch")}
                </button>
              </header>
            </section>
          ))}
        </>
      )}
    </>
  );
}
