import { tr, trm, locale } from "./i18n";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowRight, ExternalLink, Users } from "lucide-react";
import { JiraOwner, Portrait } from "./JiraOwner";
import { people } from "./JiraPeople";
import {
  fillPhotos,
  knownPhoto,
  photosOf,
  searchIssues,
  type JiraBinding,
} from "./TaskJira";
import type { Body } from "./Tasks";

const Reading = lazy(() =>
  import("./Document").then((module) => ({ default: module.Reading })),
);
type Row = Record<string, unknown>;
export type Mate = { id: string; name: string; avatar: string; count: number };
/** "me" é a lista local sincronizada; "all" e um accountId consultam o Jira. */
export type Who = "me" | "all" | (string & {});
/** Filtro de tipo: "" mostra todos. */
export type Kind = "" | "story" | "task";
export const kinds: {
  value: Kind;
  label: string;
  names: string[];
  match: RegExp;
}[] = [
  {
    value: "story",
    label: "Histórias",
    names: ["História", "Story"],
    match: /^(história|historia|story)$/i,
  },
  {
    value: "task",
    label: "Tarefas",
    names: ["Tarefa", "Task"],
    match: /^(tarefa|task)$/i,
  },
];
/** Confere o tipo de uma demanda. Tarefas locais não têm tipo do Jira e ficam de fora quando há filtro. */
export function matchesKind(
  jira: { kind: string } | null | undefined,
  kind: Kind,
) {
  if (!kind) return true;
  const k = kinds.find((x) => x.value === kind);
  return !!jira && !!k && k.match.test(jira.kind.trim());
}
export type Epic = { key: string; name: string; done: boolean };
const accountId = /^[a-zA-Z0-9:_-]{1,128}$/;
const projectKey = /^[A-Z][A-Z0-9_]{0,49}$/;
const issueKey = /^[A-Z][A-Z0-9_]*-\d+$/i;

function quote(value: string) {
  return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}
/** Monta a JQL da consulta remota. Valores do usuário são validados ou reduzidos a letras e números. */
export function teamJql({
  code,
  who,
  tab,
  statuses,
  search,
  kind = "",
  epic = "",
}: {
  code: string;
  who: Who;
  tab: string;
  statuses: string[];
  search: string;
  kind?: Kind;
  epic?: string;
}) {
  if (!projectKey.test(code)) throw Error(tr("Projeto Jira inválido."));
  const parts = ["project = " + quote(code)];
  if (who !== "all") {
    if (!accountId.test(who)) throw Error(tr("Pessoa inválida."));
    // Envolvimento: demandas atribuídas à pessoa ou reportadas por ela.
    parts.push(
      "(assignee = " + quote(who) + " OR reporter = " + quote(who) + ")",
    );
  }
  const k = kinds.find((x) => x.value === kind);
  if (k) parts.push("issuetype in (" + k.names.map(quote).join(", ") + ")");
  if (epic) {
    if (!issueKey.test(epic)) throw Error(tr("Épico inválido."));
    parts.push("parent = " + quote(epic.toUpperCase()));
  }
  if (tab === "Ativas") parts.push("statusCategory != Done");
  if (tab === "Concluídas") parts.push("statusCategory = Done");
  const names = statuses.filter(
    (s) => s.trim() && s.length <= 256 && !/[\p{Cc}]/u.test(s),
  );
  if (names.length)
    parts.push("status in (" + names.map(quote).join(", ") + ")");
  const q = search.trim();
  if (issueKey.test(q)) parts.push("key = " + quote(q.toUpperCase()));
  else {
    const words = q
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
    if (words) parts.push("text ~ " + quote(words));
  }
  return parts.join(" AND ") + " ORDER BY updated DESC";
}
/** Reúne os responsáveis distintos, pelo accountId, a partir dos campos das demandas. */
export function teamPeople(rows: Row[], into = new Map<string, Mate>()) {
  for (const f of rows) {
    const ids = new Set<string>();
    for (const role of ["assignee", "reporter"] as const) {
      const raw = f[role];
      if (!raw || typeof raw !== "object") continue;
      const id = (raw as Row).accountId;
      if (typeof id !== "string" || !accountId.test(id) || ids.has(id))
        continue;
      const p = people({ assignee: raw });
      if (!p.assignee) continue;
      ids.add(id);
      const found = into.get(id);
      if (found) {
        found.count++;
        if (!found.avatar) found.avatar = p.avatar;
      } else into.set(id, { id, name: p.assignee, avatar: p.avatar, count: 1 });
    }
  }
  return into;
}
export function shortNames(mates: Mate[]) {
  const first = (n: string) => n.split(/\s+/)[0] ?? n;
  const seen = new Map<string, number>();
  mates.forEach((m) =>
    seen.set(first(m.name), (seen.get(first(m.name)) ?? 0) + 1),
  );
  return new Map(
    mates.map((m) => {
      const words = m.name.split(/\s+/);
      const short =
        (seen.get(first(m.name)) ?? 0) > 1 && words.length > 1
          ? words[0] + " " + Array.from(words[words.length - 1])[0] + "."
          : first(m.name);
      return [m.id, short];
    }),
  );
}

const teamFields = [
  "issuetype",
  "assignee",
  "reporter",
  "summary",
  "status",
  "updated",
];
const teams = new Map<string, Promise<Mate[]>>();
/** Pessoas com demandas abertas ou movimentadas nos últimos 30 dias, até 150 demandas. */
export function loadTeam(
  binding: JiraBinding,
  project: number,
  background: boolean,
  fresh = false,
) {
  const key = [project, binding.server, binding.cloud, binding.code].join(":");
  const cached = teams.get(key);
  if (cached && !fresh) return cached;
  const job = (async () => {
    const jql =
      "project = " +
      quote(binding.code) +
      " AND (statusCategory != Done OR updated >= -30d) ORDER BY updated DESC";
    const found = new Map<string, Mate>();
    let token = "";
    for (let page = 0; page < 3; page++) {
      const result = await searchIssues(binding, project, jql, {
        token,
        size: 50,
        background,
        fields: teamFields,
      });
      teamPeople(
        result.items.map((i) => i.fields),
        found,
      );
      token = result.token;
      if (!token) break;
    }
    const missing = [...found.values()]
      .filter((m) => !m.avatar)
      .map((m) => m.id);
    const photos = await photosOf(binding, project, missing, background).catch(
      () => new Map<string, string>(),
    );
    for (const [id, url] of photos) {
      const mate = found.get(id);
      if (mate) mate.avatar = url;
    }
    for (const m of found.values()) knownPhoto(m.id, m.avatar);
    return [...found.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR"),
    );
  })();
  // Equipe vazia ou falha não ficam memorizadas: a próxima abertura consulta de novo.
  job.then(
    (found) => {
      if (!found.length && teams.get(key) === job) teams.delete(key);
    },
    () => {
      if (teams.get(key) === job) teams.delete(key);
    },
  );
  teams.set(key, job);
  return job;
}

const epicCache = new Map<string, Promise<Epic[]>>();
/** Épicos do projeto, até 150, os abertos primeiro. */
export function loadEpics(
  binding: JiraBinding,
  project: number,
  fresh = false,
) {
  const key = [project, binding.server, binding.cloud, binding.code].join(":");
  const cached = epicCache.get(key);
  if (cached && !fresh) return cached;
  const job = (async () => {
    const jql =
      "project = " +
      quote(binding.code) +
      " AND issuetype = Epic ORDER BY updated DESC";
    const found: Epic[] = [];
    let token = "";
    for (let page = 0; page < 3; page++) {
      const result = await searchIssues(binding, project, jql, {
        token,
        size: 50,
        background: true,
        fields: ["issuetype", "summary", "status", "updated"],
      });
      for (const { body } of result.items)
        found.push({
          key: body.jira!.key,
          name: body.title,
          done: body.jira!.completed,
        });
      token = result.token;
      if (!token) break;
    }
    return found.sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        a.name.localeCompare(b.name, "pt-BR"),
    );
  })();
  job.catch(() => {
    if (epicCache.get(key) === job) epicCache.delete(key);
  });
  epicCache.set(key, job);
  return job;
}

export function TeamBar({
  mates,
  me,
  who,
  choose,
  state,
  retry,
}: {
  mates: Mate[];
  me?: Mate;
  who: Who;
  choose: (who: Who) => void;
  state: "idle" | "loading" | "error";
  retry: () => void;
}) {
  const names = shortNames(mates);
  return (
    <div className="jiraTeam" role="group" aria-label={tr("Pessoas do Jira")}>
      <button
        aria-pressed={who === "all"}
        title={tr("Todas as demandas do projeto")}
        onClick={() => choose("all")}
      >
        <span className="jiraPortrait" aria-hidden="true">
          <Users />
        </span>
        <span>{tr("Todos")}</span>
      </button>
      <button
        aria-pressed={who === "me"}
        title={tr("Minhas demandas: atribuídas a mim ou reportadas por mim")}
        onClick={() => choose("me")}
      >
        <Portrait name={me?.name ?? ""} url={me?.avatar} />
        <span>{tr("Minhas")}</span>
      </button>
      {mates.map((m) => (
        <button
          key={m.id}
          aria-pressed={who === m.id}
          title={m.name}
          aria-label={tr("Demandas de {0}", m.name)}
          onClick={() => choose(m.id)}
        >
          <Portrait name={m.name} url={m.avatar} />
          <span>{names.get(m.id)}</span>
        </button>
      ))}
      {state === "loading" && <small>{tr("Carregando equipe…")}</small>}
      {state === "error" && (
        <button className="jiraTeamRetry" onClick={retry}>
          {tr("Carregar equipe")}
        </button>
      )}
    </div>
  );
}

/** Lista remota somente leitura, carregada em páginas de 25. jql vazio desliga a consulta. */
export function useRemote(
  binding: JiraBinding | null,
  project: number,
  jql: string,
  refresh: number,
) {
  const [items, set] = useState<Body[]>([]),
    [token, next] = useState(""),
    [loading, wait] = useState(false),
    [error, fail] = useState(""),
    [skipped, skip] = useState(0);
  const seq = useRef(0);
  const busy = useRef(false);
  async function load(from: string, run: number) {
    if (!binding || !jql) return;
    busy.current = true;
    wait(true);
    fail("");
    try {
      const page = await searchIssues(binding, project, jql, {
        token: from,
        size: 25,
        background: false,
      });
      if (run !== seq.current) return;
      set((old) => {
        const seen = new Set(old.map((b) => b.jira!.issue));
        return [
          ...old,
          ...page.items
            .map((i) => i.body)
            .filter((b) => !seen.has(b.jira!.issue)),
        ];
      });
      skip((n) => n + page.skipped.length);
      // A busca não traz fotos: completa pelo cache e pelo getPeopleInfo e redesenha.
      void fillPhotos(binding, project, page.items, true).then(
        (changed) => {
          if (changed && run === seq.current) set((old) => [...old]);
        },
        () => {},
      );
      next(page.token === from ? "" : page.token);
    } catch (e) {
      if (run !== seq.current) return;
      fail(
        issueKey.test(jql.match(/key = "([^"]+)"/)?.[1] ?? "")
          ? tr("Demanda não encontrada neste projeto.")
          : e instanceof Error
            ? e.message
            : trm(String(e)),
      );
    } finally {
      if (run === seq.current) {
        busy.current = false;
        wait(false);
      }
    }
  }
  useEffect(() => {
    const run = ++seq.current;
    set([]);
    next("");
    skip(0);
    fail("");
    busy.current = false;
    wait(false);
    if (binding && jql) void load("", run);
    return () => {
      seq.current++;
    };
    // binding muda de identidade a cada sincronização; só o vínculo importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jql, refresh, project, binding?.server, binding?.cloud, binding?.code]);
  return {
    items,
    more: !!token,
    loading,
    error,
    skipped,
    loadMore() {
      if (!busy.current && token) void load(token, seq.current);
    },
    retry() {
      if (!busy.current) void load(token, seq.current);
    },
  };
}

export function RemoteRows({
  title,
  remote,
  selected,
  pick,
}: {
  title: string;
  remote: ReturnType<typeof useRemote>;
  selected?: string;
  pick: (b: Body) => void;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const { items, more, loading, error, skipped, loadMore } = remote;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "240px" },
    );
    watch.observe(el);
    return () => watch.disconnect();
  });
  return (
    <div className="taskGroup" aria-busy={loading}>
      <h2>
        {title}{" "}
        <span>
          {items.length}
          {more ? "+" : ""}
        </span>
      </h2>
      {items.map((b) => {
        const j = b.jira!;
        return (
          <div
            className="taskRow"
            key={j.issue}
            data-active={selected === j.issue}
          >
            <span
              className="jiraSign"
              aria-label={j.subtask ? tr("Subtarefa") : "Jira"}
            >
              {j.subtask ? "↳" : "◆"}
            </span>
            <button className="taskSelect" onClick={() => pick(b)}>
              <span>
                <strong>{b.title}</strong>
                <small className="taskMeta">
                  {j.key}
                  {j.parent ? " · " + j.parent : ""}
                  {j.children.length
                    ? " · " +
                      j.children.length +
                      (j.children.length === 1
                        ? tr(" subtarefa")
                        : tr(" subtarefas"))
                    : ""}
                </small>
                <JiraOwner jira={j} />
              </span>
              <small className="jiraState">{j.status}</small>
            </button>
          </div>
        );
      })}
      <div ref={sentinel} className="taskMore" role="status">
        {loading ? (
          tr("Carregando demandas…")
        ) : error ? (
          <>
            {trm(error)}
            <button onClick={remote.retry}>{tr("Tentar de novo")}</button>
          </>
        ) : more ? (
          <button onClick={loadMore}>{tr("Carregar mais")}</button>
        ) : items.length ? (
          tr("Fim da lista")
        ) : (
          tr("Nenhuma demanda encontrada.")
        )}
        {skipped > 0 && !loading && (
          <small>
            {skipped === 1
              ? tr("1 demanda ignorada por dados incompletos.")
              : tr("{0} demandas ignoradas por dados incompletos.", skipped)}
          </small>
        )}
      </div>
    </div>
  );
}

export function RemoteDetail({
  body,
  goLocal,
}: {
  body: Body;
  goLocal?: () => void;
}) {
  const j = body.jira!;
  const [error, fail] = useState("");
  return (
    <div className="taskDetail">
      <div className="taskFlex">
        <strong>{tr("Detalhes")}</strong>
      </div>
      <small>
        {j.key} · {j.status}
      </small>
      <h3>{body.title}</h3>
      <small className="jiraOwner">
        {j.kind || tr("Demanda")} <JiraOwner jira={j} />
      </small>
      {j.parent && <small>{tr("Pertence a {0}", j.parent)}</small>}
      {goLocal && (
        <button className="taskWide" onClick={goLocal}>
          {tr("Ver na minha lista")} <ArrowRight />
        </button>
      )}
      <button
        className="taskWide"
        onClick={() => {
          fail("");
          void invoke("open_link", { href: j.url }).catch((e) =>
            fail(trm(String(e))),
          );
        }}
      >
        {tr("Abrir no Jira")} <ExternalLink />
      </button>
      {error && <p role="alert">{trm(error)}</p>}
      {body.notes.trim() && (
        <Suspense fallback={<p>{body.notes}</p>}>
          <Reading source={body.notes} breaks className="taskNotes" />
        </Suspense>
      )}
      <h4>{tr("Somente leitura")}</h4>
      <small>
        {tr(
          "Consultada no Jira em {0}. Esta demanda não fica salva no BÓRAX.",
          new Date(j.synced).toLocaleString(locale()),
        )}
      </small>
    </div>
  );
}
