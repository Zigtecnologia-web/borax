import { Origins } from "./Origins";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import type { Item, Kind, Server } from "./McpManager";
export type Settings = {
  values: Record<string, string>;
  credential: string;
  variable: string;
};
type Rule = { agent: string; kind: string; identifier: string; policy: string };
export type Link = {
  enabled: boolean;
  project: number;
  server: number;
  settings: Settings;
  rules: Rule[];
};
export function settings(data: FormData): Settings {
  const value = (k: string) => String(data.get(k) ?? "").trim();
  const values = Object.fromEntries(
    value("values")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const n = line.indexOf("=");
        return n < 1 ? ["", ""] : [line.slice(0, n).trim(), line.slice(n + 1)];
      }),
  );
  return {
    values,
    credential: value("credential"),
    variable: value("variable"),
  };
}
export function Fields({ http, data }: { http: boolean; data?: Settings }) {
  const [error, fail] = useState("");
  return (
    <details className="mcpFields">
      <summary>
        {http ? "Headers e autenticação" : "Ambiente e credencial"}
      </summary>
      <label>
        {http ? "Headers públicos X-*" : "Variáveis públicas"} · NOME=valor por
        linha
        <textarea
          name="values"
          rows={3}
          defaultValue={Object.entries(data?.values ?? {})
            .map(([k, v]) => k + "=" + v)
            .join("\n")}
        />
      </label>
      <label>
        Conta no Chaves {http ? "· Bearer opcional" : ""}
        <input name="credential" defaultValue={data?.credential} />
      </label>
      {!http && (
        <label>
          Variável que receberá a credencial
          <input name="variable" defaultValue={data?.variable} />
        </label>
      )}
      <p>
        Crie, edite ou exclua a senha genérica no Acesso às Chaves, com nome
        “BÓRAX MCP” e a conta indicada. Informe aqui apenas a referência.
      </p>
      <button
        type="button"
        onClick={() => invoke("mcp_keychain").catch((e) => fail(String(e)))}
      >
        Abrir Acesso às Chaves
      </button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
function effectivePolicy(
  link: Link,
  agent: string,
  kind: string,
  identifier: string,
) {
  const find = (key: string) =>
    link.rules.find(
      (r) => r.agent === agent && r.kind === kind && r.identifier === key,
    )?.policy;
  return find(identifier) ?? find("*") ?? "deny";
}

export function chatAccess(live: Server["live"], project: number, link?: Link) {
  if (live.status !== "connected") return;
  if (!live.project) return { label: "Descoberta global" };
  if (!project || live.project !== project) return { label: "Outro projeto" };
  if (!link?.enabled) return { label: "Projeto desabilitado" };
  if (!live.catalog) return { label: "Sem catálogo" };
  const tools = live.catalog.tools;
  if (!tools.length) return { label: "Sem ferramentas" };
  const count = (agent: string) => {
    let ask = 0,
      allow = 0;
    for (const tool of tools) {
      if (
        !tool.schema ||
        typeof tool.schema !== "object" ||
        Array.isArray(tool.schema)
      )
        continue;
      const policy = effectivePolicy(link, agent, "tools", tool.name);
      if (policy === "ask") ask++;
      if (policy === "allow") allow++;
    }
    return { total: ask + allow, ask, allow };
  };
  const claude = count("claude"),
    codex = count("codex");
  return {
    blocked: !claude.total && !codex.total,
    counts: { claude, codex },
    size: tools.length,
  };
}

function ToolAccess({
  server,
  project,
  link,
  agent,
}: {
  server: Server;
  project: number;
  link: Link;
  agent: string;
}) {
  const access = chatAccess(server.live, project, link);
  if (!access) return null;
  if (!access.counts)
    return (
      <p role="status">
        {!server.live.project || server.live.project !== project
          ? "Desconecte e conecte neste projeto para usar as ferramentas no chat."
          : "O servidor não anunciou ferramentas para o chat."}
      </p>
    );
  const { counts, size } = access;
  const blocked =
    agent === "inspector"
      ? !counts.claude.total && !counts.codex.total
      : !counts[agent === "claude" ? "claude" : "codex"].total;
  return (
    <div className="mcpToolAccess" role="status" data-blocked={blocked}>
      <strong>Ferramentas no chat</strong>
      {(["claude", "codex"] as const).map((id) => {
        const { total, ask, allow } = counts[id];
        return (
          <span key={id} data-selected={id === agent}>
            {id === "claude" ? "Claude Code" : "Codex CLI"} · {total} de {size}
            {ask > 0 && ` · ${ask} com aprovação`}
            {allow > 0 && ` · ${allow} sem aprovação`}
          </span>
        );
      })}
      {blocked && (
        <div>
          {agent === "inspector" ? "Selecione o perfil do agente. " : ""}Em{" "}
          <b>tools</b>, escolha <b>Pedir aprovação</b> ou revise as exceções na
          aba Tools.
        </div>
      )}
    </div>
  );
}

function Policy({
  link,
  agent,
  kind,
  identifier,
}: {
  link: Link;
  agent: string;
  kind: string;
  identifier: string;
}) {
  const [error, fail] = useState("");
  const [busy, work] = useState(false);
  const policy = effectivePolicy(link, agent, kind, identifier);
  return (
    <>
      <select
        aria-label={agent + " " + kind + " " + identifier}
        value={policy}
        disabled={busy}
        onChange={async (e) => {
          work(true);
          fail("");
          try {
            await invoke("mcp_rule", {
              id: link.server,
              project: link.project,
              rule: { agent, kind, identifier, policy: e.target.value },
            });
          } catch (e) {
            fail(String(e));
          } finally {
            work(false);
          }
        }}
      >
        <option value="deny">Bloquear</option>
        <option value="ask">Pedir aprovação</option>
        <option value="allow">Permitir</option>
      </select>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
export function Access({
  link,
  server,
  project,
  agent,
  choose,
}: {
  link?: Link;
  server: Server;
  project: number;
  agent: string;
  choose: (s: string) => void;
}) {
  const [error, fail] = useState("");
  async function change(settings: Settings) {
    fail("");
    try {
      await invoke("mcp_link", { project, id: server.id, settings });
    } catch (e) {
      fail(String(e));
    }
  }
  return (
    <div className="mcpAccess">
      {!project ? (
        <p>Escolha um projeto para habilitar este servidor.</p>
      ) : !link ? (
        <p>
          Desabilitado neste projeto. Use o interruptor na lista para habilitar.
          Na primeira vez, todas as operações começam bloqueadas.
        </p>
      ) : (
        <>
          <ToolAccess {...{ server, project, link, agent }} />
          <strong>Permissões deste projeto</strong>
          <div className="mcpActions">
            <select
              aria-label="Perfil MCP"
              value={agent}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="claude">Claude Code</option>
              <option value="codex">Codex CLI</option>
              <option value="inspector">Inspector</option>
            </select>
            {["tools", "prompts", "resources"].map((kind) => (
              <label key={kind}>
                {kind}
                <Policy {...{ kind, agent, link }} identifier="*" />
              </label>
            ))}
          </div>
          <p>
            O padrão vale também para novos itens. Ajuste exceções nas abas de
            capacidades.{" "}
            {agent === "inspector"
              ? "O Inspector sempre confirma ferramentas."
              : "No chat, digite / para prompts ou @ para recursos. As permissões de ferramentas valem a partir da próxima mensagem."}
          </p>
          {agent !== "inspector" && (
            <Origins
              key={[project, server.id, agent].join("-")}
              {...{ link, server, agent }}
            />
          )}
          <details>
            <summary>Configuração específica do projeto</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void change(settings(new FormData(e.currentTarget)));
              }}
            >
              <Fields http={!!server.config.url} data={link.settings} />
              <button>Aplicar e desconectar</button>
            </form>
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function Inspector({
  server,
  link,
  item,
  kind,
  agent,
}: {
  server: Server;
  link?: Link;
  item: Item;
  kind: Kind;
  agent: string;
}) {
  const [raw, set] = useState("{}");
  const [error, fail] = useState("");
  const [result, show] = useState("");
  const [busy, work] = useState(false);
  const key = item.uri ?? item.name;
  async function execute() {
    work(true);
    fail("");
    show("");
    try {
      const args = JSON.parse(raw);
      if (!args || typeof args !== "object" || Array.isArray(args))
        throw Error("Use um objeto JSON.");
      const data = await invoke("mcp_execute", {
        op: { project: link?.project, id: server.id, agent, kind, key, args },
      });
      show(JSON.stringify(data, null, 2));
    } catch (e) {
      fail(String(e));
    } finally {
      work(false);
    }
  }
  return (
    <div className="mcpItem">
      <strong>{item.name}</strong>
      {item.uri && <code>{item.uri}</code>}
      {item.mime && <small>{item.mime}</small>}
      <p>{item.description}</p>
      {kind !== "templates" && link && (
        <label>
          {agent} · exceção{" "}
          <Policy {...{ link, agent, kind }} identifier={key} />
        </label>
      )}
      <details>
        <summary>
          Inspector · {kind === "templates" ? "Parâmetros" : "Detalhes e teste"}
        </summary>
        {kind === "templates" ? (
          <code>{item.uri?.match(/\{[^}]+\}/g)?.join(" · ")}</code>
        ) : (
          <>
            {item.schema && <pre>{JSON.stringify(item.schema, null, 2)}</pre>}
            {!link || server.live.project !== link.project ? (
              <p>Associe e conecte no projeto para testar.</p>
            ) : (
              <>
                {kind !== "resources" && (
                  <label>
                    Argumentos JSON
                    <textarea
                      rows={3}
                      value={raw}
                      onChange={(e) => set(e.target.value)}
                    />
                  </label>
                )}
                <button disabled={busy} onClick={execute}>
                  {busy
                    ? "Consultando…"
                    : kind === "tools"
                      ? "Executar no servidor"
                      : kind === "resources"
                        ? "Ler recurso"
                        : "Obter prompt"}{" "}
                  · {agent}
                </button>
                {result && (
                  <>
                    <p>Resposta real do servidor · {server.config.name}</p>
                    <pre>{result}</pre>
                  </>
                )}
                {error && <p role="alert">{error}</p>}
              </>
            )}
          </>
        )}
      </details>
    </div>
  );
}
