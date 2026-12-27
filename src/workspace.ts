import type { Diff } from "./Git";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";

export type Project = {
  id: number;
  name: string;
  path: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
};
export type Workspace = ReturnType<typeof useProjects>;

export function useProjects(enabled: boolean, onOpen: () => void) {
  const guard = useRef<((next: () => void) => void) | null>(null);
  const leave = useCallback((next: () => void) => {
    if (guard.current) guard.current(next);
    else next();
  }, []);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, select] = useState<number>();
  const [diff, setDiff] = useState<Diff>();
  const [file, setFile] = useState("");
  const [error, fail] = useState("");
  const [busy, work] = useState(false);
  const [activation, activated] = useState(0);
  const [revision, refresh] = useState(0);
  // Liga no Atualizar e desliga quando a tela recarregada avisa (ADR 103).
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!refreshing) return;
    const timer = setTimeout(() => setRefreshing(false), 8000);
    return () => clearTimeout(timer);
  }, [refreshing]);
  const [fileRevision, invalidateFiles] = useState(0);
  useEffect(() => {
    if (selected === undefined) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = listen<number>("files-change", ({ payload }) => {
      if (!live || payload !== selected || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        invalidateFiles((n) => n + 1);
      }, 350);
    }).catch(() => {
      if (live)
        fail("Atualização automática indisponível. Use Atualizar em Arquivos.");
    });
    return () => {
      live = false;
      clearTimeout(timer);
      void off.then((stop) => stop?.());
    };
  }, [selected]);
  const current = projects.find((p) => p.id === selected);
  // Libera a reconexão automática do início só depois de restaurar o projeto.
  const [restored, finishRestore] = useState(false);
  async function reload() {
    const rows = await invoke<Project[]>("list_projects");
    setProjects(rows);
    return rows;
  }
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // Reabre o último projeto escolhido, já com o MCP dele (ADR 086). A lista
    // vem ordenada pelo último acesso. O app fica no Início, que mostra
    // "Continue de onde parou" (ADR 093). Uma pasta ausente também fica lá.
    reload()
      .then(async (rows) => {
        const last = Array.isArray(rows) ? rows[0] : undefined;
        if (!last || !live) return;
        try {
          await invoke("activate_project", { id: last.id });
        } catch {
          return;
        }
        if (!live) return;
        select(last.id);
        activated((n) => n + 1);
        await resume(last.id);
      })
      .catch(() => fail("Não foi possível carregar os projetos."))
      .finally(() => {
        if (live) finishRestore(true);
      });
    return () => {
      live = false;
    };
  }, [enabled]);
  async function run(operation: () => Promise<void>) {
    if (busy) return;
    work(true);
    fail("");
    try {
      await operation();
    } catch (reason) {
      fail(String(reason));
    } finally {
      work(false);
    }
  }
  function show(path = "") {
    setDiff(undefined);
    setFile(path);
    onOpen();
  }
  function activate(id: number) {
    select(id);
    activated((n) => n + 1);
    show();
  }
  /** Reconecta em segundo plano os MCP já aprovados neste projeto. */
  async function resume(id: number) {
    try {
      await invoke("mcp_resume", { project: id });
    } catch {
      /* A tela MCP mostra o estado de cada servidor. */
    }
  }
  function pick(name: string | null) {
    return run(async () => {
      const id = await invoke<number | null>("pick_project", { name });
      if (id === null) return;
      await reload();
      activate(id);
      void resume(id);
    });
  }
  /**
   * Cria o projeto em Documentos/BÓRAX, sem diálogo. Devolve "exists" quando o
   * nome já existe, para a tela oferecer abrir o projeto existente.
   */
  async function create(
    name: string,
    reuse = false,
  ): Promise<"ok" | "exists" | "failed"> {
    if (busy) return "failed";
    work(true);
    fail("");
    try {
      const id = await invoke<number>("create_project", { name, reuse });
      await reload();
      activate(id);
      void resume(id);
      return "ok";
    } catch (reason) {
      const text = String(reason);
      if (text.startsWith("Esse nome já existe")) return "exists";
      fail(text);
      return "failed";
    } finally {
      work(false);
    }
  }
  function open(id: number, after?: () => void) {
    return run(async () => {
      await invoke("activate_project", { id });
      await reload();
      activate(id);
      void resume(id);
      after?.();
    });
  }
  function favorite(project: Project) {
    return run(async () => {
      await invoke("favorite_project", {
        id: project.id,
        favorite: !project.favorite,
      });
      await reload();
    });
  }
  function remove(id: number) {
    return run(async () => {
      await invoke("remove_project", { id });
      if (id === selected) {
        select(undefined);
        setDiff(undefined);
        setFile("");
      }
      await reload();
    });
  }
  function external(id: number, path = "") {
    return run(async () => {
      await invoke("open_external", { id, path });
    });
  }
  return {
    projects,
    current,
    restored,
    file,
    guard,
    leave,
    closeFile: () => leave(() => setFile("")),
    /** Fecha arquivo e diferença sem abrir a página do projeto (lista de Projetos). */
    list: (next: () => void) =>
      leave(() => {
        setDiff(undefined);
        setFile("");
        next();
      }),
    refreshFiles: () => invalidateFiles((n) => n + 1),
    diff,
    showDiff: (value: Diff) =>
      leave(() => {
        setFile("");
        setDiff(value);
        onOpen();
      }),
    error,
    busy,
    activation,
    revision,
    fileRevision,
    refresh: () => {
      setRefreshing(true);
      refresh((n) => n + 1);
    },
    refreshing,
    settle: () => setRefreshing(false),
    dismiss: () => fail(""),
    show: (path = "") => leave(() => show(path)),
    open: (id: number, after?: () => void) => leave(() => void open(id, after)),
    pick: (name: string | null) => leave(() => void pick(name)),
    create: (name: string, reuse = false) =>
      new Promise<"ok" | "exists" | "failed">((done) =>
        leave(() => void create(name, reuse).then(done)),
      ),
    favorite,
    remove,
    external,
  };
}
