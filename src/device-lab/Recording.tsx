import { tr, trm } from "../i18n";
import { MediaDialog } from "./MediaDialog";
import { drawDevice, frameSize } from "./media";
import { metrics, type Settings } from "./registry";
import { accelerate, type Speed } from "./speed";
import { useEffect, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Video, Square, LoaderCircle } from "lucide-react";
import { LabButton } from "./LabButton";

const LIMIT = 180;
const FPS = 24;

// O canvas mantém as dimensões iniciais mesmo ao girar o aparelho.
function capture(
  image: HTMLImageElement,
  frame: RefObject<Settings> | null,
  finish: (video: Blob | null) => void,
  tick: (seconds: number) => void,
) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context || !image.naturalWidth || !image.naturalHeight)
    throw new Error(tr("Aguarde a imagem do aparelho e tente novamente."));
  const dimensions = frame
    ? frameSize(frame.current)
    : { width: image.naturalWidth, height: image.naturalHeight };
  const density = frame
    ? Math.min(
        image.naturalWidth / metrics(frame.current).width,
        1600 / Math.max(dimensions.width, dimensions.height),
      )
    : 1;
  canvas.width = 2 * Math.ceil((dimensions.width * density) / 2);
  canvas.height = 2 * Math.ceil((dimensions.height * density) / 2);
  const draw = () => {
    const w = image.naturalWidth,
      h = image.naturalHeight;
    if (!w || !h) return;
    if (frame) {
      const view = metrics(frame.current);
      // Durante a rotação, aguarde o primeiro quadro na nova orientação.
      const landscape = w > h;
      if (landscape !== view.width > view.height) return;
      context.fillStyle = "#000";
      context.fillRect(0, 0, canvas.width, canvas.height);
      drawDevice(context, image, frame.current);
      return;
    }
    const scale = Math.min(canvas.width / w, canvas.height / h);
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      (canvas.width - w * scale) / 2,
      (canvas.height - h * scale) / 2,
      w * scale,
      h * scale,
    );
  };
  draw();
  if (!canvas.captureStream || typeof MediaRecorder === "undefined")
    throw new Error(tr("Gravação de vídeo indisponível neste navegador."));
  const stream = canvas.captureStream(FPS);
  const release = () => stream.getTracks().forEach((track) => track.stop());
  const chunks: Blob[] = [];
  let size = 0;
  let failed = false;
  let recorder: MediaRecorder;
  let timer: number;
  function stop() {
    clearInterval(timer);
    if (recorder.state !== "inactive") recorder.stop();
  }
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: "video/mp4;codecs=avc1.42E01E",
      videoBitsPerSecond: 2_000_000,
    });
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return;
      chunks.push(data);
      size += data.size;
      if (size >= 48 * 1024 * 1024) stop();
    };
    recorder.onerror = () => {
      failed = true;
      stop();
    };
    recorder.onstop = () => {
      clearInterval(timer);
      release();
      finish(failed || !size ? null : new Blob(chunks, { type: "video/mp4" }));
    };
    recorder.start(1000);
  } catch {
    release();
    throw new Error(tr("Este navegador não conseguiu iniciar a gravação MP4."));
  }
  const started = performance.now();
  let elapsed = 0;
  timer = window.setInterval(() => {
    const seconds = Math.floor((performance.now() - started) / 1000);
    if (seconds >= LIMIT) return stop();
    if (seconds !== elapsed) {
      elapsed = seconds;
      tick(seconds);
    }
    draw();
  }, 1000 / FPS);
  return stop;
}

export function Recording({
  screen,
  settings,
  ready,
  session,
  notice,
}: {
  settings: Settings;
  screen: RefObject<HTMLImageElement | null>;
  ready: boolean;
  session: number;
  notice: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = useRef(settings);
  useEffect(() => {
    current.current = settings;
  }, [settings]);
  const stop = useRef<(() => void) | null>(null);
  const [state, setState] = useState<"idle" | "recording" | "saving">("idle");
  const [elapsed, tick] = useState(0);
  const recording = state === "recording";

  useEffect(
    () => () => {
      stop.current?.();
      setOpen(false);
    },
    [session],
  );

  async function finish(video: Blob | null, speed: Speed) {
    stop.current = null;
    setState("saving");
    try {
      if (!video) throw new Error(tr("Não foi possível gerar o vídeo."));
      const saved = await invoke<boolean>(
        "lab_save_video",
        accelerate(await video.arrayBuffer(), speed),
      );
      notice(saved ? tr("Vídeo salvo.") : tr("Gravação descartada."));
    } catch (error) {
      notice(trm(String(error)));
    } finally {
      setState("idle");
    }
  }

  function begin(framed: boolean, speed: Speed) {
    if (!ready || !session || !screen.current || stop.current) return;
    try {
      stop.current = capture(
        screen.current,
        framed ? current : null,
        (video) => finish(video, speed),
        tick,
      );
      notice("");
      tick(0);
      setState("recording");
    } catch (error) {
      notice(trm(String(error)));
    }
  }

  return (
    <>
      <LabButton
        type="button"
        className="icon labRecord"
        disabled={state === "saving" || (!recording && (!session || !ready))}
        aria-label={
          recording
            ? tr("Parar gravação")
            : state === "saving"
              ? tr("Salvando vídeo")
              : tr("Gravar tela")
        }
        aria-pressed={recording}
        onClick={() => (recording ? stop.current?.() : setOpen(true))}
      >
        {recording ? (
          <>
            <Square fill="currentColor" />
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
          </>
        ) : state === "saving" ? (
          <LoaderCircle />
        ) : (
          <Video />
        )}
      </LabButton>
      {open && (
        <MediaDialog
          video
          settings={settings}
          dismiss={() => setOpen(false)}
          confirm={begin}
        />
      )}
    </>
  );
}
