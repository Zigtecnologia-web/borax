import { tr, trm } from "../i18n";
import { RefreshIcon } from "../RefreshIcon";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, LogIn } from "lucide-react";
import { Logo } from "./Logo";
import { chatAccess, type Link } from "./Access";
import type { Server } from "./McpManager";

// Conexões próprias dos agentes (ADR 071 e 072). O app consulta os CLIs
// ao ativar o projeto, inclusive na restauração inicial.
// A suspensão é recalculada a cada leitura do cache.
export type AgentId = "claude" | "codex";
export const agentIds: AgentId[] = ["claude", "codex"];
export const agentNames: Record<AgentId, string> = {
  claude: "Claude",
  codex: "Codex",
};
export type Native = {
  name: string;
  label: string;
  origin: "cloud" | "local" | "plugin" | "app" | "builtin";
  target: string;
  status: "connected" | "auth" | "failed" | "pending" | "unchecked" | "off";
  tools: number | null;
  holder: number | null;
  suspended: boolean;
};
export type Snapshot = { at: number; entries: Native[]; error: string | null };

export const originLabel = (agent: AgentId, origin: Native["origin"]) =>
  origin === "cloud"
    ? "claude.ai"
    : origin === "app"
      ? "ChatGPT"
      : origin === "builtin"
        ? tr("Codex · embutido")
        : origin === "plugin"
          ? tr("Plugin do {0}", agentNames[agent])
          : agent === "claude"
            ? "Claude Code"
            : "Codex";
export const statusLabel: Record<Native["status"], string> = {
  connected: "Conectado",
  auth: "Não autorizado",
  failed: "Falhou",
  pending: "Aguardando aprovação",
  unchecked: "Não verificado",
  off: "Desativado",
};

const valid = (s: unknown): s is Snapshot =>
  !!s &&
  typeof s === "object" &&
  Array.isArray((s as Snapshot).entries) &&
  typeof (s as Snapshot).at === "number";

// A tela MCP pode abrir enquanto o Início ainda aguarda os CLIs.
const pending = new Map<string, Promise<Snapshot>>();
function refreshSnapshot(project: number, agent: AgentId) {
  const key = project + ":" + agent;
  const current = pending.get(key);
  if (current) return current;
  const request = invoke<Snapshot>("mcp_connections", {
    project,
    agent,
    refresh: true,
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function useConnectionStartup(project?: number) {
  useEffect(() => {
    if (!project) return;
    let live = true;
    for (const agent of agentIds) {
      void invoke<Snapshot>("mcp_connections", {
        project,
        agent,
        refresh: false,
      })
        .then((snap) => {
          if (live && valid(snap) && !snap.at)
            return refreshSnapshot(project, agent);
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [project]);
}

export function useConnections(project: number, auto = false) {
  const asked = useRef(new Set<string>());
  const [data, set] = useState<Partial<Record<AgentId, Snapshot>>>({});
  const [loading, setLoading] = useState<Partial<Record<AgentId, boolean>>>({});
  const [rev, bump] = useState(0);
  useEffect(() => {
    let gone = false;
    const sub = listen("mcp-change", () => {
      if (!gone) bump((n) => n + 1);
    });
    return () => {
      gone = true;
      sub.then((stop) => stop()).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!project) return;
    let live = true;
    for (const agent of agentIds)
      invoke<Snapshot>("mcp_connections", { project, agent, refresh: false })
        .then((snap) => {
          if (!live || !valid(snap)) return;
          set((old) => ({ ...old, [agent]: snap }));
          // Sem cache nesta sessão: consulta o agente uma vez, sozinho.
          const key = project + ":" + agent;
          if (auto && !snap.at && !asked.current.has(key)) {
            asked.current.add(key);
            void refresh([agent]);
          }
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [project, rev]);
  async function refresh(agents: AgentId[] = agentIds) {
    if (!project) return;
    await Promise.all(
      agents.map(async (agent) => {
        setLoading((old) => ({ ...old, [agent]: true }));
        try {
          const snap = await refreshSnapshot(project, agent);
          if (!valid(snap)) throw Error(tr("Resposta inválida do agente."));
          set((old) => ({ ...old, [agent]: snap }));
        } catch (e) {
          set((old) => ({
            ...old,
            [agent]: {
              at: Date.now() / 1000,
              entries: [],
              error: trm(String(e)),
            },
          }));
        } finally {
          setLoading((old) => ({ ...old, [agent]: false }));
        }
      }),
    );
  }
  const checked = agentIds.some((a) => (data[a]?.at ?? 0) > 0);
  return { data, loading, refresh, checked, project };
}
export type Connections = ReturnType<typeof useConnections>;

export type Service = {
  key: string;
  label: string;
  by: Partial<Record<AgentId, Native>>;
};
const normalize = (label: string) =>
  label
    .toLowerCase()
    .replace(/^microsoft outlook( email)?$/, "outlook")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** Serviços só dos agentes, agrupados pelo nome. Suspensas ficam de fora. */
export function services(c: Connections) {
  const map = new Map<string, Service>();
  for (const agent of agentIds)
    for (const e of c.data[agent]?.entries ?? []) {
      if (e.suspended || e.holder != null) continue;
      const key = normalize(e.label);
      const item = map.get(key) ?? { key, label: e.label, by: {} };
      item.by[agent] ??= e;
      map.set(key, item);
    }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}
export const usable = (s: Service) =>
  agentIds.some((a) => s.by[a]?.status === "connected");
export const attention = (s: Service) =>
  !usable(s) &&
  agentIds.some((a) => ["failed", "pending"].includes(s.by[a]?.status ?? ""));
/** Conectores de catálogo que nunca foram autorizados. */
export const dormant = (s: Service) =>
  !usable(s) &&
  !attention(s) &&
  agentIds.every((a) => !s.by[a] || s.by[a]!.status !== "unchecked");

export function suspendedFor(c: Connections, server: number) {
  return agentIds.flatMap((agent) =>
    (c.data[agent]?.entries ?? [])
      .filter((e) => e.holder === server)
      .map((e) => ({ agent, entry: e })),
  );
}

function hint(agent: AgentId, e: Native) {
  if (e.status === "connected") return null;
  if (e.status === "off") return tr("Desativado na configuração do agente.");
  if (e.status === "unchecked")
    return tr(
      "O agente ainda não confia nesta pasta. Abra o projeto uma vez no {0} para verificar.",
      agentNames[agent],
    );
  if (e.status === "pending")
    return tr("Aprove o servidor do projeto no próprio agente.");
  if (e.origin === "cloud" || e.origin === "app") return null;
  if (agent === "codex") return null;
  return tr("Autorize pelo comando /mcp no Claude Code.");
}

type Way = { kind: "login" } | { kind: "page"; target: string; site: string };
/** Como autorizar pelo BÓRAX (ADR 076). Sem caminho, só a dica. */
export function way(agent: AgentId, e: Native): Way | null {
  if (!["auth", "failed"].includes(e.status)) return null;
  if (e.origin === "cloud")
    return { kind: "page", target: "claude", site: "claude.ai" };
  if (e.origin === "app")
    return { kind: "page", target: "chatgpt", site: "ChatGPT" };
  if (agent === "codex" && e.origin === "local") return { kind: "login" };
  return null;
}

function Authorize({
  agent,
  entry,
  c,
}: {
  agent: AgentId;
  entry: Native;
  c: Connections;
}) {
  const [step, setStep] = useState<"idle" | "waiting" | "opened">("idle");
  const [error, fail] = useState("");
  const how = way(agent, entry);
  if (!how) return null;
  const checking = !!c.loading[agent];
  async function start() {
    fail("");
    try {
      if (how!.kind === "page") {
        await invoke("mcp_agent_page", { target: how!.target });
        setStep("opened");
      } else {
        setStep("waiting");
        await invoke("mcp_agent_login", {
          project: c.project,
          name: entry.name,
        });
        setStep("idle");
        await c.refresh([agent]);
      }
    } catch (e) {
      setStep("idle");
      fail(trm(String(e)));
    }
  }
  return (
    <div className="mcpAuthorize">
      {step === "opened" ? (
        <button
          disabled={checking}
          onClick={() => void c.refresh([agent]).then(() => setStep("idle"))}
        >
          <RefreshIcon size={14} spinning={checking} />
          {checking ? tr("Verificando…") : tr("Verificar")}
        </button>
      ) : (
        <button
          className="primary"
          disabled={step === "waiting"}
          onClick={() => void start()}
        >
          {how.kind === "page" ? (
            <ExternalLink size={14} aria-hidden="true" />
          ) : (
            <LogIn size={14} aria-hidden="true" />
          )}
          {step === "waiting"
            ? tr("Aguardando o navegador…")
            : how.kind === "page"
              ? tr("Abrir {0}", how.site)
              : tr("Autorizar")}
        </button>
      )}
      <small>
        {step === "waiting"
          ? tr("Conclua o login no navegador. O BÓRAX confere sozinho.")
          : step === "opened"
            ? tr(
                "Autorize {0} no site e depois toque em Verificar.",
                entry.label,
              )
            : how.kind === "page"
              ? tr("A autorização acontece em {0}.", how.site)
              : tr("Abre o login no navegador.")}
      </small>
      {error && <p role="alert">{trm(error)}</p>}
    </div>
  );
}

export function ServiceDetails({
  service,
  connections,
}: {
  service: Service;
  connections: Connections;
}) {
  return (
    <div className="mcpDetails">
      <div className="mcpActions">
        <h2 className="mcpName">
          <Logo names={[service.label]} size={20} />
          {service.label}
        </h2>
      </div>
      {agentIds.map((agent) => {
        const e = service.by[agent];
        if (!e) return null;
        const tip = hint(agent, e);
        return (
          <div className="mcpItem mcpAgent" key={agent}>
            <div>
              <strong>
                {agentNames[agent]} · {originLabel(agent, e.origin)}
              </strong>
              <p
                data-status={e.status === "connected" ? "connected" : undefined}
              >
                {tr(statusLabel[e.status])}
                {e.tools != null && tr(" · {0} ferramentas", e.tools)}
              </p>
              {tip && <small>{tip}</small>}
            </div>
            <Authorize key={e.name} agent={agent} entry={e} c={connections} />
          </div>
        );
      })}
    </div>
  );
}

/** Uma linha por agente: o que ele recebe deste servidor no chat. */
export function Summary({
  server,
  project,
  link,
}: {
  server: Server;
  project: number;
  link?: Link;
}) {
  const { live } = server;
  const local = live.project === project;
  const auth = local ? live.authentication : null;
  if (auth === "pending")
    return (
      <p className="mcpSummary">{tr("Aguardando autorização no navegador.")}</p>
    );
  if (auth === "failed")
    return (
      <p className="mcpSummary" data-ok="false">
        {tr("A autenticação falhou. Tente conectar de novo.")}
      </p>
    );
  if (live.status !== "connected" || !local) return null;
  const access = chatAccess(live, project, link);
  return (
    <ul className="mcpSummary" aria-label={tr("Disponível no chat")}>
      {agentIds.map((agent) => {
        const count = access?.counts?.[agent];
        const ok = !!count?.total;
        return (
          <li key={agent} data-ok={String(ok)}>
            <strong>{agentNames[agent]}</strong>
            {ok
              ? tr("{0} ferramentas", count!.total)
              : count
                ? tr("Bloqueado")
                : tr("Aguardando")}
          </li>
        );
      })}
    </ul>
  );
}
