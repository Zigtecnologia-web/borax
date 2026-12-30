import { tr } from "../i18n";
import { Camera, Video } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LabDialog } from "./LabDialog";
import type { Settings } from "./registry";
import type { Speed } from "./speed";

export function MediaDialog({
  video = false,
  settings,
  dismiss,
  confirm,
}: {
  video?: boolean;
  settings: Settings;
  dismiss: () => void;
  confirm: (framed: boolean, speed: Speed) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [framed, setFramed] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <LabDialog
      ref={dialog}
      onCancel={dismiss}
      icon={video ? <Video /> : <Camera />}
      title={
        video
          ? tr("Gravar a tela do aparelho?")
          : tr("Capturar a tela do aparelho?")
      }
      description={
        video
          ? tr(
              "O vídeo será salvo em MP4, sem áudio. Ao parar, escolha onde salvar.",
            )
          : tr("Escolha como a imagem deve aparecer no arquivo PNG.")
      }
      actions={
        <>
          <button type="button" onClick={dismiss}>
            {tr("Cancelar")}
          </button>
          <button
            type="button"
            onClick={() => {
              dismiss();
              confirm(framed, speed);
            }}
          >
            {video ? tr("Iniciar gravação") : tr("Capturar")}
          </button>
        </>
      }
    >
      <label className="labIncludeFrame">
        <input
          type="checkbox"
          checked={framed}
          onChange={(event) => setFramed(event.currentTarget.checked)}
        />
        {tr("Incluir moldura do dispositivo")}
      </label>
      <small>
        {framed
          ? tr(
              "{0} · {1} · Fundo preto",
              settings.profile.name,
              settings.skin === "minimal"
                ? tr("Moldura minimalista")
                : tr("Moldura realista"),
            )
          : tr("Somente o conteúdo da aplicação.")}
      </small>
      {video && (
        <fieldset className="labSpeed">
          <legend>{tr("Velocidade do vídeo")}</legend>
          {([1, 2] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="labSpeed"
                checked={speed === value}
                onChange={() => setSpeed(value)}
              />
              {value}x
            </label>
          ))}
        </fieldset>
      )}
      {video && (
        <small>
          {speed === 2 &&
            tr(
              "O vídeo salvo terá metade do tempo gravado, com todos os quadros. ",
            )}
          {tr(
            "Até 3 minutos · A gravação termina ao sair do Device Lab ou destacar o aparelho.",
          )}
        </small>
      )}
    </LabDialog>
  );
}
