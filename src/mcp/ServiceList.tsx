import { tr, trm } from "../i18n";
import { RefreshIcon } from "../RefreshIcon";
import { useState } from "react";
import { Search, Unplug } from "lucide-react";
import { chatAccess, type Link } from "./Access";
import {
  agentIds,
  agentNames,
  originLabel,
  services,
  statusLabel,
  suspendedFor,
  type AgentId,
  type Connections,
  type Native,
} from "./Connections";
import { Logo } from "./Logo";
import type { Server } from "./McpManager";

// Estados das conexões (ADR 073), exibidos em abas por origem (ADR 074).
export type Tone = "ok" | "warn" | "idle" | "off";
export type State = {
  tone: Tone;
  label: string;
  agents?: AgentId[];
  connect?: boolean;
};
type Also = { agent: AgentId; entry: Native };
type Row = {
  key: string;
  label: string;
  names: string[];
  via: string;
  state: State;
  /** Nunca autorizado nos agentes: fica em "Disponíveis para conectar". */
  idle?: boolean;
  server?: number;
};

export function serverState(
  server: Server,
  project: number,
  link: Link | undefined,
  also: Also[],
): State {
  const { live } = server;
  if (project && !link)
    return { tone: "off", label: tr("Desativado no projeto") };
  if (live.status === "connecting")
    return { tone: "idle", label: tr("Conectando…") };
  if (live.status === "stopping")
    return { tone: "idle", label: tr("Desconectando…") };
  if (live.status === "error")
    return { tone: "warn", label: tr("Erro na conexão"), connect: true };
  if (live.status === "connected") {
    if (project && live.project !== project)
      return { tone: "idle", label: tr("Em outro projeto") };
    if (!project) return { tone: "ok", label: tr("Conectado") };
    const counts = chatAccess(live, project, link)?.counts;
    const agents = agentIds.filter((a) => counts?.[a]?.total);
    return agents.length
      ? { tone: "ok", label: tr("Conectado"), agents }
      : { tone: "warn", label: tr("Conectado · sem ferramentas liberadas") };
  }
  const via = also.find((x) => x.entry.status === "connected");
  if (via)
    return {
      tone: "ok",
      label: tr("Usando {0}", originLabel(via.agent, via.entry.origin)),
      agents: agentIds.filter((a) =>
        also.some((x) => x.agent === a && x.entry.status === "connected"),
      ),
      connect: true,
    };
  return { tone: "warn", label: tr("Não conectado"), connect: true };
}

// Três abas (ADR 074): BÓRAX, Claude e Codex. Cada aba lista só as conexões
// daquela origem, em cartões do mesmo tamanho com logo e nome.
export type Tab = "borax" | AgentId;
const tabs: Record<Tab, string> = {
  borax: "BÓRAX",
  claude: agentNames.claude,
  codex: agentNames.codex,
};

function agentState(e: Native): State {
  if (e.status === "connected") return { tone: "ok", label: tr("Conectado") };
  if (e.status === "failed" || e.status === "pending")
    return { tone: "warn", label: tr(statusLabel[e.status]) };
  if (e.status === "off") return { tone: "off", label: tr(statusLabel.off) };
  return { tone: "idle", label: tr(statusLabel[e.status]) };
}

export function rowsFor(
  tab: Tab,
  servers: Server[],
  links: Map<number, Link>,
  project: number,
  c: Connections,
): Row[] {
  const rows: Row[] =
    tab === "borax"
      ? servers.map(({ id, config, live }) => {
          const also = project ? suspendedFor(c, id) : [];
          const origins = [
            ...new Set(also.map((x) => originLabel(x.agent, x.entry.origin))),
          ];
          return {
            key: "s" + id,
            server: id,
            label: config.name,
            names: [config.name, config.url ?? ""],
            via: ["BÓRAX", ...origins].join(" · "),
            state: serverState(
              { id, config, live },
              project,
              links.get(id),
              also,
            ),
          };
        })
      : project
        ? services(c).flatMap((s) => {
            const e = s.by[tab];
            if (!e) return [];
            return [
              {
                key: "a" + s.key,
                label: s.label,
                names: [s.label, e.name],
                via: originLabel(tab, e.origin),
                state: agentState(e),
                idle: e.status === "auth" || e.status === "off",
              },
            ];
          })
        : [];
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}

const filters = {
  all: "Todos",
  ok: "Conectados",
  warn: "A conectar",
} as const;
type Filter = keyof typeof filters;

export function ServiceList({
  servers,
  links,
  project,
  connections: c,
  selected,
  select,
}: {
  servers: Server[];
  links: Map<number, Link>;
  project: number;
  connections: Connections;
  selected?: string;
  select: (key?: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("borax");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [more, showMore] = useState(false);
  const checking = agentIds.some((a) => c.loading[a]);
  const q = query.trim().toLocaleLowerCase("pt-BR");
  const all = rowsFor(tab, servers, links, project, c);
  const matching = all.filter(
    (r) => !q || (r.label + " " + r.via).toLocaleLowerCase("pt-BR").includes(q),
  );
  const count = (f: Filter) =>
    matching.filter((r) => !r.idle && (f === "all" || r.state.tone === f))
      .length;
  const shown = matching.filter(
    (r) => !r.idle && (filter === "all" || r.state.tone === filter),
  );
  const idle = filter === "all" ? matching.filter((r) => r.idle) : [];
  const item = (r: Row) => (
    <li key={r.key}>
      <button
        className="mcpCard"
        aria-current={selected === r.key || undefined}
        title={"via " + r.via}
        onClick={() => select(r.key)}
      >
        <Logo names={r.names} size={22} />
        <span className="mcpRowText">
          <strong>{r.label}</strong>
          <small className="mcpState" data-tone={r.state.tone}>
            {r.state.label}
          </small>
        </span>
      </button>
    </li>
  );
  const agent = tab !== "borax";
  return (
    <div className="mcpServices">
      <div role="tablist" aria-label={tr("Origem")} className="mcpTabs">
        {(Object.keys(tabs) as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              if (t === tab) return;
              setTab(t);
              setQuery("");
              setFilter("all");
              showMore(false);
              const first = rowsFor(t, servers, links, project, c).find(
                (r) => !r.idle,
              );
              select(first?.key);
            }}
          >
            {tabs[t]}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={tabs[tab]}>
        <div className="mcpToolbar">
          <label className="mcpSearch">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              aria-label={tr("Buscar conexão")}
              placeholder={tr("Buscar em {0}", tabs[tab])}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div role="group" aria-label={tr("Filtro")}>
            {(Object.keys(filters) as Filter[]).map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {tr(filters[f])} · {count(f)}
              </button>
            ))}
          </div>
          {agent && !!project && (
            <button
              className="mcpIconButton"
              disabled={checking}
              aria-label={tr("Atualizar agentes")}
              title={tr("Atualizar agentes")}
              onClick={() => void c.refresh()}
            >
              <RefreshIcon size={14} spinning={checking} />
              {checking && tr("Consultando agentes…")}
            </button>
          )}
        </div>
        {!agent && !servers.length ? (
          <div className="mcpEmpty">
            <Unplug size={30} />
            <h2>{tr("Nenhum servidor cadastrado")}</h2>
            <p>
              {tr("Adicione um servidor ou consulte as abas Claude e Codex.")}
            </p>
          </div>
        ) : agent && !project ? (
          <p className="mcpEmptyList">
            {tr("Selecione um projeto para ver as conexões do {0}.", tabs[tab])}
          </p>
        ) : shown.length ? (
          <ul className="mcpCards">{shown.map(item)}</ul>
        ) : (
          <p className="mcpEmptyList">
            {q
              ? tr("Nada encontrado para “{0}”.", query.trim())
              : agent && checking
                ? tr("Consultando agentes…")
                : tr("Nada por aqui.")}
          </p>
        )}
        {idle.length > 0 && (
          <>
            <button
              className="mcpMore"
              aria-expanded={more || !!q}
              onClick={() => showMore(!more)}
            >
              {tr("Disponíveis para conectar · {0}", idle.length)}
              <span>{more || q ? tr("Ocultar") : tr("Mostrar")}</span>
            </button>
            {(more || !!q) && <ul className="mcpCards">{idle.map(item)}</ul>}
          </>
        )}
        {agent && c.data[tab]?.error && (
          <p role="alert">
            {agentNames[tab]}: {trm(c.data[tab]!.error)}
          </p>
        )}
      </div>
    </div>
  );
}
