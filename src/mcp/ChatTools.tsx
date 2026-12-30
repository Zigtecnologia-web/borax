import { tr, trm, locale } from "../i18n";
import type React from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { Wrench } from "lucide-react";
import { chatAccess, type Link } from "./Access";
import type { Server } from "./McpManager";
import {
  agentNames,
  originLabel,
  statusLabel,
  useConnections,
  type AgentId,
} from "./Connections";
import "./mcp.css";

// Resumo do que o agente recebe nesta conversa (ADR 071). Os ajustes ficam
// na página Conexões.
export function ChatTools({
  project,
  agent,
  manage,
}: {
  project: number;
  agent: AgentId;
  manage?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<React.CSSProperties>();
  const [servers, setServers] = useState<Server[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [rev, bump] = useState(0);
  const c = useConnections(project);
  const box = useRef<HTMLDivElement>(null);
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
    let live = true;
    Promise.all([invoke<Server[]>("mcp_servers"), invoke<Link[]>("mcp_links")])
      .then(([s, l]) => {
        if (!live) return;
        setServers(Array.isArray(s) ? s : []);
        setLinks(Array.isArray(l) ? l : []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [rev]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const hide = () => setOpen(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  const enabled = links.filter((l) => l.enabled && l.project === project);
  const borax = enabled.flatMap((link) => {
    const server = servers.find((s) => s.id === link.server);
    if (!server) return [];
    const count = chatAccess(server.live, project, link)?.counts?.[agent];
    const ready = !!count?.total;
    const connected =
      server.live.status === "connected" && server.live.project === project;
    return [{ server, count, ready, connected }];
  });
  const snap = c.data[agent];
  const own = (snap?.entries ?? []).filter(
    (e) => !e.suspended && (e.status === "connected" || e.status === "failed"),
  );
  const held = (snap?.entries ?? []).filter((e) => e.suspended);
  const hidden = (snap?.entries ?? []).filter(
    (e) => !e.suspended && !own.includes(e),
  ).length;
  const ready = borax.filter((b) => b.ready).length;
  const total = borax.length;
  const warn = borax.some((b) => !b.ready);
  return (
    <div className="chatTools" ref={box}>
      <button
        className="chatToolsButton"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tip={tr(
          "Ferramentas desta conversa{0}",
          total ? tr(" · {0} de {1} prontos", ready, total) : "",
        )}
        onClick={(e) => {
          // O campo de mensagem recorta o que passa da borda: o painel é
          // posicionado na janela, acima do botão.
          const r = e.currentTarget.getBoundingClientRect();
          setPlace({
            left: Math.max(8, Math.min(r.left, window.innerWidth - 396)),
            bottom: window.innerHeight - r.top + 8,
            maxHeight: Math.max(160, r.top - 16),
          });
          setOpen(!open);
        }}
      >
        <Wrench size={15} aria-hidden="true" />
        <span className="srOnly">
          {tr("Ferramentas{0}", total ? tr(" · {0} de {1}", ready, total) : "")}
        </span>
        {warn && (
          <span
            className="chatToolsDot"
            aria-label={tr("Precisa de atenção")}
          />
        )}
      </button>
      {open && (
        <div
          className="chatToolsPanel"
          role="dialog"
          aria-label={tr("Ferramentas desta conversa")}
          style={place}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          <div className="chatToolsHead">
            <strong>
              {tr("{0} recebe nesta conversa", agentNames[agent])}
            </strong>
          </div>
          {!borax.length && (
            <p>{tr("Nenhum servidor do BÓRAX ativo neste projeto.")}</p>
          )}
          {borax.map(({ server, count, ready, connected }) => (
            <div className="chatToolsRow" key={server.id}>
              <div>
                <span>{server.config.name}</span>
                <small>
                  {tr(
                    "BÓRAX · {0}",
                    !connected
                      ? tr("desconectado")
                      : ready
                        ? tr("{0} ferramentas", count!.total)
                        : tr("nenhuma ferramenta liberada"),
                  )}
                </small>
              </div>
              {ready ? (
                <span data-status="connected">{tr("Pronto")}</span>
              ) : manage ? (
                <button
                  onClick={() => {
                    setOpen(false);
                    manage();
                  }}
                >
                  {connected ? tr("Liberar") : tr("Conectar")}
                </button>
              ) : null}
            </div>
          ))}
          {own.map((e) => (
            <div className="chatToolsRow" key={e.name}>
              <div>
                <span>{e.label}</span>
                <small>
                  {tr(
                    "{0} · conexão do agente{1}",
                    originLabel(agent, e.origin),
                    e.tools != null ? tr(" · {0} ferramentas", e.tools) : "",
                  )}
                </small>
              </div>
              <span
                data-status={e.status === "connected" ? "connected" : undefined}
              >
                {tr(statusLabel[e.status])}
              </span>
            </div>
          ))}
          {held.length > 0 && (
            <p className="chatToolsNote">
              {tr(
                "{0} {1} nesta conversa porque {2} um serviço do BÓRAX.",
                held.map((e) => e.label).join(", "),
                held.length > 1 ? tr("ficam suspensos") : tr("fica suspenso"),
                held.length > 1 ? tr("repetem") : tr("repete"),
              )}
            </p>
          )}
          <div className="chatToolsFoot">
            {snap?.at ? (
              <small>
                {tr(
                  "{0}Agente consultado às {1}",
                  hidden > 0
                    ? tr("{0} sem autorização ocultos · ", hidden)
                    : "",
                  new Date(snap.at * 1000).toLocaleTimeString(locale(), {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                )}
              </small>
            ) : (
              <button
                disabled={!!c.loading[agent]}
                onClick={() => void c.refresh([agent])}
              >
                {c.loading[agent]
                  ? tr("Consultando…")
                  : tr("Ver conexões do {0}", agentNames[agent])}
              </button>
            )}
            {manage && (
              <button
                className="link"
                onClick={() => {
                  setOpen(false);
                  manage();
                }}
              >
                {tr("Gerenciar conexões")}
              </button>
            )}
          </div>
          {snap?.error && <p role="alert">{trm(snap.error)}</p>}
        </div>
      )}
    </div>
  );
}
