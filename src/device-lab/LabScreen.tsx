import { tr } from "../i18n";
import {
  useEffect,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

function modifiers(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}) {
  return +e.altKey | (+e.ctrlKey << 1) | (+e.metaKey << 2) | (+e.shiftKey << 3);
}

/**
 * Imagem da sessão e repasse da entrada ao Chromium. Usada pela janela
 * principal e pela janela flutuante; as coordenadas seguem o viewport lógico,
 * independentemente do zoom aplicado à moldura.
 */
export function LabScreen({
  screen,
  view,
  active,
  send,
}: {
  screen: RefObject<HTMLImageElement | null>;
  view: { width: number; height: number };
  active: boolean;
  send: (action: object) => unknown;
}) {
  useEffect(() => {
    const img = screen.current;
    if (!img) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = point(e);
      void send({ type: "wheel", x, y, dx: e.deltaX, dy: e.deltaY });
    };
    img.addEventListener("wheel", wheel, { passive: false });
    return () => img.removeEventListener("wheel", wheel);
  });

  function point(e: { clientX: number; clientY: number }) {
    const rect = screen.current!.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * view.width) / (rect.width || 1),
      ((e.clientY - rect.top) * view.height) / (rect.height || 1),
    ];
  }
  function pointer(phase: "down" | "move" | "up") {
    return (e: PointerEvent<HTMLImageElement>) => {
      if (phase === "down") {
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const [x, y] = point(e);
      void send({
        type: "pointer",
        phase,
        x,
        y,
        pressed: phase === "down" || (phase === "move" && e.buttons > 0),
      });
    };
  }
  function key(down: boolean) {
    return (e: KeyboardEvent<HTMLImageElement>) => {
      if (e.metaKey && ["r", "q", "w"].includes(e.key.toLowerCase())) return;
      e.preventDefault();
      void send({ type: "key", key: e.key, down, modifiers: modifiers(e) });
    };
  }

  return (
    <img
      ref={screen}
      className="labScreen"
      alt=""
      draggable={false}
      tabIndex={active ? 0 : -1}
      hidden={!active}
      aria-label={tr("Tela da aplicação")}
      onPointerDown={pointer("down")}
      onPointerMove={pointer("move")}
      onPointerUp={pointer("up")}
      onPointerCancel={pointer("up")}
      onKeyDown={key(true)}
      onKeyUp={key(false)}
      onPaste={(e) => {
        e.preventDefault();
        void send({
          type: "text",
          text: e.clipboardData.getData("text/plain"),
        });
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
