import { tr } from "./i18n";
import { CloseButton } from "./CloseButton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize, Minus, Plus } from "lucide-react";
import { viewBoxOf } from "./diagramTools";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;

const clamp = (v: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v));

/**
 * A diagram full size over the window: fits on open, zooms with the buttons, the keyboard, pinch or ⌘ + wheel, and
 * pans by dragging. Escape or the close button returns to the reply. The picture is a copy of the drawn SVG, so it
 * stays as inert as the original.
 */
export default function DiagramViewer({
  svg,
  onClose,
}: {
  svg: SVGSVGElement;
  onClose: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const natural = useRef({ width: 1, height: 1 });

  const fit = () => {
    const area = stage.current?.getBoundingClientRect();
    if (!area) return;
    const { width, height } = natural.current;
    const zoom = clamp(
      Math.min((area.width - 48) / width, (area.height - 48) / height, 2),
    );
    setView({
      zoom,
      x: (area.width - width * zoom) / 2,
      y: (area.height - height * zoom) / 2,
    });
  };

  useLayoutEffect(() => {
    const copy = svg.cloneNode(true) as SVGSVGElement;
    const box = viewBoxOf(svg);
    natural.current = { width: box.width || 1, height: box.height || 1 };
    copy.removeAttribute("id");
    copy.setAttribute("width", String(natural.current.width));
    copy.setAttribute("height", String(natural.current.height));
    copy.style.maxWidth = "none";
    holder.current?.replaceChildren(copy);
    fit();
    closeButton.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svg]);

  const zoomAt = (factor: number, cx?: number, cy?: number) =>
    setView((v) => {
      const area = stage.current?.getBoundingClientRect();
      const px = cx ?? (area ? area.width / 2 : 0);
      const py = cy ?? (area ? area.height / 2 : 0);
      const zoom = clamp(v.zoom * factor);
      const k = zoom / v.zoom;
      return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "+" || e.key === "=") zoomAt(1.25);
      else if (e.key === "-") zoomAt(0.8);
      else if (e.key === "0") fit();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  useEffect(() => {
    const area = stage.current;
    if (!area) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = area.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey)
        zoomAt(
          Math.exp(-e.deltaY / 200),
          e.clientX - r.left,
          e.clientY - r.top,
        );
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    area.addEventListener("wheel", wheel, { passive: false });
    return () => area.removeEventListener("wheel", wheel);
  }, []);

  return createPortal(
    <div
      className="diagramViewer"
      role="dialog"
      aria-modal="true"
      aria-label={tr("Diagrama ampliado")}
    >
      <div className="diagramViewerBar">
        <span>{Math.round(view.zoom * 100)}%</span>
        <button
          type="button"
          aria-label={tr("Diminuir")}
          title={tr("Diminuir (−)")}
          onClick={() => zoomAt(0.8)}
        >
          <Minus />
        </button>
        <button
          type="button"
          aria-label={tr("Aumentar")}
          title={tr("Aumentar (+)")}
          onClick={() => zoomAt(1.25)}
        >
          <Plus />
        </button>
        <button
          type="button"
          aria-label={tr("Ajustar à janela")}
          title={tr("Ajustar à janela (0)")}
          onClick={fit}
        >
          <Maximize />
        </button>
        <CloseButton
          ref={closeButton}
          className=""
          hint={tr("Fechar (Esc)")}
          onClick={onClose}
        />
      </div>
      <div
        ref={stage}
        className="diagramStage"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX - view.x, y: e.clientY - view.y };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (start)
            setView((v) => ({
              ...v,
              x: e.clientX - start.x,
              y: e.clientY - start.y,
            }));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onClick={(e) => {
          if ((e.target as Element).closest?.("a")) e.preventDefault();
        }}
      >
        <div
          ref={holder}
          className="diagramCanvas"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
          }}
        />
      </div>
    </div>,
    document.querySelector(".studio") ?? document.body,
  );
}
