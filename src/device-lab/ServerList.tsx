import { RefreshIcon } from "../RefreshIcon";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Square, Radio } from "lucide-react";
import { Environment } from "./Environment";
import type { Instance, Manager } from "./useEnvironment";

function Logs({ job }: { job: Instance }) {
  const [text, set] = useState("");
  const { project, pid } = job;
  useEffect(() => {
    let live = true,
      timer: number;
    async function read() {
      try {
        const output = await invoke<string>("dev_logs", { project, pid });
        if (live) {
          set(output);
          timer = window.setTimeout(read, 1500);
        }
      } catch (e) {
        if (live) set(String(e));
      }
    }
    void read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [project, pid]);
  return <pre className="serverLog">{text || "Sem saída até agora."}</pre>;
}

export function ServerList({
  manager,
  onStop,
  canLaunch,
}: {
  manager: Manager;
  onStop: (urls: string[]) => void;
  canLaunch: boolean;
}) {
  const { data, error, instances, listeners, busy, run, pending } = manager;
  const [logs, show] = useState<number>();
  const [restarting, restart] = useState<number>();
  async function stop(job: Instance) {
    const urls = listeners.filter((l) => l.owner === job.pid).map((l) => l.url);
    if (await run(job, { stop: job.pid })) onStop(urls);
  }
  const external = listeners.filter((l) => !l.owner);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {canLaunch && !data && !error && <p role="status">Consultando portas…</p>}
      {pending && <p role="status">{pending}</p>}
      {data && (
        <>
          <h3>Servidores locais</h3>
          {!instances.length && !external.length && (
            <p>Nenhum servidor detectado.</p>
          )}
          {instances.map((job) => {
            const { pid, name, running } = job;
            const ports = listeners.filter((l) => l.owner === pid);
            return (
              <section key={pid} className="serverInstance">
                <div className="serverLine">
                  <div>
                    <strong>
                      {manager.entries.find(
                        (e) => e.directory === job.directory,
                      )?.label ?? "BÓRAX"}{" "}
                      · {job.manager} run {name}
                    </strong>
                    <small>
                      {running
                        ? ports.length
                          ? "Em execução"
                          : "Aguardando porta"
                        : job.conflict
                          ? "Porta em uso"
                          : "Encerrado"}{" "}
                      · PID {pid}
                    </small>
                  </div>
                  <button
                    className="action"
                    aria-expanded={logs === pid}
                    onClick={() => show(logs === pid ? undefined : pid)}
                  >
                    {logs === pid ? "Ocultar logs" : "Ver logs"}
                  </button>
                  {running && (
                    <>
                      <button
                        className="action"
                        disabled={busy || !!pending}
                        onClick={() => {
                          restart(pid);
                          void run(job, { restart: pid }).finally(() =>
                            restart(undefined),
                          );
                        }}
                      >
                        <RefreshIcon spinning={restarting === pid} />
                        Reiniciar
                      </button>
                      <button
                        className="action"
                        disabled={busy}
                        onClick={() => void stop(job)}
                      >
                        <Square />
                        Parar
                      </button>
                    </>
                  )}
                </div>
                {ports.map((l) => (
                  <div key={l.pid + "-" + l.port} className="serverLine">
                    <div>
                      <code>{l.url}</code>
                    </div>
                  </div>
                ))}
                {logs === pid && <Logs job={job} />}
              </section>
            );
          })}
          {external.map(({ pid, port, url, program }) => (
            <div key={pid + "-" + port} className="serverLine">
              <Radio />
              <div>
                <strong>Externo</strong>
                <code>{url}</code>
                <small>
                  {program} · PID {pid}
                </small>
              </div>
            </div>
          ))}
        </>
      )}
      {canLaunch ? (
        <Environment manager={manager} stop={stop} />
      ) : (
        <p>Selecione um projeto para iniciar um servidor.</p>
      )}
    </>
  );
}
