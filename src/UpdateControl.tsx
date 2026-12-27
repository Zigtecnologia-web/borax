import { RefreshIcon } from "./RefreshIcon";
import { CloseButton } from "./CloseButton";
import { Channel, invoke } from "@tauri-apps/api/core";
import { CircleArrowDown, CircleCheck, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { version } from "../package.json";
import "./updates.css";

type Release = { version: string; notes: string; date: string | null };
type Progress =
  | { phase: "download"; received: number; total: number | null }
  | { phase: "verify" | "install" | "restart" };
const interval = 6 * 60 * 60 * 1000;
const phases = {
  download: "Baixando atualização…",
  verify: "Verificando assinatura…",
  install: "Instalando atualização…",
  restart: "Reabrindo o BÓRAX…",
};
function UpdateProgress({ progress }: { progress: Progress }) {
  const percent =
    progress.phase === "download" && progress.total
      ? Math.min(100, Math.floor((progress.received * 100) / progress.total))
      : undefined;
  return (
    <div className="updateProgress">
      <div>
        <span role="status">{phases[progress.phase]}</span>
        {percent !== undefined && <strong>{percent}%</strong>}
      </div>
      <progress aria-label={phases[progress.phase]} max={100} value={percent} />
    </div>
  );
}

export function UpdateControl() {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [release, setRelease] = useState<Release | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);

  async function check() {
    if (locked.current) return;
    locked.current = true;
    setChecking(true);
    setError("");
    try {
      const candidate = await invoke<Release | null>("check_update");
      setRelease(candidate?.version ? candidate : null);
    } catch (e) {
      setError(
        typeof e === "string"
          ? e
          : "Não foi possível verificar as atualizações.",
      );
    } finally {
      locked.current = false;
      setChecking(false);
    }
  }

  useEffect(() => {
    let live = true;
    let last = 0;
    function automatic() {
      if (
        document.hidden ||
        dialog.current?.open ||
        Date.now() - last < interval
      )
        return;
      last = Date.now();
      void check();
    }
    void invoke<boolean | null>("update_result")
      .then((result) => {
        if (!live || typeof result !== "boolean") return;
        setDone(result);
        if (!result)
          setError(
            "A atualização não foi aplicada. A versão anterior continua em uso.",
          );
        dialog.current?.showModal();
      })
      .catch(() => {});
    const initial = window.setTimeout(automatic, 3500);
    const timer = window.setInterval(automatic, interval + 4000);
    document.addEventListener("visibilitychange", automatic);
    return () => {
      live = false;
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", automatic);
    };
  }, []);

  async function install() {
    if (!release || locked.current) return;
    locked.current = true;
    setError("");
    setProgress({ phase: "download", received: 0, total: null });
    try {
      const channel = new Channel<Progress>();
      channel.onmessage = (value) => setProgress(value);
      await invoke("install_update", {
        version: release.version,
        progress: channel,
      });
      setProgress({ phase: "restart" });
    } catch (e) {
      locked.current = false;
      setProgress(null);
      setError(
        typeof e === "string" ? e : "Não foi possível instalar a atualização.",
      );
    }
  }
  const label = release
    ? `Atualização disponível · BÓRAX ${release.version}`
    : "Verificar atualizações";
  const title = done
    ? "Instalação concluída"
    : release
      ? "Nova versão disponível"
      : checking
        ? "Verificando atualizações…"
        : error
          ? "Atualização do BÓRAX"
          : "BÓRAX atualizado";
  const Icon =
    done || (!release && !checking && !error) ? CircleCheck : CircleArrowDown;
  const close = () => dialog.current?.close();
  return (
    <div className="updateControl">
      <button
        className="updateTrigger"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        data-available={!!release}
        onClick={() => {
          dialog.current?.showModal();
          if (!release) void check();
        }}
      >
        <CircleArrowDown />
      </button>
      <dialog
        ref={dialog}
        className="updateDialog"
        aria-labelledby="update-title"
        onCancel={(e) => {
          if (progress) e.preventDefault();
        }}
        onClose={() => setDone(false)}
      >
        <div className="updateHead">
          <span>
            <Icon />
          </span>
          <div>
            <h2 id="update-title">{title}</h2>
            <div>
              BÓRAX {version}
              {release && (
                <>
                  {" "}
                  → <strong>{release.version}</strong>
                </>
              )}
            </div>
          </div>
          {!progress && (
            <CloseButton
              className=""
              label="Fechar atualização"
              onClick={close}
            />
          )}
        </div>
        {release && (
          <>
            <div className="updateNotes">
              <strong>
                Novidades
                {release.date &&
                  ` · ${release.date.split("-").reverse().join("/")}`}
              </strong>
              <p>{release.notes || "Esta versão inclui melhorias no BÓRAX."}</p>
            </div>
            <p>
              O BÓRAX será reiniciado para aplicar a atualização. Salve seu
              trabalho antes de continuar.
            </p>
          </>
        )}
        {done && <p>Você já está usando a nova versão do BÓRAX.</p>}
        {error && <p role="alert">{error}</p>}
        {progress ? (
          <UpdateProgress progress={progress} />
        ) : (
          <div className="updateActions">
            {release ? (
              <>
                <button onClick={close}>Agora não</button>
                <button
                  className="primary"
                  disabled={checking}
                  onClick={() => void install()}
                >
                  <Download />
                  Baixar e instalar
                </button>
              </>
            ) : error ? (
              <button className="primary" onClick={() => void check()}>
                <RefreshIcon spinning={checking} />
                Tentar novamente
              </button>
            ) : (
              done && (
                <button className="primary" onClick={close}>
                  Continuar
                </button>
              )
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
