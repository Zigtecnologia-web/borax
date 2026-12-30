import { language, tr, trm } from "./i18n";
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
        <span role="status">{tr(phases[progress.phase])}</span>
        {percent !== undefined && <strong>{percent}%</strong>}
      </div>
      <progress
        aria-label={tr(phases[progress.phase])}
        max={100}
        value={percent}
      />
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
          ? trm(e)
          : tr("Não foi possível verificar as atualizações."),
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
            tr(
              "A atualização não foi aplicada. A versão anterior continua em uso.",
            ),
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
        typeof e === "string"
          ? trm(e)
          : tr("Não foi possível instalar a atualização."),
      );
    }
  }
  const label = release
    ? tr("Atualização disponível · BÓRAX {0}", release.version)
    : tr("Verificar atualizações");
  const title = done
    ? tr("Instalação concluída")
    : release
      ? tr("Nova versão disponível")
      : checking
        ? tr("Verificando atualizações…")
        : error
          ? tr("Atualização do BÓRAX")
          : tr("BÓRAX atualizado");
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
              {tr("BÓRAX {0}", version)}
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
              label={tr("Fechar atualização")}
              onClick={close}
            />
          )}
        </div>
        {release && (
          <>
            <div className="updateNotes">
              <strong>
                {tr("Novidades")}
                {release.date &&
                  ` · ${language() === "en" ? release.date : release.date.split("-").reverse().join("/")}`}
              </strong>
              <p>
                {release.notes || tr("Esta versão inclui melhorias no BÓRAX.")}
              </p>
            </div>
            <p>
              {tr(
                "O BÓRAX será reiniciado para aplicar a atualização. Salve seu trabalho antes de continuar.",
              )}
            </p>
          </>
        )}
        {done && <p>{tr("Você já está usando a nova versão do BÓRAX.")}</p>}
        {error && <p role="alert">{trm(error)}</p>}
        {progress ? (
          <UpdateProgress progress={progress} />
        ) : (
          <div className="updateActions">
            {release ? (
              <>
                <button onClick={close}>{tr("Agora não")}</button>
                <button
                  className="primary"
                  disabled={checking}
                  onClick={() => void install()}
                >
                  <Download />
                  {tr("Baixar e instalar")}
                </button>
              </>
            ) : error ? (
              <button className="primary" onClick={() => void check()}>
                <RefreshIcon spinning={checking} />
                {tr("Tentar novamente")}
              </button>
            ) : (
              done && (
                <button className="primary" onClick={close}>
                  {tr("Continuar")}
                </button>
              )
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
