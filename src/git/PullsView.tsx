import { useState } from "react";
import { ExternalLink, GitPullRequest } from "lucide-react";
import { plural, type Pull, type Repo } from "./model";

const states = { OPEN: "Aberto", MERGED: "Subiu", CLOSED: "Fechado" };

function Checks({ pull }: { pull: Pull }) {
  const { passed, failed, pending } = pull;
  const total = passed + failed + pending;
  if (!total) return <small>Sem verificações</small>;
  return (
    <span className="gitChecks">
      <span aria-hidden="true">
        <i data-tone="ok" style={{ flex: passed }} />
        <i data-tone="wait" style={{ flex: pending }} />
        <i data-tone="bad" style={{ flex: failed }} />
      </span>
      <small>
        {failed
          ? plural(failed, "verificação falhou", "verificações falharam")
          : pending
            ? plural(
                pending,
                "verificação em andamento",
                "verificações em andamento",
              )
            : "Verificações aprovadas"}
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
    ? "Este repositório não tem um endereço de remoto reconhecido."
    : !new URL(web).hostname.includes("github")
      ? "O BÓRAX acompanha pull requests do GitHub. Neste repositório, use a página do serviço."
      : !pulls
        ? "Consultando o GitHub…"
        : {
            ok: "",
            missing:
              "Para acompanhar por aqui, instale o GitHub CLI (gh) e entre na sua conta com gh auth login, no Terminal.",
            login:
              "Entre no GitHub com gh auth login, no Terminal, e atualize a página.",
            error:
              "O GitHub não respondeu. Confira a internet e o acesso ao repositório.",
          }[pulls.state];
  if (notice)
    return (
      <div className="gitEmpty">
        <GitPullRequest />
        <h3>Pull requests</h3>
        <p role="status">{notice}</p>
        {web && (
          <button className="action" onClick={() => browse(web)}>
            <ExternalLink />
            Abrir no navegador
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
        aria-label="Filtrar pull requests"
      >
        <button aria-pressed={!all} onClick={() => show(false)}>
          Abertos <b>{pulls!.items.filter((p) => p.state === "OPEN").length}</b>
        </button>
        <button aria-pressed={all} onClick={() => show(true)}>
          Todos <b>{pulls!.items.length}</b>
        </button>
      </div>
      {!list.length && (
        <div className="gitEmpty">
          <GitPullRequest />
          <h3>Nenhum pull request {all ? "" : "aberto"}</h3>
          <p>
            Em Tarefas e branches, use Pedir para subir em uma branch enviada.
          </p>
        </div>
      )}
      {list.map((p) => (
        <section className="gitCard gitPull" key={p.number}>
          <header>
            <span className="gitTag" data-state={p.state}>
              {p.draft && p.state === "OPEN" ? "Rascunho" : states[p.state]}
            </span>
            <strong>{p.title}</strong>
            <button
              className="icon"
              aria-label={"Abrir pull request " + p.number}
              title="Abrir no navegador"
              onClick={() => browse(p.url)}
            >
              <ExternalLink />
            </button>
          </header>
          <p className="gitState">
            nº {p.number} · {p.author} · <code>{p.branch}</code> → {p.base}
          </p>
          {p.state === "OPEN" && <Checks pull={p} />}
        </section>
      ))}
    </>
  );
}
