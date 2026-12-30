import { language, locale, tr, trm } from "./i18n";
import { RefreshIcon } from "./RefreshIcon";
import { CloseButton } from "./CloseButton";
import { JiraOwner } from "./JiraOwner";

const Reading = lazy(() =>
  import("./Document").then((module) => ({ default: module.Reading })),
);
import {
  useState,
  useEffect,
  useRef,
  lazy,
  Suspense,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Plus,
  Search,
  Check,
  CalendarDays,
  ListChecks,
  Pencil,
  MessageSquareText,
  ArrowRight,
} from "lucide-react";
import type { Project } from "./workspace";
import type { ChatPosition } from "./Chat";
import { Logo } from "./mcp/Logo";
import { JiraPanel, type Jira, type JiraBinding, syncJira } from "./TaskJira";
import { TaskTime, related, opinionPrompt, workPrompt } from "./TaskWork";
import {
  EpicFilter,
  StatusFilter,
  matchesStatus,
  savedStatuses,
  saveStatuses,
  statusOptions,
} from "./TaskStatus";
import {
  RemoteDetail,
  RemoteRows,
  TeamBar,
  kinds,
  loadEpics,
  loadTeam,
  matchesKind,
  type Epic,
  type Kind,
  teamJql,
  useRemote,
  type Mate,
  type Who,
} from "./JiraTeam";
import { TaskBranches } from "./git/TaskBranches";
import "./tasks.css";

type Agent = ChatPosition["agent"];
type Session = {
  id: number;
  agent: Agent;
  status: "running" | "permission" | "done" | "failed" | "stopped";
};
export type Body = {
  title: string;
  notes: string;
  planned: string;
  due: string;
  done: boolean;
  steps: { text: string; done: boolean }[];
  jira: Jira | null;
};
export type Task = {
  time?: { minutes: number; day: string; note: string }[];
  id: number;
  version: number;
  body: Body;
  session: number | null;
};
const blank: Body = {
  title: "",
  notes: "",
  planned: "",
  due: "",
  done: false,
  steps: [],
  jira: null,
};
const states = {
  permission: "Aguardando aprovação",
  running: "Em execução",
  done: "Para revisar",
  failed: "Falhou",
  stopped: "Interrompida",
};
const groups = [
  "Precisa de atenção",
  "Atrasadas",
  "Hoje",
  "Próximas",
  "Sem data",
  "Concluídas",
];
export function group(t: Body, today: string, s?: Session) {
  if (t.done) return 5;
  if (s && s.status !== "running") return 0;
  if (t.due && t.due < today) return 1;
  const day = t.planned || t.due;
  return !day ? 4 : day < today ? 1 : day === today ? 2 : 3;
}
function localDay() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
const AUTO_SYNC = 5 * 60 * 1000;
/** Filtros da página guardados por projeto, para valerem ao voltar para Tarefas. */
type View = {
  who: string;
  filter: string;
  source: string;
  owner: string;
  kind: Kind;
  epic: string;
};
const viewKey = (project: number) => "borax.tasks.view." + project;
const viewDefault: View = {
  who: "me",
  filter: "Ativas",
  source: "Todas",
  owner: "Agentes",
  kind: "",
  epic: "",
};
export function savedView(project: number): View {
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem(viewKey(project)) ?? "{}",
    );
    const v =
      raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const pick = (
      value: unknown,
      ok: (s: string) => boolean,
      fallback: string,
    ) => (typeof value === "string" && ok(value) ? value : fallback);
    return {
      who: pick(v.who, (s) => /^[a-zA-Z0-9:_-]{1,128}$/.test(s), "me"),
      filter: pick(
        v.filter,
        (s) => ["Ativas", "Concluídas", "Todas"].includes(s),
        "Ativas",
      ),
      source: pick(
        v.source,
        (s) => ["Todas", "Local", "Jira"].includes(s),
        "Todas",
      ),
      owner: pick(
        v.owner,
        (s) => ["Agentes", "Claude", "Codex"].includes(s),
        "Agentes",
      ),
      kind: pick(v.kind, (s) => ["", "story", "task"].includes(s), "") as Kind,
      epic: pick(v.epic, (s) => /^[A-Z][A-Z0-9_]*-\d+$/.test(s), ""),
    };
  } catch {
    return { ...viewDefault };
  }
}
function saveView(project: number, view: View) {
  try {
    if (
      Object.entries(view).every(([k, v]) => viewDefault[k as keyof View] === v)
    )
      localStorage.removeItem(viewKey(project));
    else localStorage.setItem(viewKey(project), JSON.stringify(view));
  } catch {
    // Sem armazenamento local, a escolha vale até sair da página.
  }
}
function syncText(count: number, skipped: string[], at = new Date()) {
  const time = at.toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  const head = tr("{0} em aberto no Jira · atualizado às {1}", count, time);
  if (!skipped.length) return head;
  const shown = skipped.slice(0, 3).join(", ");
  return (
    head +
    " · " +
    (skipped.length === 1
      ? tr("1 ignorada")
      : tr("{0} ignoradas", skipped.length)) +
    " (" +
    shown +
    (skipped.length > 3 ? "…" : "") +
    ")"
  );
}
const short = (day: string) => {
  if (!day) return tr("Sem data");
  const [, month, date] = day.split("-");
  return language() === "en" ? `${month}/${date}` : `${date}/${month}`;
};
export function taskPrompt(b: Body) {
  return workPrompt(b, "execute");
}
function Modal({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog className="taskModal" ref={ref} onCancel={close}>
      <CloseButton className="taskClose" onClick={close} />
      {children}
    </dialog>
  );
}
function Editor({
  data,
  save,
  busy,
}: {
  data: Body;
  save: (b: Body) => void;
  busy: boolean;
}) {
  const [b, set] = useState(data);
  const [lines, edit] = useState(data.steps.map((s) => s.text).join("\n"));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({
          ...b,
          steps: lines
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
            .map((text) => ({
              text,
              done: data.steps.find((s) => s.text === text)?.done ?? false,
            })),
        });
      }}
    >
      <h2>{data.title ? tr("Editar tarefa") : tr("Nova tarefa")}</h2>
      <label>
        {tr("Título")}
        <input
          autoFocus
          required
          readOnly={!!b.jira}
          value={b.title}
          onChange={(e) => set({ ...b, title: e.target.value })}
        />
      </label>
      <label>
        {tr("Descrição")}
        <textarea
          rows={4}
          readOnly={!!b.jira}
          value={b.notes}
          onChange={(e) => set({ ...b, notes: e.target.value })}
        />
      </label>
      <div className="taskFlex">
        {(["planned", "due"] as const).map((k) => (
          <label key={k}>
            {k === "planned" ? tr("Planejada para") : tr("Prazo")}
            <input
              type="date"
              readOnly={k === "due" && !!b.jira}
              value={b[k]}
              onChange={(e) => set({ ...b, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <label>
        {tr("Checklist · um item por linha")}
        <textarea
          rows={4}
          value={lines}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <button className="taskPrimary" disabled={busy || !b.title.trim()}>
        <Check />
        {tr("Salvar tarefa")}
      </button>
    </form>
  );
}
export function Tasks({
  jira: { available, recheck },
  project,
  panel,
  preferred,
  open,
  git,
}: {
  jira: { available: boolean; recheck: () => void };
  project: Project;
  panel: HTMLElement | null;
  preferred: Agent;
  open: (position: ChatPosition) => void;
  /** Abre a página Git na busca desta tarefa. */
  git?: (query: string) => void;
}) {
  const [tasks, set] = useState<Task[]>([]),
    [sessions, update] = useState<Session[]>([]),
    [selected, pick] = useState<number>(),
    agent = preferred;
  const [initial] = useState(() => savedView(project.id));
  const [search, find] = useState(""),
    [filter, show] = useState(initial.filter),
    [source, scope] = useState(initial.source),
    [owner, assign] = useState(initial.owner);
  const [modal, view] = useState<
      "new" | "edit" | "details" | "import" | "jira"
    >(),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [today, day] = useState(localDay);
  const [remoteId, remote] = useState<number>();
  const id = project.id;
  const [binding, bind] = useState<JiraBinding | null>(null);
  const [syncStatus, status] = useState("");
  const [syncing, spinning] = useState(false);
  const syncRev = useRef(0);
  const disconnected = useRef(false);
  const lastSync = useRef(0);
  const [statuses, pickStatuses] = useState<string[]>(() => savedStatuses(id));
  const [who, choose] = useState<Who>(initial.who);
  const [mates, meet] = useState<Mate[]>([]);
  const [team, teamState] = useState<"idle" | "loading" | "error">("idle");
  const [remoteSel, pickRemote] = useState<Body>();
  const [remoteRev, bumpRemote] = useState(0);
  const [query, settle] = useState("");
  const [kind, pickKind] = useState<Kind>(initial.kind);
  const [epic, pickEpic] = useState(initial.epic);
  useEffect(() => {
    saveView(id, { who, filter, source, owner, kind, epic });
  }, [id, who, filter, source, owner, kind, epic]);
  const [epics, listEpics] = useState<Epic[]>([]);
  useEffect(() => {
    const t = setTimeout(() => settle(search), 400);
    return () => clearTimeout(t);
  }, [search]);
  function changeStatuses(value: string[]) {
    pickStatuses(value);
    saveStatuses(id, value);
  }
  async function refreshJira(background: boolean) {
    const seq = ++syncRev.current;
    const live = () => syncRev.current === seq;
    try {
      const saved = await invoke<JiraBinding | null>("jira_binding", {
        project: id,
      });
      if (!live()) return;
      bind(saved ?? null);
      if (!saved) return;
      spinning(true);
      status(tr("Atualizando Jira…"));
      const result = await syncJira(id, undefined, background);
      if (!live()) return;
      disconnected.current = false;
      bind(result.binding);
      lastSync.current = Date.now();
      status(syncText(result.count, result.skipped));
      await reload();
    } catch (e) {
      if (live()) {
        disconnected.current = true;
        status(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (live()) spinning(false);
    }
  }
  const revision = useRef(0);
  const editing = useRef<Task | undefined>(undefined);
  async function reload() {
    const seq = ++revision.current;
    try {
      const [rows, links] = await Promise.all([
        invoke<Task[]>("list_tasks", { project: id }),
        invoke<Session[]>("list_sessions", { project: id }),
      ]);
      if (seq === revision.current) {
        set(rows);
        update(links);
      }
    } catch (e) {
      if (seq === revision.current) fail(trm(String(e)));
    }
  }
  useEffect(() => {
    void reload();
    void refreshJira(true);
    const mcp = listen<number>("mcp-change", () => {
      if (disconnected.current) {
        disconnected.current = false;
        void refreshJira(true);
      }
    });
    const timer = setInterval(() => day(localDay()), 30000);
    // Mantém a lista recente: a cada 5 minutos com a janela visível e ao voltar a ela.
    const auto = setInterval(() => {
      if (document.visibilityState === "visible") void refreshJira(true);
    }, AUTO_SYNC);
    function back() {
      if (document.visibilityState === "visible") recheck();
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSync.current > 60000
      )
        void refreshJira(true);
    }
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    const sub = listen<[number, number]>("chat-change", ({ payload }) => {
      if (payload[0] === id) void reload();
    });
    return () => {
      syncRev.current++;
      void mcp.then((f) => f()).catch(() => {});
      revision.current++;
      clearInterval(timer);
      clearInterval(auto);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
      void sub.then((f) => f()).catch(() => {});
    };
  }, [id]);
  // App recria a página a cada projeto (key), e os filtros vêm de savedView e savedStatuses.
  const teamKey = binding
    ? [binding.server, binding.cloud, binding.code].join(":")
    : "";
  async function findTeam(background: boolean, fresh = false) {
    if (!binding) return;
    teamState("loading");
    try {
      const found = await loadTeam(binding, id, background, fresh);
      meet(found);
      teamState("idle");
    } catch {
      teamState("error");
    }
  }
  const teamOf = useRef("");
  useEffect(() => {
    const fresh = teamOf.current !== id + ":" + teamKey;
    teamOf.current = id + ":" + teamKey;
    if (fresh) meet([]);
    // Sem vínculo a lista é a local; a pessoa escolhida fica guardada para quando o Jira carregar.
    if (!teamKey) {
      teamState("idle");
      return;
    }
    let active = true;
    if (fresh) teamState("loading");
    // Repete a cada sincronização: na abertura o servidor MCP pode ainda não ter conectado.
    // A equipe já carregada vem do cache, sem nova consulta.
    void loadTeam(binding!, id, true)
      .then((found) => {
        if (!active) return;
        if (found.length || fresh) meet(found);
        teamState("idle");
      })
      .catch(() => {
        if (active && fresh) teamState("error");
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey, id, binding?.synced]);
  useEffect(() => {
    if (!teamKey) {
      listEpics([]);
      return;
    }
    let active = true;
    void loadEpics(binding!, id).then(
      (found) => {
        if (active) listEpics(found);
      },
      () => {},
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey, id, binding?.synced]);
  // Épicos do projeto e os conhecidos pelas tarefas locais, sem repetição.
  const epicOptions = [...epics];
  for (const t of tasks) {
    const j = t.body.jira;
    if (j?.epic && !epicOptions.some((e) => e.key === j.epic))
      epicOptions.push({
        key: j.epic,
        name: j.epicName || j.epic,
        done: false,
      });
  }
  const remoteMode = who !== "me" && !!binding;
  let jql = "";
  if (remoteMode)
    try {
      jql = teamJql({
        code: binding.code,
        who,
        tab: filter,
        statuses,
        search: query,
        kind,
        epic,
      });
    } catch {
      jql = "";
    }
  const remoteList = useRemote(binding, id, jql, remoteRev);
  const me = mates.find((m) => m.id === binding?.account);
  const colleagues = mates.filter((m) => m.id !== binding?.account);
  const options = statusOptions(
    [
      ...tasks.flatMap((t) => (t.body.jira ? [t.body.jira] : [])),
      ...(remoteMode ? remoteList.items.map((b) => b.jira!) : []),
    ],
    statuses,
  );
  if (remoteMode)
    for (const o of options) {
      o.count = 0;
    }
  function chooseWho(next: Who) {
    choose(next);
    pickRemote(undefined);
  }
  function localCopy(b: Body) {
    return tasks.find(
      (t) =>
        t.body.jira?.issue === b.jira?.issue &&
        t.body.jira?.cloud === b.jira?.cloud,
    );
  }
  const linked = (t: Task) => sessions.find((s) => s.id === t.session);
  const filtered = tasks.filter((t) => {
    const b = t.body;
    return (
      (filter === "Todas" || b.done === (filter === "Concluídas")) &&
      (source === "Todas" || source === (b.jira ? "Jira" : "Local")) &&
      (owner === "Agentes" || owner.toLowerCase() === linked(t)?.agent) &&
      matchesStatus(b.jira, statuses) &&
      matchesKind(b.jira, kind) &&
      (!epic || b.jira?.epic === epic) &&
      [
        b.title,
        b.notes,
        b.jira?.key,
        b.jira?.parent,
        b.jira?.assignee,
        b.jira?.reporter,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    );
  });
  const rows = groups.map((_, i) =>
    filtered
      .filter((t) => group(t.body, today, linked(t)) === i)
      .sort((a, b) =>
        (a.body.planned || a.body.due).localeCompare(
          b.body.planned || b.body.due,
        ),
      ),
  );
  const current = filtered.find((t) => t.id === selected) ?? rows.flat()[0];
  function close() {
    view(undefined);
    fail("");
  }
  async function save(body: Body, t?: Task) {
    const key = await invoke<number>("save_task", {
      project: id,
      link: t ? { id: t.id, version: t.version } : null,
      body,
    });
    await reload();
    pick(key);
    return key;
  }
  async function commit(body: Body, t?: Task) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await save(body, t);
      if (!t) {
        choose("me");
        if (statuses.length) changeStatuses([]);
        find("");
        scope("Todas");
        assign("Agentes");
        pickKind("");
        pickEpic("");
        show("Ativas");
      }
      close();
    } catch (e) {
      fail(trm(String(e)));
    } finally {
      lock(false);
    }
  }
  function goToTask(t: Task) {
    choose("me");
    pickRemote(undefined);
    find("");
    scope("Todas");
    assign("Agentes");
    pickKind("");
    pickEpic("");
    show("Todas");
    if (!matchesStatus(t.body.jira, statuses)) changeStatuses([]);
    pick(t.id);
    if (panel) panel.scrollTop = 0;
  }
  function remoteDetail(b: Body) {
    const local = localCopy(b);
    return (
      <RemoteDetail
        key={b.jira!.issue}
        body={b}
        goLocal={
          local
            ? () => {
                close();
                goToTask(local);
              }
            : undefined
        }
      />
    );
  }
  function details(t: Task) {
    const { parent, children, total, done } = related(t, tasks);
    const b = t.body,
      j = b.jira;
    return (
      <div className="taskDetail">
        <div className="taskFlex">
          <strong>{tr("Detalhes")}</strong>
          <button
            aria-label={tr("Editar tarefa")}
            onClick={() => {
              editing.current = t;
              view("edit");
            }}
          >
            <Pencil />
          </button>
        </div>
        <small>{j ? j.key + " · " + j.status : tr("Tarefa local")}</small>
        <h3>{b.title}</h3>
        {j && (
          <small className="jiraOwner">
            {j.kind || tr("Demanda")} <JiraOwner jira={j} />
          </small>
        )}
        {parent && (
          <button className="taskWide" onClick={() => goToTask(parent)}>
            ↑ {parent.body.jira?.key} · {parent.body.title}
          </button>
        )}
        {j && total > 0 && (
          <div className="jiraTree">
            <h4>{tr("Subtarefas · {0}/{1}", done, total)}</h4>
            <progress
              aria-label={tr("Subtarefas concluídas")}
              value={done}
              max={total}
            />
            {children.map((child) => (
              <button key={child.id} onClick={() => goToTask(child)}>
                <strong>
                  {child.body.jira?.key} · {child.body.title}
                </strong>
                <small>
                  {child.body.jira?.status}
                  {child.body.jira && <JiraOwner jira={child.body.jira} />}
                </small>
              </button>
            ))}
            {total > children.length && (
              <small>
                {tr("{0} sem detalhes disponíveis", total - children.length)}
              </small>
            )}
          </div>
        )}
        {j && (
          <button
            className="taskWide"
            onClick={() => {
              remote(t.id);
              view("jira");
            }}
          >
            {tr("Consultar e publicar")} <ArrowRight />
          </button>
        )}
        {b.notes.trim() && (
          <Suspense fallback={<p>{b.notes}</p>}>
            <Reading source={b.notes} breaks className="taskNotes" />
          </Suspense>
        )}
        <div className="taskDates">
          <CalendarDays />
          {tr("Planejada")} <b>{short(b.planned)}</b>
        </div>
        <div className="taskDates">
          <CalendarDays />
          {tr("Prazo")} <b>{short(b.due)}</b>
        </div>
        {b.steps.length > 0 && (
          <>
            <h4>
              {tr(
                "Checklist local · {0}/{1}",
                b.steps.filter((x) => x.done).length,
                b.steps.length,
              )}
            </h4>
            {b.steps.map((step, i) => (
              <label key={i}>
                <input
                  type="checkbox"
                  checked={step.done}
                  disabled={busy}
                  onChange={() =>
                    void commit(
                      {
                        ...b,
                        steps: b.steps.map((x, n) =>
                          i === n ? { ...x, done: !x.done } : x,
                        ),
                      },
                      t,
                    )
                  }
                />
                {step.text}
              </label>
            ))}
          </>
        )}
        {j && (
          <>
            <h4>{tr("Última leitura do Jira")}</h4>
            <small>
              {tr(
                "Sincronizada em {0}",
                new Date(j.synced).toLocaleString(locale()),
              )}
            </small>
          </>
        )}
        {git && <TaskBranches project={id} task={t} open={git} />}
        <TaskTime
          key={t.id}
          task={t}
          project={id}
          day={today}
          refresh={reload}
        />
      </div>
    );
  }
  return (
    <div className="taskPage">
      <div className="taskFlex taskTop">
        <div>
          <h1>{tr("Tarefas")}</h1>
          <span>{project.name}</span>
        </div>
        {available && (
          <button
            className="taskWide jiraImportButton"
            disabled={syncing}
            onClick={() => view("import")}
          >
            <Logo names={["Jira"]} size={16} />
            {"Jira"}
          </button>
        )}
        <button className="taskPrimary" onClick={() => view("new")}>
          <Plus />
          {tr("Nova tarefa")}
        </button>
      </div>
      {binding && (
        <div className="jiraBinding">
          <span>
            <b>{tr("Jira · {0}", binding.name)}</b> · {binding.code}
          </span>
          <span role="status">{trm(syncStatus)}</span>
          {syncStatus.includes("Reconecte") && (
            <button
              disabled={syncing}
              onClick={async () => {
                try {
                  await invoke("mcp_connect", {
                    id: binding.server,
                    project: id,
                  });
                } catch (e) {
                  fail(trm(String(e)));
                }
              }}
            >
              {tr("Reconectar Jira")}
            </button>
          )}
          <button disabled={syncing} onClick={() => view("import")}>
            {tr("Trocar")}
          </button>
          <button
            disabled={syncing}
            title={tr("Manter tarefas salvas e parar a sincronização")}
            onClick={async () => {
              try {
                await invoke("jira_unlink", { project: id });
                syncRev.current++;
                bind(null);
                status("");
                disconnected.current = false;
              } catch (e) {
                fail(trm(String(e)));
              }
            }}
          >
            {tr("Desvincular")}
          </button>
        </div>
      )}
      {binding && (
        <TeamBar
          mates={colleagues}
          me={me}
          who={who}
          choose={chooseWho}
          state={team}
          retry={() => void findTeam(false, true)}
        />
      )}
      <div className="taskTabs">
        {["Ativas", "Concluídas", "Todas"].map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => show(f)}>
            {tr(f)}
            {!remoteMode && (
              <>
                {" "}
                <b>
                  {
                    tasks.filter(
                      (t) =>
                        f === "Todas" || t.body.done === (f === "Concluídas"),
                    ).length
                  }
                </b>
              </>
            )}
          </button>
        ))}
      </div>
      <div className="taskTools">
        <label>
          <Search />
          <input
            aria-label={tr("Buscar tarefas")}
            placeholder={tr("Buscar tarefas")}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <StatusFilter
          options={options}
          selected={statuses}
          change={changeStatuses}
          counts={!remoteMode}
        />
        <select
          aria-label={tr("Tipo")}
          value={kind}
          onChange={(e) => {
            pickKind(e.target.value as Kind);
            pickRemote(undefined);
          }}
        >
          <option value="">{tr("Tipos")}</option>
          {kinds.map((k) => (
            <option key={k.value} value={k.value}>
              {tr(k.label)}
            </option>
          ))}
        </select>
        {binding && (
          <EpicFilter
            options={epicOptions}
            selected={epic}
            change={(value) => {
              pickEpic(value);
              pickRemote(undefined);
            }}
          />
        )}
        <select
          aria-label={tr("Origem")}
          value={source}
          disabled={remoteMode}
          onChange={(e) => scope(e.target.value)}
        >
          <option value="Todas">{tr("Origens")}</option>
          <option value="Local">{tr("Local")}</option>
          <option value="Jira">Jira</option>
        </select>
        <select
          aria-label={tr("Filtrar agente")}
          value={owner}
          disabled={remoteMode}
          onChange={(e) => assign(e.target.value)}
        >
          <option value="Agentes">{tr("Agentes")}</option>
          <option value="Claude">Claude</option>
          <option value="Codex">Codex</option>
        </select>
        <button
          title={tr("Atualizar lista")}
          disabled={syncing}
          onClick={() => {
            fail("");
            void reload();
            recheck();
            void refreshJira(false);
            if (remoteMode) bumpRemote((n) => n + 1);
            if (binding && team !== "loading") void findTeam(false, true);
          }}
        >
          <RefreshIcon spinning={syncing} />
        </button>
      </div>
      {error && !modal && <p role="alert">{trm(error)}</p>}
      {remoteMode && (
        <RemoteRows
          title={
            who === "all"
              ? tr("Todas do projeto")
              : (mates.find((m) => m.id === who)?.name ?? tr("Demandas"))
          }
          remote={remoteList}
          selected={remoteSel?.jira?.issue}
          pick={(b) => {
            pickRemote(b);
            if (!panel) view("details");
          }}
        />
      )}
      {!remoteMode && !filtered.length && (
        <div className="taskEmpty">
          <ListChecks />
          <h3>
            {tasks.length
              ? tr("Nenhum resultado")
              : tr("Organize o trabalho deste projeto")}
          </h3>
          {tasks.length
            ? tr("Ajuste a busca ou os filtros.")
            : tr("Crie uma tarefa ou importe uma demanda do Jira.")}
        </div>
      )}
      {rows.map(
        (items, i) =>
          !remoteMode &&
          items.length > 0 && (
            <div key={i} className="taskGroup">
              <h2>
                {tr(groups[i])} <span>{items.length}</span>
              </h2>
              {items.map((t) => {
                const b = t.body,
                  s = linked(t);
                return (
                  <div
                    className="taskRow"
                    key={t.id}
                    data-active={current === t}
                  >
                    {b.jira ? (
                      <span
                        className="jiraSign"
                        aria-label={b.jira.subtask ? tr("Subtarefa") : "Jira"}
                      >
                        {b.jira.subtask ? "↳" : "◆"}
                      </span>
                    ) : (
                      <button
                        className="taskCheck"
                        disabled={busy}
                        aria-label={
                          (b.done ? tr("Reabrir ") : tr("Concluir ")) + b.title
                        }
                        title={b.done ? tr("Reabrir") : tr("Concluir")}
                        onClick={() => void commit({ ...b, done: !b.done }, t)}
                      >
                        {b.done && <Check />}
                      </button>
                    )}
                    <button
                      className="taskSelect"
                      onClick={() => {
                        pick(t.id);
                        if (!panel) view("details");
                      }}
                    >
                      <span>
                        <strong>{b.title}</strong>
                        <small className="taskMeta">
                          {b.jira?.key ?? tr("Local")}
                          {b.jira?.parent ? " · " + b.jira.parent : ""}
                          {b.jira?.children?.length
                            ? " · " +
                              b.jira.children.length +
                              (b.jira.children.length === 1
                                ? tr(" subtarefa")
                                : tr(" subtarefas"))
                            : ""}
                          {s && (
                            <span className="taskAgent">
                              · {s.agent === "claude" ? "Claude" : "Codex"}
                              {b.jira && (
                                <em data-state={s.status}>
                                  {s.status === "done" ? (
                                    <>
                                      <Check aria-hidden="true" />
                                      {tr("Aguardando revisão")}
                                    </>
                                  ) : (
                                    tr(states[s.status])
                                  )}
                                </em>
                              )}
                            </span>
                          )}
                          {b.steps.length > 0 && (
                            <>
                              {" "}
                              <ListChecks />
                              {b.steps.filter((x) => x.done).length}/
                              {b.steps.length}
                            </>
                          )}
                        </small>
                        {b.jira && <JiraOwner jira={b.jira} />}
                      </span>
                      {b.jira ? (
                        <small className="jiraState">{b.jira.status}</small>
                      ) : s ? (
                        <em data-state={s.status}>{tr(states[s.status])}</em>
                      ) : (
                        <small>{short(b.planned || b.due)}</small>
                      )}
                    </button>
                    {b.jira && !b.jira.subtask && (
                      <button
                        className="taskAsk"
                        aria-label={tr("Pedir parecer sobre {0}", b.title)}
                        title={tr("Pedir parecer na conversa")}
                        onClick={() =>
                          open({
                            session: null,
                            agent,
                            task: {
                              id: t.id,
                              version: t.version,
                              title: b.title,
                              prompt: opinionPrompt(b),
                              plan: false,
                            },
                          })
                        }
                      >
                        <MessageSquareText />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ),
      )}
      {panel &&
        createPortal(
          remoteMode ? (
            remoteSel ? (
              remoteDetail(remoteSel)
            ) : (
              <div className="taskDetail">{tr("Selecione uma demanda")}</div>
            )
          ) : current ? (
            details(current)
          ) : (
            <div className="taskDetail">{tr("Selecione uma tarefa")}</div>
          ),
          panel,
        )}
      {modal && (
        <Modal close={close}>
          {modal === "details" && remoteMode && remoteSel ? (
            remoteDetail(remoteSel)
          ) : modal === "details" && current ? (
            details(current)
          ) : modal === "jira" || modal === "import" ? (
            <JiraPanel
              project={id}
              linked={binding}
              onLinked={(b, count, skipped) => {
                syncRev.current++;
                spinning(false);
                bind(b);
                disconnected.current = false;
                lastSync.current = Date.now();
                status(
                  skipped.length
                    ? syncText(count, skipped)
                    : count
                      ? tr("{0} em aberto no Jira", count)
                      : tr(
                          "Projeto vinculado · Nenhuma tarefa aberta atribuída a você ou relatada por você.",
                        ),
                );
                pickKind("");
                changeStatuses([]);
                choose("me");
                pickEpic("");
                find("");
                scope("Jira");
                assign("Agentes");
                show("Ativas");
                pick(undefined);
                close();
                void reload();
              }}
              task={
                modal === "jira"
                  ? tasks.find((t) => t.id === remoteId)
                  : undefined
              }
              onRemote={async () => {
                await refreshJira(false);
                await reload();
              }}
              save={save}
              preferred={preferred}
            />
          ) : (
            <Editor
              data={
                modal === "edit" && editing.current
                  ? editing.current.body
                  : blank
              }
              save={(b) =>
                void commit(b, modal === "edit" ? editing.current : undefined)
              }
              busy={busy}
            />
          )}
          {error && <p role="alert">{trm(error)}</p>}
        </Modal>
      )}
    </div>
  );
}
