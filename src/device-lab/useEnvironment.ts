import { tr, trm } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";

type Listener = {
  project: number;
  pid: number;
  program: string;
  port: number;
  url: string;
  owner?: number | null;
};
type Script = { directory: string; name: string; manager: string };
export type Instance = Script & {
  project: number;
  pid: number;
  port: number;
  preferred: number | null;
  running: boolean;
  conflict: boolean;
};
type Snapshot = { listeners: Listener[]; instances: Instance[] };
type Choice = {
  directory: string;
  name: string;
  port: number | null;
  selected: boolean;
  target: boolean;
};
type Application = {
  directory: string;
  label: string;
  manager: string;
  framework: string;
  scripts: string[];
  suggested: string | null;
};
type Catalog = {
  applications: Application[];
  choices: Choice[];
  links: string[];
  warnings: string[];
};
type Entry = Application & Choice;

function normalize(entries: Entry[]) {
  const target =
    entries.find((e) => e.selected && e.target) ??
    entries.find((e) => e.selected);
  return entries.map((e) => ({ ...e, target: e === target }));
}
export function configure(catalog: Catalog) {
  const saved = catalog.choices;
  const available = new Map(
    catalog.applications.map((app) => [app.directory, app]),
  );
  const entries: Entry[] = [];
  let missing = false;
  for (const choice of saved) {
    const app = available.get(choice.directory);
    if (!app?.scripts.includes(choice.name)) {
      if (choice.selected) missing = true;
      continue;
    }
    entries.push({ ...app, ...choice });
    available.delete(choice.directory);
  }
  const suggested = catalog.applications.filter((a) => a.suggested);
  for (const app of available.values()) {
    const selected = !saved.length && suggested.length === 1 && !!app.suggested;
    entries.push({
      ...app,
      name: app.suggested ?? "",
      port: null,
      selected,
      target: selected,
    });
  }
  return { entries: normalize(entries), missing };
}
function owned(snapshot: Snapshot, pid: number, project: number) {
  const job = snapshot.instances.find(
    (j) => j.project === project && j.pid === pid,
  );
  if (!job?.running) return;
  const ports = snapshot.listeners.filter(
    (l) => l.project === project && l.owner === pid,
  );
  return (
    ports.find((l) => l.port === job.port) ??
    (ports.length === 1 ? ports[0] : undefined)
  );
}
type Action = { stop: number } | { restart: number };
export function useServerManager(visible: boolean, project: number) {
  const [data, set] = useState<Snapshot>();
  const [entries, edit] = useState<Entry[]>([]);
  const [catalog, load] = useState<Catalog>();
  const [dirty, mark] = useState(false);
  const [missing, flag] = useState(false);
  const [busy, work] = useState(false);
  const [pending, wait] = useState("");
  const [error, fail] = useState("");
  const [ready, open] = useState<Listener>();
  const sequence = useRef(0);
  const scan = useRef(0);
  const [scanning, scanningNow] = useState(false);
  const selected = entries.filter((e) => e.selected);
  const instances = data?.instances.filter((j) => j.project === project) ?? [];
  const listeners = data?.listeners.filter((l) => l.project === project) ?? [];

  async function snapshot() {
    const result = await invoke<Snapshot>("dev_servers", { project });
    if (result?.instances && result?.listeners) set(result);
    return result;
  }
  async function discover() {
    const n = ++scan.current;
    scanningNow(true);
    try {
      const result = await invoke<Catalog>("dev_catalog", { project });
      if (result && scan.current === n) {
        const model = configure(result);
        load(result);
        edit(model.entries);
        flag(model.missing);
        mark(false);
      }
    } catch (e) {
      if (scan.current === n) fail(trm(String(e)));
    } finally {
      if (scan.current === n) scanningNow(false);
    }
  }
  function cancel() {
    sequence.current++;
    wait("");
    open(undefined);
    fail("");
  }
  useEffect(() => {
    if (!visible || !project) return;
    let alive = true,
      timer: number;
    if (!dirty) void discover();
    async function poll() {
      try {
        if (!document.hidden) await snapshot();
      } catch (e) {
        if (alive) fail(trm(String(e)));
      } finally {
        if (alive) timer = window.setTimeout(poll, 4000);
      }
    }
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
      sequence.current++;
      scan.current++;
      wait("");
      open(undefined);
      scanningNow(false);
    };
  }, [visible, project]);

  function update(next: Entry[]) {
    edit(normalize(next));
    mark(true);
    fail("");
  }
  async function persist() {
    if (!dirty && !missing) return;
    if (
      entries.some(
        (e) =>
          (e.selected && !e.name) ||
          (e.port !== null &&
            (!Number.isInteger(e.port) || e.port < 1024 || e.port > 65535)),
      )
    )
      throw new Error(
        tr(
          "Escolha o script e use uma porta entre 1024 e 65535 ou deixe em branco.",
        ),
      );
    const choices = entries
      .filter((e) => e.name)
      .map(({ directory, name, port, selected, target }) => ({
        directory,
        name,
        port,
        selected,
        target,
      }));
    await invoke("dev_save", { project, choices });
    mark(false);
    flag(false);
  }
  async function configureAction(
    action: "save" | "link" | "refresh",
    remove?: string,
  ) {
    work(true);
    fail("");
    try {
      if (dirty || action === "save") await persist();
      if (action === "link") await invoke("dev_link", { project, remove });
      if (action !== "save") {
        await discover();
        await snapshot();
      }
    } catch (e) {
      fail(trm(String(e)));
    } finally {
      work(false);
    }
  }
  async function launch(items: (Entry | Instance)[], action?: Action) {
    const token = ++sequence.current;
    work(true);
    fail("");
    open(undefined);
    const started: number[] = [];
    let target: number | undefined;
    try {
      if (!action) await persist();
      for (const item of items) {
        if (sequence.current !== token) return false;
        const { name, directory } = item;
        const port = "preferred" in item ? item.preferred : item.port;
        const pid = await invoke<number | null>("dev_script", {
          request: { project, name, directory, port, ...action },
        });
        if (sequence.current !== token) return false;
        if (action && "stop" in action) {
          await snapshot();
          return true;
        }
        if (!pid) {
          if (started.length)
            fail(
              tr(
                "Inicialização cancelada. Os serviços já iniciados continuam ativos.",
              ),
            );
          return false;
        }
        started.push(pid);
        if (items.length === 1 || ("target" in item && item.target))
          target = pid;
        const label = "label" in item ? item.label : name;
        wait(
          tr("Aguardando {0} ({1}/{2})…", label, started.length, items.length),
        );
        const deadline = Date.now() + 30000;
        while (sequence.current === token) {
          const current = await snapshot();
          if (sequence.current !== token) return false;
          const exited = current.instances.find(
            (j) => started.includes(j.pid) && !j.running,
          );
          if (exited)
            throw new Error(
              exited.conflict
                ? tr(
                    "Porta em uso. Escolha outra porta ou tente iniciar novamente.",
                  )
                : tr("Um servidor foi encerrado. Consulte os logs."),
            );
          if (started.every((id) => owned(current, id, project))) {
            if (started.length === items.length && target)
              open(owned(current, target, project));
            break;
          }
          if (Date.now() >= deadline)
            throw new Error(
              tr(
                "Não foi possível identificar a porta de {0}. Consulte os logs.",
                label,
              ),
            );
          await new Promise((resolve) => window.setTimeout(resolve, 650));
        }
      }
      return true;
    } catch (e) {
      if (sequence.current === token)
        fail(
          trm(String(e)) +
            (started.length > 1
              ? tr(" Confira os serviços que continuam ativos.")
              : ""),
        );
      return false;
    } finally {
      work(false);
      wait("");
    }
  }
  return {
    data,
    entries,
    selected,
    instances,
    listeners,
    catalog,
    dirty,
    missing,
    busy: busy || scanning,
    scanning,
    ready,
    error,
    pending,
    cancel,
    update,
    run: (item: Entry | Instance, action?: Action) => launch([item], action),
    start: () => launch(selected),
    save: () => configureAction("save"),
    link: (remove?: string) => configureAction("link", remove),
    reload: () => configureAction("refresh"),
  };
}
export type Manager = ReturnType<typeof useServerManager>;
