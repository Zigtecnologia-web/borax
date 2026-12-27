import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { DeviceClock } from "./Clock";
import { Desktop } from "./Desktop";
import { VirtualKeyboard } from "./VirtualKeyboard";
import { Wifi, BatteryFull, Signal } from "lucide-react";
import {
  base,
  bezel,
  finish,
  outline,
  rotated,
  scale,
  screen,
  typing,
  type Settings,
} from "./registry";
import "./lab.css";

export function DeviceFrame({
  settings,
  float = false,
  send,
  onWindow,
  children,
}: {
  settings: Settings;
  /** Janela flutuante: sem palco nem folga, e a moldura arrasta a janela. */
  float?: boolean;
  /** Repasse das teclas do teclado virtual à sessão. */
  send?: (action: object) => unknown;
  /** Notebook: redimensionar ou maximizar a janela do navegador. */
  onWindow?: (size: [number, number] | null) => void;
  children: ReactNode;
}) {
  const { profile, grid, safe, zoom, mode } = settings;
  const wide = rotated(settings);
  const { width, height, insets } = screen(settings);
  const [top, right, bottom, left] = insets;
  const browser = mode === "browser";
  const keyboard = typing(settings);
  // No modo navegador a página começa abaixo da barra de status. Em tela
  // cheia, só o teclado virtual tira espaço dela.
  const viewport = browser
    ? { top, right, bottom, left }
    : { inset: 0, bottom: keyboard ? bottom : 0 };
  const stage = useRef<HTMLDivElement>(null);
  const [size, resize] = useState([0, 0]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);
  const tablet = profile.form === "tablet";
  const laptop = profile.form === "laptop";
  const rim = bezel(settings);
  const frame = 2 * rim;
  const [side, depth] = base(settings);
  const outer = outline(settings);
  const factor = scale(zoom, outer.width, outer.height, size[0], size[1]);
  const drag = float ? { "data-tauri-drag-region": true } : {};
  const pad = float ? [0, 0] : [52, 56];
  // A base do notebook fica abaixo da tampa; a tampa sobe para centralizar.
  const lift = (depth * factor) / 2;
  const style = {
    width: width + frame,
    height: height + frame,
    transform: `translate(-50%,calc(-50% - ${lift}px)) scale(${factor})`,
    "--radius": profile.radius + "px",
    "--bezel": rim + "px",
    "--metal": profile.finishes[finish(settings)][1],
  } as CSSProperties;
  return (
    <div
      {...drag}
      className="labStage"
      ref={stage}
      data-float={float || undefined}
    >
      <div
        className="labCanvas"
        style={{
          width: outer.width * factor + pad[0],
          height: outer.height * factor + pad[1],
        }}
      >
        <div
          {...drag}
          className="handset"
          data-skin={settings.skin}
          data-os={profile.platform}
          data-model={profile.id}
          data-form={profile.form}
          data-wide={wide}
          style={style}
        >
          {settings.skin === "realistic" && (
            <MetalEdge radius={profile.radius + rim} />
          )}
          {rim > 0 && (
            <div
              className="hardware"
              style={{
                width: (laptop ? width : profile.width) + frame,
                height: (laptop ? height : profile.height) + frame,
              }}
            >
              <i />
              <i />
              <i />
              <i />
              {settings.skin === "realistic" && !tablet && !laptop && (
                <>
                  <b className="earpiece" />
                  <b className="antenna" />
                  <b className="antenna lower" />
                </>
              )}
              {profile.camera === "bezel" && <b className="bezelCamera" />}
            </div>
          )}
          <div
            {...drag}
            className="glass"
            data-touch={settings.touch}
            data-mode={mode}
          >
            {laptop && browser && (
              <Desktop
                settings={settings}
                url={settings.url}
                factor={factor}
                onWindow={onWindow}
              />
            )}
            <div className="labViewport" style={viewport}>
              {children}
              {grid && <div className="labGrid" />}
            </div>
            {safe && (
              <div className="labSafe" style={{ top, right, bottom, left }}>
                <b>
                  {width - left - right} × {height - top - bottom}
                </b>
              </div>
            )}
            {profile.camera === "notch" && <div className="notch" />}
            {keyboard && <VirtualKeyboard settings={settings} send={send} />}
            {laptop ? null : (
              <div className="systemBars" aria-hidden="true">
                {(!wide || tablet || profile.platform === "android") && (
                  <div
                    className="phoneStatus"
                    style={
                      tablet || profile.platform === "android"
                        ? { height: top }
                        : undefined
                    }
                  >
                    <DeviceClock
                      showDate={tablet && profile.platform === "ios"}
                    />
                    {profile.platform === "ios" ? (
                      <AppleIndicators />
                    ) : (
                      <div>
                        <Wifi />
                        <Signal />
                        <BatteryFull />
                      </div>
                    )}
                  </div>
                )}
                {profile.camera !== "bezel" && (
                  <div className={profile.camera} />
                )}
                {!keyboard && <div className="gesture" />}
              </div>
            )}
          </div>
          {depth > 0 && (
            <div
              {...drag}
              className="laptopBase"
              style={{ left: -side, right: -side, height: depth }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function AppleIndicators() {
  return (
    <svg width="78" height="14" viewBox="0 0 78 14" fill="currentColor">
      {[5, 7, 10, 13].map((height, i) => (
        <rect
          key={i}
          x={i * 5}
          y={13.5 - height}
          width="3.6"
          height={height}
          rx="1"
        />
      ))}
      <path d="M24 4Q33 -3.2 42 4L40 6Q33 .5 26 6ZM27 7Q33 2 39 7L37 9Q33 5.8 29 9ZM30 10Q33 7.6 36 10L33 13.4Z" />
      <rect
        x="48"
        y="1"
        width="25"
        height="12"
        rx="3.5"
        fill="none"
        stroke="currentColor"
        strokeOpacity=".5"
      />
      <rect x="49.5" y="2.5" width="22" height="9" rx="2" />
      <path d="M75 5Q78 7 75 9Z" opacity=".6" />
    </svg>
  );
}

// Os chanfros acompanham o raio de cada modelo sem esticar os cantos.
function MetalEdge({ radius }: { radius: number }) {
  return (
    <svg
      className="metalEdge"
      aria-hidden="true"
      width="100%"
      height="100%"
      fill="none"
    >
      {(
        [
          [0.5, "#000", 0.6],
          [1.5, "#fff", 0.58],
          [4.5, "#000", 0.38],
          [5.5, "#fff", 0.5],
          [7, "#000", 0.8],
          [8, "#fff", 0.09],
        ] as const
      ).map(([offset, stroke, opacity]) => {
        return (
          <rect
            key={offset}
            x={offset}
            y={offset}
            rx={radius - offset}
            width={`calc(100% - ${2 * offset}px)`}
            height={`calc(100% - ${2 * offset}px)`}
            stroke={stroke}
            strokeOpacity={opacity}
          />
        );
      })}
    </svg>
  );
}
