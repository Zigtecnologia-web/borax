import { tr } from "../i18n";
import { useRef, useState, type PointerEvent } from "react";
import { DeviceClock } from "./Clock";
import { desktop, MIN_WINDOW, type Settings } from "./registry";

/** Endereço como aparece na barra: sem o protocolo. */
export function shortUrl(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

const APPLE =
  "M9.9 7.4c0-1.6 1.3-2.4 1.4-2.4-.8-1.1-2-1.3-2.4-1.3-1-.1-2 .6-2.5.6s-1.3-.6-2.2-.6C3 3.7 1.9 4.4 1.3 5.5c-1.2 2.1-.3 5.2.9 6.9.6.8 1.2 1.7 2.1 1.7.8 0 1.2-.5 2.2-.5s1.3.5 2.2.5 1.5-.9 2-1.7c.7-.9.9-1.8 1-1.9-.1 0-1.8-.7-1.8-3.1ZM8.3 2.6c.5-.6.8-1.4.7-2.2-.7 0-1.5.5-2 1.1-.4.5-.8 1.3-.7 2.1.8.1 1.5-.4 2-1Z";

/**
 * Área de trabalho do notebook no modo navegador: barra de menus do macOS ou
 * barra de tarefas do Windows, e a janela do navegador com a URL. Com
 * onWindow, o canto da janela redimensiona; um duplo clique maximiza.
 */
export function Desktop({
  settings,
  url = "",
  factor,
  onWindow,
}: {
  settings: Settings;
  url?: string;
  /** Escala da moldura, para converter o arraste em pixels da tela. */
  factor: number;
  onWindow?: (size: [number, number] | null) => void;
}) {
  const d = desktop(settings);
  const drag = useRef<{ x: number; y: number; w: number; h: number }>(null);
  const [draft, setDraft] = useState<[number, number] | null>(null);
  if (!d) return null;
  const mac = settings.profile.platform === "macos";
  const [w, h] = draft ?? d.window;
  const address = shortUrl(url);
  const size = (e: PointerEvent): [number, number] => {
    const start = drag.current!;
    const clamp = (n: number, min: number, max: number) =>
      Math.round(Math.min(max, Math.max(min, n)));
    return [
      clamp(start.w + (e.clientX - start.x) / factor, MIN_WINDOW[0], d.max[0]),
      clamp(
        start.h + (e.clientY - start.y) / factor,
        MIN_WINDOW[1] + d.toolbar,
        d.max[1],
      ),
    ];
  };
  return (
    <div className="desktop" data-os={mac ? "macos" : "windows"}>
      <div
        className="deskWindow"
        style={{ top: d.menu, width: d.window[0], height: d.window[1] }}
        aria-hidden="true"
      >
        {mac ? (
          <div className="macToolbar" style={{ height: d.toolbar }}>
            <i />
            <i />
            <i />
            <span>{address}</span>
          </div>
        ) : (
          <div className="winToolbar" style={{ height: d.toolbar }}>
            <div className="winTabs">
              <span className="winTab">{address || tr("Nova guia")}</span>
              <span className="winControls">─ ☐ ✕</span>
            </div>
            <div className="winBar">
              <i />
              <i />
              <i />
              <span>{address}</span>
            </div>
          </div>
        )}
      </div>
      {mac && (
        <div className="macMenu" style={{ height: d.menu }} aria-hidden="true">
          <svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor">
            <path d={APPLE} />
          </svg>
          <b>{tr("Safari")}</b>
          <span>{tr("Arquivo")}</span>
          <span>{tr("Editar")}</span>
          <span>{tr("Visualizar")}</span>
          <span>{tr("Histórico")}</span>
          <span>{tr("Janela")}</span>
          <DeviceClock showDate />
        </div>
      )}
      {d.taskbar > 0 && (
        <div
          className="winTaskbar"
          style={{ height: d.taskbar }}
          aria-hidden="true"
        >
          <span className="winApps">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <DeviceClock showDate />
        </div>
      )}
      {draft && (
        <div
          className="deskDraft"
          style={{ top: d.menu, width: w, height: h }}
          role="status"
        >
          <b>
            {w} × {h - d.toolbar}
          </b>
        </div>
      )}
      {onWindow && (
        <div
          className="deskResize"
          role="button"
          tabIndex={-1}
          aria-label={tr("Redimensionar a janela do navegador")}
          title={tr("Arraste para redimensionar. Duplo clique maximiza.")}
          // Inteiro dentro da janela: na tela cheia, a borda da tela o cortaria.
          style={{ left: d.window[0] - 28, top: d.menu + d.window[1] - 28 }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              w: d.window[0],
              h: d.window[1],
            };
            setDraft(d.window);
          }}
          onPointerMove={(e) => drag.current && setDraft(size(e))}
          onPointerUp={(e) => {
            if (!drag.current) return;
            const next = size(e);
            drag.current = null;
            setDraft(null);
            const full = next[0] === d.max[0] && next[1] === d.max[1];
            onWindow(full ? null : next);
          }}
          onPointerCancel={() => {
            drag.current = null;
            setDraft(null);
          }}
          onDoubleClick={() => onWindow(null)}
        />
      )}
    </div>
  );
}
