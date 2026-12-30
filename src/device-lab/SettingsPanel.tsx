import { tr, trm } from "../i18n";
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
      aria-label={tr("Aparelho")}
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
          ["phone", tr("Celulares")],
          ["tablet", "Tablets"],
          ["laptop", tr("Notebooks")],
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
      aria-label={tr("Zoom")}
      value={settings.zoom}
      onChange={(e) => change({ zoom: Number(e.target.value) })}
    >
      {zooms.map((z) => (
        <option key={z} value={z}>
          {z ? z * 100 + "%" : tr("Ajustar")}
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
    return <small role="status">{progress || tr("Preparando…")}</small>;
  if (state === "confirm")
    return (
      <div className="labDownload">
        <small>
          {tr(
            "O BÓRAX vai baixar o WebKit de teste mantido pelo Playwright (cerca de 100 MB) para o cache do aplicativo.",
          )}
        </small>
        <button
          type="button"
          onClick={() => {
            setState("busy");
            const channel = new Channel<string>();
            channel.onmessage = (text) => setProgress(trm(text));
            invoke("lab_install_webkit", { progress: channel })
              .then(onReady)
              .catch((e) => {
                setProgress(trm(String(e)));
                setState("error");
              });
          }}
        >
          {tr("Baixar agora")}
        </button>
        <button type="button" onClick={() => setState("idle")}>
          {tr("Cancelar")}
        </button>
      </div>
    );
  return (
    <div className="labDownload">
      {state === "error" && <small role="alert">{progress}</small>}
      <button type="button" onClick={() => setState("confirm")}>
        {tr("Baixar WebKit de teste")}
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
        {tr("Motor")}
        <select
          aria-label={tr("Motor")}
          value={s.engine}
          onChange={(e) => change({ engine: e.target.value as Engine })}
        >
          <option value="chromium">{tr("Chromium")}</option>
          <option value="webkit" disabled={ready === false}>
            {tr("WebKit (Safari)")}
          </option>
        </select>
      </label>
      {s.engine === "chromium" && apple && (
        <small>
          {tr(
            "Recursos exclusivos do Safari só aparecem no WebKit ou no Simulador do iOS.",
          )}
        </small>
      )}
      {s.engine === "webkit" && (
        <small>
          {tr(
            "WebKit do Playwright: é o motor do Safari, mas não o Safari do iOS. Sem CPU lenta, tamanho do texto nem safe area na página.",
          )}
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
      <h2>{tr("Ambiente")}</h2>
      <label>
        {tr("Aparência")}
        <select
          aria-label={tr("Aparência")}
          value={env.scheme}
          onChange={(e) => set({ scheme: e.target.value as Env["scheme"] })}
        >
          <option value="">{tr("Padrão")}</option>
          <option value="light">{tr("Clara")}</option>
          <option value="dark">{tr("Escura")}</option>
        </select>
      </label>
      <label>
        {tr("Reduzir movimento")}
        <input
          type="checkbox"
          checked={env.motion}
          onChange={() => set({ motion: !env.motion })}
        />
      </label>
      <label>
        {tr("Rede")}
        <select
          aria-label={tr("Rede")}
          value={env.network}
          onChange={(e) => set({ network: e.target.value as Env["network"] })}
        >
          {networks.map(([value, label]) => (
            <option key={value} value={value}>
              {tr(label)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("CPU")}
        <select
          aria-label={tr("CPU")}
          value={env.cpu}
          disabled={webkit}
          onChange={(e) => set({ cpu: Number(e.target.value) })}
        >
          <option value={0}>{tr("Normal")}</option>
          <option value={4}>{tr("4× mais lenta")}</option>
          <option value={6}>{tr("6× mais lenta")}</option>
        </select>
      </label>
      <label>
        {tr("Idioma")}
        <select
          aria-label={tr("Idioma")}
          value={env.locale}
          onChange={(e) => set({ locale: e.target.value })}
        >
          {locales.map(([value, label]) => (
            <option key={value} value={value}>
              {tr(label)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Fuso horário")}
        <select
          aria-label={tr("Fuso horário")}
          value={env.timezone}
          onChange={(e) => set({ timezone: e.target.value })}
        >
          {timezones.map(([value, label]) => (
            <option key={value} value={value}>
              {tr(label)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Localização")}
        <select
          aria-label={tr("Localização")}
          value={place}
          onChange={(e) =>
            set({
              geo: places.find(([id]) => id === e.target.value)?.[2] ?? null,
            })
          }
        >
          {places.map(([id, label]) => (
            <option key={id} value={id}>
              {tr(label)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Tamanho do texto")}
        <select
          aria-label={tr("Tamanho do texto")}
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
      <header>{tr("Dispositivo")}</header>
      <div className="labOptions">
        <Models {...props} />
        <small>
          {p.manufacturer} ·{" "}
          {p.platform === "android"
            ? tr("Android")
            : p.platform === "macos"
              ? "macOS"
              : p.platform === "windows"
                ? tr("Windows")
                : p.form === "tablet"
                  ? "iPadOS"
                  : "iOS"}{" "}
          · {s.engine === "webkit" ? "WebKit" : tr("Chromium")}
        </small>
        <label>
          {tr("Moldura")}
          <select
            aria-label={tr("Moldura")}
            value={s.skin}
            onChange={(e) => change({ skin: e.target.value as Skin })}
          >
            <option value="realistic">{tr("Realista")}</option>
            <option value="minimal">{tr("Minimalista")}</option>
            <option value="screen">{tr("Somente tela")}</option>
          </select>
        </label>
        {s.skin !== "screen" && (
          <div className="labFinish" role="group" aria-label={tr("Acabamento")}>
            <span>{tr(p.finishes[finish(s)][0])}</span>
            <div>
              {p.finishes.map(([name, color], index) => (
                <button
                  key={name}
                  type="button"
                  aria-label={tr(name)}
                  title={tr(name)}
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
          <dt>{tr("Viewport")}</dt>
          <dd>
            {width} × {height}
          </dd>
          <dt>{tr("Tela")}</dt>
          <dd>
            {sw} × {sh}
          </dd>
          <dt>{tr("Densidade")}</dt>
          <dd>{dpr}×</dd>
          <dt>{tr("Pixels")}</dt>
          <dd>
            {Math.round(sw * dpr)} × {Math.round(sh * dpr)}
          </dd>
        </dl>
        <EngineField {...props} />
        {p.scales && (
          <label>
            {tr("Escala da tela")}
            <select
              aria-label={tr("Escala da tela")}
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
            {tr("Maximizar a janela do navegador")}
          </button>
        )}
        {p.form !== "laptop" && (
          <label>
            {tr("Orientação")}
            <select
              value={Number(s.wide)}
              onChange={(e) => change({ wide: e.target.value === "1" })}
            >
              <option value="0">{tr("Retrato")}</option>
              <option value="1">{tr("Paisagem")}</option>
            </select>
          </label>
        )}
        <label>
          {tr("Modo")}
          <select
            aria-label={tr("Modo da tela")}
            value={s.mode}
            onChange={(e) => change({ mode: e.target.value as Mode })}
          >
            <option value="browser">{tr("Navegador")}</option>
            <option value="fullscreen">{tr("Tela cheia (PWA)")}</option>
          </select>
        </label>
        <label>
          {tr("Zoom")}
          <Zoom {...props} />
        </label>
        {!laptop && (
          <label>
            {tr("Teclado virtual")}
            <select
              aria-label={tr("Teclado virtual")}
              value={s.keyboard}
              onChange={(e) => change({ keyboard: e.target.value as Keyboard })}
            >
              <option value="auto">{tr("Ao focar um campo")}</option>
              <option value="on">{tr("Sempre aberto")}</option>
              <option value="off">{tr("Desligado")}</option>
            </select>
          </label>
        )}
        <h2>{tr("Interação e guias")}</h2>
        {(
          [
            ["touch", tr("Simular toque")],
            ["safe", tr("Área segura")],
            ["grid", tr("Grade de 40 px")],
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
          {tr(
            "Safe area enviada à página (px) · {0} / {1} / {2} / {3}",
            top,
            right,
            bottom,
            left,
          )}
        </small>
        <Environment {...props} />
        <details>
          <summary>{tr("User-Agent")}</summary>
          <code>{p.ua}</code>
        </details>
      </div>
    </aside>
  );
}
