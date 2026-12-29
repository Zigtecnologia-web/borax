import { RefreshIcon } from "./RefreshIcon";
import { CloseButton } from "./CloseButton";
import { Repositories } from "./Git";
import { invoke } from "@tauri-apps/api/core";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  lazy,
  Suspense,
} from "react";
import {
  ChevronRight,
  ChevronDown,
  FileCode2,
  Folder,
  FolderOpen,
  Search,
  Pencil,
  Save,
} from "lucide-react";
import type { Workspace } from "./workspace";
import { fileLanguage } from "./codeSyntax";

const MARKDOWN = ["md", "markdown", "mdown", "mkd", "mdx"];
type Item = { path: string; name: string; folder: boolean };
type Listing = { items: Item[]; limited: boolean; unreadable: number };
type Repo = { path: string; branch: string | null };

function useResource<T>(
  command: string,
  id: number,
  path: string,
  revision: number | string = 0,
  query = "",
  ignored = false,
) {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    // The resource is keyed by its caller. Keep the current view during refresh.
    const timer = setTimeout(
      () => {
        invoke<T>(command, { id, path, query, ignored })
          .then((result) => {
            if (!live) return;
            fail("");
            set(result);
          })
          .catch((err) => {
            if (live) fail(String(err));
          });
      },
      query ? 260 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [command, id, path, query, ignored, revision]);
  return { data, error, set };
}
type TreeProps = {
  ws: Workspace;
  id: number;
  path: string;
  query: string;
  ignored: boolean;
};
function Tree(props: TreeProps) {
  const { ws, id, path, query, ignored } = props;
  const { data, error } = useResource<Listing>(
    "list_files",
    id,
    path,
    ws.fileRevision,
    query,
    ignored,
  );
  const loaded = data !== undefined || !!error;
  useEffect(() => {
    if (loaded && path === "") ws.settle();
  }, [loaded, path]);
  const [expanded, expand] = useState<string[]>([]);
  const [count, more] = useState(100);
  if (error) return <small role="alert">{error}</small>;
  if (!data) return <small>Carregando…</small>;
  return (
    <>
      {data.items.slice(0, count).map((item) => {
        const open = expanded.includes(item.path);
        return (
          <div key={item.path}>
            <button
              className="item"
              title={item.path}
              aria-expanded={item.folder ? open : undefined}
              aria-current={
                !item.folder && ws.file === item.path ? "true" : undefined
              }
              onClick={() => {
                if (item.folder)
                  expand(
                    open
                      ? expanded.filter((s) => s !== item.path)
                      : [...expanded, item.path],
                  );
                else if (item.path !== ws.file || !ws.guard.current)
                  ws.show(item.path);
              }}
            >
              {item.folder ? (
                <>
                  {open ? <ChevronDown /> : <ChevronRight />}
                  {open ? <FolderOpen /> : <Folder />}
                </>
              ) : (
                <FileCode2 className="leaf" />
              )}
              <span className="truncate">{query ? item.path : item.name}</span>
            </button>
            {open && (
              <div className="subtree">
                <Tree {...props} path={item.path} query="" />
              </div>
            )}
          </div>
        );
      })}
      {data.items.length === 0 && (
        <small>{query ? "Nenhum resultado." : "Pasta vazia."}</small>
      )}
      {count < data.items.length && (
        <button className="action" onClick={() => more(count + 100)}>
          Ver mais
        </button>
      )}
      {data.limited && <small>Lista parcial. Refine a busca.</small>}
      {data.unreadable > 0 && <small>Alguns itens estão indisponíveis.</small>}
    </>
  );
}
export function Explorer({ ws, git }: { ws: Workspace; git: boolean }) {
  const [query, search] = useState("");
  const [ignored, toggle] = useState(false);
  const project = ws.current!;
  return (
    <div className="explorer">
      {git ? (
        <GitList key={project.id + ":" + ws.revision} ws={ws} />
      ) : (
        <>
          <ProjectHeading ws={ws} />
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label="Pesquisar arquivos"
              placeholder="Pesquisar arquivos"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label className="ignored">
            <input
              type="checkbox"
              checked={ignored}
              onChange={(e) => toggle(e.target.checked)}
            />
            Mostrar itens ignorados
          </label>
          <Tree
            key={JSON.stringify([query, ignored, ws.revision])}
            ws={ws}
            id={project.id}
            path=""
            query={query.trim()}
            ignored={ignored}
          />
        </>
      )}
    </div>
  );
}
function ProjectHeading({ ws }: { ws: Workspace }) {
  const project = ws.current!;
  return (
    <div className="treeTitle">
      <span title={project.path} className="truncate">
        {project.name}
      </span>
      <button
        className="icon"
        title="Atualizar"
        aria-label="Atualizar"
        onClick={ws.refresh}
      >
        <RefreshIcon spinning={ws.refreshing} />
      </button>
    </div>
  );
}
function GitList({ ws }: { ws: Workspace }) {
  const { data, error } = useResource<Repo[]>("detect_git", ws.current!.id, "");
  const settled = !!error || (!!data && !data.length);
  useEffect(() => {
    if (settled) ws.settle();
  }, [settled]);
  return (
    <>
      {(!data || error || data.some((repo) => repo.path === "")) && (
        <ProjectHeading ws={ws} />
      )}
      {error ? (
        <small role="alert">{error}</small>
      ) : data ? (
        <Repositories ws={ws} repos={data} />
      ) : (
        <small>Procurando…</small>
      )}
    </>
  );
}
const Document = lazy(() => import("./Document"));
const FileEditor = lazy(() => import("./FileEditor"));
type Draft = { version: number; initial: string; base: string; text: string };
type Pending = { next: () => void; reload?: boolean };

function LeaveEditor({
  pending,
  cancel,
  save,
  conflict,
}: {
  pending: Pending;
  cancel: () => void;
  save: () => void;
  conflict: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="filePrompt"
      ref={dialog}
      onCancel={cancel}
      aria-labelledby="fileQuestion"
    >
      <h3 id="fileQuestion">
        {pending.reload
          ? "Recarregar arquivo?"
          : conflict
            ? "Descartar alterações?"
            : "Salvar alterações?"}
      </h3>
      <p>
        {pending.reload || conflict
          ? "Descartar o rascunho mantém a versão do disco."
          : "O arquivo tem alterações não salvas."}
      </p>
      <div className="actions">
        <button className="action" onClick={cancel}>
          Cancelar
        </button>
        <button className="action" onClick={pending.next}>
          Descartar
        </button>
        {!pending.reload && !conflict && (
          <button className="action primary" onClick={save}>
            Salvar
          </button>
        )}
      </div>
    </dialog>
  );
}

export function Preview({ ws }: { ws: Workspace }) {
  const id = ws.current!.id;
  const { data, error, set } = useResource<string>(
    "read_file",
    id,
    ws.file,
    ws.fileRevision + ":" + ws.revision,
  );
  const [draft, edit] = useState<Draft>();
  const [pending, ask] = useState<Pending>();
  const [saving, savingNow] = useState(false);
  const [message, report] = useState("");
  const [saved, markSaved] = useState(false);
  const dirty = !!draft && draft.base !== draft.text;
  const conflict = !!draft && (Boolean(error) || draft.base !== data);
  const { guard } = ws;
  // Código abre no visualizador com números de linha e busca (sem substituir).
  const code = !MARKDOWN.includes(fileLanguage(ws.file));
  const [search, openSearch] = useState(0);

  function start(text: string) {
    edit((last) => ({
      version: (last?.version ?? 0) + 1,
      initial: text,
      base: text,
      text,
    }));
    report("");
    markSaved(false);
  }

  // A atualização automática nunca substitui um rascunho.
  useEffect(() => {
    if (draft && !dirty && !saving && data !== undefined && data !== draft.base)
      start(data);
  }, [data, draft, dirty, saving]);

  useLayoutEffect(() => {
    if (!dirty) return;
    const notify = (value: boolean) => {
      void invoke("editor_dirty", { dirty: value }).catch(() => {
        if (value)
          report("Não foi possível proteger o rascunho ao sair do aplicativo.");
      });
    };
    notify(true);
    return () => notify(false);
  }, [dirty]);

  function finish(next?: () => void) {
    ask(undefined);
    edit(undefined);
    report("");
    markSaved(false);
    next?.();
  }
  useLayoutEffect(() => {
    if (!draft) return;
    guard.current = (next) => {
      if (saving) return;
      if (dirty) ask({ next: () => finish(next) });
      else finish(next);
    };
    return () => {
      guard.current = null;
    };
  }, [guard, !!draft, dirty, saving]);

  async function save(after?: () => void) {
    if (!draft || saving || !dirty || conflict) return;
    ask(undefined);
    savingNow(true);
    report("");
    try {
      await invoke("save_file", {
        id,
        path: ws.file,
        original: draft.base,
        content: draft.text,
      });
      set(draft.text);
      edit({ ...draft, base: draft.text });
      markSaved(true);
      after?.();
    } catch (reason) {
      report(String(reason));
    } finally {
      savingNow(false);
      ws.refreshFiles();
    }
  }

  useEffect(() => {
    if (!draft) return;
    function key(event: KeyboardEvent) {
      if (
        dirty &&
        (((event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "r") ||
          event.key === "F5")
      ) {
        event.preventDefault();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!pending) void save();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return (
    <div className="preview">
      <div className="actions fileActions">
        {draft ? (
          <>
            <button
              className="action primary"
              title="Salvar (⌘S)"
              disabled={!dirty || saving || conflict}
              onClick={() => void save()}
            >
              <Save aria-hidden="true" />
              {saving ? "Salvando…" : "Salvar"}
            </button>
            <button
              className="action"
              disabled={saving}
              onClick={() => (dirty ? ask({ next: () => finish() }) : finish())}
            >
              {dirty ? "Cancelar" : "Concluir"}
            </button>
          </>
        ) : (
          data !== undefined &&
          !error && (
            <>
              {code && !!data && (
                <button
                  className="action"
                  title="Buscar no arquivo (⌘F)"
                  onClick={() => openSearch((n) => n + 1)}
                >
                  <Search aria-hidden="true" />
                  Buscar
                </button>
              )}
              <button
                className="action"
                disabled={ws.busy}
                onClick={() => start(data)}
              >
                <Pencil aria-hidden="true" />
                Editar
              </button>
            </>
          )
        )}
        <CloseButton
          label="Fechar arquivo"
          disabled={saving}
          onClick={ws.closeFile}
        />
      </div>
      <div className="filePath">
        {ws.current!.name} / {ws.file}
        {dirty ? (
          <span className="fileDirty" aria-label="Alterações não salvas">
            {" "}
            ●
          </span>
        ) : (
          saved && <span role="status"> · Salvo</span>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      {message && <div role="alert">{message}</div>}
      {draft && dirty && conflict && !error && data !== undefined && (
        <div className="fileConflict">
          <strong role="alert">
            O arquivo mudou no disco. Seu rascunho está preservado.
          </strong>
          <details>
            <summary>Ver versão do disco</summary>
            <pre>{data}</pre>
          </details>
          <button
            className="action"
            onClick={() =>
              ask({
                reload: true,
                next: () => {
                  ask(undefined);
                  start(data);
                },
              })
            }
          >
            Recarregar do disco
          </button>
        </div>
      )}
      {draft ? (
        <Suspense fallback={<p>Abrindo editor…</p>}>
          <FileEditor
            key={draft.version}
            path={ws.file}
            initial={draft.initial}
            locked={saving}
            onChange={(text) => {
              edit((prev) => prev && { ...prev, text });
              markSaved(false);
              report("");
            }}
          />
        </Suspense>
      ) : error ? null : data === undefined ? (
        <p>Carregando…</p>
      ) : !data ? (
        <p>Arquivo vazio.</p>
      ) : code ? (
        <Suspense fallback={<pre>{data}</pre>}>
          <FileEditor readOnly path={ws.file} initial={data} search={search} />
        </Suspense>
      ) : (
        <Suspense fallback={<pre>{data}</pre>}>
          <Document path={ws.file} source={data} />
        </Suspense>
      )}
      {pending && (
        <LeaveEditor
          pending={pending}
          conflict={conflict}
          cancel={() => ask(undefined)}
          save={() => void save(pending.next)}
        />
      )}
    </div>
  );
}
