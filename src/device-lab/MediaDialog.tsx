import { Camera, Video } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LabDialog } from "./LabDialog";
import type { Settings } from "./registry";

export function MediaDialog({
  video = false,
  settings,
  dismiss,
  confirm,
}: {
  video?: boolean;
  settings: Settings;
  dismiss: () => void;
  confirm: (framed: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [framed, setFramed] = useState(false);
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
        video ? "Gravar a tela do aparelho?" : "Capturar a tela do aparelho?"
      }
      description={
        video
          ? "O vídeo será salvo em MP4, sem áudio. Ao parar, escolha onde salvar."
          : "Escolha como a imagem deve aparecer no arquivo PNG."
      }
      actions={
        <>
          <button type="button" onClick={dismiss}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              dismiss();
              confirm(framed);
            }}
          >
            {video ? "Iniciar gravação" : "Capturar"}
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
        Incluir moldura do dispositivo
      </label>
      <small>
        {framed
          ? settings.profile.name +
            " · " +
            (settings.skin === "minimal"
              ? "Moldura minimalista"
              : "Moldura realista") +
            " · " +
            (video ? "Fundo neutro" : "Fundo transparente")
          : "Somente o conteúdo da aplicação."}
      </small>
      {video && (
        <small>
          Até 3 minutos · A gravação termina ao sair do Device Lab ou destacar o
          aparelho.
        </small>
      )}
    </LabDialog>
  );
}
