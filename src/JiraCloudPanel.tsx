import { useEffect, useRef, useState } from "react";
import { cloudAvailable, connectCloud, type CloudIssue } from "./JiraCloud";
import { filterProjects, type JiraProject } from "./JiraCatalog";

type Connection = Awaited<ReturnType<typeof connectCloud>>;

export function JiraCloudPanel({ project }: { project: number }) {
  const [available, setAvailable] = useState<boolean>();
  const [connection, setConnection] = useState<Connection>();
  const [cloud, setCloud] = useState("");
  const [account, setAccount] = useState("");
  const [projects, setProjects] = useState<JiraProject[]>([]);
  const [offset, setOffset] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<{
    items: CloudIssue[];
    skipped: number;
  }>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const session = useRef<Connection | undefined>(undefined);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    let live = true;
    void cloudAvailable().then(
      (value) => {
        if (live) setAvailable(!!value);
      },
      () => {
        if (live) setAvailable(false);
      },
    );
    return () => {
      live = false;
      active.current = false;
      void session.current?.disconnect().catch(() => {});
    };
  }, []);
  async function run(message: string, action: () => Promise<void>) {
    if (pending) return;
    setError("");
    setPending(message);
    try {
      await action();
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (active.current) setPending("");
    }
  }
  function clear() {
    setAccount("");
    setSearch("");
    setCode("");
    setProjects([]);
    setOffset(null);
    setPreview(undefined);
  }
  async function load(c: Connection, id: string, start = 0) {
    if (!start) {
      clear();
      setCloud(id);
    }
    const api = c.site(id);
    if (!start) {
      const user = await api.account();
      if (!active.current) return;
      setAccount(user.name);
    }
    const page = await api.projects(start);
    if (!active.current) return;
    const merged = new Map((start ? projects : []).map((p) => [p.key, p]));
    for (const item of page.items) merged.set(item.key, item);
    if (start && merged.size === projects.length)
      throw Error("O Jira repetiu a página de projetos.");
    setProjects([...merged.values()]);
    setOffset(page.next);
  }
  async function login() {
    const c = await connectCloud(project);
    if (!active.current) {
      await c.disconnect();
      return;
    }
    session.current = c;
    setConnection(c);
    await load(c, c.sites[0].id);
  }
  async function disconnect() {
    const old = session.current;
    session.current = undefined;
    clear();
    setCloud("");
    setConnection(undefined);
    await old?.disconnect();
  }
  async function previewIssues() {
    if (!connection || !code) return;
    setPreview(undefined);
    const result = await connection.site(cloud).preview(code);
    if (active.current) setPreview(result);
  }
  const visible = filterProjects(projects, search);
  if (available === undefined)
    return <p role="status">Verificando disponibilidade…</p>;
  if (!available)
    return (
      <p role="status">
        A conexão direta com o Jira Cloud ainda não está configurada nesta
        versão. Para importar tarefas agora, use a opção MCP com uma conexão
        cadastrada no BÓRAX.
      </p>
    );
  return (
    <>
      <p>
        Consulte as demandas abertas atribuídas a você ou relatadas por você.
        Esta prévia é somente leitura e não altera o vínculo MCP. A sessão
        termina ao sair desta opção.
      </p>
      <fieldset disabled={!!pending}>
        {!connection ? (
          <button
            className="taskPrimary"
            onClick={() =>
              void run("Conclua a autorização no navegador…", login)
            }
          >
            Conectar Jira Cloud
          </button>
        ) : (
          <>
            <label>
              Site Jira
              <select
                value={cloud}
                onChange={(e) => {
                  const id = e.target.value;
                  void run("Consultando site…", () => load(connection, id));
                }}
              >
                {connection.sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.url}
                  </option>
                ))}
              </select>
            </label>
            {account && <p>Conta · {account}</p>}
            {projects.length ? (
              <div className="jiraProjects">
                <label>
                  Projeto Jira
                  <input
                    type="search"
                    placeholder="Buscar por nome ou sigla"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCode("");
                      setPreview(undefined);
                    }}
                  />
                </label>
                <div role="group" aria-label="Projetos disponíveis">
                  {visible.map((item) => (
                    <button
                      key={item.key}
                      aria-pressed={item.key === code}
                      onClick={() => {
                        setCode(item.key);
                        setPreview(undefined);
                      }}
                    >
                      <span>{item.name}</span>
                      <b>{item.key}</b>
                    </button>
                  ))}
                  {!visible.length && (
                    <p>Nenhum projeto encontrado nesta lista.</p>
                  )}
                </div>
                {offset !== null && (
                  <button
                    className="taskWide"
                    onClick={() =>
                      void run("Carregando projetos…", () =>
                        load(connection, cloud, offset),
                      )
                    }
                  >
                    Carregar mais projetos
                  </button>
                )}
                <button
                  className="taskPrimary"
                  disabled={!code}
                  onClick={() =>
                    void run("Consultando demandas…", previewIssues)
                  }
                >
                  Consultar minhas demandas
                </button>
              </div>
            ) : (
              !pending && (
                <>
                  <p>{!error && "Nenhum projeto disponível neste site."}</p>
                  <button
                    className="taskWide"
                    onClick={() =>
                      void run("Consultando site…", () =>
                        load(connection, cloud),
                      )
                    }
                  >
                    Consultar projetos novamente
                  </button>
                </>
              )
            )}
            {preview && (
              <section aria-label="Demandas do Jira Cloud">
                <p role="status">
                  Demandas em aberto · {preview.items.length}
                  {preview.skipped > 0 && " · Ignoradas: " + preview.skipped}
                </p>
                <ul className="cloudIssues">
                  {preview.items.map((item) => (
                    <li key={item.id}>
                      <b>{item.key}</b> · {item.title}
                      <small>{item.status}</small>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <button
              className="taskWide"
              onClick={() => void run("Desconectando…", disconnect)}
            >
              Desconectar Jira Cloud
            </button>
          </>
        )}
      </fieldset>
      {pending && <p role="status">{pending}</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
