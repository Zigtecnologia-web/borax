import { tr, trm, locale } from "../i18n";
import { RefreshIcon } from "../RefreshIcon";
import {
  Access,
  chatAccess,
  Inspector,
  Fields,
  settings,
  type Link,
  type Settings,
} from "./Access";
import { Explorer } from "./Explorer";
import {
  ServiceDetails,
  services,
  Summary,
  useConnections,
  type Connections,
  type Service,
} from "./Connections";
import { ServiceList } from "./ServiceList";
import type { Project } from "../workspace";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Plus, CircleCheck, CircleAlert } from "lucide-react";
import "./mcp.css";
import { NodeNotice } from "../NodeNotice";
import { Logo } from "./Logo";

const labels = {
  idle: "Não conectado",
  connecting: "Conectando",
  connected: "Conectado",
  stopping: "Desconectando",
  error: "Erro",
};
export const kinds = {
  templates: "Templates",
  tools: "Tools",
  resources: "Resources",
  prompts: "Prompts",
};
export type Kind = keyof typeof kinds;
export const groups = Object.keys(kinds) as Kind[];
export type Item = {
  schema?: object;
  mime?: string;
  name: string;
  description: string;
  uri: string | null;
};
type Catalog = Record<Kind, Item[]> & {
  protocol: string;
  discovered?: number;
  announced?: string[];
  version: string | null;
};
type Config = {
  url?: string;
  settings?: Settings;
  execution?: number;
  retries?: number;
  cwd?: boolean;
  auto?: boolean;
  name: string;
  description: string;
  executable: string;
  args: string[];
  timeout: number;
};
export type Server = {
  can_update?: boolean;
  id: number;
  config: Config;
  live: {
    previous_version?: string | null;
    authentication?: "pending" | "completed" | "failed" | null;
    listed?: Record<string, number>;
    activity?: [number, string][];
    project?: number;
    refresh?:
      | { state: "running" }
      | { state: "failed" }
      | { state: "done"; at: number; changed: boolean }
      | null;
    status: keyof typeof labels;
    catalog: Catalog | null;
    logs: [number, string][];
    last: number | null;
    error: string | null;
  };
};
const date = (time: number | null) =>
  time ? new Date(time * 1000).toLocaleString(locale()) : "—";

function Editor({
  project,
  server,
  busy,
  cancel,
  save,
}: {
  project: number;
  server?: Server;
  busy: boolean;
  cancel: () => void;
  save: (config: Config) => void;
}) {
  const c = server?.config;
  const [testing, test] = useState(false);
  const [probe, result] = useState("");
  const [http, remote] = useState(!!c?.url);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const field = (key: string) => String(data.get(key) ?? "");
        const args = field("args").replace(/\n+$/, "");
        const config = {
          settings: settings(data),
          url: field("url").trim(),
          cwd: data.has("cwd"),
          auto: data.has("auto"),
          execution: Number(field("execution")),
          retries: Number(field("retries")),
          name: field("name").trim(),
          description: field("description").trim(),
          executable: field("executable").trim(),
          args: args ? args.split("\n") : [],
          timeout: Number(field("timeout")),
        };
        if (
          (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
            "value",
          ) === "probe"
        ) {
          test(true);
          result("");
          try {
            result(
              trm(
                await invoke<string>("mcp_probe", {
                  config,
                  project: project || null,
                }),
              ),
            );
          } catch (e) {
            result(trm(String(e)));
          } finally {
            test(false);
          }
        } else save(config);
      }}
    >
      <h2>{server ? tr("Editar servidor") : tr("Adicionar servidor")}</h2>
      <p>
        {tr(
          "O cadastro fica disponível em todos os projetos. Você escolhe onde habilitá-lo.",
        )}
      </p>
      {server && (
        <p>
          {tr(
            "Alterar o destino, o comando, a pasta de execução ou o ambiente remove as habilitações, configurações locais e permissões de todos os projetos.",
          )}
        </p>
      )}
      <label>
        {tr("Transporte")}
        <select
          value={http ? "http" : "stdio"}
          onChange={(e) => remote(e.target.value === "http")}
        >
          <option value="stdio">STDIO</option>
          <option value="http">{tr("Streamable HTTP")}</option>
        </select>
      </label>
      <label>
        {tr("Nome")}
        <input
          autoFocus
          name="name"
          required
          maxLength={100}
          defaultValue={c?.name}
        />
      </label>
      <label>
        {tr("Descrição")}
        <input
          name="description"
          maxLength={500}
          defaultValue={c?.description}
        />
      </label>
      {http ? (
        <label>
          {tr("URL HTTPS")}
          <input type="url" name="url" required defaultValue={c?.url} />
        </label>
      ) : (
        <>
          <label>
            {tr("Executável")}
            <input
              name="executable"
              required
              placeholder={tr("Nome ou caminho absoluto")}
              defaultValue={c?.executable}
            />
          </label>
          <label>
            {tr("Argumentos · um por linha")}
            <textarea
              rows={4}
              name="args"
              spellCheck={false}
              defaultValue={c?.args.join("\n")}
            />
          </label>
        </>
      )}
      <details>
        <summary>{tr("Avançado")}</summary>
        {!http && (
          <label>
            <input type="checkbox" name="cwd" defaultChecked={c?.cwd} />{" "}
            {tr("Usar pasta do projeto associado em vez da pasta temporária")}
          </label>
        )}
        <Fields key={String(http)} http={http} data={c?.settings} />
        <label>
          {tr("Tempo limite de execução em segundos")}
          <input
            name="execution"
            type="number"
            min="1"
            max="300"
            required
            defaultValue={c?.execution || 30}
          />
        </label>
        <label>
          {tr("Tentativas de reconexão (0 desativa)")}
          <input
            name="retries"
            type="number"
            min="0"
            max="3"
            required
            defaultValue={c?.retries ?? 0}
          />
        </label>
        <label>
          <input name="auto" type="checkbox" defaultChecked={c?.auto} />{" "}
          {tr("Solicitar conexão ao abrir o aplicativo")}
        </label>
        <label>
          {tr("Tempo limite por etapa (segundos)")}
          <input
            type="number"
            min={1}
            max={120}
            required
            name="timeout"
            defaultValue={c?.timeout ?? 20}
          />
        </label>
      </details>
      <p>
        {tr(
          "Os campos ficam salvos em texto local. Não informe tokens, senhas ou chaves. Use apenas servidores confiáveis.",
        )}
      </p>
      <div className="mcpActions">
        <button className="primary" disabled={busy || testing}>
          {tr("Salvar")}
        </button>
        <button type="submit" value="probe" disabled={busy || testing}>
          {testing ? tr("Testando…") : tr("Testar antes de salvar")}
        </button>
        <button type="button" disabled={busy || testing} onClick={cancel}>
          {tr("Cancelar")}
        </button>
      </div>
      {probe && <p role="status">{probe}</p>}
    </form>
  );
}

function RefreshResult({ live }: { live: Server["live"] }) {
  const result = live.refresh;
  if (!result) return null;
  if (result.state === "failed")
    return (
      <p className="mcpFeedback" role="alert">
        <CircleAlert size={16} />
        {tr("Falha ao atualizar capacidades.")} {live.error}
      </p>
    );
  if (result.state === "running")
    return (
      <p className="mcpFeedback" role="status">
        {tr("Consultando as capacidades do servidor…")}
      </p>
    );
  const time = new Date(result.at * 1000).toLocaleTimeString(locale());
  return (
    <p role="status" className="mcpFeedback success">
      <CircleCheck size={16} />
      {tr(
        "Atualização concluída às {0}. {1}",
        time,
        result.changed ? tr("O catálogo mudou.") : tr("Nenhuma alteração."),
      )}
    </p>
  );
}

function Details({
  connections,
  explore,
  agent,
  choose,
  project,
  link,
  initial,
  projects,
  server,
  edit,
  action,
  busy,
  toggleProject,
}: {
  toggleProject: (on: boolean) => void;
  connections: Connections;
  explore: () => void;
  agent: string;
  choose: (s: string) => void;
  server: Server;
  project: number;
  link?: Link;
  initial?: Kind;
  projects: Project[];
  edit: () => void;
  action: (name: string) => void;
  busy: boolean;
}) {
  const { live, config } = server;
  const [tab, select] = useState<Kind | "logs" | "overview">(
    initial ?? "overview",
  );

  const [advanced, showAdvanced] = useState(!!initial);
  const [remove, confirm] = useState(false);
  const idle = live.status === "idle" || live.status === "error";
  const data = live.catalog;
  const refreshing = live.refresh?.state === "running";
  return (
    <div className="mcpDetails">
      <div className="mcpActions">
        <h2 className="mcpName">
          <Logo names={[config.name, config.url ?? ""]} size={20} />
          {config.name}
        </h2>
        {idle ? (
          <button
            className="primary"
            disabled={busy || (!!project && !link)}
            onClick={() => action("connect")}
          >
            {tr("Conectar")}
          </button>
        ) : (
          <button
            disabled={busy || live.status === "stopping"}
            onClick={() => action("disconnect")}
          >
            {tr("Desconectar")}
          </button>
        )}
        <button
          aria-expanded={advanced}
          onClick={() => {
            showAdvanced(!advanced);
            confirm(false);
          }}
        >
          {tr("Avançado")}
        </button>
      </div>
      {!!project && (
        <button
          type="button"
          role="switch"
          className="mcpToggle"
          disabled={busy}
          aria-label={
            config.name +
            tr(
              " em {0}",
              projects.find((p) => p.id === project)?.name ??
                tr("projeto selecionado"),
            )
          }
          aria-checked={!!link}
          onClick={() => toggleProject(!link)}
        >
          <span aria-hidden="true" />
          {tr("Usar neste projeto")}
        </button>
      )}
      {!!project && !!link && <Summary {...{ server, project, link }} />}
      {live.status === "connected" && live.project !== project && !!project && (
        <p>
          {tr(
            "{0}. Desconecte e conecte neste projeto para usar no chat.",
            live.project
              ? tr(
                  "Conectado em {0}",
                  projects.find((p) => p.id === live.project)?.name ??
                    tr("outro projeto"),
                )
              : tr("Conexão global"),
          )}
        </p>
      )}
      {live.status === "connected" &&
        !!link &&
        chatAccess(live, project, link)?.blocked && (
          <p>
            {tr(
              "Para liberar o acesso, abra Avançado e ajuste as permissões do agente.",
            )}
          </p>
        )}
      {live.error && live.refresh?.state !== "failed" && (
        <p role="alert">{trm(live.error)}</p>
      )}
      {idle &&
        live.logs.some(
          ([, message]) => message === "Teste concluído com sucesso.",
        ) &&
        live.logs.at(-2)?.[1] === "Teste concluído com sucesso." && (
          <p role="status">
            {tr("Teste concluído com sucesso. Conexão encerrada.")}
          </p>
        )}

      {advanced && (
        <div className="mcpAdvanced">
          <div className="mcpActions">
            <button onClick={explore}>{tr("Explorer")}</button>
            {idle && (
              <>
                <button
                  disabled={busy || (!!project && !link)}
                  onClick={() => action("test")}
                >
                  {tr("Testar")}
                </button>
                <button disabled={busy} onClick={edit}>
                  {tr("Editar")}
                </button>
                {remove ? (
                  <>
                    <button disabled={busy} onClick={() => action("remove")}>
                      {tr("Remover de todos os projetos")}
                    </button>
                    <button onClick={() => confirm(false)}>
                      {tr("Cancelar")}
                    </button>
                  </>
                ) : (
                  <button disabled={busy} onClick={() => confirm(true)}>
                    {tr("Remover")}
                  </button>
                )}
              </>
            )}
            {live.status === "connected" && (
              <>
                {server.can_update && (
                  <button
                    disabled={busy || refreshing}
                    onClick={() => action("latest")}
                  >
                    {tr("Atualizar versão e reiniciar")}
                  </button>
                )}
                <button disabled={busy} onClick={() => action("restart")}>
                  {tr("Reiniciar")}
                </button>
                <button
                  className="refreshCapabilities"
                  disabled={busy || refreshing}
                  aria-busy={refreshing}
                  onClick={() => action("refresh")}
                >
                  <RefreshIcon size={15} spinning={refreshing} />
                  {refreshing
                    ? tr("Atualizando…")
                    : tr("Atualizar capacidades")}
                </button>
              </>
            )}
          </div>
          {live.status === "connected" && server.can_update && (
            <p>
              {tr(
                "Atualizar capacidades consulta o catálogo da versão em execução. Atualizar versão e reiniciar usa @latest do npm nesta conexão.",
              )}
            </p>
          )}
          {live.previous_version && live.status === "connected" && (
            <p role="status">
              {data?.version === live.previous_version
                ? tr("O servidor continua na versão {0}.", data.version)
                : tr(
                    "Versão anterior {0} · Versão atual {1}",
                    live.previous_version,
                    data?.version ?? tr("não informada"),
                  )}
            </p>
          )}
          <RefreshResult live={live} />
          <Access {...{ link, server, project, agent, choose }} />
          <div className="mcpActions">
            {(["overview", ...groups, "logs"] as const).map((key) => (
              <button
                key={key}
                aria-pressed={tab === key}
                onClick={() => select(key)}
              >
                {key === "overview"
                  ? tr("Visão geral")
                  : key === "logs"
                    ? tr("Logs")
                    : tr(kinds[key])}
              </button>
            ))}
          </div>
          {tab === "overview" ? (
            <>
              <p>{config.description}</p>
              <code>
                {config.url ||
                  [config.executable, ...config.args]
                    .map((arg) => JSON.stringify(arg))
                    .join(" ")}
              </code>
              <p>
                {tr(
                  "{0} · Limite de {1} s por etapa",
                  config.url ? tr("Streamable HTTP") : "STDIO",
                  config.timeout,
                )}
              </p>
              <p>
                {tr("Última conexão nesta execução · {0}", date(live.last))}
              </p>
              {data && (
                <p>
                  {tr(
                    "Protocolo {0} · Versão do servidor {1}",
                    data.protocol,
                    data.version ?? tr("não informada"),
                  )}
                </p>
              )}
              <p>
                {data?.announced?.join(" · ")}{" "}
                {data?.discovered &&
                  tr(" · Descoberta em {0}", date(data.discovered))}
              </p>
            </>
          ) : tab === "logs" ? (
            live.logs.length || live.activity?.length ? (
              [...live.logs, ...(live.activity ?? [])]
                .sort((a, b) => a[0] - b[0])
                .slice()
                .reverse()
                .map(([time, msg], i) => (
                  <p key={i}>
                    {date(time)} · {trm(msg)}
                  </p>
                ))
            ) : (
              <p>{tr("Sem eventos nesta execução.")}</p>
            )
          ) : !data ? (
            <p>{tr("Conecte para consultar o catálogo.")}</p>
          ) : data[tab]?.length ? (
            data[tab].map((item, i) => (
              <Inspector
                key={JSON.stringify([
                  tab,
                  item.name,
                  i,
                  agent,
                  project,
                  data.discovered,
                ])}
                {...{ item, kind: tab, link, agent, server }}
              />
            ))
          ) : (
            <p>{tr("Nenhuma entrada disponível.")}</p>
          )}
        </div>
      )}
    </div>
  );
}
export function McpManager({
  profile,
  saveProfile,
  projects = [],
  current,
}: {
  profile?: string;
  saveProfile?: (s: string) => void;
  projects?: Project[];
  current?: number;
}) {
  const [localProfile, setProfile] = useState("codex");
  const [links, setLinks] = useState<Link[]>([]);
  const [selection, scope] = useState<{ current?: number; id: number }>();
  const project =
    selection && selection.current === current ? selection.id : (current ?? 0);
  const [explore, toggle] = useState(false);
  const [initial, start] = useState<Kind>();
  const restart = useRef<number | null>(null);
  const [rows, setRows] = useState<Server[]>();
  const [selected, select] = useState<number>();
  const [editing, edit] = useState<"new" | "edit">();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [revision, reload] = useState(0);
  const [picked, pick] = useState<string>();
  const connections = useConnections(project, true);
  const active = useRef(false);
  useEffect(() => {
    let disposed = false;
    const update = () => {
      if (!disposed) reload((n) => n + 1);
    };
    const subscription = listen("mcp-change", update);
    subscription.then(update).catch(() => {
      if (!disposed) fail(tr("Falha ao acompanhar conexões."));
    });
    return () => {
      disposed = true;
      subscription.then((stop) => stop()).catch(() => {});
    };
  }, []);
  useEffect(() => {
    let disposed = false;
    Promise.all([invoke<Server[]>("mcp_servers"), invoke<Link[]>("mcp_links")])
      .then(([data, list]) => {
        if (!disposed) {
          setRows(data);
          setLinks((list ?? []).filter((l) => l.enabled));
        }
      })
      .catch((e) => {
        if (!disposed) fail(trm(String(e)));
      });
    return () => {
      disposed = true;
    };
  }, [revision]);
  const server = rows?.find((r) => r.id === selected) ?? rows?.[0];
  const selectedServer = server;
  const enabledServers = new Map(
    links.filter((l) => l.project === project).map((l) => [l.server, l]),
  );
  const link = server && enabledServers.get(server.id);
  const native = project && connections.checked ? services(connections) : [];
  const service: Service | undefined = native.find((s) => s.key === picked);
  useEffect(() => {
    if (
      restart.current &&
      restart.current === server?.id &&
      server.live.status === "idle" &&
      !busy
    ) {
      restart.current = null;
      void run("connect");
    }
  }, [rows, busy]);
  async function toggleProject(id: number, enabled: boolean) {
    if (active.current || !project) return;
    active.current = true;
    select(id);
    setBusy(true);
    fail("");
    try {
      await invoke("mcp_link", { id, project, enabled });
      reload((n) => n + 1);
    } catch (e) {
      fail(trm(String(e)));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function run(op: string, config?: Config, target?: number) {
    if (active.current) return;
    const server = target ? rows?.find((r) => r.id === target) : selectedServer;
    const link = server && enabledServers.get(server.id);
    active.current = true;
    setBusy(true);
    fail("");
    try {
      if (op === "restart") {
        restart.current = server!.id;
        op = "disconnect";
      }
      const connect = op === "test" || op === "connect";
      if (connect && project && !link)
        throw Error(
          tr("Habilite o servidor no projeto ou selecione Descoberta global."),
        );
      if (op === "refresh" && server) {
        setRows((old) =>
          old?.map((row) =>
            row.id === server.id
              ? { ...row, live: { ...row.live, refresh: { state: "running" } } }
              : row,
          ),
        );
      }
      const result = await invoke<number | null>(
        "mcp_" + (connect || op === "latest" ? "connect" : op),
        {
          ...(op === "latest"
            ? { project: server?.live.project ?? null, latest: true }
            : {}),
          ...(connect ? { project: project || null, test: op === "test" } : {}),
          id: editing === "new" ? null : server?.id,
          config,
        },
      );
      if (op === "save" && result != null) {
        select(result);
        toggle(false);
      }
      edit(undefined);
      reload((n) => n + 1);
    } catch (e) {
      restart.current = null;
      if (op === "refresh" && server) {
        setRows((old) =>
          old?.map((row) =>
            row.id === server.id
              ? { ...row, live: { ...row.live, refresh: null } }
              : row,
          ),
        );
        fail(tr("Falha ao atualizar capacidades. {0}", trm(String(e))));
      } else fail(trm(String(e)));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="mcp">
      <div className="mcpActions">
        <div className="mcpTitle">
          <h1>{tr("Conexões")}</h1>
          <small>
            {tr(
              "O que Claude e Codex podem acessar{0}. Servidores MCP do BÓRAX e conexões próprias dos agentes.",
              project
                ? tr(
                    " em {0}",
                    projects.find((p) => p.id === project)?.name ??
                      tr("neste projeto"),
                  )
                : "",
            )}
          </small>
        </div>
        {!editing && explore && (
          <button onClick={() => toggle(false)}>{tr("Servidores")}</button>
        )}
        {!editing && (
          <button
            className="primary"
            disabled={busy || !rows}
            onClick={() => {
              edit("new");
              fail("");
            }}
          >
            <Plus size={15} />
            {tr("Adicionar servidor")}
          </button>
        )}
      </div>
      <NodeNotice purpose={tr("servidores MCP instalados com npx")} />
      {error && (
        <div role="alert">
          {trm(error)}{" "}
          <button
            onClick={() => {
              fail("");
              reload((n) => n + 1);
            }}
          >
            {tr("Recarregar")}
          </button>
        </div>
      )}
      {editing ? (
        <Editor
          project={project}
          server={editing === "edit" ? server : undefined}
          busy={busy}
          cancel={() => {
            edit(undefined);
            fail("");
          }}
          save={(config) => void run("save", config)}
        />
      ) : !rows ? (
        !error && <p>{tr("Carregando servidores…")}</p>
      ) : (
        <>
          {explore ? (
            <Explorer
              {...{ rows, links, projects }}
              select={(id, k) => {
                select(id);
                start(k);
                toggle(false);
              }}
            />
          ) : (
            <>
              <div className="mcpActions">
                <strong>{tr("Serviços")}</strong>
                <select
                  aria-label={tr("Projeto para conexão")}
                  value={project}
                  disabled={busy}
                  onChange={(e) => {
                    scope({ current, id: +e.target.value });
                    start(undefined);
                  }}
                >
                  <option value={0}>{tr("Descoberta global")}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <ServiceList
                servers={rows}
                links={enabledServers}
                project={project}
                connections={connections}
                selected={
                  service ? "a" + service.key : server && "s" + server.id
                }
                select={(key) => {
                  if (!key) pick(undefined);
                  else if (key.startsWith("s")) {
                    select(+key.slice(1));
                    pick(undefined);
                    start(undefined);
                  } else pick(key.slice(1));
                }}
              />
              {service ? (
                <ServiceDetails service={service} connections={connections} />
              ) : (
                server && (
                  <Details
                    connections={connections}
                    explore={() => toggle(true)}
                    agent={profile ?? localProfile}
                    choose={saveProfile ?? setProfile}
                    server={server}
                    key={server.id + "-" + project}
                    {...{ link, project, initial, projects }}
                    toggleProject={(on) => void toggleProject(server.id, on)}
                    busy={busy}
                    edit={() => {
                      edit("edit");
                      fail("");
                    }}
                    action={(op) => void run(op)}
                  />
                )
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export function useMcpStartup(ready: boolean) {
  const [warning, warn] = useState("");
  useEffect(() => {
    if (!ready) return;
    let closed = false;
    async function startup() {
      const servers = await invoke<Server[]>("mcp_servers");
      if (!Array.isArray(servers) || closed) return;
      const auto = servers.filter(
        (s) => s.config.auto && s.live.status === "idle",
      );
      if (!auto.length) return;
      const links = await invoke<Link[]>("mcp_links");
      for (const server of auto) {
        if (closed) return;
        const saved = links.filter((l) => l.server === server.id);
        const options = saved.filter((l) => l.enabled);
        if (saved.length && !options.length) continue;
        if (options.length > 1) {
          warn(
            tr("MCP · selecione o projeto em Desenvolvimento → MCP Plugins."),
          );
          continue;
        }
        try {
          await invoke("mcp_connect", {
            id: server.id,
            project: options[0]?.project ?? null,
          });
        } catch {
          warn(
            tr("MCP · verifique a conexão em Desenvolvimento → MCP Plugins."),
          );
        }
      }
    }
    void startup().catch(() => {});
    return () => {
      closed = true;
    };
  }, [ready]);
  return warning;
}
