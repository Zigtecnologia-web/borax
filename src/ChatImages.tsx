import { tr } from "./i18n";
import { CloseButton } from "./CloseButton";
import { invoke } from "@tauri-apps/api/core";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Check,
  Download,
  ImageIcon,
  Maximize2,
  Minus,
  Plus,
} from "lucide-react";
import "./chatImages.css";

type ImageData = { mime: string; data: string };
type Preview = { image: ImageData; label: string };
const OpenImage = createContext<(preview: Preview) => void>(() => {});

function imageUrl(image: ImageData) {
  return "data:" + image.mime + ";base64," + image.data;
}

function SaveImage({
  image,
  compact = false,
}: {
  image: ImageData;
  compact?: boolean;
}) {
  const [state, setState] = useState<"ready" | "saving" | "saved" | "error">(
    "ready",
  );
  useEffect(() => {
    if (state !== "saved" && state !== "error") return;
    const timer = setTimeout(
      () => setState("ready"),
      state === "saved" ? 2400 : 6000,
    );
    return () => clearTimeout(timer);
  }, [state]);
  async function save() {
    setState("saving");
    try {
      const saved = await invoke<boolean>("save_chat_image", { image });
      setState(saved ? "saved" : "ready");
    } catch {
      setState("error");
    }
  }
  return (
    <>
      <button
        type="button"
        className={compact ? "saveImage compactSave" : "saveImage"}
        aria-label={tr("Baixar imagem")}
        title={tr("Baixar imagem original")}
        disabled={state === "saving"}
        onClick={save}
      >
        {state === "saved" ? (
          <Check aria-hidden="true" />
        ) : (
          <Download aria-hidden="true" />
        )}
        {!compact && (state === "saved" ? tr("Salva") : tr("Baixar"))}
      </button>
      {state === "error" && (
        <span role="alert" className="saveImageError">
          {tr(
            "Não foi possível salvar. Confira a pasta e a extensão do arquivo.",
          )}
        </span>
      )}
    </>
  );
}

export function ChatSurface({ children }: { children: ReactNode }) {
  const [preview, open] = useState<Preview>();
  return (
    <OpenImage.Provider value={open}>
      <div className="chat">{children}</div>
      {preview && <Viewer {...preview} dismiss={() => open(undefined)} />}
    </OpenImage.Provider>
  );
}

function Viewer({ image, label, dismiss }: Preview & { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = useState<number>();
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  function scale(factor: number) {
    const img = picture.current;
    if (!img?.naturalWidth) return;
    const current = zoom ?? img.clientWidth / img.naturalWidth;
    setZoom(Math.min(5, Math.max(0.05, current * factor)));
  }
  return (
    <dialog
      ref={dialog}
      className="imageViewer"
      aria-label={tr("Visualizar {0}", label)}
      onClose={dismiss}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey) return;
        if (e.key === "+" || e.key === "=") scale(1.25);
        if (e.key === "-") scale(0.8);
        if (e.key === "0") setZoom(undefined);
      }}
    >
      <div className="imageTools">
        <span className="truncate" title={label}>
          {label}
        </span>
        <button
          type="button"
          aria-label={tr("Diminuir imagem")}
          disabled={zoom === 0.05}
          onClick={() => scale(0.8)}
        >
          <Minus />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          title={tr("Tamanho original")}
        >
          100%
        </button>
        <button
          type="button"
          aria-label={tr("Ampliar imagem")}
          disabled={zoom === 5}
          onClick={() => scale(1.25)}
        >
          <Plus />
        </button>
        {zoom && <small>{Math.round(zoom * 100)}%</small>}
        <SaveImage image={image} />
        <CloseButton
          className=""
          label={tr("Fechar imagem")}
          hint={tr("Fechar imagem (Esc)")}
          onClick={() => dialog.current?.close()}
        />
      </div>
      <div className="imageCanvas">
        <img
          src={imageUrl(image)}
          ref={picture}
          alt={label}
          draggable={false}
          title={tr(
            "Clique duas vezes para alternar entre o tamanho original e a imagem inteira",
          )}
          style={
            zoom
              ? {
                  width: (picture.current?.naturalWidth ?? 0) * zoom,
                  maxWidth: "none",
                  maxHeight: "none",
                }
              : undefined
          }
          onDoubleClick={() => setZoom(zoom ? undefined : 1)}
        />
      </div>
    </dialog>
  );
}

export function Thumbnail({
  image,
  label,
  expand,
}: {
  image: ImageData;
  label: string;
  expand?: boolean;
}) {
  const open = useContext(OpenImage);

  const [broken, failed] = useState(false);
  if (broken) return <span role="status">{tr("Imagem indisponível")}</span>;
  return (
    <>
      <button
        type="button"
        className="imageThumb"
        aria-label={tr("Visualizar {0}", label)}
        title={tr("Visualizar {0}", label)}
        onClick={() => open({ image, label })}
      >
        <img
          src={imageUrl(image)}
          alt={label}
          decoding="async"
          onError={() => failed(true)}
        />
        {expand && <Maximize2 aria-hidden="true" />}
      </button>
      {expand && <SaveImage compact image={image} />}
    </>
  );
}

type Reference = {
  project: number;
  session: number;
  kind: "queue" | "turn" | "reply";
  id: number;
};
export function ChatImages({
  count,
  ...source
}: Reference & { count?: number }) {
  if (!count) return null;
  return (
    <div
      className={source.kind === "reply" ? "replyImages" : "chatImages"}
      role={source.kind === "reply" ? "group" : undefined}
      aria-label={
        source.kind === "reply" ? tr("Imagens da resposta") : undefined
      }
    >
      {Array.from({ length: count }, (_, index) => (
        <StoredImage
          key={[
            source.project,
            source.session,
            source.kind,
            source.id,
            index,
          ].join("/")}
          {...source}
          index={index}
        />
      ))}
    </div>
  );
}

function StoredImage({
  project,
  session,
  kind,
  id,
  index,
}: Reference & { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, show] = useState(false);
  const [image, set] = useState<ImageData | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      show(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => show(entry.isIntersecting),
      { rootMargin: "160px" },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) {
      set(undefined);
      return;
    }
    let alive = true;
    invoke<ImageData>("get_chat_image", {
      project,
      session,
      source: { kind, id },
      index,
    })
      .then((data) => {
        if (alive) set(data);
      })
      .catch(() => {
        if (alive) set(null);
      });
    return () => {
      alive = false;
    };
  }, [visible, project, session, kind, id, index, attempt]);
  return (
    <span ref={ref} className="imageSlot">
      {image ? (
        <Thumbnail
          image={image}
          expand={kind === "reply"}
          label={
            (kind === "reply" ? tr("imagem da resposta ") : tr("imagem ")) +
            (index + 1)
          }
        />
      ) : image === null ? (
        <button
          type="button"
          onClick={() => {
            set(undefined);
            retry((n) => n + 1);
          }}
        >
          {tr("Tentar novamente")}
        </button>
      ) : (
        <ImageIcon aria-label={tr("Carregando imagem")} />
      )}
    </span>
  );
}
