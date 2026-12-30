import { tr } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import { DeviceFrame } from "./DeviceFrame";
import { LabScreen } from "./LabScreen";
import { devices, type Settings } from "./registry";
import { useLabSession } from "./session";

/** Aparelhos iniciais da comparação: celular, tablet e notebook. */
export const COMPARED = ["16-pro", "ipad-mini", "macbook-air-m1"];

type Mirror = {
  scroll: (from: number, fraction: number) => void;
  navigated: (from: number, url: string) => void;
};

function Compared({
  index,
  settings,
  address,
  project,
  mirror,
  register,
  lead,
}: {
  index: number;
  settings: Settings;
  address: string;
  project: number | null;
  mirror: Mirror;
  register: (index: number, session: ReturnType<typeof useLabSession>) => void;
  lead: (index: number) => void;
}) {
  const session = useLabSession(settings, index + 1, project, {
    scroll: (f) => mirror.scroll(index, f),
    navigated: (url) => mirror.navigated(index, url),
  });
  register(index, session);
  // Trocar de aparelho reaplica o perfil na mesma sessão e preserva a página.
  useEffect(() => {
    void session.start(address);
  }, [address, settings.engine]);
  const active = session.status === "loading" || session.status === "ready";
  return (
    <div
      className="compareCell"
      onPointerDownCapture={() => lead(index)}
      onWheelCapture={() => lead(index)}
    >
      <DeviceFrame
        settings={{ ...settings, url: session.url }}
        send={session.send}
      >
        <LabScreen
          screen={session.screen}
          view={session.view}
          active={active}
          send={session.send}
        />
        {session.status !== "ready" && (
          <div className="labState" data-status={session.status} role="status">
            <Smartphone />
            <p>
              {session.status === "loading"
                ? tr("Carregando…")
                : session.status === "error"
                  ? session.message
                  : tr("Informe a URL e toque em Abrir.")}
            </p>
          </div>
        )}
      </DeviceFrame>
      {session.message && session.status !== "error" && (
        <small className="compareNotice">{session.message}</small>
      )}
    </div>
  );
}

/**
 * Até três aparelhos lado a lado na mesma URL. Cada um tem a própria sessão.
 * Com o espelhamento, a rolagem e a navegação do aparelho em uso se repetem
 * nos outros. Cliques não se repetem: os layouts diferem entre aparelhos.
 */
export function Compare({
  settings,
  address,
  project,
}: {
  settings: Settings;
  address: string;
  project: number | null;
}) {
  const [ids, setIds] = useState(COMPARED);
  const [mirrored, setMirrored] = useState(true);
  const sessions = useRef<ReturnType<typeof useLabSession>[]>([]);
  const leader = useRef(0);
  const urls = useRef<string[]>([]);
  const others = (from: number) =>
    sessions.current.filter((_, i) => i !== from && i < ids.length);
  const mirror: Mirror = {
    scroll: (from, fraction) => {
      if (!mirrored || from !== leader.current) return;
      for (const s of others(from)) void s.send({ type: "scrollTo", fraction });
    },
    navigated: (from, url) => {
      urls.current[from] = url;
      if (!mirrored || from !== leader.current) return;
      sessions.current.forEach((s, i) => {
        if (i !== from && i < ids.length && urls.current[i] !== url)
          void s.send({ type: "navigate", url });
      });
    },
  };
  return (
    <div className="compare">
      <div className="compareBar">
        {ids.map((id, i) => (
          <select
            key={i}
            aria-label={tr("Aparelho {0} da comparação", i + 1)}
            value={id}
            onChange={(e) =>
              setIds(ids.map((v, j) => (j === i ? e.target.value : v)))
            }
          >
            {devices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ))}
        <label>
          <input
            type="checkbox"
            checked={mirrored}
            onChange={() => setMirrored(!mirrored)}
          />
          {tr("Espelhar rolagem e navegação")}
        </label>
      </div>
      <div className="compareGrid">
        {ids.map((id, i) => (
          <Compared
            key={i}
            index={i}
            address={address}
            project={project}
            mirror={mirror}
            lead={(index) => (leader.current = index)}
            register={(index, session) => (sessions.current[index] = session)}
            settings={{
              ...settings,
              profile: devices.find((p) => p.id === id) ?? devices[0],
              wide: false,
              zoom: 0,
              scaled: -1,
              window: null,
              keyboard: "off",
              typing: false,
              touch: devices.find((p) => p.id === id)?.form !== "laptop",
            }}
          />
        ))}
      </div>
    </div>
  );
}
