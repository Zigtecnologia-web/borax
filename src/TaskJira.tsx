import { tr, trm } from "./i18n";
import {
  Check,
  Download,
  LoaderCircle,
  Search,
  CircleAlert,
  ChevronRight,
} from "lucide-react";
import { Logo } from "./mcp/Logo";
import { people, peoplePhotos, JiraPhotos } from "./JiraPeople";
import { SubtaskForm } from "./JiraWorkflow";
import { useEffect, useState, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import type { Body, Task } from "./Tasks";
import type { ChatPosition } from "./Chat";

export type JiraCategory = "" | "new" | "indeterminate" | "done";
export type Jira = {
  server: number;
  account: string;
  cloud: string;
  issue: string;
  key: string;
  status: string;
  completed: boolean;
  kind: string;
  category?: JiraCategory;
  assignee: string;
  avatar?: string;
  reporter?: string;
  reporterAvatar?: string;
  parent: string;
  /** Épico ao qual a demanda pertence, pela chave e pelo título. */
  epic?: string;
  epicName?: string;
  subtask: boolean;
  children: string[];
  url: string;
  updated: string;
  synced: string;
};
type Agent = ChatPosition["agent"];
type Tool = {
  agent?: Agent;
  id: number;
  server: string;
  key: string;
  kind: string;
  schema?: { properties?: Record<string, unknown> };
};
type Site = { id: string; url: string };
type Row = Record<string, unknown>;
function obj(v: unknown): Row {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error(tr("Resposta inesperada do Jira."));
  return v as Row;
}
function str(v: unknown, field = tr("campo obrigatório")) {
  if (typeof v !== "string" || !v.trim())
    throw Error(tr("O Jira não retornou {0}.", field));
  return v;
}
function array(v: unknown) {
  if (!Array.isArray(v)) throw Error(tr("Lista ausente na resposta do Jira."));
  return v.map(obj);
}
export function decode(v: unknown) {
  const r = obj(v);
  if (r.isError) throw Error(tr("Operação recusada pelo Jira."));
  let payload: unknown = r.structuredContent;
  if (payload == null) {
    const text = str(
      array(r.content).find((p) => p.type === "text")?.text,
      tr("o conteúdo da resposta MCP"),
    );
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      throw Error(tr("O conector não devolveu JSON estruturado."));
    }
  }
  // O MCP Atlassian v2 envolve a resposta em data, inclusive nos blocos de texto.
  if (
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    "data" in payload
  ) {
    const envelope = obj(payload);
    if (envelope.error || envelope.data == null)
      throw Error(tr("O Jira não retornou dados para esta operação."));
    return envelope.data;
  }
  return payload;
}
export function jiraAccount(value: unknown) {
  const u = obj(value);
  const id = str(
    u.account_id ?? u.accountId,
    tr("o identificador da conta (accountId)"),
  );
  return { id, name: String(u.name ?? u.displayName ?? id) };
}
export function jiraSites(value: unknown) {
  const resources = Array.isArray(value) ? value : obj(value).resources;
  if (!Array.isArray(resources))
    throw Error(tr("O Jira não retornou a lista de sites (resources)."));
  const sites = new Map<string, Site>();
  for (const r of array(resources)) {
    const id = r.cloudId ?? r.id;
    if (typeof id !== "string" || !id.trim() || typeof r.url !== "string")
      continue;
    try {
      const url = new URL(r.url);
      if (url.protocol === "https:" && !url.username && !url.password)
        sites.set(id, { id, url: url.origin });
    } catch {
      continue;
    }
  }
  return [...sites.values()];
}
function description(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  const node = obj(v);
  if (typeof node.text === "string") return node.text;
  return Array.isArray(node.content)
    ? node.content.map(description).join(node.type === "paragraph" ? "" : "\n")
    : "";
}
export function jiraDone(status: Row) {
  const category = status.statusCategory;
  if (!category || typeof category !== "object") return false;
  const c = obj(category);
  if (c.key) return c.key === "done";
  if (c.id != null) return String(c.id) === "3";
  return /^(done|conclu[ií]d[ao]s?|itens concluídos|finalizad[ao]s?|concluído[s]?)$/i.test(
    String(c.name).trim(),
  );
}
/** Categoria oficial do status: pendente, em andamento ou concluído. */
export function jiraCategory(status: Row): JiraCategory {
  const raw = status.statusCategory;
  if (jiraDone(status)) return "done";
  if (!raw || typeof raw !== "object") return "";
  const c = obj(raw);
  if (c.key === "new" || c.key === "indeterminate") return c.key;
  if (c.id != null) {
    const id = String(c.id);
    if (id === "2") return "new";
    if (id === "4") return "indeterminate";
  }
  return "";
}
function fieldName(value: unknown, field = "name") {
  return value &&
    typeof value === "object" &&
    typeof obj(value)[field] === "string"
    ? String(obj(value)[field])
    : "";
}
/** Épico pai: o campo parent com tipo de nível 1 (Epic). */
function epicOf(f: Row) {
  const p = f.parent;
  if (!p || typeof p !== "object") return { epic: "", epicName: "" };
  const parent = obj(p);
  const pf =
    parent.fields && typeof parent.fields === "object"
      ? obj(parent.fields)
      : {};
  const type =
    pf.issuetype && typeof pf.issuetype === "object" ? obj(pf.issuetype) : {};
  const key = typeof parent.key === "string" ? parent.key : "";
  const epic =
    /^[A-Z][A-Z0-9_]*-\d+$/i.test(key) &&
    (type.hierarchyLevel === 1 ||
      /^(epic|épico|epico)$/i.test(fieldName(type)));
  return epic
    ? {
        epic: key,
        epicName:
          typeof pf.summary === "string" ? pf.summary.slice(0, 512) : "",
      }
    : { epic: "", epicName: "" };
}
export function fromIssue(
  r: Row,
  site: Site,
  server: number,
  account: string,
  old?: Body,
): Body {
  const f = obj(r.fields),
    key = str(r.key, tr("a chave da demanda"));
  if (!/^[A-Z][A-Z0-9_]*-\d+$/i.test(key))
    throw Error(tr("Chave de demanda inválida."));
  const completed = jiraDone(obj(f.status));
  const subtask =
    !!f.issuetype &&
    (obj(f.issuetype).subtask === true ||
      obj(f.issuetype).hierarchyLevel === -1 ||
      /^(subtask|sub-task|subtarefa|sub-tarefa)$/i.test(
        fieldName(f.issuetype),
      ));
  return {
    title: str(f.summary, tr("o título")),
    notes: description(f.description),
    due: f.duedate ? str(f.duedate) : "",
    done: completed,
    planned: old?.planned ?? "",
    steps: old?.steps ?? [],
    jira: {
      server,
      account,
      cloud: site.id,
      key,
      issue:
        typeof r.id === "number" && Number.isSafeInteger(r.id) && r.id > 0
          ? String(r.id)
          : str(r.id, tr("o identificador da demanda")),
      url: site.url + "/browse/" + key,
      completed,
      subtask,
      kind: fieldName(f.issuetype),
      category: jiraCategory(obj(f.status)),
      ...people(f),
      parent: subtask ? fieldName(f.parent, "key") : "",
      ...epicOf(f),
      children: Array.isArray(f.subtasks)
        ? f.subtasks.map((v) => fieldName(v, "key")).filter(Boolean)
        : [],
      status: str(obj(f.status).name, tr("o nome do status")),
      updated: str(f.updated, tr("a data de atualização")),
      synced: new Date().toISOString(),
    },
  };
}
type JiraProject = { key: string; name: string };
const validKey = /^[A-Z][A-Z0-9_]{0,49}$/;
export function projectPage(payload: unknown, offset: number) {
  const data = obj(payload);
  const values = array(data.values ?? data.projects);
  if (data.startAt != null && data.startAt !== offset)
    throw Error(tr("O Jira retornou uma página fora de ordem."));
  const items = values.map((row) => {
    const key = str(row.key, tr("a sigla do projeto"));
    if (!validKey.test(key))
      throw Error(tr("O Jira retornou uma sigla de projeto inválida."));
    return { key, name: str(row.name, tr("o nome do projeto")) };
  });
  const end = offset + values.length;
  const more =
    data.isLast === false ||
    (data.isLast == null && typeof data.total === "number" && end < data.total);
  if (more && !items.length)
    throw Error(tr("A página de projetos está incompleta. Tente novamente."));
  return { items, next: more ? end : null };
}
export function filterProjects(items: JiraProject[], query: string) {
  const normalize = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = normalize(query.trim());
  return items.filter((p) => normalize(p.name + " " + p.key).includes(q));
}
const search = "searchJiraIssuesUsingJql",
  identity = "atlassianUserInfo",
  sitesTool = "getAccessibleAtlassianResources",
  read = "getJiraIssue",
  transitions = "getTransitionsForJiraIssue",
  create = "createJiraIssue",
  move = "transitionJiraIssue";
const fields = [
  "issuetype",
  "parent",
  "subtasks",
  "assignee",
  "reporter",
  "summary",
  "description",
  "duedate",
  "status",
  "updated",
];

// Alguns clientes recebem os campos REST em content e o cursor em
// structuredContent. Usar apenas representações da mesma resposta MCP.
function decodeRead(key: string, value: unknown) {
  const payload = decode(value);
  if (key !== search) return payload;
  const response = obj(value);
  if (response.structuredContent == null || !Array.isArray(response.content))
    return payload;
  const page = obj(payload);
  if (page.error || page.errors || Array.isArray(page.issues)) return page;
  const connection = page.issues == null ? undefined : obj(page.issues);
  if (
    Array.isArray(connection?.nodes) &&
    connection.nodes.every(
      (node) =>
        node?.fields?.updated &&
        node?.fields?.status?.name &&
        node?.fields?.summary,
    )
  )
    return page;
  for (const block of response.content) {
    if (block?.type !== "text" || typeof block.text !== "string") continue;
    let details: Row;
    try {
      details = obj(decode({ content: [block] }));
    } catch {
      continue;
    }
    if (!Array.isArray(details.issues) || details.error || details.errors)
      continue;
    if (!connection) return details;
    if (!Array.isArray(connection.nodes)) continue;
    // Uma prévia textual truncada não pode substituir a página completa.
    const rows = details.issues;
    if (
      rows.length !== connection.nodes.length ||
      !rows.every((row) => row?.fields)
    )
      continue;
    const keys = new Set(rows.map((row) => row.key));
    if (connection.nodes.some((node) => node?.key && !keys.has(node.key)))
      continue;
    return { ...details, ...page, issues: { ...connection, nodes: rows } };
  }
  return page;
}

function issueList(payload: unknown) {
  const page = obj(payload);
  if (page.error || page.errors)
    throw Error(tr("O Jira recusou a busca de tarefas."));
  const connection =
    Array.isArray(page.issues) || !page.issues ? undefined : obj(page.issues);
  const rows = connection ? connection.nodes : page.issues;
  if (!Array.isArray(rows)) {
    throw Error(
      tr(
        "A busca do Jira não retornou uma lista de tarefas reconhecida. A lista anterior foi preservada.",
      ),
    );
  }
  const metadata = connection?.pageInfo ?? page.pageInfo;
  const info = metadata == null ? undefined : obj(metadata);
  if (info && typeof info.hasNextPage !== "boolean")
    throw Error(tr("O Jira retornou uma paginação inválida."));
  const last = info ? !info.hasNextPage : page.isLast;
  const cursor = info?.endCursor ?? page.nextPageToken;
  const token = last === true || typeof cursor !== "string" ? "" : cursor;
  if (last === false && !token.trim())
    throw Error(tr("O Jira não enviou a próxima página. Tente novamente."));
  return {
    rows: array(rows).map((row) => {
      if (!connection || row.fields) return row;
      // Os nós compactos podem trazer os campos diretamente no item.
      return {
        id: row.issueId ?? row.id,
        key: row.key ?? row.issueKey,
        fields: {
          ...row,
          updated: row.updated ?? row.updatedAt,
          status:
            typeof row.status === "string" ? { name: row.status } : row.status,
        },
      };
    }),
    token,
  };
}

/** Lê uma página da busca. Itens malformados são ignorados e informados pela chave. */
export function issuePage(
  payload: unknown,
  site: Site,
  server: number,
  account: string,
) {
  const { rows, token } = issueList(payload);
  const items: { body: Body; fields: Row }[] = [];
  const skipped: string[] = [];
  for (const row of rows) {
    try {
      items.push({
        body: fromIssue(row, site, server, account),
        fields: obj(row.fields),
      });
    } catch {
      skipped.push(
        typeof row.key === "string" && /^[A-Z][A-Z0-9_]*-\d+$/i.test(row.key)
          ? row.key
          : tr("item sem chave"),
      );
    }
  }
  return { items, skipped, token };
}
const agents: Agent[] = ["claude", "codex"];
async function discoverJira(
  project: number,
  agent: Agent,
  native: boolean,
  probe = false,
) {
  const rows = native
    ? await invoke<Tool[]>("jira_agent_tools", {
        project,
        agent,
        background: false,
        probe,
      })
    : await invoke<Tool[]>("mcp_chat", { project, agent });
  return rows
    .filter((t) => t.kind === "tools" && (native ? t.id < 0 : t.id > 0))
    .map((t) => ({ ...t, agent }));
}

function jiraCandidates(tools: Tool[], issue?: Jira | null) {
  return tools.filter(
    (t) =>
      t.key === (issue ? read : search) &&
      (!issue || issue.server === t.id) &&
      [identity, sitesTool].every((key) =>
        tools.some(
          (x) => x.agent === t.agent && x.id === t.id && x.key === key,
        ),
      ),
  );
}

// Consultar primeiro o catálogo local evita iniciar os CLIs sem necessidade.
export async function jiraAvailable(project: number, live: () => boolean) {
  const check = async (agent: Agent, native: boolean) => {
    const tools = await discoverJira(project, agent, native, true).catch(
      () => [],
    );
    return jiraCandidates(tools).length > 0;
  };
  if (
    (await Promise.all(agents.map((agent) => check(agent, false)))).some(
      Boolean,
    )
  )
    return true;
  if (!live()) return false;
  // Um agente indisponível não atrasa a confirmação do outro.
  return Promise.any(
    agents.map(async (agent) => {
      if (await check(agent, true)) return true;
      throw Error(tr("Jira indisponível"));
    }),
  ).catch(() => false);
}

// Mantém o resultado no app mesmo quando a Central está fechada.
export function useJiraAvailability(
  project: number | undefined,
  active: boolean,
) {
  const [available, setAvailable] = useState<number>();
  const [revision, bump] = useState(0);
  const checked = useRef(false);
  const recheck = () => bump((n) => n + 1);
  useEffect(() => {
    checked.current = false;
    setAvailable(undefined);
    if (!project) return;
    const sub = listen("mcp-change", recheck);
    return () => {
      void sub.then((stop) => stop()).catch(() => {});
    };
  }, [project]);
  useEffect(() => {
    // Entrar em Tarefas durante a sondagem inicial aproveita a mesma consulta.
    if (active && checked.current) recheck();
  }, [active]);
  useEffect(() => {
    if (!project) return;
    checked.current = false;
    let live = true;
    const timer = setTimeout(() => {
      void jiraAvailable(project, () => live).then((found) => {
        if (!live) return;
        checked.current = true;
        setAvailable(found ? project : undefined);
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [project, revision]);
  return { available: !!project && available === project, recheck };
}

function jiraTools(project: number, binding: JiraBinding, background: boolean) {
  const { agent, server } = binding;
  return server < 0
    ? invoke<Tool[]>("jira_agent_tools", { project, agent, background })
    : invoke<Tool[]>("mcp_chat", { project, agent });
}
export const issueFields = fields;
export async function jiraRead(
  binding: JiraBinding,
  project: number,
  key: string,
  args: Row,
  background: boolean,
) {
  return decodeRead(
    key,
    await invoke("jira_read", {
      background,
      op: {
        id: binding.server,
        project,
        agent: binding.agent,
        kind: "tools",
        key,
        args,
      },
    }),
  );
}
const views = new Map<string, Promise<boolean>>();
/** Consulta só leitura com a mesma visão e campos da sincronização. */
export async function searchIssues(
  binding: JiraBinding,
  project: number,
  jql: string,
  options: {
    token?: string;
    size?: number;
    background: boolean;
    fields?: string[];
  },
) {
  const cache = [project, binding.server, binding.agent].join(":");
  let full = views.get(cache);
  if (!full) {
    // Só memoriza quando a busca está no catálogo. Antes de o servidor conectar o catálogo vem vazio,
    // e memorizar "sem view" deixaria a busca na visão compacta, sem accountId, até reiniciar.
    const job = jiraTools(project, binding, options.background).then(
      (tools) => {
        const tool = tools.find(
          (t) =>
            t.id === binding.server && t.kind === "tools" && t.key === search,
        );
        if (!tool && views.get(cache) === job) views.delete(cache);
        return !!tool?.schema?.properties?.view;
      },
    );
    job.catch(() => {
      if (views.get(cache) === job) views.delete(cache);
    });
    views.set(cache, job);
    full = job;
  }
  const page = await jiraRead(
    binding,
    project,
    search,
    {
      cloudId: binding.cloud,
      jql,
      ...((await full) ? { view: "full" } : {}),
      fields: options.fields ?? fields,
      maxResults: options.size ?? 25,
      ...(options.token ? { nextPageToken: options.token } : {}),
    },
    options.background,
  );
  return issuePage(
    page,
    { id: binding.cloud, url: binding.url },
    binding.server,
    binding.account,
  );
}
/** Fotos por accountId pelo getPeopleInfo, quando o servidor oferece a ferramenta. A busca v2 não traz avatarUrls. */
export async function photosOf(
  binding: JiraBinding,
  project: number,
  ids: string[],
  background: boolean,
) {
  const found = new Map<string, string>();
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    const known = photoCache.get(id);
    if (known !== undefined) {
      if (known) found.set(id, known);
    } else missing.push(id);
  }
  if (!missing.length) return found;
  const tools = await jiraTools(project, binding, background).catch(
    () => [] as Tool[],
  );
  if (
    !tools.some(
      (t) =>
        t.id === binding.server &&
        t.kind === "tools" &&
        t.key === "getPeopleInfo",
    )
  )
    return found;
  const fetched = await peoplePhotos(missing, (identifier) =>
    jiraRead(
      binding,
      project,
      "getPeopleInfo",
      { cloudId: binding.cloud, identifier },
      background,
    ),
  );
  for (const id of missing) {
    // Sem foto também fica memorizado, para não consultar de novo a cada página.
    if (photoCache.size >= 512)
      photoCache.delete(photoCache.keys().next().value!);
    photoCache.set(id, fetched.get(id) ?? "");
    const url = fetched.get(id);
    if (url) found.set(id, url);
  }
  return found;
}
const photoCache = new Map<string, string>();
/** Registra fotos já conhecidas, como as da faixa de pessoas. */
export function knownPhoto(id: string, url: string) {
  if (url) photoCache.set(id, url);
}
/** Completa as fotos de responsável e relator nas demandas que vieram sem elas. */
export async function fillPhotos(
  binding: JiraBinding,
  project: number,
  items: { body: Body; fields: Row }[],
  background: boolean,
) {
  const wanted: {
    jira: Jira;
    field: "avatar" | "reporterAvatar";
    id: string;
  }[] = [];
  for (const { body, fields: f } of items) {
    const j = body.jira!;
    for (const role of ["assignee", "reporter"] as const) {
      const field = role === "reporter" ? "reporterAvatar" : "avatar";
      const raw = f[role];
      const id =
        raw && typeof raw === "object" ? (raw as Row).accountId : undefined;
      if (
        j[role] &&
        !j[field] &&
        typeof id === "string" &&
        /^[a-zA-Z0-9:_-]{1,128}$/.test(id)
      )
        wanted.push({ jira: j, field, id });
    }
  }
  if (!wanted.length) return false;
  const found = await photosOf(
    binding,
    project,
    wanted.map((w) => w.id),
    background,
  ).catch(() => new Map<string, string>());
  let changed = false;
  for (const w of wanted) {
    const url = found.get(w.id);
    if (url) {
      w.jira[w.field] = url;
      changed = true;
    }
  }
  return changed;
}
export type JiraBinding = {
  server: number;
  agent: ChatPosition["agent"];
  cloud: string;
  account: string;
  url: string;
  name: string;
  code: string;
  synced: string;
};
const ongoing = new Map<
  number,
  Promise<{ binding: JiraBinding | null; count: number; skipped: string[] }>
>();
export function syncJira(
  project: number,
  config?: JiraBinding,
  background = true,
  active = () => true,
  progress: (message: string) => void = () => {},
) {
  const pending = ongoing.get(project);
  if (pending && !config) return pending;
  const job = async () => {
    if (pending) {
      progress(tr("Aguardando a sincronização anterior…"));
      await pending.catch(() => {});
    }
    progress(tr("Conferindo sua conta…"));
    const previous = await invoke<JiraBinding | null>("jira_binding", {
      project,
    });
    const binding = config ?? previous;
    if (!binding) return { binding: null, count: 0, skipped: [] };
    const { code, cloud, account, server, url } = binding;
    if (!validKey.test(code)) throw Error(tr("Projeto Jira inválido."));
    const queryTool = async (key: string, args: Row = {}) => {
      if (!active()) throw Error(tr("Consulta cancelada."));
      return jiraRead(binding, project, key, args, background);
    };
    async function verify() {
      if (jiraAccount(await queryTool(identity)).id !== account)
        throw Error(tr("A conta Jira mudou. Confira o vínculo do projeto."));
    }
    await verify();
    const catalog = (await jiraTools(project, binding, background)).filter(
      (t) => t.id === server && t.kind === "tools",
    );
    const full = catalog.some(
      (t) => t.key === search && t.schema?.properties?.view,
    );
    const photos = new JiraPhotos();
    const items = new Map<string, Body>();
    const skipped = new Set<string>();
    let pageSize = 25;
    async function collect(jql: string, related = false) {
      const seen = new Set<string>();
      let token = "";
      do {
        if (seen.has(token) || seen.size >= 200)
          throw Error(
            tr(
              "O Jira não concluiu a paginação. A lista anterior foi preservada.",
            ),
          );
        seen.add(token);
        const stage = related
          ? tr("Buscando tarefas relacionadas")
          : tr("Buscando suas tarefas");
        progress(
          stage + (items.size ? tr(" · {0} encontradas", items.size) : "…"),
        );
        let payload: unknown;
        for (;;) {
          try {
            payload = await queryTool(search, {
              cloudId: cloud,
              jql,
              ...(full ? { view: "full" } : {}),
              fields,
              maxResults: pageSize,
              ...(token ? { nextPageToken: token } : {}),
            });
            break;
          } catch (error) {
            // Repetir apenas leituras rejeitadas pelo tamanho da resposta.
            if (
              pageSize === 1 ||
              !/Resposta Jira muito grande|Resposta excede o limite/.test(
                trm(String(error)),
              )
            )
              throw error;
            pageSize = Math.max(1, Math.floor(pageSize / 2));
            progress(tr("Buscando em lotes menores…"));
          }
        }
        const page = issuePage(payload, { id: cloud, url }, server, account);
        for (const { body, fields: raw } of page.items) {
          photos.collect(body.jira!, raw);
          items.set(body.jira!.issue, body);
        }
        page.skipped.forEach((k) => skipped.add(k));
        token = page.token;
      } while (token);
    }
    const prefix = 'project = "' + code + '" AND ';
    await collect(
      prefix +
        "(assignee = currentUser() OR reporter = currentUser()) AND statusCategory != Done ORDER BY updated DESC",
    );
    if (!items.size && skipped.size)
      throw Error(
        tr(
          "O Jira devolveu tarefas sem os campos necessários. Confira as permissões de leitura da conexão.",
        ),
      );
    const assigned = new Set([...items.values()].map((b) => b.jira!.key));
    // Reconcile previously imported issues, including those just closed or reassigned.
    const known = await invoke<Task[]>("list_tasks", { project });
    const fetched = new Set<string>();
    const pendingKeys = new Set<string>();
    function queue(k: string) {
      if (
        k.startsWith(code + "-") &&
        /^[A-Z][A-Z0-9_]*-\d+$/.test(k) &&
        !fetched.has(k)
      )
        pendingKeys.add(k);
    }
    for (const {
      body: { jira: j },
    } of known) {
      if (
        j &&
        (j.server === server ||
          ((j.server < 0 || server < 0) &&
            j.server === previous?.server &&
            previous.code === code &&
            previous.url === url)) &&
        j.cloud === cloud &&
        j.account === account
      )
        queue(j.key);
    }
    for (let pass = 0; pass < 3; pass++) {
      for (const body of items.values()) {
        const j = body.jira!;
        fetched.add(j.key);
        pendingKeys.delete(j.key);
        queue(j.parent);
        j.children.forEach(queue);
      }
      const keys = [...pendingKeys];
      if (!keys.length) break;
      if (keys.length > 5000) throw Error(tr("Limite de demandas excedido."));
      pendingKeys.clear();
      for (let i = 0; i < keys.length; i += 50) {
        const batch = keys.slice(i, i + 50);
        batch.forEach((k) => fetched.add(k));
        await collect(
          prefix +
            "key in (" +
            batch.map((k) => '"' + k + '"').join(",") +
            ") ORDER BY key ASC",
          true,
        );
      }
    }
    const byKey = new Map(
      [...items.values()].map((v) => [v.jira!.key, v.jira!]),
    );
    for (const body of items.values()) {
      const parent = body.jira!;
      for (const key of parent.children) {
        const child = byKey.get(key);
        if (child && !child.parent) {
          child.parent = parent.key;
          child.subtask = true;
        }
        if (child && !child.epic && parent.epic) {
          child.epic = parent.epic;
          child.epicName = parent.epicName;
        }
      }
    }
    if (catalog.some((t) => t.key === "getPeopleInfo")) {
      progress(tr("Carregando fotos da equipe…"));
      await photos.fill((identifier) =>
        queryTool("getPeopleInfo", { cloudId: cloud, identifier }),
      );
    }
    progress(tr("Confirmando a conta do Jira…"));
    await verify();
    if (!active()) throw Error(tr("Consulta cancelada."));
    const updated = { ...binding, synced: new Date().toISOString() };
    progress(tr("Salvando tarefas no BÓRAX…"));
    const refused = await invoke<string[] | null>("jira_apply", {
      project,
      previous: previous ?? null,
      binding: updated,
      items: [...items.values()],
    });
    for (const key of refused ?? []) {
      skipped.add(key);
      assigned.delete(key);
    }
    return { binding: updated, count: assigned.size, skipped: [...skipped] };
  };
  const promise = job().finally(() => {
    if (ongoing.get(project) === promise) ongoing.delete(project);
  });
  ongoing.set(project, promise);
  return promise;
}
export function JiraPanel({
  project,
  linked,
  onLinked,
  onRemote,
  task,
  save,
  preferred,
}: {
  project: number;
  linked?: JiraBinding | null;
  onRemote: () => Promise<void>;
  onLinked: (binding: JiraBinding, count: number, skipped: string[]) => void;
  task?: Task;
  save: (b: Body, t?: Task) => Promise<number>;
  preferred: ChatPosition["agent"];
}) {
  const j = task?.body.jira;
  const [localProfile, profile] = useState(linked?.agent ?? preferred),
    [tools, catalog] = useState<Tool[]>([]),
    [checking, setChecking] = useState(true),
    [failures, report] = useState<string[]>([]),
    [server, select] = useState(j?.server ?? linked?.server ?? 0),
    [sites, list] = useState<Site[]>([]),
    [cloud, choose] = useState(j?.cloud ?? ""),
    [account, identify] = useState(""),
    [name, label] = useState(""),
    [code, edit] = useState(j?.key.split("-")[0] ?? ""),
    [projects, setProjects] = useState<JiraProject[]>([]),
    [query, filter] = useState(""),
    [offset, setOffset] = useState<number | null>(null),
    [loaded, setLoaded] = useState(false),
    [options, offer] = useState<Row[]>([]),
    [draft, write] = useState(""),
    [target, to] = useState(""),
    [busy, lock] = useState(false),
    [notice, tell] = useState(""),
    [ready, allow] = useState(false);
  const [stage, setStage] = useState("");
  const [attempt, retry] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const started = useRef(false);
  const manual = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    let live = true;
    setChecking(true);
    report([]);
    catalog([]);
    async function discover(agent: Agent, native: boolean) {
      try {
        const found = await discoverJira(project, agent, native);
        if (!live) return;
        catalog((old) => [...old, ...found]);
      } catch (e) {
        if (live) report((old) => [...new Set([...old, trm(String(e))])]);
      }
    }
    void Promise.all(
      agents.flatMap((a) => [
        ...(!j || j.server > 0 ? [discover(a, false)] : []),
        ...(!j || j.server < 0 ? [discover(a, true)] : []),
      ]),
    ).then(() => {
      if (live) setChecking(false);
    });
    return () => {
      live = false;
      alive.current = false;
    };
  }, [project, j?.server, attempt]);
  const candidates = jiraCandidates(tools, j);
  const servers = candidates.filter(
    (t) => t.id < 0 || t.agent === localProfile,
  );
  const selected = servers.find((t) => t.id === server);
  const agent = selected?.agent ?? localProfile;
  useEffect(() => {
    if (checking || manual.current || !candidates.length || selected) return;
    if (server && !j) select(0);
    const local =
      candidates.find((t) => t.id === server && t.id > 0) ??
      candidates.find((t) => t.id > 0 && t.agent === localProfile) ??
      candidates.find((t) => t.id > 0);
    if (local?.agent) profile(local.agent);
    if (new Set(candidates.map((t) => t.id)).size === 1)
      select(candidates[0].id);
  }, [checking, server, tools, localProfile]);
  const site = sites.find((s) => s.id === cloud);
  const has = (key: string) =>
    tools.some((t) => t.agent === agent && t.id === server && t.key === key);
  async function run(
    fn: () => Promise<void>,
    message = tr("Consultando o Jira…"),
  ) {
    if (busy) return;
    lock(true);
    setStage(message);
    tell("");
    try {
      await fn();
    } catch (e) {
      tell(
        (e instanceof Error ? e.message : trm(String(e))) ||
          tr("A consulta falhou. Tente novamente."),
      );
    } finally {
      lock(false);
    }
  }
  async function call(key: string, args: Row = {}) {
    if (!alive.current || !has(key))
      throw Error(
        tr("Ferramenta indisponível. Confira a conexão MCP do projeto."),
      );
    const writeAction = key === comment || key === move || key === create;
    const res = await invoke<unknown>(
      writeAction ? "mcp_execute" : "jira_read",
      {
        ...(!writeAction ? { background: false } : {}),
        op: { project, id: server, agent, kind: "tools", key, args },
      },
    );
    if (!alive.current) throw Error(tr("Consulta cancelada."));
    return decode(res);
  }
  async function who() {
    const u = jiraAccount(await call(identity));
    const { id } = u;
    if ((account && account !== id) || (j && j.account !== id))
      throw Error(tr("Conta diferente da vinculada. Confira a conexão."));
    return u;
  }
  const properties = (k: string) =>
    tools.find((t) => t.agent === agent && t.id === server && t.key === k)
      ?.schema?.properties ?? {};
  const comment = has("addOrEditJiraIssueComment")
    ? "addOrEditJiraIssueComment"
    : "addCommentToJiraIssue";
  const projectTool = [
    "listJiraProjects",
    "getVisibleJiraProjects",
    "executeRead",
  ].find(has);
  const visible = filterProjects(projects, query);
  function selectProject(key: string) {
    edit(key);

    tell("");
  }
  function clearProjects() {
    selectProject("");
    filter("");
    setProjects([]);
    setLoaded(false);
    setOffset(null);
  }
  async function loadProjects(
    cloudId: string,
    startAt = 0,
    checkAccount = true,
  ) {
    if (j || !projectTool) return;
    if (checkAccount) await who();
    setStage(tr("Carregando projetos…"));
    const inputs = { startAt, maxResults: 50 };
    const result = await call(
      projectTool,
      projectTool === "executeRead"
        ? { cloudId, name: "listJiraProjects", inputs }
        : { cloudId, ...inputs },
    );
    const page = projectPage(result, startAt);
    const merged = new Map((startAt ? projects : []).map((p) => [p.key, p]));
    for (const item of page.items) merged.set(item.key, item);
    if (startAt && merged.size === projects.length)
      throw Error(tr("O Jira repetiu a página de projetos."));
    setProjects(
      [...merged.values()].sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      ),
    );
    setOffset(page.next);
    setLoaded(true);
  }
  async function connect() {
    setStage(tr("Conferindo sua conta…"));
    const u = await who();
    setStage(tr("Procurando sites Jira…"));
    const all = jiraSites(await call(sitesTool)).filter(
      (s) =>
        s.url.startsWith("https://") &&
        (!j || (s.id === j.cloud && s.url === new URL(j.url).origin)),
    );
    if (!all.length) throw Error(tr("Nenhum site compatível com esta conta."));
    identify(u.id);
    label(u.name);
    list(all);
    const initial =
      all.find((s) => s.id === linked?.cloud) ??
      (all.length === 1 ? all[0] : undefined);
    choose(initial?.id ?? "");
    if (initial) await loadProjects(initial.id, 0, false);
  }
  async function linkProject() {
    if (!site || !validKey.test(code))
      throw Error(tr("Escolha um projeto do Jira."));
    const item = projects.find((p) => p.key === code);
    if (projectTool && !item)
      throw Error(tr("Selecione um projeto disponível."));
    const { binding, count, skipped } = await syncJira(
      project,
      {
        server,
        agent,
        cloud,
        account,
        url: site.url,
        name: item?.name ?? code,
        code,
        synced: "",
      },
      false,
      () => alive.current,
      (message) => {
        if (alive.current) setStage(message);
      },
    );
    if (alive.current && binding) onLinked(binding, count, skipped);
  }
  async function refresh() {
    if (!j || !site) throw Error(tr("Selecione a instância vinculada."));
    await who();
    const v = obj(
      await call(read, {
        cloudId: cloud,
        issueIdOrKey: j.issue,
        fields,
        ...(properties(read).view ? { view: "full" } : {}),
      }),
    );
    if (v.id !== j.issue || v.key !== j.key)
      throw Error(tr("A demanda mudou. Importe novamente."));
    const body = fromIssue(v, site, server, account, task?.body);
    if (has("getPeopleInfo")) {
      const photos = new JiraPhotos();
      photos.collect(body.jira!, obj(v.fields));
      await photos.fill((identifier) =>
        call("getPeopleInfo", { cloudId: cloud, identifier }),
      );
    }
    return body;
  }
  async function inspect() {
    allow(false);
    to("");
    offer([]);
    const b = await refresh();
    await save(b, task);
    allow(true);
    tell(tr("Demanda atualizada. Confira os dados antes de publicar."));
    if (has(move)) {
      const key = [transitions, "listJiraIssueTransitions", "executeRead"].find(
        has,
      );
      if (key) {
        try {
          const name = "listJiraIssueTransitions",
            inputs = { issueIdOrKey: j!.key };
          const data = await call(
            key,
            key === "executeRead"
              ? { cloudId: cloud, name, inputs }
              : { cloudId: cloud, ...inputs },
          );
          const choices = array(
            Array.isArray(data) ? data : obj(data).transitions,
          );
          offer(choices.filter((o) => o.id != null));
          if (!choices.length)
            tell(tr("Nenhuma transição disponível neste status."));
        } catch {
          tell(
            tr(
              "Não foi possível consultar as transições disponíveis. Confira as permissões MCP.",
            ),
          );
        }
      } else
        tell(tr("O conector não disponibilizou a consulta de transições."));
    }
  }
  async function publish(kind: string, argsOverride?: Row) {
    if (!j || !ready || !site)
      throw Error(tr("Atualize a demanda antes de publicar."));
    allow(false);
    const remote = await refresh();
    if (remote.jira?.updated !== j.updated || remote.jira.status !== j.status)
      throw Error(tr("A demanda mudou no Jira. Atualize e revise novamente."));
    const props = properties(kind);
    const args = argsOverride ?? {
      cloudId: cloud,
      issueIdOrKey: j.key,
      ...(kind === move
        ? "transitionId" in props
          ? { transitionId: target }
          : { transition: { id: target } }
        : "body" in props
          ? { body: draft.trim() }
          : { commentBody: draft.trim() }),
    };
    let result: Row;
    try {
      result = obj(await call(kind, args));
      if (
        result.success === false ||
        result.error ||
        result.errors ||
        result.errorMessages
      )
        throw Error();
    } catch {
      throw Error(
        tr(
          "Sem confirmação. Confira o histórico no Jira antes de tentar novamente.",
        ),
      );
    }
    if (kind === create) {
      const key =
        fieldName(result, "key") ||
        fieldName(result.issue, "key") ||
        fieldName(result, "issueKey");
      if (!key)
        throw Error(
          tr(
            "Sem chave de confirmação. Confira as subtarefas no Jira antes de repetir.",
          ),
        );
      tell(tr("Subtarefa {0} criada. Atualizando a lista…", key));
      await onRemote();
      tell(tr("Subtarefa {0} criada em {1}.", key, j.key));
    } else if (kind === move) {
      const updated = await refresh();
      await save(updated, task);
      tell(
        updated.jira?.status !== j.status
          ? tr("Status confirmado pelo Jira · {0}", updated.jira?.status)
          : tr(
              "A mudança ainda não foi confirmada pelo Jira. Confira antes de repetir.",
            ),
      );
    } else {
      if (!(result.id || result.success === true || result.comment))
        throw Error(tr("Confira o comentário no Jira antes de repetir."));
      tell(
        tr("Jira confirmou a operação. Atualize para consultar o resultado."),
      );
      write("");
    }
  }
  async function submitChild(args: Row) {
    if (busy) throw Error(tr("Há uma operação em andamento."));
    lock(true);
    tell("");
    try {
      await publish(create, args);
    } catch (e) {
      tell(
        tr("{0} Atualize a demanda para revisar o rascunho.", trm(String(e))),
      );
      throw e;
    } finally {
      lock(false);
    }
  }
  function reset() {
    clearProjects();
    list([]);

    identify("");
    label("");
    allow(false);
    tell("");
  }
  // Só a janela de importação inicia a leitura da conexão escolhida.
  useEffect(() => {
    if (
      j ||
      (checking && !manual.current && !linked) ||
      !selected ||
      started.current ||
      choosing ||
      busy
    )
      return;
    started.current = true;
    void run(connect);
  }, [checking, selected, choosing, busy, j, linked]);

  if (!j) {
    const options = [...new Map(candidates.map((t) => [t.id, t])).values()];
    const current = projects.find((p) => p.key === code);
    const canImport =
      !!site && validKey.test(code) && (!projectTool || !!current);
    const origin = (t: Tool) =>
      t.id > 0 ? tr("BÓRAX · {0}", t.server) : t.server;
    function chooseConnection(t: Tool, permission?: Agent) {
      manual.current = true;
      started.current = false;
      reset();
      select(t.id);
      profile(
        permission ??
          candidates.find((x) => x.id === t.id && x.agent === localProfile)
            ?.agent ??
          t.agent!,
      );
      setChoosing(false);
    }
    const profiles = candidates.filter((t) => t.id === server && server > 0);
    const canChange = options.length > 1 || profiles.length > 1;
    return (
      <div className="jiraImport">
        <header>
          <Logo names={["Jira"]} size={24} />
          <h2>{tr("Importar do Jira")}</h2>
        </header>
        <fieldset disabled={busy}>
          {!selected || choosing ? (
            <>
              {options.length > 0 && (
                <div className="jiraConnections">
                  <strong>{tr("Escolha a conexão")}</strong>
                  {options.map((t) => (
                    <button
                      key={t.id}
                      className="taskWide"
                      onClick={() => chooseConnection(t)}
                    >
                      {origin(t)}
                      <ChevronRight aria-hidden="true" />
                    </button>
                  ))}
                  {profiles.length > 1 && (
                    <label>
                      {tr("Permissões do BÓRAX")}
                      <select
                        value={localProfile}
                        onChange={(e) =>
                          selected &&
                          chooseConnection(selected, e.target.value as Agent)
                        }
                      >
                        <option value="claude">Claude Code</option>
                        <option value="codex">Codex</option>
                      </select>
                    </label>
                  )}
                </div>
              )}
              {checking ? (
                <p className="jiraWorking" role="status">
                  <LoaderCircle />
                  {tr("Procurando conexões com o Jira…")}
                </p>
              ) : (
                !options.length && (
                  <div className="jiraMissing">
                    <strong>{tr("Nenhum Jira disponível")}</strong>
                    <p>
                      {tr(
                        "Confira a conexão no BÓRAX, Claude Code ou Codex e permita consultar sua conta, sites e tarefas.",
                      )}
                    </p>
                    {!!failures.length && (
                      <details>
                        <summary>{tr("Ver detalhes")}</summary>
                        {failures.map((f) => (
                          <p key={f}>{f}</p>
                        ))}
                      </details>
                    )}
                    <button
                      className="taskWide"
                      onClick={() => {
                        setChecking(true);
                        retry((n) => n + 1);
                      }}
                    >
                      {tr("Buscar novamente")}
                    </button>
                  </div>
                )
              )}
            </>
          ) : (
            <>
              <div className="jiraAccount">
                <div>
                  <strong>
                    {name && name !== account ? name : origin(selected)}
                  </strong>
                  <small>
                    {name && name !== account ? origin(selected) : ""}
                    {site && sites.length === 1
                      ? (name && name !== account ? " · " : "") +
                        new URL(site.url).host
                      : ""}
                  </small>
                </div>
                {canChange && (
                  <button onClick={() => setChoosing(true)}>
                    {tr("Trocar")}
                  </button>
                )}
              </div>
              {sites.length > 1 && (
                <label>
                  {tr("Site Jira")}
                  <select
                    value={cloud}
                    onChange={(e) => {
                      const id = e.target.value;
                      clearProjects();
                      choose(id);
                      if (id) void run(() => loadProjects(id));
                    }}
                  >
                    <option value="" disabled>
                      {tr("Escolha um site")}
                    </option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {new URL(s.url).host}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {site &&
                (projectTool ? (
                  loaded && (
                    <div className="jiraProjects">
                      <label>
                        {tr("Escolha o projeto")}
                        <span className="jiraSearch">
                          <Search aria-hidden="true" />
                          <input
                            type="search"
                            placeholder={tr("Buscar por nome ou sigla")}
                            value={query}
                            onChange={(e) => {
                              filter(e.target.value);
                              selectProject("");
                            }}
                          />
                        </span>
                      </label>
                      <div role="group" aria-label={tr("Projetos disponíveis")}>
                        {visible.map((p) => (
                          <button
                            type="button"
                            key={p.key}
                            aria-pressed={code === p.key}
                            onClick={() => selectProject(p.key)}
                          >
                            <span>{p.name}</span>
                            <b>{p.key}</b>
                            {code === p.key ? (
                              <Check aria-hidden="true" />
                            ) : (
                              <i />
                            )}
                          </button>
                        ))}
                        {!visible.length && (
                          <p>
                            {projects.length
                              ? tr("Nenhum projeto encontrado.")
                              : tr("Nenhum projeto disponível neste site.")}
                          </p>
                        )}
                      </div>
                      {offset !== null && (
                        <button
                          className="taskWide"
                          onClick={() =>
                            void run(() => loadProjects(cloud, offset))
                          }
                        >
                          {tr("Carregar mais projetos")}
                        </button>
                      )}
                    </div>
                  )
                ) : (
                  <label>
                    {tr("Sigla do projeto Jira")}
                    <input
                      value={code}
                      placeholder={tr("Ex. APP")}
                      onChange={(e) =>
                        selectProject(e.target.value.trim().toUpperCase())
                      }
                    />
                  </label>
                ))}
            </>
          )}
        </fieldset>
        {selected && !choosing && (
          <footer>
            {notice && (
              <div className="jiraProblem" role="alert">
                <CircleAlert aria-hidden="true" />
                <div>
                  <strong>{stage.replace(/…$/, "")}</strong>
                  {trm(notice)}
                </div>
              </div>
            )}
            {busy ? (
              <div className="jiraWorking" role="status">
                <LoaderCircle aria-hidden="true" />
                {stage}
              </div>
            ) : site && (!projectTool || loaded) ? (
              <>
                <p>
                  {tr(
                    "Tarefas abertas que você criou ou que foram atribuídas a você.",
                  )}
                </p>
                <button
                  className="taskPrimary"
                  disabled={!canImport}
                  onClick={() =>
                    void run(linkProject, tr("Iniciando importação…"))
                  }
                >
                  <Download aria-hidden="true" />
                  {notice && canImport
                    ? tr("Tentar importar novamente")
                    : tr("Importar tarefas")}
                  {canImport && " · " + code}
                </button>
              </>
            ) : (
              notice && (
                <button
                  className="taskWide"
                  onClick={() =>
                    void run(site ? () => loadProjects(cloud) : connect)
                  }
                >
                  {tr("Tentar novamente")}
                </button>
              )
            )}
          </footer>
        )}
      </div>
    );
  }
  return (
    <>
      <h2>{tr("{0} · Jira", j.key)}</h2>
      <fieldset disabled={busy}>
        <label>
          {tr("Permissões MCP")}
          <select
            disabled={server < 0 && !!selected}
            value={agent}
            onChange={(e) => {
              manual.current = true;
              reset();
              select(j?.server ?? 0);
              profile(e.target.value as typeof agent);
            }}
          >
            <option value="claude">Claude Code</option>
            <option value="codex">Codex</option>
          </select>
        </label>
        {checking && (
          <p role="status">
            {tr("Procurando Jira no BÓRAX, Claude Code e Codex…")}
          </p>
        )}
        {!servers.length ? (
          !checking && (
            <p>
              {tr(
                "Nenhum Jira disponível neste perfil. Confira a conexão e as permissões em Conexões.",
              )}
              {failures.length > 0 &&
                " " + failures.map((text) => trm(text)).join(" ")}
            </p>
          )
        ) : (
          <>
            <label>
              {tr("Servidor")}
              <select
                value={server}
                onChange={(e) => {
                  manual.current = true;
                  reset();
                  select(Number(e.target.value));
                }}
              >
                <option value={0}>{tr("Selecione")}</option>
                {servers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id > 0 ? tr("BÓRAX · ") : ""}
                    {t.server}
                  </option>
                ))}
              </select>
            </label>
            {!site ? (
              <button
                className="taskWide"
                disabled={!selected}
                onClick={() => void run(connect)}
              >
                {tr("Consultar conta e sites")}
              </button>
            ) : (
              <>
                <p>{name === account ? account : name + " · " + account}</p>
                <select
                  aria-label={tr("Instância")}
                  value={cloud}
                  disabled={!!j}
                  onChange={(e) => {
                    const id = e.target.value;
                    clearProjects();
                    choose(id);
                    void run(() => loadProjects(id));
                  }}
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.url}
                    </option>
                  ))}
                </select>
                <p>
                  {task?.body.title} · {j.status}
                </p>
                <button className="taskWide" onClick={() => void run(inspect)}>
                  {tr("Atualizar demanda")}
                </button>
                {!j.subtask && !j.parent && has(create) && (
                  <div hidden={!ready}>
                    <SubtaskForm
                      key={j.key}
                      project={project}
                      jira={j}
                      session={task?.session ?? null}
                      props={properties(create)}
                      create={submitChild}
                    />
                  </div>
                )}
                {ready && has(comment) && (
                  <>
                    <label>
                      {tr("Comentário para {0}", j.key)}
                      <textarea
                        value={draft}
                        maxLength={2000}
                        onChange={(e) => write(e.target.value)}
                      />
                    </label>
                    <button
                      className="taskWide"
                      disabled={!draft.trim()}
                      onClick={() => void run(() => publish(comment))}
                    >
                      {tr("Revisar publicação do comentário")}
                    </button>
                  </>
                )}
                {ready && options.length > 0 && (
                  <>
                    <label>
                      {tr("Transição")}
                      <select
                        value={target}
                        onChange={(e) => to(e.target.value)}
                      >
                        <option value="">{tr("Selecione")}</option>
                        {options.map((o) => (
                          <option key={String(o.id)} value={String(o.id)}>
                            {fieldName(o.to) || String(o.name)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={!target}
                      className="taskWide"
                      onClick={() => void run(() => publish(move))}
                    >
                      {tr("Revisar mudança de status")}
                    </button>
                  </>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
      <p role="status">{busy ? tr("Aguardando MCP…") : notice}</p>
    </>
  );
}
