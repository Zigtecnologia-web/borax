import { RefreshIcon } from "./RefreshIcon";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FolderOpen, GitBranch, ArrowLeft, FileText } from "lucide-react";
import type { Workspace } from "./workspace";

export type Diff = { repo: string; path: string; status: string };
type Repo = { path: string; branch: string | null };
type Overview = {
  branch: string;
  changes: Omit<Diff, "repo">[];
  history: string;
};
function description(status: string) {
  if (status === "??") return "Novo arquivo";
  const labels: Record<string, string> = {
    A: "Adicionado",
    M: "Modificado",
    D: "Excluído",
    U: "Conflito",
    T: "Tipo alterado",
  };
  return [
    status[0] !== " " ? labels[status[0]] + " no índice" : "",
    status[1] !== " " ? labels[status[1]] + " localmente" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function useGit<T>(
  command: string,
  project: number,
  repo?: string,
  path?: string,
) {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    set(undefined);
    fail("");
    invoke<T>(command, { project, repo, path })
      .then((value) => {
        if (live) set(value);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [command, project, repo, path]);
  return { data, error };
}
/** Sem as ferramentas da Apple, oferece o instalador oficial. */
function GitError({ text }: { text: string }) {
  const [opened, open] = useState(false);
  const tools = text.startsWith("Instale as Ferramentas de Linha de Comando");
  return (
    <div role="alert">
      {text}
      {tools && (
        <>
          {" "}
          <button
            className="link"
            onClick={() =>
              void invoke("install_developer_tools").then(() => open(true))
            }
          >
            Instalar ferramentas
          </button>
          {opened && (
            <small>
              Conclua a instalação na janela da Apple e atualize o painel.
            </small>
          )}
        </>
      )}
    </div>
  );
}
function Changes({ ws, repo }: { ws: Workspace; repo: string }) {
  const { data, error } = useGit<Overview>(
    "git_overview",
    ws.current!.id,
    repo,
  );
  const loaded = data !== undefined || !!error;
  useEffect(() => {
    if (loaded) ws.settle();
  }, [loaded]);
  const [count, more] = useState(60);
  if (error) return <GitError text={error} />;
  if (!data) return <small>Consultando o Git…</small>;
  return (
    <>
      <div className="repository">
        <GitBranch />
        <strong>{data.branch}</strong>
      </div>
      <h2>Alterações · {data.changes.length}</h2>
      {!data.changes.length && <small>Nenhuma alteração.</small>}
      {data.changes.slice(0, count).map((change) => (
        <button
          key={change.path}
          className="changed"
          title={change.path}
          onClick={() => ws.showDiff({ ...change, repo })}
        >
          <span className="truncate">
            {change.path}
            <small>{description(change.status)}</small>
          </span>
        </button>
      ))}
      {count < data.changes.length && (
        <button className="action" onClick={() => more((n) => n + 60)}>
          Ver mais
        </button>
      )}
      <h2>Histórico recente</h2>
      {data.history ? (
        data.history
          .trimEnd()
          .split("\n")
          .map((commit, i) => (
            <div className="commit" key={i}>
              {commit}
            </div>
          ))
      ) : (
        <small>Nenhum commit.</small>
      )}
    </>
  );
}
export function Repositories({ ws, repos }: { ws: Workspace; repos: Repo[] }) {
  const [extra, add] = useState<string[]>([]);
  const [selected, choose] = useState(ws.diff?.repo ?? repos[0]?.path);
  const [error, fail] = useState("");
  const paths = Array.from(
    new Set([
      ...repos.map((r) => r.path),
      ...extra,
      ...(selected !== undefined ? [selected] : []),
    ]),
  );
  const browse = (
    <button
      className="icon"
      aria-label="Escolher repositório"
      title="Escolher repositório"
      onClick={async () => {
        try {
          const folder = await invoke<string | null>("choose_directory", {
            project: ws.current!.id,
          });
          if (folder !== null) {
            fail("");
            add([...extra, folder]);
            choose(folder);
          }
        } catch (e) {
          fail(String(e));
        }
      }}
    >
      <FolderOpen />
    </button>
  );
  return (
    <>
      {!repos.some((repo) => repo.path === "") && (
        <div className="repository gitNotice">
          <GitBranch aria-hidden="true" />
          <span className="gitProject" role="status">
            <span className="truncate" title={ws.current!.path}>
              {ws.current!.name}
            </span>
            <small>
              {repos.length ? "Git apenas em subpastas" : "Sem repositório Git"}
            </small>
          </span>
          <div className="gitTools">
            {!paths.length && browse}
            <button
              className="icon"
              title="Atualizar"
              aria-label="Atualizar"
              onClick={ws.refresh}
            >
              <RefreshIcon spinning={ws.refreshing} />
            </button>
          </div>
        </div>
      )}
      {paths.length > 0 && (
        <div className="gitPicker">
          {" "}
          <select
            aria-label="Repositório"
            value={selected}
            onChange={(e) => choose(e.target.value)}
          >
            {paths.map((path) => (
              <option key={path} value={path}>
                {path || ws.current!.name}
              </option>
            ))}
          </select>
          {browse}
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      {selected !== undefined && (
        <Changes
          key={selected + ":" + ws.revision + ":" + ws.fileRevision}
          ws={ws}
          repo={selected}
        />
      )}
    </>
  );
}
export function DiffView({ ws, diff }: { ws: Workspace; diff: Diff }) {
  const { data, error } = useGit<string>(
    "git_diff",
    ws.current!.id,
    diff.repo,
    diff.path,
  );
  const loaded = data !== undefined || !!error;
  useEffect(() => {
    if (loaded) ws.settle();
  }, [loaded]);
  const all = data?.split("\n") ?? [];
  const [count, more] = useState(600);
  return (
    <div className="preview">
      <div className="actions">
        <button className="action" onClick={() => ws.show()}>
          <ArrowLeft />
          Projetos
        </button>
        {diff.status[1] !== "D" && diff.status[0] !== "D" && (
          <button
            className="action"
            onClick={() =>
              ws.show([diff.repo, diff.path].filter(Boolean).join("/"))
            }
          >
            <FileText />
            Ver arquivo
          </button>
        )}
        <button
          className="icon"
          onClick={ws.refresh}
          title="Atualizar diferenças"
        >
          <RefreshIcon spinning={ws.refreshing} />
        </button>
      </div>
      <div className="filePath">
        {diff.repo || ws.current?.name} / {diff.path}
      </div>
      <p>{description(diff.status)}</p>
      {error ? (
        <GitError text={error} />
      ) : data === undefined ? (
        <p>Carregando…</p>
      ) : data === "" ? (
        <p>Nenhuma diferença disponível.</p>
      ) : (
        <>
          <pre className="patch">
            {all.slice(0, count).map((line, i) => (
              <span
                key={i}
                className={
                  line.startsWith("+")
                    ? "added"
                    : line.startsWith("-")
                      ? "removed"
                      : line.startsWith("@@")
                        ? "range"
                        : ""
                }
              >
                {line + "\n"}
              </span>
            ))}
          </pre>
          {count < all.length && (
            <button className="action" onClick={() => more((n) => n + 600)}>
              Mostrar mais linhas
            </button>
          )}
        </>
      )}
    </div>
  );
}
