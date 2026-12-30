import { tr, trm } from "../i18n";
import { RefreshIcon } from "../RefreshIcon";
import { CloseButton } from "../CloseButton";
import { MediaDialog } from "./MediaDialog";
import { framedPng } from "./media";
import { LabDialog } from "./LabDialog";
import { Recording } from "./Recording";
import { LabButton } from "./LabButton";
import { useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Camera,
  Columns3,
  ExternalLink,
  PictureInPicture2,
  Play,
  QrCode,
  RotateCcw,
  Square,
  Smartphone,
  SquareTerminal,
  TabletSmartphone,
} from "lucide-react";
import { Compare } from "./Compare";
import { Console, type LogEntry } from "./Console";
import { nextSession, type LabEvent } from "./session";
import { ServerList } from "./ServerList";
import { useServerManager } from "./useEnvironment";

/** Sem Chrome, oferece o navegador de teste oficial (Chrome for Testing). */
function BrowserDownload({ force = false }: { force?: boolean }) {
  const [ready, setReady] = useState<boolean>();
  const [progress, setProgress] = useState("");
  const [state, setState] = useState<
    "idle" | "confirm" | "busy" | "done" | "error"
  >("idle");
  useEffect(() => {
    invoke<boolean>("lab_browser_ready")
      .then(setReady)
      .catch(() => setReady(true));
  }, []);
  if (ready === undefined || (ready && !force && state === "idle")) return null;
  if (state === "done")
    return <p>{tr("Navegador de teste instalado. Toque em Abrir.")}</p>;
  if (state === "busy")
    return <p role="status">{progress || tr("Preparando…")}</p>;
  if (state === "confirm")
    return (
      <div className="labDownload">
        <p>
          {tr(
            "O BÓRAX vai baixar o chrome-headless-shell oficial do Google (cerca de 100 MB) para o cache do aplicativo.",
          )}
        </p>
        <button
          type="button"
          onClick={() => {
            setState("busy");
            const channel = new Channel<string>();
            channel.onmessage = (text) => setProgress(trm(text));
            invoke("lab_install_browser", { progress: channel })
              .then(() => setState("done"))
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
      {state === "error" && <p role="alert">{progress}</p>}
      <p>{tr("Nenhum Chrome encontrado neste Mac.")}</p>
      <button type="button" onClick={() => setState("confirm")}>
        {tr("Baixar navegador de teste")}
      </button>
    </div>
  );
}
import { DeviceFrame } from "./DeviceFrame";
import { LabScreen } from "./LabScreen";
import { Models, Zoom, type Controls } from "./SettingsPanel";
import {
  base,
  bezel,
  desktop,
  finish,
  metrics,
  outline,
  rotated,
  scaleIndex,
  screen as physical,
  typing,
  type Settings,
} from "./registry";

/** Mensagens guardadas no console do Lab. */
const LOGS = 500;
/** URL exibida na janela flutuante: só endereços locais passam no Rust. */
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/;
type Status = "idle" | "loading" | "ready" | "error";
type Shared = { url: string; qr: string; target: string };
const RECENT = "borax.lab.urls";
/** Tempo fora do Lab até encerrar o Chromium e liberar a memória. */
export const IDLE = 5 * 60_000;

export function recentUrls(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(list)
      ? list.filter((u) => typeof u === "string").slice(0, 6)
      : [];
  } catch {
    return [];
  }
}
function remember(url: string) {
  try {
    localStorage.setItem(
      RECENT,
      JSON.stringify(
        [url, ...recentUrls().filter((u) => u !== url)].slice(0, 6),
      ),
    );
  } catch {
    /* Histórico opcional. */
  }
}
/** Escala inicial da janela flutuante: o aparelho cabe em 80% da tela. */
export function floatScale(settings: Settings) {
  const { width, height } = outline(settings);
  const fit = Math.min(
    ((window.screen?.availWidth || 1440) * 0.8 - 48) / width,
    ((window.screen?.availHeight || 900) * 0.8 - 48) / height,
    1,
  );
  return Math.round(Math.max(0.4, fit) * 100) / 100;
}

export function DeviceLab({
  settings,
  change,
  project,
  projectName,
  visible = true,
}: Controls & { project?: number; projectName?: string; visible?: boolean }) {
  const servers = useServerManager(visible, project ?? 0);
  const serverDialog = useRef<HTMLDialogElement>(null);
  const [showServers, show] = useState(false);
  const preferred = !servers.missing ? servers.selected[0] : undefined;
  const grouped = servers.selected.length > 1;
  const options = servers.listeners.map((l) => l.url);
  const [address, type] = useState("");
  useEffect(() => {
    if (visible && showServers) serverDialog.current?.showModal();
    if (!visible) show(false);
  }, [showServers, visible]);
  const [status, setStatus] = useState<Status>("idle");
  /** Falha da sessão: fica na tela do aparelho até a próxima abertura. */
  const [failure, setFailure] = useState("");
  // Um objeto por aviso: repetir o mesmo texto reinicia o prazo.
  const [notice, setNotice] = useState<{ text: string }>();
  const setMessage = (text: string) => setNotice(text ? { text } : undefined);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(
      () => setNotice(undefined),
      notice.text.length > 40 ? 6000 : 3000,
    );
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [photoOpen, setPhotoOpen] = useState(false);
  const photoFrame = useRef<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const session = useRef(0);
  const running = useRef("");
  const suspended = useRef("");
  const [copyNotice, setCopyNotice] = useState("");
  const shareDialog = useRef<HTMLDialogElement>(null);
  const [shared, setShared] = useState<Shared>();
  const [sharing, setSharing] = useState(false);
  const screen = useRef<HTMLImageElement>(null);
  const [floating, setFloating] = useState(false);
  const [focused, setFocused] = useState(false);
  const [shownUrl, setShownUrl] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [comparing, setComparing] = useState(false);
  // Estado da sessão que muda a tela: teclado aberto e endereço na barra.
  const live: Settings = { ...settings, typing: focused, url: shownUrl };
  const view = metrics(live);
  const geometry = JSON.stringify(view);
  const send = (action: object) =>
    session.current
      ? invoke("lab_input", { id: session.current, action }).catch(() => {})
      : Promise.resolve();

  /** O login fica guardado para a próxima sessão, salvo com `forget`. */
  function stop(forget = false) {
    if (session.current)
      void invoke("lab_stop", {
        id: session.current,
        ...(forget && { forget }),
      }).catch(() => {});
    session.current = 0;
    if (screen.current) screen.current.removeAttribute("src");
    setFocused(false);
    setPhotoOpen(false);
    setBusy(false);
    setStatus("idle");
    setFailure("");
    setMessage("");
  }
  async function start(url = address.trim()) {
    servers.cancel();
    stop();
    const id = nextSession();
    session.current = id;
    running.current = url;
    suspended.current = "";
    setShownUrl(url);
    setLogs([]);
    setStatus("loading");
    const events = new Channel<LabEvent>();
    events.onmessage = (event) => {
      if (session.current !== id) return;
      switch (event.kind) {
        case "frame":
          if (screen.current)
            screen.current.src = "data:image/jpeg;base64," + event.value;
          void invoke("lab_input", {
            id,
            action: { type: "ack", frame: event.frame },
          }).catch(() => {});
          break;
        case "loaded":
          setStatus("ready");
          break;
        case "log":
          setLogs((list) =>
            [...list, { ...event, time: Date.now() }].slice(-LOGS),
          );
          break;
        case "focus":
          setFocused(event.value);
          break;
        case "navigated":
          setShownUrl(event.value);
          break;
        case "scroll":
          break;
        case "notice":
          setMessage(event.value ?? "");
          setBusy(false);
          break;
        case "capture": {
          const frame = photoFrame.current;
          photoFrame.current = null;
          const data = event.value ?? "";
          void (frame ? framedPng(data, frame) : Promise.resolve(data))
            .then((data) =>
              invoke<boolean>("lab_save", { data, project: project ?? null }),
            )
            .then((saved) => saved && setMessage(tr("Captura salva.")))
            .catch((e) => setMessage(trm(String(e))))
            .finally(() => setBusy(false));
          break;
        }
        case "error":
          void invoke("lab_stop", { id }).catch(() => {});
          session.current = 0;
          setStatus("error");
          setFailure(event.value ?? "Falha no Device Lab.");
          setBusy(false);
      }
    };
    try {
      await invoke("lab_start", {
        id,
        address: url,
        metrics: view,
        events,
        slot: 0,
        engine: settings.engine,
        project: project ?? null,
      });
      remember(url);
    } catch (e) {
      if (session.current !== id) return;
      session.current = 0;
      setStatus("error");
      setFailure(String(e));
    }
  }

  function openServer(url: string) {
    show(false);
    type(url);
    void start(url);
  }
  useEffect(() => {
    if (visible && servers.ready) openServer(servers.ready.url);
  }, [visible, servers.ready]);
  function stopSharing() {
    setShared(undefined);
    void invoke("lab_unshare").catch(() => {});
  }

  async function share() {
    setCopyNotice("");
    if (shared) {
      shareDialog.current?.showModal();
      return;
    }
    const target = address.trim();
    setSharing(true);
    try {
      const result = await invoke<{ url: string; qr: string }>("lab_share", {
        address: target,
      });
      setShared({ ...result, target });
    } catch (e) {
      setMessage(trm(String(e)));
    } finally {
      setSharing(false);
    }
  }

  // O Chromium permanece ativo ao navegar. O proxy só fica exposto na tela do Lab.
  useEffect(() => {
    if (visible && shared) shareDialog.current?.showModal();
    if (!visible && shared) stopSharing();
  }, [visible, shared]);
  useEffect(
    () => () => {
      stop();
      void invoke("lab_unshare").catch(() => {});
      void invoke("lab_float_close").catch(() => {});
    },
    [],
  );
  // Janela flutuante: recebe os quadros enquanto existir. Modelo, rotação e
  // estado da sessão continuam controlados por esta barra.
  const { width: sw, height: sh } = physical(live);
  const floatView = {
    profile: settings.profile.id,
    wide: rotated(settings),
    touch: settings.touch,
    safe: settings.safe,
    grid: settings.grid,
    mode: settings.mode,
    width: sw,
    height: sh,
    bezel: bezel(settings),
    base: base(settings),
    scaled: Math.max(0, scaleIndex(settings)),
    window: settings.window ? desktop(live)!.window : null,
    keyboard: typing(live),
    url: LOCAL.test(shownUrl) ? shownUrl : "",
    skin: settings.skin,
    finish: finish(settings),
    status,
    session: session.current,
    message: status === "error" ? failure.slice(0, 500) : "",
  };
  const floatKey = JSON.stringify(floatView);
  useEffect(() => {
    if (floating)
      void invoke("lab_float", { view: floatView, scale: null }).catch(
        () => {},
      );
  }, [floating, floatKey]);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    listen("lab-float-closed", () => {
      setFloating(false);
      if (!session.current) return;
      // A tela volta com o último quadro e o fluxo é liberado.
      void invoke<string | null>("lab_frame")
        .then((data) => {
          if (data && screen.current)
            screen.current.src = "data:image/jpeg;base64," + data;
        })
        .catch(() => {});
    })
      .then((unlisten) => (gone ? unlisten() : (off = unlisten)))
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, []);
  function detach() {
    if (floating) {
      void invoke("lab_float_close").catch(() => {});
      return;
    }
    invoke("lab_float", { view: floatView, scale: floatScale(settings) })
      .then(() => setFloating(true))
      .catch((e) => setMessage(trm(String(e))));
  }
  // Sem ninguém vendo a tela, o Chromium para de gerar quadros.
  const watched = visible || floating;
  useEffect(() => {
    void send({ type: "screencast", on: watched });
    // Ao voltar, uma sessão encerrada por inatividade reabre a mesma URL.
    if (watched) {
      const url = suspended.current;
      if (url && !session.current) void start(url);
      return;
    }
    if (!session.current) return;
    const timer = window.setTimeout(() => {
      if (!session.current) return;
      const url = running.current;
      stop();
      suspended.current = url;
    }, IDLE);
    return () => clearTimeout(timer);
  }, [watched]);
  // Orientação, aparelho e toque são reaplicados na mesma sessão.
  useEffect(() => {
    void send({ type: "resize", metrics: view });
  }, [geometry]);
  // Outro motor exige outra sessão: reabre a mesma página.
  const engine = useRef(settings.engine);
  useEffect(() => {
    if (engine.current === settings.engine) return;
    engine.current = settings.engine;
    if (session.current && running.current)
      void start(shownUrl || running.current);
  }, [settings.engine]);
  // A comparação usa as próprias sessões; o aparelho principal descansa.
  function compare() {
    if (comparing) {
      setComparing(false);
      const url = running.current || address.trim();
      if (url) void start(url);
      return;
    }
    if (floating) void invoke("lab_float_close").catch(() => {});
    stop();
    setComparing(true);
  }
  const ios = settings.profile.platform === "ios";
  const errors = logs.filter((l) => l.level === "error").length;
  const active = status === "loading" || status === "ready";
  const qrSource = shared
    ? "data:image/svg+xml;utf8," + encodeURIComponent(shared.qr)
    : undefined;

  return (
    <div className="deviceLab">
      <form
        className="labToolbar"
        onSubmit={(e) => {
          e.preventDefault();
          if (address.trim()) void start();
        }}
      >
        <Models settings={settings} change={change} />
        <LabButton
          type="button"
          className="icon"
          aria-label={
            settings.wide ? tr("Girar para retrato") : tr("Girar para paisagem")
          }
          disabled={settings.profile.form === "laptop" || comparing}
          onClick={() => change({ wide: !settings.wide })}
        >
          <RotateCcw />
        </LabButton>
        <Zoom settings={settings} change={change} />
        <input
          aria-label={tr("URL local")}
          list="labRecent"
          value={address}
          spellCheck={false}
          onChange={(e) => {
            servers.cancel();
            type(e.target.value);
          }}
          placeholder="http://localhost:5173"
        />
        <LabButton
          type="button"
          className="icon labServersButton"
          aria-label={tr("Gerenciar servidores")}
          aria-haspopup="dialog"
          onClick={() => {
            show(true);
          }}
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            {[1, 9, 17].map((y) => (
              <path
                key={y}
                transform={`translate(1 ${y})`}
                fillRule="evenodd"
                d="M2 0h18q2 0 2 2v2q0 2-2 2H2Q0 6 0 4V2Q0 0 2 0ZM3 2h2v2H3ZM7 2h2v2H7Zm7 0h5v2h-5Z"
              />
            ))}
          </svg>
        </LabButton>
        <datalist id="labRecent">
          {[...new Set([...options, ...recentUrls()])].map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        <LabButton
          type="button"
          className="icon"
          aria-label={active ? tr("Encerrar sessão") : tr("Abrir aplicação")}
          disabled={!active && !address.trim()}
          onClick={active ? () => stop(true) : () => void start()}
        >
          {active ? <Square /> : <Play />}
        </LabButton>
        <LabButton
          type="button"
          className="icon"
          aria-label={tr("Atualizar aplicação")}
          disabled={status !== "ready"}
          onClick={() => {
            setStatus("loading");
            void send({ type: "reload" });
          }}
        >
          <RefreshIcon spinning={status === "loading"} />
        </LabButton>
        <LabButton
          type="button"
          className="icon"
          aria-label={tr("Abrir em nova janela")}
          disabled={!address.trim()}
          onClick={() =>
            void invoke("open_link", { href: address.trim() }).catch((e) =>
              setMessage(trm(String(e))),
            )
          }
        >
          <ExternalLink />
        </LabButton>
        {ios && (
          <LabButton
            type="button"
            className="icon"
            aria-label={tr("Abrir no Simulador do iOS")}
            disabled={!address.trim()}
            onClick={() =>
              void invoke("lab_open_simulator", {
                address: shownUrl || address.trim(),
                device: settings.profile.name,
              }).catch((e) => setMessage(trm(String(e))))
            }
          >
            <TabletSmartphone />
          </LabButton>
        )}
        <LabButton
          type="button"
          className="icon"
          aria-label={
            comparing ? tr("Voltar a um aparelho") : tr("Comparar aparelhos")
          }
          aria-pressed={comparing}
          onClick={compare}
        >
          <Columns3 />
        </LabButton>
        <LabButton
          type="button"
          className="icon labConsoleButton"
          aria-label={consoleOpen ? tr("Fechar console") : tr("Abrir console")}
          aria-pressed={consoleOpen}
          data-errors={errors || undefined}
          onClick={() => setConsoleOpen(!consoleOpen)}
        >
          <SquareTerminal />
        </LabButton>
        <LabButton
          type="button"
          className="icon"
          aria-label={
            floating
              ? tr("Recolher aparelho para o Device Lab")
              : tr("Destacar aparelho em janela flutuante")
          }
          aria-pressed={floating}
          onClick={detach}
        >
          <PictureInPicture2 />
        </LabButton>
        <LabButton
          type="button"
          className="icon"
          aria-label={
            shared ? tr("Ver QR Code") : tr("Compartilhar na rede local")
          }
          aria-haspopup="dialog"
          aria-pressed={!!shared}
          disabled={sharing || (!shared && !address.trim())}
          onClick={() => void share()}
        >
          <QrCode />
        </LabButton>
        <div className="labMediaActions">
          <LabButton
            type="button"
            className="icon"
            aria-label={tr("Capturar tela")}
            disabled={status !== "ready" || busy}
            aria-haspopup="dialog"
            onClick={() => setPhotoOpen(true)}
          >
            <Camera />
          </LabButton>
          <Recording
            settings={live}
            screen={screen}
            ready={status === "ready"}
            session={visible && !floating ? session.current : 0}
            notice={setMessage}
          />
        </div>
      </form>
      {showServers && visible && (
        <dialog
          className="labServers"
          ref={serverDialog}
          aria-labelledby="labServersTitle"
          onCancel={() => show(false)}
        >
          <header>
            <div>
              <h2 id="labServersTitle">{tr("Servidores")}</h2>
              <p>{projectName ?? "Device Lab"}</p>
            </div>
            <button
              className="icon"
              aria-label={tr("Atualizar servidores")}
              disabled={servers.busy}
              onClick={() => void servers.reload()}
            >
              <RefreshIcon spinning={servers.busy} />
            </button>
            <CloseButton
              label={tr("Fechar servidores")}
              onClick={() => show(false)}
            />
          </header>
          <ServerList
            manager={servers}
            canLaunch={!!project}
            onStop={(urls) => {
              if (
                urls.some(
                  (url) =>
                    running.current === url ||
                    running.current.startsWith(url + "/"),
                )
              ) {
                stop();
                type("");
              }
            }}
          />
        </dialog>
      )}
      {photoOpen && visible && status === "ready" && (
        <MediaDialog
          settings={live}
          dismiss={() => setPhotoOpen(false)}
          confirm={(framed) => {
            photoFrame.current = framed ? live : null;
            setBusy(true);
            void invoke("lab_input", {
              id: session.current,
              action: { type: "capture" },
            }).catch((e) => {
              setBusy(false);
              setMessage(trm(String(e)));
            });
          }}
        />
      )}
      {shared && (
        <LabDialog
          ref={shareDialog}
          icon={<QrCode />}
          title={tr("Abrir no celular")}
          description={tr(
            "Conecte o celular ao mesmo Wi-Fi e aponte a câmera para o QR Code.",
          )}
          actions={
            <>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shared.url);
                    setCopyNotice(tr("Link copiado."));
                  } catch {
                    setCopyNotice(tr("Não foi possível copiar o link."));
                  }
                }}
              >
                {tr("Copiar link")}
              </button>
              <button
                type="button"
                aria-label={tr("Parar compartilhamento")}
                onClick={stopSharing}
              >
                {tr("Parar")}
              </button>
              <CloseButton
                label={tr("Fechar compartilhamento")}
                onClick={() => shareDialog.current?.close()}
              />
            </>
          }
        >
          <img
            className="labShareLarge"
            src={qrSource}
            alt={tr("QR Code ampliado")}
          />
          <small>
            {tr(
              "Quem tiver o código poderá acessar {0} até você parar o compartilhamento ou sair do Device Lab.",
              shared.target,
            )}
          </small>
          {copyNotice && <small role="status">{copyNotice}</small>}
        </LabDialog>
      )}
      {comparing ? (
        <Compare
          settings={settings}
          address={shownUrl || address.trim()}
          project={project ?? null}
        />
      ) : (
        <DeviceFrame
          settings={live}
          send={active && !floating ? send : undefined}
          onWindow={(window) => change({ window })}
        >
          <LabScreen
            screen={screen}
            view={view}
            active={active && !floating}
            send={send}
          />
          {floating ? (
            <div className="labState" data-status="floating" role="status">
              <PictureInPicture2 />
              <p>{tr("O aparelho está em uma janela flutuante.")}</p>
              <button type="button" onClick={detach}>
                {tr("Trazer de volta")}
              </button>
            </div>
          ) : (
            status !== "ready" && (
              <div className="labState" data-status={status} role="status">
                <Smartphone />
                {status === "idle" &&
                  (preferred ? (
                    <>
                      <p>
                        {grouped
                          ? tr("{0} aplicações", servers.selected.length)
                          : preferred.label +
                            " · " +
                            preferred.manager +
                            " run " +
                            preferred.name}
                      </p>
                      <button
                        type="button"
                        disabled={servers.busy || !!servers.pending}
                        onClick={() => void servers.start()}
                      >
                        {servers.busy || servers.pending
                          ? tr("Iniciando…")
                          : grouped
                            ? tr("Iniciar ambiente")
                            : tr("Iniciar servidor")}
                      </button>
                    </>
                  ) : project ? (
                    <>
                      <p>
                        {servers.scanning
                          ? tr("Procurando aplicações…")
                          : servers.entries.length
                            ? tr(
                                "Escolha as aplicações e qual abrir no dispositivo.",
                              )
                            : tr("Vincule uma pasta ou informe uma URL local.")}
                      </p>
                      <button type="button" onClick={() => show(true)}>
                        {tr("Configurar ambiente")}
                      </button>
                    </>
                  ) : (
                    <p>
                      {tr(
                        "Informe a URL de uma aplicação em execução e toque em Abrir.",
                      )}
                    </p>
                  ))}
                {status === "idle" && <BrowserDownload />}
                {status === "loading" && (
                  <p>{tr("Carregando {0}…", address)}</p>
                )}
                {status === "error" && <p>{trm(failure)}</p>}
                {status === "error" &&
                  failure.startsWith(
                    "O Device Lab precisa de um navegador",
                  ) && <BrowserDownload force />}
              </div>
            )
          )}
        </DeviceFrame>
      )}
      {consoleOpen && <Console logs={logs} clear={() => setLogs([])} />}
      {!showServers && servers.error && (
        <p className="labNotice" role="alert">
          {trm(servers.error)}
        </p>
      )}
      {!servers.error && notice && (
        <p className="labNotice" role="status">
          {trm(notice.text)}
        </p>
      )}
    </div>
  );
}
