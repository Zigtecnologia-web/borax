import { SettingsSwitch } from "./SettingsSwitch";
import { invoke } from "@tauri-apps/api/core";
import {
  AudioLines,
  Play,
  RotateCcw,
  Settings2,
  Square,
  Volume2,
  VolumeOff,
  VolumeX,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_VOICE,
  type Voice,
  type VoiceInfo,
  type VoiceSettings,
  type VoiceState,
} from "./voice";

const look: Record<VoiceState, [LucideIcon, string]> = {
  disabled: [VolumeOff, "Voz desativada"],
  idle: [Volume2, "Voz ativa"],
  queued: [Volume2, "Voz ativa"],
  speaking: [AudioLines, "Falando…"],
  muted: [VolumeX, "Voz silenciada"],
  error: [VolumeX, "Voz indisponível"],
};

/** Controle rápido no cabeçalho. Desativar e silenciar são ações distintas. */
export function VoiceControl({
  voice,
  openSettings,
}: {
  voice: Voice;
  openSettings: () => void;
}) {
  const { status, control } = voice;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !root.current?.contains(e.target as Node)
      ) {
        setOpen(false);
        if (e instanceof KeyboardEvent)
          root.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const state = status?.state ?? "disabled";
  const [Icon, label] = look[state];
  const visibleLabel = ["speaking", "muted", "error"].includes(state);
  const act = (action: Parameters<typeof control>[0]) => {
    setOpen(false);
    void control(action);
  };
  const item = (
    Glyph: LucideIcon,
    text: string,
    click: () => void,
    key = text,
  ) => (
    <button role="menuitem" key={key} onClick={click}>
      <Glyph />
      {text}
    </button>
  );
  return (
    <div className="voiceControl" ref={root} data-state={state}>
      <button
        className="voiceButton"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={status?.problem ?? label}
        onClick={() => setOpen(!open)}
      >
        <Icon />
        {visibleLabel && <span>{label}</span>}
      </button>
      {open && (
        <div className="voiceMenu" role="menu" aria-label="Voz">
          <p>{status?.problem ?? label}</p>
          {state === "disabled"
            ? item(Volume2, "Ativar voz", () => act("enable"))
            : [
                state === "speaking" || state === "queued"
                  ? item(Square, "Parar fala", () => act("stop"))
                  : null,
                status?.hasLast && state !== "muted"
                  ? item(Play, "Ouvir última mensagem", () => act("repeat"))
                  : null,
                state === "error"
                  ? item(RotateCcw, "Tentar novamente", () => act("retry"))
                  : null,
                state === "muted"
                  ? item(Volume2, "Retomar voz", () => act("unmute"))
                  : item(VolumeX, "Silenciar", () => act("mute")),
                item(VolumeOff, "Desativar voz", () => act("disable")),
              ]}
          {item(Settings2, "Configurações de voz", () => {
            setOpen(false);
            openSettings();
          })}
        </div>
      )}
    </div>
  );
}

const languages = [
  ["pt-BR", "Português (Brasil)"],
  ["en-US", "English (US)"],
  ["es-ES", "Español"],
] as const;

/** Configurações → Voz. */
export function VoiceSettingsSection({ voice }: { voice: Voice }) {
  const { settings, status, save, control, error } = voice;
  const [voices, setVoices] = useState<VoiceInfo[]>();
  const [draft, setDraft] =
    useState<Pick<VoiceSettings, "speakingRate" | "volume">>();
  useEffect(() => {
    let live = true;
    invoke<unknown>("voice_voices")
      .then((list) => {
        if (live && Array.isArray(list)) setVoices(list as VoiceInfo[]);
      })
      .catch(() => live && setVoices([]));
    return () => {
      live = false;
    };
  }, []);
  // Os controles deslizantes gravam depois de uma pausa curta.
  useEffect(() => {
    if (!draft || !settings) return;
    const timer = setTimeout(() => {
      void save({ ...settings, ...draft });
      setDraft(undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [draft, settings]);
  if (!settings) {
    return (
      <>
        <h2>Voz</h2>
        <p>A leitura por voz não está disponível nesta janela.</p>
      </>
    );
  }
  const set = (patch: Partial<VoiceSettings>) => {
    setDraft(undefined);
    void save({ ...settings, ...draft, ...patch });
  };
  const off = !settings.enabled;
  const family = settings.language.split("-")[0];
  const matching = (voices ?? []).filter(
    (v) => v.language.split("-")[0] === family,
  );
  const rate = draft?.speakingRate ?? settings.speakingRate;
  const volume = draft?.volume ?? settings.volume;
  return (
    <section className="voiceSettings" aria-labelledby="voice-title">
      <h2 id="voice-title">Voz</h2>
      <p className="voiceIntro">
        Ouça resumos e avisos dos agentes. A síntese é feita no próprio
        computador e nada é enviado a serviços externos.
      </p>
      <SettingsSwitch
        on={settings.enabled}
        label="Habilitar voz"
        detail="Desativada, nenhuma fala é iniciada e nada entra na fila."
        change={(enabled) => set({ enabled })}
      />
      {error && <div role="alert">{error}</div>}
      <div className="voiceOptions" aria-hidden={off} inert={off}>
        <div>
          <SettingsSwitch
            on={settings.muted}
            label="Silenciar temporariamente"
            detail="Interrompe a fala. Ao retomar, avisos acumulados não são lidos."
            change={(muted) => set({ muted })}
          />
          <SettingsSwitch
            on={settings.autoSpeak}
            label="Falar automaticamente"
            detail="Desligado, a última mensagem fica disponível para ouvir no cabeçalho."
            change={(autoSpeak) => set({ autoSpeak })}
          />
          {status?.problem && settings.enabled && (
            <div role="alert" className="actions">
              {status.problem}
              <button onClick={() => void control("retry")}>
                Tentar novamente
              </button>
            </div>
          )}
          <h2>O que ler</h2>
          <SettingsSwitch
            on={settings.readSummaries}
            label="Resumos das respostas"
            detail="Só quando o agente envia o resumo para voz. A resposta inteira nunca é lida."
            change={(readSummaries) => set({ readSummaries })}
          />
          <SettingsSwitch
            on={settings.readNotifications}
            label="Avisos importantes"
            detail="Pedidos de aprovação e execuções com erro."
            change={(readNotifications) => set({ readNotifications })}
          />
          <SettingsSwitch
            on={settings.readQuestions}
            label="Perguntas do agente"
            detail="Perguntas curtas são lidas. As longas viram um aviso."
            change={(readQuestions) => set({ readQuestions })}
          />
          <SettingsSwitch
            on={settings.readExecutionResults}
            label="Conclusão de tarefas"
            detail="Avisa o fim de um turno sem resumo para voz."
            change={(readExecutionResults) => set({ readExecutionResults })}
          />
          <h2>Fala</h2>
          <div className="voiceFields">
            <label>
              Idioma
              <select
                value={settings.language}
                onChange={(e) =>
                  set({ language: e.target.value, voice: DEFAULT_VOICE })
                }
              >
                {languages.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Voz
              <select
                value={settings.voice}
                onChange={(e) => set({ voice: e.target.value })}
              >
                <option value={DEFAULT_VOICE}>Padrão do idioma</option>
                {(matching.length ? matching : (voices ?? [])).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
                {settings.voice !== DEFAULT_VOICE &&
                  !voices?.some((v) => v.id === settings.voice) && (
                    <option value={settings.voice}>{settings.voice}</option>
                  )}
              </select>
              {voices && !voices.length && (
                <small>
                  Nenhuma voz listada. A voz padrão do sistema será usada.
                </small>
              )}
            </label>
            <label>
              Velocidade · {rate.toFixed(2).replace(".", ",")}×
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={rate}
                onChange={(e) =>
                  setDraft({ speakingRate: Number(e.target.value), volume })
                }
              />
            </label>
            <label>
              Volume · {Math.round(volume * 100)}%
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) =>
                  setDraft({
                    speakingRate: rate,
                    volume: Number(e.target.value),
                  })
                }
              />
            </label>
          </div>
          <button
            className="voiceTest"
            disabled={settings.muted}
            onClick={() => void control("test")}
          >
            <Play />
            Testar voz
          </button>
        </div>
      </div>
    </section>
  );
}
