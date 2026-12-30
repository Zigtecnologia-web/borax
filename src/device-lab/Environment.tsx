import { tr, trm } from "../i18n";
import { ArrowDown, ArrowUp, Play, Square } from "lucide-react";
import type { Instance, Manager } from "./useEnvironment";

export function Environment({
  manager: m,
  stop,
}: {
  manager: Manager;
  stop: (job: Instance) => Promise<void>;
}) {
  const { entries, busy, catalog } = m;
  function move(index: number, delta: number) {
    const next = [...entries];
    const item = next.splice(index, 1)[0];
    next.splice(index + delta, 0, item);
    m.update(next);
  }
  return (
    <div className="labEnvironment">
      <h3>{tr("Ambiente de desenvolvimento")}</h3>
      {catalog?.links.map((path) => (
        <div key={path} className="envLink">
          <span>{path}</span>
          <button
            className="action"
            disabled={busy}
            onClick={() => void m.link(path)}
          >
            {tr("Desvincular")}
          </button>
        </div>
      ))}
      {catalog?.warnings.map((w) => (
        <p key={w} role="alert">
          {trm(w)}
        </p>
      ))}
      {m.missing && (
        <p role="alert">
          {tr(
            "Uma aplicação ou um script salvo está indisponível. Revise o ambiente antes de iniciar.",
          )}
        </p>
      )}
      {m.scanning ? (
        <p role="status">{tr("Procurando aplicações…")}</p>
      ) : !entries.length ? (
        <p>
          {tr("Nenhuma aplicação com scripts no package.json foi encontrada.")}
        </p>
      ) : (
        <>
          <p>
            {tr(
              "Marque as aplicações na ordem desejada e escolha qual abrir no dispositivo. Deixe a porta em branco para seleção automática.",
            )}
          </p>
          {entries.map((entry, i) => {
            const {
              label,
              directory,
              framework,
              manager,
              name,
              scripts,
              port,
              selected: checked,
              target,
            } = entry;
            const active = m.instances.filter(
              (job) =>
                job.running &&
                job.directory === directory &&
                job.name === name &&
                job.preferred === port,
            );
            const job = active[0];
            const ambiguous = active.length > 1;
            const patch = (change: Partial<typeof entry>) =>
              m.update(
                entries.map((e) =>
                  e === entry
                    ? { ...e, ...change }
                    : change.target
                      ? { ...e, target: false }
                      : e,
                ),
              );
            return (
              <fieldset
                key={directory}
                className="envApp"
                disabled={busy}
                aria-label={label}
              >
                <div className="envRow">
                  <label className="envTitle" title={directory}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => patch({ selected: e.target.checked })}
                    />
                    <strong>{label}</strong>
                  </label>
                  <span>{framework}</span>
                  {entries.length > 1 && (
                    <>
                      <button
                        className="icon"
                        aria-label={tr("Subir {0}", label)}
                        disabled={!i}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="icon"
                        aria-label={tr("Descer {0}", label)}
                        disabled={i === entries.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  )}
                </div>
                <div className="envRow">
                  <select
                    aria-label={tr("Script de {0}", label)}
                    value={name}
                    onChange={(e) => patch({ name: e.target.value })}
                  >
                    {!name && (
                      <option value="">{tr("Escolha o script")}</option>
                    )}
                    {scripts.map((s) => (
                      <option key={s} value={s}>
                        {tr("{0} run {1}", manager, s)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    aria-label={tr("Porta de {0}", label)}
                    placeholder={tr("Porta")}
                    value={port ?? ""}
                    onChange={(e) =>
                      patch({
                        port:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                  <button
                    className="action"
                    disabled={!name || ambiguous}
                    title={
                      ambiguous
                        ? tr("Escolha a instância em Servidores locais")
                        : undefined
                    }
                    onClick={() => (job ? void stop(job) : void m.run(entry))}
                  >
                    {job ? <Square /> : <Play />}
                    {job ? tr("Parar") : tr("Iniciar")}
                  </button>
                </div>
                {checked && (
                  <label className="envTarget">
                    <input
                      type="radio"
                      name="device-target"
                      checked={target}
                      onChange={() => patch({ target: true })}
                    />
                    {tr("Abrir no dispositivo")}
                  </label>
                )}
              </fieldset>
            );
          })}
          <div className="envActions">
            <button
              className="action"
              disabled={busy || (!m.dirty && !m.missing)}
              onClick={() => void m.save()}
            >
              {tr("Salvar ambiente")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
