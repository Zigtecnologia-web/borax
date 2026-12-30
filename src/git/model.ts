import { tr, locale } from "../i18n";
import type { Task } from "../Tasks";

export type Branch = {
  name: string;
  local: boolean;
  remote: string | null;
  tip: string;
  at: number;
  author: string;
  subject: string;
  ahead: number | null;
  behind: number | null;
  unpushed: number;
  incoming: number;
  within: string[];
  subjects: string[];
  copy: string | null;
  elsewhere: boolean;
};
export type Branches = {
  current: string | null;
  base: string | null;
  bases: string[];
  remote: string | null;
  web: string | null;
  branches: Branch[];
  limited: boolean;
};
export type Change = { status: string; path: string };
export type Pull = {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  draft: boolean;
  branch: string;
  tip: string;
  base: string;
  author: string;
  passed: number;
  failed: number;
  pending: number;
};
export type Pulls = {
  state: "ok" | "missing" | "login" | "error";
  items: Pull[];
};
export type Links = {
  tasks: Record<string, Record<string, number>>;
  bases: Record<string, string>;
};
export type Repo = {
  path: string;
  data?: Branches;
  error?: string;
  pulls?: Pulls;
};

export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const plural = (n: number, one: string, many: string) =>
  n + " " + (n === 1 ? one : many);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reconhece a chave da tarefa escrita como ME-142, me_142 ou me142. */
function mentions(text: string, key: string) {
  const [project, number] = key.split(/-(?=\d+$)/);
  if (!number) return false;
  return new RegExp(
    `(^|[^a-z0-9])${escape(project.toLowerCase())}[-_ ]?${number}(?!\\d)`,
  ).test(text.toLowerCase());
}
/** Siglas técnicas com o mesmo formato de uma chave do Jira. */
const NOT_KEYS = /^(UTF|SHA|ISO|ES|HTTP|TLS|RFC|MD|CVE|PR|V|RC)-/;
/** Chave em maiúsculas de uma demanda que ainda não foi importada. */
function anyKey(text: string) {
  for (const [, , key] of text.matchAll(
    /(^|[^A-Za-z0-9])([A-Z][A-Z0-9]{1,9}-\d+)(?!\d)/g,
  ))
    if (!NOT_KEYS.test(key)) return key;
}
const words = (text: string) =>
  plain(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);

export type Match = {
  task?: Task;
  key?: string;
  how?: "manual" | "name" | "commits";
  /** Palpite que a pessoa confirma com um clique. */
  guess?: Task;
};
/** Descobre a tarefa da branch: vínculo manual, nome, commits e, por fim, palpite. */
export function matchTask(
  branch: Branch,
  tasks: Task[],
  linked?: number,
): Match {
  const manual = tasks.find((t) => t.id === linked);
  if (manual)
    return { task: manual, key: manual.body.jira?.key, how: "manual" };
  const keyed = tasks.filter((t) => t.body.jira);
  const sources: [string, "name" | "commits"][] = [
    [branch.name, "name"],
    ...branch.subjects.map((s): [string, "commits"] => [s, "commits"]),
  ];
  for (const [text, how] of sources) {
    const task = keyed.find((t) => mentions(text, t.body.jira!.key));
    if (task) return { task, key: task.body.jira!.key, how };
    const key = anyKey(text);
    if (key) return { key, how };
  }
  const number = branch.name.match(/(?:^|[/_-])(\d{2,})(?=[/_-]|$)/)?.[1];
  const numbered = number
    ? keyed.filter((t) => t.body.jira!.key.endsWith("-" + number))
    : [];
  if (numbered.length === 1) return { guess: numbered[0] };
  const own = new Set(words(branch.name.split("/").slice(-1)[0]));
  let best: Task | undefined;
  let score = 1;
  for (const task of tasks) {
    const hits = words(task.body.title).filter((w) => own.has(w)).length;
    if (hits > score && hits >= own.size / 2) {
      best = task;
      score = hits;
    }
  }
  return { guess: best };
}

export type Row = Match & {
  repo: Repo;
  branch: Branch;
  current: boolean;
  pull?: Pull;
};
export type Group = {
  id: string;
  task?: Task;
  key?: string;
  rows: Row[];
  at: number;
};
/** Junta as branches de todos os repositórios pela tarefa. */
export function groupRows(repos: Repo[], tasks: Task[], links: Links) {
  const groups = new Map<string, Group>();
  for (const repo of repos) {
    const data = repo.data;
    if (!data) continue;
    for (const branch of data.branches) {
      if (data.bases.includes(branch.name)) continue;
      const match = matchTask(
        branch,
        tasks,
        links.tasks[repo.path]?.[branch.name],
      );
      const id = match.task
        ? "task:" + match.task.id
        : match.key
          ? "key:" + match.key
          : "branch:" + repo.path + ":" + branch.name;
      const group = groups.get(id) ?? {
        id,
        task: match.task,
        key: match.key,
        rows: [],
        at: 0,
      };
      group.rows.push({
        ...match,
        repo,
        branch,
        current: data.current === branch.name,
        pull: findPull(repo, branch),
      });
      group.at = Math.max(group.at, branch.at);
      groups.set(id, group);
    }
  }
  return [...groups.values()].sort((a, b) => b.at - a.at);
}
export function findPull(repo: Repo, branch: Branch) {
  const all = repo.pulls?.items.filter((p) => p.branch === branch.name) ?? [];
  return all.find((p) => p.state === "OPEN") ?? all[0];
}

export type Stage = {
  /** Está tudo na branch de comparação. */
  done: boolean;
  /** Tem commits que só existem neste computador. */
  waiting: boolean;
  open?: Pull;
  text: string;
};
/** Em que ponto do caminho até a branch principal o trabalho está. */
export function stageOf({ branch: b, repo, pull }: Row): Stage {
  const base = repo.data?.base ?? tr("principal");
  const open = pull?.state === "OPEN" ? pull : undefined;
  const done =
    b.within.includes(base) ||
    (pull?.state === "MERGED" && pull.base === base && pull.tip === b.tip);
  const waiting = b.local && (!b.remote || b.unpushed > 0);
  const amount = b.ahead ? plural(b.ahead, "commit", "commits") : "";
  let text: string;
  if (done) text = tr("Tudo desta branch já está na {0}.", base);
  else if (b.local && !b.remote)
    text = tr(
      "{0} só neste computador. Envie para o time ver.",
      amount || tr("O trabalho"),
    );
  else if (b.unpushed > 0 && b.incoming > 0)
    text = tr("Mudou aqui e no remoto. É preciso juntar as duas versões.");
  else if (b.unpushed > 0)
    text = tr("Falta enviar {0}.", plural(b.unpushed, "commit", "commits"));
  else if (open?.failed)
    text = tr(
      "Em revisão, com {0}.",
      plural(
        open.failed,
        tr("verificação falhando"),
        tr("verificações falhando"),
      ),
    );
  else if (open) text = tr("Em revisão no pull request nº {0}.", open.number);
  else
    text = tr(
      "Enviada. {0} ainda fora da {1}.",
      amount || tr("O trabalho"),
      base,
    );
  return { done, waiting, open, text };
}

const FILLER = new Set(
  "sobe subir suba sobre tarefa tarefas branch branches para por favor com sem uma que dos das nos nas esta este essa esse aquela aquele pode hoje jira card demanda historia https http browse atlassian net www producao".split(
    " ",
  ),
);
/**
 * Busca tolerante: aceita a chave, o link do Jira ou a mensagem do PO colada
 * inteira. Ordena pelo número de palavras encontradas.
 */
export function search<T>(
  items: T[],
  query: string,
  describe: (item: T) => { key?: string; text: string },
): T[] {
  const text = plain(query.trim());
  if (!text) return items;
  const keys = [...text.matchAll(/(^|[^a-z0-9])([a-z][a-z0-9]{1,9}-\d+)/g)].map(
    (m) => m[2].toUpperCase(),
  );
  if (keys.length) {
    const exact = items.filter((item) => {
      const { key, text } = describe(item);
      return keys.some((k) => (key ? key === k : mentions(text, k)));
    });
    if (exact.length) return exact;
  }
  const all = text.split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const wanted = all.filter((w) => w.length > 2 && !FILLER.has(w));
  const terms = wanted.length ? wanted : all;
  if (!terms.length) return [];
  return items
    .map((item) => {
      const hay = plain(describe(item).text);
      return { item, hits: terms.filter((w) => hay.includes(w)).length };
    })
    .filter(({ hits }) => hits >= Math.ceil(terms.length / 2))
    .sort((a, b) => b.hits - a.hits)
    .map(({ item }) => item);
}
export const describeTask = (t: Task) => ({
  key: t.body.jira?.key,
  text: [t.body.jira?.key, t.body.title, t.body.jira?.epicName].join(" "),
});
export const describeGroup = (g: Group) => ({
  key: g.key,
  text: [
    g.key,
    g.task && describeTask(g.task).text,
    ...g.rows.flatMap((r) => [r.branch.name, ...r.branch.subjects]),
  ].join(" "),
});

/** Nome no padrão que o próprio repositório já usa: feature/ME-142-titulo. */
export function branchName(task: Task | undefined, branches: Branch[]) {
  if (!task) return "";
  const used = new Map<string, number>();
  for (const { name } of branches) {
    const prefix = name.includes("/") ? name.split("/")[0] : "";
    if (prefix) used.set(prefix, (used.get(prefix) ?? 0) + 1);
  }
  const bug = /bug|erro|defeito|incidente/.test(
    plain(task.body.jira?.kind ?? ""),
  );
  const options = bug ? ["bugfix", "fix", "hotfix"] : ["feature", "feat"];
  const prefix = options.reduce((a, b) =>
    (used.get(b) ?? 0) > (used.get(a) ?? 0) ? b : a,
  );
  let slug = "";
  for (const word of plain(task.body.title)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)) {
    if ((slug + "-" + word).length > 42) break;
    slug += (slug && "-") + word;
  }
  return prefix + "/" + [task.body.jira?.key, slug].filter(Boolean).join("-");
}
/** Página de comparação do serviço, para abrir a revisão pelo navegador. */
export function reviewUrl(web: string, base: string, branch: string) {
  const [from, to] = [branch, base].map(encodeURIComponent);
  const host = new URL(web).hostname;
  if (host.includes("gitlab"))
    return `${web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${from}&merge_request%5Btarget_branch%5D=${to}`;
  if (host.includes("bitbucket"))
    return `${web}/pull-requests/new?source=${from}&dest=${to}`;
  return `${web}/compare/${to}...${from}`;
}
export const isGithub = (web?: string | null) =>
  !!web && new URL(web).hostname.includes("github");

export function ago(at: number, now = Date.now()) {
  const minutes = Math.round((now / 1000 - at) / 60);
  if (minutes < 1) return tr("agora");
  if (minutes < 60) return tr("há {0} min", minutes);
  if (minutes < 60 * 24) return tr("há {0} h", Math.round(minutes / 60));
  const days = Math.round(minutes / 1440);
  if (days < 30) return tr("há {0}", plural(days, tr("dia"), tr("dias")));
  const months = Math.round(days / 30);
  if (months < 12) return tr("há {0}", plural(months, tr("mês"), tr("meses")));
  return new Date(at * 1000).toLocaleDateString(locale());
}
/** Separa pelo calendário, com a semana começando na segunda-feira. */
export function period(at: number, now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const start = monday.getTime() / 1000;
  if (at >= start) return tr("Esta semana");
  if (at >= start - 7 * 86400) return tr("Semana passada");
  if (at >= start - 28 * 86400) return tr("Último mês");
  return tr("Mais antigas");
}
/** Arquivos que costumam guardar credenciais ficam desmarcados. */
export const risky = (path: string) =>
  /(^|\/)(\.env(\..*)?|id_rsa|id_ed25519|.*\.(pem|key|p12|pfx|keystore|jks))$/i.test(
    path,
  ) && !/\.(example|sample|template)$/i.test(path);
export function changeKind(status: string) {
  if (status === "??" || (status.includes("A") && !status.includes("U")))
    return { mark: "N", label: tr("Novo"), tone: "new" };
  if (status.includes("U") || status === "DD" || status === "AA")
    return { mark: "!", label: tr("Conflito"), tone: "conflict" };
  if (status.includes("D"))
    return { mark: "E", label: tr("Excluído"), tone: "gone" };
  return { mark: "M", label: tr("Modificado"), tone: "changed" };
}
