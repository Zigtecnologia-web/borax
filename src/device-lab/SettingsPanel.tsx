import { useEffect, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import {
  finish,
  type Skin,
  devices,
  zooms,
  metrics,
  pick,
  scaleIndex,
  networks,
  locales,
  timezones,
  places,
  type Env,
  type Engine,
  type Keyboard,
  type Mode,
  type Settings,
} from "./registry";
export type Controls = {
  settings: Settings;
  change: (patch: Partial<Settings>) => void;
};
export function Models({ settings, change }: Controls) {
  return (
    <select
      aria-label="Aparelho"
      value={settings.profile.id}
      onChange={(e) =>
        change(
          pick(
            settings,
            devices.find((p) => p.id === e.target.value)!,
          ),
        )
      }
    >
      {(
        [
          ["phone", "Celulares"],
          ["tablet", "Tablets"],
          ["laptop", "Notebooks"],
        ] as const
      ).map(([form, label]) => (
        <optgroup key={form} label={label}>
          {devices
            .filter((p) => p.form === form)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}
export function Zoom({ settings, change }: Controls) {
  return (
    <select
      aria-label="Zoom"
      value={settings.zoom}
      onChange={(e) => change({ zoom: Number(e.target.value) })}
    >
      {zooms.map((z) => (
        <option key={z} value={z}>
          {z ? z * 100 + "%" : "Ajustar"}
        </option>
      ))}
    </select>
  );
}
/** Baixa o WebKit de teste quando ele falta. */
function WebkitDownload({ onReady }: { onReady: () => void }) {
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "error">(
    "idle",
  );
  const [progress, setProgress] = useState("");
  if (state === "busy")
    return <small role="status">{progress || "Preparando…"}</small>;
  if (state === "confirm")
    return (
      <div className="labDownload">
        <small>
          O BÓRAX vai baixar o WebKit de teste mantido pelo Playwright (cerca de
          100 MB) para o cache do aplicativo.
        </small>
        <button
          type="button"
          onClick={() => {
            setState("busy");
            const channel = new Channel<string>();
            channel.onmessage = setProgress;
            invoke("lab_install_webkit", { progress: channel })
              .then(onReady)
              .catch((e) => {
                setProgress(String(e));
                setState("error");
              });
          }}
        >
          Baixar agora
        </button>
        <button type="button" onClick={() => setState("idle")}>
          Cancelar
        </button>
      </div>
    );
  return (
    <div className="labDownload">
      {state === "error" && <small role="alert">{progress}</small>}
      <button type="button" onClick={() => setState("confirm")}>
        Baixar WebKit de teste
      </button>
    </div>
  );
}

/** Motor da sessão. O WebKit é o mesmo motor do Safari. */
function EngineField({ settings: s, change }: Controls) {
  const [ready, setReady] = useState<boolean>();
  const check = () =>
    invoke<boolean>("lab_webkit_ready")
      .then(setReady)
      .catch(() => setReady(false));
  useEffect(() => {
    void check();
  }, []);
  const apple = s.profile.platform === "ios" || s.profile.platform === "macos";
  return (
    <>
      <label>
        Motor
        <select
          aria-label="Motor"
          value={s.engine}
          onChange={(e) => change({ engine: e.target.value as Engine })}
        >
          <option value="chromium">Chromium</option>
          <option value="webkit" disabled={ready === false}>
            WebKit (Safari)
          </option>
        </select>
      </label>
      {s.engine === "chromium" && apple && (
        <small>
          Recursos exclusivos do Safari só aparecem no WebKit ou no Simulador do
          iOS.
        </small>
      )}
      {s.engine === "webkit" && (
        <small>
          WebKit do Playwright: é o motor do Safari, mas não o Safari do iOS.
          Sem CPU lenta, tamanho do texto nem safe area na página.
        </small>
      )}
      {ready === false && <WebkitDownload onReady={() => void check()} />}
    </>
  );
}

/** Condições do ambiente simuladas na página. */
function Environment({ settings: s, change }: Controls) {
  const env = s.env;
  const set = (patch: Partial<Env>) => change({ env: { ...env, ...patch } });
  const webkit = s.engine === "webkit";
  const place =
    places.find(
      ([, , geo]) =>
        geo && env.geo && geo[0] === env.geo[0] && geo[1] === env.geo[1],
    )?.[0] ?? "";
  return (
    <>
      <h2>Ambiente</h2>
      <label>
        Aparência
        <select
          aria-label="Aparência"
          value={env.scheme}
          onChange={(e) => set({ scheme: e.target.value as Env["scheme"] })}
        >
          <option value="">Padrão</option>
          <option value="light">Clara</option>
          <option value="dark">Escura</option>
        </select>
      </label>
      <label>
        Reduzir movimento
        <input
          type="checkbox"
          checked={env.motion}
          onChange={() => set({ motion: !env.motion })}
        />
      </label>
      <label>
        Rede
        <select
          aria-label="Rede"
          value={env.network}
          onChange={(e) => set({ network: e.target.value as Env["network"] })}
        >
          {networks.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        CPU
        <select
          aria-label="CPU"
          value={env.cpu}
          disabled={webkit}
          onChange={(e) => set({ cpu: Number(e.target.value) })}
        >
          <option value={0}>Normal</option>
          <option value={4}>4× mais lenta</option>
          <option value={6}>6× mais lenta</option>
        </select>
      </label>
      <label>
        Idioma
        <select
          aria-label="Idioma"
          value={env.locale}
          onChange={(e) => set({ locale: e.target.value })}
        >
          {locales.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Fuso horário
        <select
          aria-label="Fuso horário"
          value={env.timezone}
          onChange={(e) => set({ timezone: e.target.value })}
        >
          {timezones.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Localização
        <select
          aria-label="Localização"
          value={place}
          onChange={(e) =>
            set({
              geo: places.find(([id]) => id === e.target.value)?.[2] ?? null,
            })
          }
        >
          {places.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Tamanho do texto
        <select
          aria-label="Tamanho do texto"
          value={env.font || 100}
          disabled={webkit}
          onChange={(e) => {
            const font = Number(e.target.value);
            set({ font: font === 100 ? 0 : font });
          }}
        >
          {[100, 125, 150, 200].map((f) => (
            <option key={f} value={f}>
              {f}%
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

export function SettingsPanel(props: Controls) {
  const { settings: s, change } = props;
  const { profile: p } = s;
  const { width, height, sw, sh, top, right, bottom, left, dpr } = metrics(s);
  const laptop = p.form === "laptop";
  return (
    <aside className="context labSettings">
      <header>Dispositivo</header>
      <div className="labOptions">
        <Models {...props} />
        <small>
          {p.manufacturer} ·{" "}
          {p.platform === "android"
            ? "Android"
            : p.platform === "macos"
              ? "macOS"
              : p.platform === "windows"
                ? "Windows"
                : p.form === "tablet"
                  ? "iPadOS"
                  : "iOS"}{" "}
          · {s.engine === "webkit" ? "WebKit" : "Chromium"}
        </small>
        <label>
          Moldura
          <select
            aria-label="Moldura"
            value={s.skin}
            onChange={(e) => change({ skin: e.target.value as Skin })}
          >
            <option value="realistic">Realista</option>
            <option value="minimal">Minimalista</option>
            <option value="screen">Somente tela</option>
          </select>
        </label>
        {s.skin !== "screen" && (
          <div className="labFinish" role="group" aria-label="Acabamento">
            <span>{p.finishes[finish(s)][0]}</span>
            <div>
              {p.finishes.map(([name, color], index) => (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-pressed={finish(s) === index}
                  style={{ backgroundColor: color }}
                  onClick={() =>
                    change({ finishes: { ...s.finishes, [p.id]: index } })
                  }
                />
              ))}
            </div>
          </div>
        )}
        <dl>
          <dt>Viewport</dt>
          <dd>
            {width} × {height}
          </dd>
          <dt>Tela</dt>
          <dd>
            {sw} × {sh}
          </dd>
          <dt>Densidade</dt>
          <dd>{dpr}×</dd>
          <dt>Pixels</dt>
          <dd>
            {Math.round(sw * dpr)} × {Math.round(sh * dpr)}
          </dd>
        </dl>
        <EngineField {...props} />
        {p.scales && (
          <label>
            Escala da tela
            <select
              aria-label="Escala da tela"
              value={scaleIndex(s)}
              onChange={(e) =>
                change({ scaled: Number(e.target.value), window: null })
              }
            >
              {p.scales.map(([w, h, d], i) => (
                <option key={i} value={i}>
                  {p.platform === "windows"
                    ? `${Math.round(d * 100)}% · ${w} × ${h}`
                    : `${w} × ${h}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {laptop && s.window && (
          <button type="button" onClick={() => change({ window: null })}>
            Maximizar a janela do navegador
          </button>
        )}
        {p.form !== "laptop" && (
          <label>
            Orientação
            <select
              value={Number(s.wide)}
              onChange={(e) => change({ wide: e.target.value === "1" })}
            >
              <option value="0">Retrato</option>
              <option value="1">Paisagem</option>
            </select>
          </label>
        )}
        <label>
          Modo
          <select
            aria-label="Modo da tela"
            value={s.mode}
            onChange={(e) => change({ mode: e.target.value as Mode })}
          >
            <option value="browser">Navegador</option>
            <option value="fullscreen">Tela cheia (PWA)</option>
          </select>
        </label>
        <label>
          Zoom
          <Zoom {...props} />
        </label>
        {!laptop && (
          <label>
            Teclado virtual
            <select
              aria-label="Teclado virtual"
              value={s.keyboard}
              onChange={(e) => change({ keyboard: e.target.value as Keyboard })}
            >
              <option value="auto">Ao focar um campo</option>
              <option value="on">Sempre aberto</option>
              <option value="off">Desligado</option>
            </select>
          </label>
        )}
        <h2>Interação e guias</h2>
        {(
          [
            ["touch", "Simular toque"],
            ["safe", "Área segura"],
            ["grid", "Grade de 40 px"],
          ] as const
        ).map(([k, title]) => (
          <label key={k}>
            {title}
            <input
              type="checkbox"
              checked={s[k]}
              onChange={() => change({ [k]: !s[k] })}
            />
          </label>
        ))}
        <small>
          Safe area enviada à página (px) · {top} / {right} / {bottom} / {left}
        </small>
        <Environment {...props} />
        <details>
          <summary>User-Agent</summary>
          <code>{p.ua}</code>
        </details>
      </div>
    </aside>
  );
}
