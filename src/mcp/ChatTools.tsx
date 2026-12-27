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
        data-tip={
          "Ferramentas desta conversa" +
          (total ? ` · ${ready} de ${total} prontos` : "")
        }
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
          Ferramentas{total ? ` · ${ready} de ${total}` : ""}
        </span>
        {warn && (
          <span className="chatToolsDot" aria-label="Precisa de atenção" />
        )}
      </button>
      {open && (
        <div
          className="chatToolsPanel"
          role="dialog"
          aria-label="Ferramentas desta conversa"
          style={place}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          <div className="chatToolsHead">
            <strong>{agentNames[agent]} recebe nesta conversa</strong>
          </div>
          {!borax.length && (
            <p>Nenhum servidor do BÓRAX ativo neste projeto.</p>
          )}
          {borax.map(({ server, count, ready, connected }) => (
            <div className="chatToolsRow" key={server.id}>
              <div>
                <span>{server.config.name}</span>
                <small>
                  BÓRAX ·{" "}
                  {!connected
                    ? "desconectado"
                    : ready
                      ? `${count!.total} ferramentas`
                      : "nenhuma ferramenta liberada"}
                </small>
              </div>
              {ready ? (
                <span data-status="connected">Pronto</span>
              ) : manage ? (
                <button
                  onClick={() => {
                    setOpen(false);
                    manage();
                  }}
                >
                  {connected ? "Liberar" : "Conectar"}
                </button>
              ) : null}
            </div>
          ))}
          {own.map((e) => (
            <div className="chatToolsRow" key={e.name}>
              <div>
                <span>{e.label}</span>
                <small>
                  {originLabel(agent, e.origin)} · conexão do agente
                  {e.tools != null ? ` · ${e.tools} ferramentas` : ""}
                </small>
              </div>
              <span
                data-status={e.status === "connected" ? "connected" : undefined}
              >
                {statusLabel[e.status]}
              </span>
            </div>
          ))}
          {held.length > 0 && (
            <p className="chatToolsNote">
              {held.map((e) => e.label).join(", ")}{" "}
              {held.length > 1 ? "ficam suspensos" : "fica suspenso"} nesta
              conversa porque {held.length > 1 ? "repetem" : "repete"} um
              serviço do BÓRAX.
            </p>
          )}
          <div className="chatToolsFoot">
            {snap?.at ? (
              <small>
                {hidden > 0 ? `${hidden} sem autorização ocultos · ` : ""}
                Agente consultado às{" "}
                {new Date(snap.at * 1000).toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            ) : (
              <button
                disabled={!!c.loading[agent]}
                onClick={() => void c.refresh([agent])}
              >
                {c.loading[agent]
                  ? "Consultando…"
                  : "Ver conexões do " + agentNames[agent]}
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
                Gerenciar conexões
              </button>
            )}
          </div>
          {snap?.error && <p role="alert">{snap.error}</p>}
        </div>
      )}
    </div>
  );
}
