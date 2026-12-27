import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { Link } from "./Access";
import type { Server } from "./McpManager";

export function Origins({
  server,
  link,
  agent,
}: {
  server: Server;
  link: Link;
  agent: string;
}) {
  const { project, server: id, rules } = link;
  const [names, setNames] = useState<string[]>([]);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let disposed = false;
    invoke<string[]>("mcp_origins", { project, id, agent })
      .then((data) => {
        if (!disposed) setNames(Array.isArray(data) ? data : []);
      })
      .catch((e) => {
        if (!disposed) fail(String(e));
      });
    return () => {
      disposed = true;
    };
  }, [project, id, agent, rules]);
  const { live } = server;
  const local = live.project === project;
  const auth = local ? live.authentication : null;
  const listed = local && live.listed?.[agent];
  async function change(identifier: string, policy: string) {
    setBusy(true);
    fail("");
    try {
      await invoke("mcp_rule", {
        project,
        id,
        rule: { agent, kind: "origin", identifier, policy },
      });
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mcpOrigins">
      <details>
        <summary>Contas e diagnóstico</summary>
        <p>
          Origem prioritária · BÓRAX ·{" "}
          {agent === "claude" ? "Claude Code" : "Codex CLI"}
          <br />
          Autenticação ·{" "}
          {auth === "completed"
            ? "concluída nesta execução"
            : auth === "pending"
              ? live.status === "connecting"
                ? "aguardando autorização"
                : "sem confirmação de conclusão"
              : auth === "failed"
                ? "falhou"
                : "sem confirmação do provedor"}
          <br />
          {live.status !== "connected"
            ? "Sem conexão ativa. Use Conectar para oferecer ferramentas."
            : !local
              ? "Conecte neste projeto."
              : listed
                ? "Última consulta do catálogo pelo agente · " +
                  new Date(listed * 1000).toLocaleString("pt-BR")
                : "O agente ainda não consultou este catálogo."}
        </p>

        {names.length > 0 && (
          <p>
            Origens equivalentes no agente · {names.join(" · ")}. Ficam
            suspensas enquanto o BÓRAX estiver conectado e voltam ao chat quando
            ele desconecta.
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void change(String(data.get("native") ?? "").trim(), "deny");
          }}
        >
          <label>
            Outro servidor equivalente
            <input
              required
              name="native"
              maxLength={128}
              placeholder="Nome exato no agente"
            />
          </label>
          <button disabled={busy}>Usar somente BÓRAX</button>
        </form>
      </details>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
