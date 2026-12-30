import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { CheckCheck, Sparkles, TriangleAlert } from "lucide-react";
import { FileDiff } from "./FileDiff";
import { changeKind, plural, risky, type Change, type Row } from "./model";
import type { Ask } from "./dialogs";

/** O que mudou desde o último commit e o formulário para salvar no Git. */
export function ChangesView({
  project,
  repo,
  branch,
  changes,
  taskKey,
  revision,
  message,
  write,
  ask,
  commit,
}: {
  project: number;
  repo: string;
  branch: string;
  changes: Change[];
  taskKey?: Row["key"];
  revision: string | number;
  message: string;
  write: (text: string) => void;
  ask: (ask: Ask) => void;
  commit: (paths: string[], message: string) => void;
}) {
  // Guarda só o que a pessoa mudou: arquivo novo já entra marcado.
  const [touched, touch] = useState<Record<string, boolean>>({});
  const [selected, select] = useState<string>();
  const [prefix, usePrefix] = useState(true);
  const conflict = (c: Change) => changeKind(c.status).tone === "conflict";
  const marked = (c: Change) =>
    !conflict(c) && (touched[c.path] ?? !risky(c.path));
  const chosen = changes.filter(marked).map((c) => c.path);
  const open = changes.find((c) => c.path === selected) ?? changes[0];
  const conflicts = changes.filter(conflict).length;
  useEffect(() => {
    if (selected && !changes.some((c) => c.path === selected))
      select(undefined);
  }, [changes, selected]);
  if (!changes.length)
    return (
      <div className="gitEmpty">
        <CheckCheck />
        <h3>{tr("Tudo salvo no Git")}</h3>
        <p>
          {tr(
            "Quando você ou um agente mudar um arquivo, ele aparece aqui para conferir e salvar.",
          )}
        </p>
      </div>
    );
  const text = message.trim();
  const final =
    taskKey && prefix && text && !text.includes(taskKey)
      ? taskKey + " " + text
      : text;
  const all = chosen.length === changes.length - conflicts;
  return (
    <div className="gitSplit">
      <div className="gitSide">
        <label className="gitAll">
          <input
            type="checkbox"
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = !all && chosen.length > 0;
            }}
            onChange={() =>
              touch(Object.fromEntries(changes.map((c) => [c.path, !all])))
            }
          />
          {tr(
            "{0} de {1} no commit",
            chosen.length,
            plural(changes.length, tr("arquivo"), tr("arquivos")),
          )}
        </label>
        <div className="gitFiles">
          {changes.map((c) => {
            const kind = changeKind(c.status);
            const name = c.path.split("/").pop()!;
            return (
              <div key={c.path} data-active={open.path === c.path || undefined}>
                <input
                  type="checkbox"
                  aria-label={tr("Incluir {0}", c.path)}
                  checked={marked(c)}
                  disabled={conflict(c)}
                  onChange={() => touch({ ...touched, [c.path]: !marked(c) })}
                />
                <button title={c.path} onClick={() => select(c.path)}>
                  <span className="truncate">
                    {name}
                    <small>{c.path.slice(0, -name.length) || tr("raiz")}</small>
                  </span>
                  {risky(c.path) && (
                    <TriangleAlert
                      className="gitRisk"
                      aria-label={tr("Pode conter credenciais")}
                    />
                  )}
                  <i data-tone={kind.tone} title={kind.label}>
                    {kind.mark}
                    <span className="srOnly">{kind.label}</span>
                  </i>
                </button>
              </div>
            );
          })}
        </div>
        <div className="gitCommit">
          {conflicts > 0 && (
            <p role="alert" className="gitAlert">
              {tr(
                "{0}. Resolva pelo Terminal ou peça a um agente.",
                plural(
                  conflicts,
                  tr("arquivo em conflito"),
                  tr("arquivos em conflito"),
                ),
              )}
            </p>
          )}
          <textarea
            aria-label={tr("Mensagem do commit")}
            rows={3}
            placeholder={tr("O que você fez?")}
            value={message}
            onChange={(e) => write(e.target.value)}
          />
          {taskKey && (
            <label>
              <input
                type="checkbox"
                checked={prefix}
                onChange={() => usePrefix(!prefix)}
              />
              {tr("Começar com {0}, para achar depois", taskKey)}
            </label>
          )}
          <div className="gitActions start">
            <button
              className="action"
              disabled={!chosen.length}
              onClick={() =>
                ask({
                  kind: "message",
                  title: tr("Sugerir mensagem"),
                  repo,
                  paths: chosen,
                  use: write,
                })
              }
            >
              <Sparkles />
              {tr("Sugerir mensagem")}
            </button>
            <button
              className="action"
              disabled={!chosen.length}
              onClick={() =>
                ask({
                  kind: "review",
                  title: tr("Revisar com o agente"),
                  repo,
                  paths: chosen,
                })
              }
            >
              <Sparkles />
              {tr("Revisar")}
            </button>
          </div>
          <button
            className="action primary"
            disabled={!chosen.length || !text || !branch}
            onClick={() => commit(chosen, final)}
          >
            {tr(
              "Fazer commit de {0}",
              plural(chosen.length, tr("arquivo"), tr("arquivos")),
            )}
          </button>
          <small>
            {branch ? (
              <>
                {tr("Vai para")} <code>{branch}</code>
                {tr(", neste computador.")}
              </>
            ) : (
              tr("Troque para uma branch antes do commit.")
            )}
          </small>
        </div>
      </div>
      <div className="gitMain">
        <div className="gitPath">{open.path}</div>
        <FileDiff
          key={open.path}
          project={project}
          repo={repo}
          path={open.path}
          revision={revision}
        />
      </div>
    </div>
  );
}
