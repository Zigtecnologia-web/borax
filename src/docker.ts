import { tr, trm } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";

export type Container = {
  id: string;
  name: string;
  image: string;
  ports: string;
  status: string;
  project: string;
  service: string;
  number: string;
  created: string;
  started: string;
  finished: string;
  state: string;
  restarting: boolean;
  exit: number;
  policy: string;
  limit: number;
  usage: null | {
    cpu: number;
    bytes: number;
    percent: number | null;
    pids: number | null;
  };
};
type Snapshot = { context: string; containers: Container[] };
type Runtime = "Colima" | "Docker Desktop";
type Action =
  | { kind: "startEngine"; runtime: Runtime }
  | { kind: "start" | "stop"; id: string };
type Failure = {
  runtime?: Runtime | null;
  context: string;
  offline: boolean;
  message: string;
};
export const interval = 5000;
let pending: Promise<Snapshot> | undefined;
function snapshot() {
  return (pending ??= invoke<Snapshot>("docker_snapshot").finally(() => {
    pending = undefined;
  }));
}
export function useDocker(visible = true) {
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState<Failure>();
  const [busy, setBusy] = useState(true);
  const [updated, setUpdated] = useState<Date>();
  const [cycle, setCycle] = useState(0);
  const refresh = useCallback(() => setCycle((n) => n + 1), []);
  const [progress, setProgress] = useState("");
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState("");
  const execute = useCallback(
    async (context: string, action: Action, label: string) => {
      setProgress(
        (action.kind === "stop" ? tr("Parando ") : tr("Iniciando ")) +
          label +
          "…",
      );
      setFailure("");
      try {
        // A periodic sample may already be using the Docker CLI.
        await pending?.catch(() => undefined);
        await invoke("docker_action", { context, action });
      } catch (e) {
        setFailure(
          typeof e === "string"
            ? trm(e)
            : tr("Falha na operação com {0}.", label),
        );
      } finally {
        setBusy(true);
        setChecking(true);
        setProgress("");
        refresh();
      }
    },
    [refresh],
  );
  useEffect(() => {
    if (!visible || progress) return;
    let alive = true,
      timer: number | undefined,
      loading = false;
    async function poll() {
      window.clearTimeout(timer);
      if (document.hidden || loading) return;
      loading = true;
      setBusy(true);
      const start = Date.now();
      try {
        const result = await snapshot();
        if (alive) {
          setData(result);
          setError(undefined);
          setUpdated(new Date());
        }
      } catch (e) {
        if (alive)
          setError(
            typeof e === "object" && e && "offline" in e
              ? (e as Failure)
              : {
                  context: "",
                  offline: false,
                  message: tr("Falha na comunicação com o Docker."),
                },
          );
      } finally {
        loading = false;
        if (alive) {
          setChecking(false);
          setBusy(false);
          if (!document.hidden)
            timer = window.setTimeout(
              poll,
              Math.max(1000, interval - (Date.now() - start)),
            );
        }
      }
    }
    void poll();
    document.addEventListener("visibilitychange", poll);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [cycle, visible, progress]);
  return {
    data,
    error,
    busy,
    updated,
    refresh,
    progress,
    locked: !!progress || checking,
    execute,
    failure,
    dismiss: () => setFailure(""),
  };
}

export function duration(c: Container, now: number) {
  const end = ["running", "paused"].includes(c.state)
    ? now
    : Date.parse(c.finished);
  const seconds = Math.floor((end - Date.parse(c.started)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0 || c.started.startsWith("0001"))
    return "—";
  const min = Math.floor(seconds / 60),
    h = Math.floor(min / 60);
  return h >= 24
    ? Math.floor(h / 24) + "d " + (h % 24) + "h"
    : h
      ? h + "h " + (min % 60) + "min"
      : min
        ? min + "min " + (seconds % 60) + "s"
        : seconds + "s";
}
