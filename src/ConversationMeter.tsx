import { tr, locale } from "./i18n";
import type React from "react";
import { useEffect, useState, useRef } from "react";
import { Clock3, Minimize2, Plus } from "lucide-react";

export type Measurement = {
  started_at: number;
  context_live?: boolean;
  context_used: number | null;
  context_limit: number | null;
  resumable: boolean;
};

export function elapsed(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
function Timer({ start }: { start?: number }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (!start) return;
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [start]);
  return (
    <span
      className="elapsed"
      title={
        start
          ? tr(
              "Desde {0} · inclui pausas",
              new Date(start * 1000).toLocaleString(locale()),
            )
          : tr("O relógio começa no primeiro envio")
      }
    >
      <Clock3 aria-hidden />
      {elapsed(start ? now / 1000 - start : 0)}
    </span>
  );
}
const tokens = (n: number) => n.toLocaleString(locale());
const short = (n: number) =>
  new Intl.NumberFormat(locale(), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
const share = (n: number, limit: number) => {
  const p = (n * 100) / limit;
  return p > 0 && p < 0.1
    ? "<0,1%"
    : (Math.floor(p * 10) / 10).toLocaleString(locale()) + "%";
};

// Anel ao lado do botão de enviar (ADR 089). O clique abre o painel com o uso
// de contexto, o tempo da conversa e as ações de compactar e recomeçar. Os
// CLIs informam só o total usado e o limite do modelo, sem a divisão por tipo.
export function ConversationMeter({
  session,
  busy,
  compacting,
  onCompact,
  onNew,
}: {
  session?: Measurement;
  busy: boolean;
  compacting: boolean;
  onCompact: () => void;
  onNew: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<React.CSSProperties>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const hide = () => setOpen(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("resize", hide);
    };
  }, [open]);
  const used = session?.context_used,
    limit = session?.context_limit;
  const live = !!session?.context_live && used != null;
  const percent =
    used != null && limit && limit > 0
      ? Math.min(100, (used * 100) / limit)
      : null;
  const free =
    used != null && limit && limit > 0 ? Math.max(0, limit - used) : null;
  const display =
    percent === null
      ? "—"
      : percent < 0.1
        ? "<0,1%"
        : (Math.floor(percent * 10) / 10).toLocaleString(locale()) + "%";
  const level =
    percent == null
      ? "unknown"
      : percent >= 90
        ? "high"
        : percent >= 75
          ? "warn"
          : "ok";
  const advice = compacting
    ? tr("Compactando…")
    : !session
      ? tr("Aguardando início")
      : live && (level === "unknown" || level === "ok")
        ? tr("Ao vivo")
        : busy && !live
          ? tr("Atualizando…")
          : level === "unknown"
            ? tr("Sem medição")
            : level === "high"
              ? tr("Inicie nova conversa")
              : level === "warn"
                ? tr("Recomendo compactar")
                : tr("Pode continuar");
  const summary = tr(
    "Contexto {0} · {1}",
    percent === null ? (live ? "≈ " + tokens(used) + " tokens" : "—") : display,
    advice,
  );
  return (
    <div className="conversationMeter" ref={box} data-level={level}>
      <button
        type="button"
        className="meterRing"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={summary}
        data-tip={summary}
        data-live={live || undefined}
        onClick={(e) => {
          // O campo de mensagem recorta o que passa da borda: o painel fica
          // na janela, acima do anel e alinhado à direita dele.
          const r = e.currentTarget.getBoundingClientRect();
          setPlace({
            right: Math.max(8, window.innerWidth - r.right),
            bottom: window.innerHeight - r.top + 8,
            maxHeight: Math.max(160, r.top - 16),
          });
          setOpen(!open);
        }}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle className="ringTrack" cx="10" cy="10" r="7.5" />
          <circle
            className="ringFill"
            cx="10"
            cy="10"
            r="7.5"
            pathLength={100}
            strokeDasharray={`${percent ?? 0} 100`}
            transform="rotate(-90 10 10)"
          />
        </svg>
      </button>
      {open && (
        <div
          className="meterPanel"
          role="dialog"
          aria-label={tr("Uso de contexto")}
          style={place}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          <div className="meterHead">
            <span className="contextValue">
              {tr("Contexto")} {(!live || percent !== null) && <b>{display}</b>}
              {free !== null && (
                <span className="meterFree">
                  {tr("· {0} livres", short(free))}
                </span>
              )}
              {live && (
                <span
                  className="liveTokens"
                  title={tr("Estimativa durante a resposta")}
                >
                  {tr("≈ {0} tokens", tokens(used))}
                </span>
              )}
            </span>
            <span className="advice">{advice}</span>
          </div>
          <dl className="meterRows">
            <div>
              <dt>
                <i data-kind="used" />
                {tr("Usado")}
              </dt>
              <dd>{used != null ? (live ? "≈ " : "") + short(used) : "—"}</dd>
              <dd>{used != null && limit ? share(used, limit) : ""}</dd>
            </div>
            <div>
              <dt>
                <i data-kind="free" />
                {tr("Livre")}
              </dt>
              <dd>{free !== null ? short(free) : "—"}</dd>
              <dd>{free !== null && limit ? share(free, limit) : ""}</dd>
            </div>
            <div>
              <dt>
                <i data-kind="limit" />
                {tr("Limite do modelo")}
              </dt>
              <dd>{limit ? short(limit) : "—"}</dd>
              <dd />
            </div>
            <div>
              <dt>{tr("Tempo")}</dt>
              <dd>
                <Timer start={session?.started_at} />
              </dd>
              <dd />
            </div>
          </dl>
          <div className="meterInfo">
            <p>
              {live
                ? tr(
                    "Estimativa ao vivo baseada na última contagem disponível e no texto recebido. {0}",
                    limit
                      ? ""
                      : tr(
                          "O agente ainda não informou o limite deste modelo. A estimativa pode incluir apenas o texto desta interação.",
                        ),
                  )
                : percent !== null && used != null && limit
                  ? tr(
                      "Na última resposta, o agente usou cerca de {0} de {1} tokens de contexto.",
                      tokens(used),
                      tokens(limit),
                    )
                  : tr(
                      "O uso de contexto aparece quando o agente informa os tokens e o limite do modelo.",
                    )}{" "}
              {session
                ? tr("O tempo conta desde o primeiro envio, incluindo pausas.")
                : tr("A contagem começa com a primeira mensagem.")}
            </p>
            <p>
              {tr(
                "A partir de 75%, compacte para continuar o assunto. Com 90% ou mais, prefira uma nova conversa se puder dispensar o contexto anterior.",
              )}
            </p>
            {session && (
              <>
                <p>
                  {tr(
                    "Compactar pede ao agente um resumo. Detalhes podem se perder e a operação pode consumir sua franquia. O histórico local fica salvo.",
                  )}
                </p>
                <div className="actions">
                  <button
                    className="action"
                    disabled={busy || !session.resumable}
                    onClick={() => {
                      setOpen(false);
                      onCompact();
                    }}
                  >
                    <Minimize2 />
                    {tr("Compactar")}
                  </button>
                  <button
                    className="action"
                    disabled={busy}
                    onClick={() => {
                      setOpen(false);
                      onNew();
                    }}
                  >
                    <Plus />
                    {tr("Nova conversa")}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
