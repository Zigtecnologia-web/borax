import { tr, trm } from "../i18n";
import { useState } from "react";
import { ExternalLink, GitPullRequest } from "lucide-react";
import { plural, type Pull, type Repo } from "./model";

const states = { OPEN: "Aberto", MERGED: "Subiu", CLOSED: "Fechado" };

function Checks({ pull }: { pull: Pull }) {
  const { passed, failed, pending } = pull;
  const total = passed + failed + pending;
  if (!total) return <small>{tr("Sem verificações")}</small>;
  return (
    <span className="gitChecks">
      <span aria-hidden="true">
        <i data-tone="ok" style={{ flex: passed }} />
        <i data-tone="wait" style={{ flex: pending }} />
        <i data-tone="bad" style={{ flex: failed }} />
      </span>
      <small>
        {failed
          ? plural(
              failed,
              tr("verificação falhou"),
              tr("verificações falharam"),
            )
          : pending
            ? plural(
                pending,
                tr("verificação em andamento"),
                tr("verificações em andamento"),
              )
            : tr("Verificações aprovadas")}
      </small>
    </span>
  );
}

export function PullsView({
  repo,
  browse,
}: {
  repo: Repo;
  browse: (url: string) => void;
}) {
  const [all, show] = useState(false);
  const web = repo.data?.web;
  const pulls = repo.pulls;
  const notice = !web
    ? tr("Este repositório não tem um endereço de remoto reconhecido.")
    : !new URL(web).hostname.includes("github")
      ? tr(
          "O BÓRAX acompanha pull requests do GitHub. Neste repositório, use a página do serviço.",
        )
      : !pulls
        ? tr("Consultando o GitHub…")
        : {
            ok: "",
            missing: tr(
              "Para acompanhar por aqui, instale o GitHub CLI (gh) e entre na sua conta com gh auth login, no Terminal.",
            ),
            login: tr(
              "Entre no GitHub com gh auth login, no Terminal, e atualize a página.",
            ),
            error: tr(
              "O GitHub não respondeu. Confira a internet e o acesso ao repositório.",
            ),
          }[pulls.state];
  if (notice)
    return (
      <div className="gitEmpty">
        <GitPullRequest />
        <h3>{tr("Pull requests")}</h3>
        <p role="status">{trm(notice)}</p>
        {web && (
          <button className="action" onClick={() => browse(web)}>
            <ExternalLink />
            {tr("Abrir no navegador")}
          </button>
        )}
      </div>
    );
  const list = pulls!.items.filter((p) => all || p.state === "OPEN");
  return (
    <>
      <div
        className="gitFilters"
        role="group"
        aria-label={tr("Filtrar pull requests")}
      >
        <button aria-pressed={!all} onClick={() => show(false)}>
          {tr("Abertos")}{" "}
          <b>{pulls!.items.filter((p) => p.state === "OPEN").length}</b>
        </button>
        <button aria-pressed={all} onClick={() => show(true)}>
          {tr("Todos")} <b>{pulls!.items.length}</b>
        </button>
      </div>
      {!list.length && (
        <div className="gitEmpty">
          <GitPullRequest />
          <h3>{tr("Nenhum pull request {0}", all ? "" : tr("aberto"))}</h3>
          <p>
            {tr(
              "Em Tarefas e branches, use Pedir para subir em uma branch enviada.",
            )}
          </p>
        </div>
      )}
      {list.map((p) => (
        <section className="gitCard gitPull" key={p.number}>
          <header>
            <span className="gitTag" data-state={p.state}>
              {p.draft && p.state === "OPEN"
                ? tr("Rascunho")
                : tr(states[p.state])}
            </span>
            <strong>{p.title}</strong>
            <button
              className="icon"
              aria-label={tr("Abrir pull request {0}", p.number)}
              title={tr("Abrir no navegador")}
              onClick={() => browse(p.url)}
            >
              <ExternalLink />
            </button>
          </header>
          <p className="gitState">
            {tr("nº {0} · {1} ·", p.number, p.author)} <code>{p.branch}</code> →{" "}
            {p.base}
          </p>
          {p.state === "OPEN" && <Checks pull={p} />}
        </section>
      ))}
    </>
  );
}
