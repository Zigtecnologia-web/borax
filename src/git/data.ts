import { trm } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Task } from "../Tasks";
import {
  isGithub,
  type Branches,
  type Links,
  type Pulls,
  type Repo,
} from "./model";

const noLinks: Links = { tasks: {}, bases: {} };
export type Data = { repos: Repo[]; tasks: Task[]; links: Links };

/** Repositórios do projeto, com branches, tarefas e vínculos. */
export async function loadGit(
  project: number,
  extra: string[] = [],
): Promise<Data> {
  const [found, tasks, links] = await Promise.all([
    invoke<{ path: string }[]>("detect_git", { id: project, path: "" }),
    invoke<Task[]>("list_tasks", { project }).catch(() => []),
    invoke<Links>("git_links", { project }).catch(() => noLinks),
  ]);
  const paths = [...new Set([...extra, ...found.map((r) => r.path)])]
    .slice(0, 12)
    .sort();
  const repos = await Promise.all(
    paths.map(async (path): Promise<Repo> => {
      try {
        const data = await invoke<Branches>("git_branches", {
          project,
          repo: path,
          base: links.bases[path] ?? null,
        });
        return { path, data };
      } catch (e) {
        return { path, error: trm(String(e)) };
      }
    }),
  );
  return { repos, tasks, links };
}

// Repositórios em subpastas mais profundas, escolhidos nesta execução.
const extras = new Map<number, string[]>();

export function useGit(project: number) {
  const [data, set] = useState<Data>();
  const [error, fail] = useState("");
  const [loading, load] = useState(true);
  const pulls = useRef(new Map<string, Pulls>());
  const seq = useRef(0);
  useEffect(
    () => () => {
      seq.current = -1;
    },
    [],
  );
  const reload = useCallback(
    async (online = false) => {
      if (seq.current < 0) seq.current = 0;
      const turn = ++seq.current;
      const live = () => seq.current === turn;
      load(true);
      try {
        const next = await loadGit(project, extras.get(project));
        if (!live()) return;
        const attach = () =>
          set({
            ...next,
            repos: next.repos.map((r) => ({
              ...r,
              pulls: pulls.current.get(r.path),
            })),
          });
        attach();
        fail("");
        // Os pull requests dependem da rede e chegam depois da tela pronta.
        const pending = next.repos.filter(
          (r) =>
            isGithub(r.data?.web) && (online || !pulls.current.has(r.path)),
        );
        await Promise.all(
          pending.map(async (r) => {
            const list = await invoke<Pulls>("git_pulls", {
              project,
              repo: r.path,
            }).catch((): Pulls => ({ state: "error", items: [] }));
            pulls.current.set(r.path, list);
            if (live()) attach();
          }),
        );
      } catch (e) {
        if (live()) fail(trm(String(e)));
      } finally {
        if (live()) load(false);
      }
    },
    [project],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  const add = (path: string) => {
    extras.set(project, [path, ...(extras.get(project) ?? [])]);
    void reload();
  };
  return { data, error, loading, reload, add };
}
