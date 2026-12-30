import { tr, trm, locale } from "../i18n";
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
        if (!disposed) fail(trm(String(e)));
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
      fail(trm(String(e)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mcpOrigins">
      <details>
        <summary>{tr("Contas e diagnóstico")}</summary>
        <p>
          {tr(
            "Origem prioritária · BÓRAX · {0}",
            agent === "claude" ? "Claude Code" : "Codex CLI",
          )}
          <br />
          {tr(
            "Autenticação · {0}",
            auth === "completed"
              ? tr("concluída nesta execução")
              : auth === "pending"
                ? live.status === "connecting"
                  ? tr("aguardando autorização")
                  : tr("sem confirmação de conclusão")
                : auth === "failed"
                  ? tr("falhou")
                  : tr("sem confirmação do provedor"),
          )}
          <br />
          {live.status !== "connected"
            ? tr("Sem conexão ativa. Use Conectar para oferecer ferramentas.")
            : !local
              ? tr("Conecte neste projeto.")
              : listed
                ? tr(
                    "Última consulta do catálogo pelo agente · {0}",
                    new Date(listed * 1000).toLocaleString(locale()),
                  )
                : tr("O agente ainda não consultou este catálogo.")}
        </p>

        {names.length > 0 && (
          <p>
            {tr(
              "Origens equivalentes no agente · {0}. Ficam suspensas enquanto o BÓRAX estiver conectado e voltam ao chat quando ele desconecta.",
              names.join(" · "),
            )}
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
            {tr("Outro servidor equivalente")}
            <input
              required
              name="native"
              maxLength={128}
              placeholder={tr("Nome exato no agente")}
            />
          </label>
          <button disabled={busy}>{tr("Usar somente BÓRAX")}</button>
        </form>
      </details>
      {error && <p role="alert">{trm(error)}</p>}
    </div>
  );
}
