import { tr, trm } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  FolderOpen,
  GitBranch,
  Plus,
  Upload,
} from "lucide-react";
import type { ChatPosition } from "../Chat";
import { RefreshIcon } from "../RefreshIcon";
import type { Agent, Session } from "../recent";
import type { Task } from "../Tasks";
import type { Project } from "../workspace";
import { ChangesView } from "./ChangesView";
import {
  AskAgent,
  Confirm,
  LinkTask,
  NewBranch,
  NewPull,
  type Ask,
  type Step,
} from "./dialogs";
import { Finder, type RowAction } from "./Finder";
import { HistoryView } from "./HistoryView";
import {
  findPull,
  groupRows,
  matchTask,
  plural,
  type Change,
  type Row,
} from "./model";
import { PullsView } from "./PullsView";
import { Track } from "./Track";
import { useGit } from "./data";
import "./git.css";

const tabs = {
  branches: "Tarefas e branches",
  changes: "Alterações",
  history: "Histórico",
  pulls: "Pull requests",
};
type Tab = keyof typeof tabs;
export type GitRequest = { query: string; seq: number };
type Modal =
  | { kind: "ask"; ask: Ask }
  | { kind: "link"; row: Row }
  | { kind: "branch"; task?: Task }
  | { kind: "pull"; row: Row }
  | { kind: "confirm"; title: string; text: React.ReactNode; steps: Step[] };

/** Branches, alterações, histórico e pull requests do projeto (ADR 116). */
export function GitPage({
  project,
  preferred,
  request,
  revision,
  chat,
}: {
  project: Project;
  preferred: Agent;
  request?: GitRequest;
  /** Muda quando um agente ou o editor altera arquivos. */
  revision: number;
  chat: (position: ChatPosition) => void;
}) {
  const id = project.id;
  const { data, error, loading, reload, add } = useGit(id);
  const [tab, go] = useState<Tab>("branches");
  const [query, find] = useState(request?.query ?? "");
  const [picked, pick] = useState<string>();
  const [place, move] = useState("");
  const [overview, look] = useState<{
    place: string;
    branch: string;
    history: string;
    changes: Change[];
  }>();
  const [modal, open] = useState<Modal>();
  const [side, openSide] = useState<Ask>();
  const [message, write] = useState("");
  const [branch, inspect] = useState<string>();
  const [note, say] = useState("");
  const [problem, fail] = useState("");
  const [syncing, sync] = useState(false);

  const repos = data?.repos ?? [];
  const repo = repos.find((r) => r.path === picked) ?? repos[0];
  const git = repo?.data;
  const copies = (git?.branches ?? []).filter((b) => b.copy);
  // As alterações podem estar na pasta principal ou em uma cópia isolada.
  const folder = copies.some((b) => b.copy === place)
    ? place
    : (repo?.path ?? "");
  const known = !!repo;

  useEffect(() => {
    if (!known) return;
    let live = true;
    const timer = setTimeout(
      () =>
        invoke<{ branch: string; changes: Change[]; history: string }>(
          "git_overview",
          { project: id, repo: folder },
        )
          .then((o) => live && look({ ...o, place: folder }))
          .catch((e) => live && fail(trm(String(e)))),
      0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, folder, known, revision, data]);
  // Commit ou troca feitos por fora, como pelo agente, atualizam as branches.
  const head = overview
    ? overview.place + "|" + overview.branch + "|" + overview.history
    : "";
  const [seen, see] = useState("");
  useEffect(() => {
    if (!head) return;
    if (seen && seen !== head && seen.split("|")[0] === head.split("|")[0])
      void reload();
    see(head);
  }, [head]);

  const groups = useMemo(
    () => (data ? groupRows(data.repos, data.tasks, data.links) : []),
    [data],
  );
  const state = overview?.place === folder ? overview : undefined;
  const here = git?.branches.find(
    (b) =>
      b.name ===
      (folder === repo?.path
        ? git.current
        : copies.find((c) => c.copy === folder)?.name),
  );
  const row: Row | undefined =
    here && repo
      ? {
          ...matchTask(
            here,
            data!.tasks,
            data!.links.tasks[repo.path]?.[here.name],
          ),
          branch: here,
          repo,
          current: true,
          pull: findPull(repo, here),
        }
      : undefined;
  const isBase = !!here && !!git?.bases.includes(here.name);
  const unsaved = state?.changes.length ?? 0;

  function finish(text: string, online = false) {
    open(undefined);
    fail("");
    say(text);
    void reload(online);
  }
  const browse = (href: string) =>
    void invoke("open_link", { href }).catch((e) => fail(trm(String(e))));
  const step = (
    label: string,
    command: string,
    args: Record<string, unknown>,
    text: string,
  ): Step => ({
    label,
    run: async () => {
      await invoke(command, { project: id, ...args });
      say(text);
    },
  });
  function confirmPush(target: Row) {
    const { branch: b, repo: r } = target;
    const main = r.data?.bases.includes(b.name);
    open({
      kind: "confirm",
      title: tr("Enviar ao remoto"),
      text: (
        <>
          <p>
            {tr(
              "Publica {0} de",
              b.remote
                ? plural(b.unpushed, "commit", "commits")
                : tr("a branch"),
            )}{" "}
            <code>{b.name}</code> {tr("em")}{" "}
            <b>{r.data?.web ?? r.data?.remote}</b>
            {tr(". O time passa a ver esse trabalho.")}
          </p>
          {main && (
            <p role="alert" className="gitAlert">
              {tr(
                "Esta é uma branch principal. O envio vai direto para ela, sem revisão.",
              )}
            </p>
          )}
        </>
      ),
      steps: [
        step(
          tr("Enviar"),
          "git_push",
          { repo: r.path, branch: b.name },
          tr("{0} enviada ao remoto.", b.name),
        ),
      ],
    });
  }
  async function act(action: RowAction, target: Row) {
    const { branch: b, repo: r } = target;
    const args = { repo: r.path, branch: b.name };
    say("");
    fail("");
    if (action === "push") return confirmPush(target);
    if (action === "pull") return open({ kind: "pull", row: target });
    if (action === "link") return open({ kind: "link", row: target });
    if (action === "explain")
      return open({
        kind: "ask",
        ask: {
          kind: "branch",
          title: tr("Explicar {0}", target.key ?? b.name),
          repo: r.path,
          target: b.name,
          against: r.data?.base ?? "",
        },
      });
    if (action === "history") {
      pick(r.path);
      inspect(b.name);
      return go("history");
    }
    if (action === "chat")
      return chat({ session: null, agent: preferred, subdir: b.copy! });
    if (action === "copy")
      return open({
        kind: "confirm",
        title: tr("Abrir cópia para um agente"),
        text: (
          <p>
            {tr("Cria uma segunda pasta do projeto com")} <code>{b.name}</code>
            {tr(
              ", em .worktrees. O agente trabalha nela sem mexer nos arquivos que você tem abertos. Dependências, como node_modules, precisam ser instaladas de novo.",
            )}
          </p>
        ),
        steps: [step(tr("Criar cópia"), "git_copy", args, tr("Cópia criada."))],
      });
    if (action === "uncopy")
      return open({
        kind: "confirm",
        title: tr("Remover cópia isolada"),
        text: (
          <p>
            {tr("Apaga a pasta")} <code>{b.copy}</code>
            {tr(
              ", inclusive os arquivos ignorados pelo Git, como .env. A branch e os commits continuam. O Git recusa se houver alterações não salvas.",
            )}
          </p>
        ),
        steps: [
          step(
            tr("Remover cópia"),
            "git_copy_remove",
            args,
            tr("Cópia removida."),
          ),
        ],
      });
    // Trocar de branch muda os arquivos da pasta: avisa sobre o que está aberto.
    const [work, sessions] = await Promise.all([
      invoke<{ changes: Change[] }>("git_overview", {
        project: id,
        repo: r.path,
      })
        .then((o) => o.changes.length)
        .catch(() => 0),
      invoke<Session[]>("list_sessions", { project: id }).catch(() => []),
    ]);
    const running = sessions.some(
      (s) => s.status === "running" || s.status === "permission",
    );
    open({
      kind: "confirm",
      title: tr("Trocar de branch"),
      text: (
        <>
          <p>
            {tr("Os arquivos da pasta passam a ser os de")}{" "}
            <code>{b.name}</code>.
          </p>
          {work > 0 && (
            <p>
              {tr(
                "{0} junto. Se elas conflitarem com a outra branch, o Git recusa a troca e nada se perde.",
                plural(
                  work,
                  tr("alteração não salva vai"),
                  tr("alterações não salvas vão"),
                ),
              )}
            </p>
          )}
          {running && (
            <p role="alert" className="gitAlert">
              {tr(
                "Há um agente trabalhando neste projeto. Espere terminar ou abra uma cópia isolada, para ele não continuar na branch errada.",
              )}
            </p>
          )}
        </>
      ),
      steps: [
        step(
          tr("Trocar"),
          "git_switch",
          args,
          tr("Agora você está em {0}.", b.name),
        ),
      ],
    });
  }
  const link = (target: Row, task: number | null) =>
    invoke("git_link", {
      project: id,
      repo: target.repo.path,
      branch: target.branch.name,
      task,
    }).then(
      () =>
        finish(
          task === null ? tr("Vínculo removido.") : tr("Tarefa vinculada."),
        ),
      (e) => fail(trm(String(e))),
    );
  async function refresh() {
    say("");
    fail("");
    sync(true);
    try {
      for (const r of repos)
        if (r.data?.remote)
          await invoke("git_sync", { project: id, repo: r.path, pull: false });
      say(tr("Novidades do remoto recebidas."));
    } catch (e) {
      fail(trm(String(e)));
    }
    await reload(true);
    sync(false);
  }
  const browseRepo = async () => {
    try {
      const path = await invoke<string | null>("choose_directory", {
        project: id,
      });
      if (path === null) return;
      add(path);
      pick(path);
    } catch (e) {
      fail(trm(String(e)));
    }
  };

  if (!data)
    return (
      <div className="gitPage">
        <h1>{tr("Versionamento Git")}</h1>
        <p role="status">{error || tr("Lendo os repositórios…")}</p>
      </div>
    );
  return (
    <div className="gitPage">
      <div className="gitTop">
        <div>
          <h1>{tr("Versionamento Git")}</h1>
          <span>{project.name}</span>
        </div>
        {repos.length > 1 && (
          <select
            aria-label={tr("Repositório")}
            value={repo?.path}
            onChange={(e) => {
              pick(e.target.value);
              move("");
              inspect(undefined);
            }}
          >
            {repos.map((r) => (
              <option key={r.path} value={r.path}>
                {r.path || tr("Raiz do projeto")}
              </option>
            ))}
          </select>
        )}
        <button
          className="icon"
          aria-label={tr("Escolher repositório em outra pasta")}
          title={tr("Escolher repositório em outra pasta")}
          onClick={() => void browseRepo()}
        >
          <FolderOpen />
        </button>
        {repo && (
          <>
            <button
              className="action"
              disabled={syncing || loading}
              title={tr("Consulta o remoto sem mudar seus arquivos")}
              onClick={() => void refresh()}
            >
              <RefreshIcon spinning={syncing || loading} />
              {tr("Buscar novidades")}
            </button>
            <button
              className="action primary"
              onClick={() => open({ kind: "branch" })}
            >
              <Plus />
              {tr("Nova branch")}
            </button>
          </>
        )}
      </div>
      {!repo && (
        <div className="gitEmpty">
          <GitBranch />
          <h3>{tr("Sem repositório Git")}</h3>
          <p>
            {tr(
              "Este projeto ainda não guarda versões. Escolha uma subpasta com repositório ou use git init no Terminal para começar.",
            )}
          </p>
        </div>
      )}
      {(problem || error || repo?.error) && (
        <p role="alert" className="gitAlert">
          {problem || error || trm(repo?.error)}
          {repo?.error?.startsWith("Instale as Ferramentas") && (
            <button
              className="link"
              onClick={() => void invoke("install_developer_tools")}
            >
              {tr("Instalar ferramentas")}
            </button>
          )}
        </p>
      )}
      <p role="status" className="gitNote">
        {note}
      </p>
      {repo && git && (
        <>
          <section className="gitHere" aria-label={tr("Onde você está")}>
            <div>
              <small>
                {folder === repo.path
                  ? tr("Você está em")
                  : tr("Cópia isolada")}
              </small>
              <strong>
                <GitBranch aria-hidden="true" />
                <code>{here?.name ?? git.current ?? tr("nenhuma branch")}</code>
              </strong>
              {row && !isBase && (row.task || row.key) && (
                <span>
                  {row.key && <b className="gitKey">{row.key}</b>}
                  {row.task?.body.title}
                </span>
              )}
              {isBase && (
                <span>
                  {tr("Branch principal, recebe o trabalho das outras.")}
                </span>
              )}
            </div>
            {row && !isBase && <Track row={row} />}
            <div className="gitActions">
              <button
                className={"action" + (unsaved ? " attention" : "")}
                onClick={() => go("changes")}
              >
                {unsaved
                  ? plural(
                      unsaved,
                      tr("alteração não salva"),
                      tr("alterações não salvas"),
                    )
                  : tr("Tudo salvo")}
              </button>
              {!!here?.incoming && folder === repo.path && (
                <button
                  className="action"
                  onClick={() =>
                    open({
                      kind: "confirm",
                      title: tr("Puxar do remoto"),
                      text: (
                        <p>
                          {tr(
                            "Traz {0} do remoto para",
                            plural(here.incoming, "commit", "commits"),
                          )}{" "}
                          <code>{here.name}</code>
                          {tr(
                            ". Se as duas versões tiverem mudado, nada é alterado.",
                          )}
                        </p>
                      ),
                      steps: [
                        step(
                          tr("Puxar"),
                          "git_sync",
                          { repo: repo.path, pull: true },
                          tr("Branch atualizada com o remoto."),
                        ),
                      ],
                    })
                  }
                >
                  <ArrowDownToLine />
                  {tr("Puxar {0}", here.incoming)}
                </button>
              )}
              {!!here?.unpushed && row && (
                <button className="action" onClick={() => confirmPush(row)}>
                  <Upload />
                  {tr("Enviar {0}", here.unpushed)}
                </button>
              )}
            </div>
          </section>
          <div className="gitTabs">
            <div role="group" aria-label={tr("Seções do Git")}>
              {(Object.keys(tabs) as Tab[]).map((t) => (
                <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
                  {tr(tabs[t])}
                  {t === "changes" && unsaved > 0 && <b>{unsaved}</b>}
                </button>
              ))}
            </div>
            {tab === "branches" && git.bases.length > 0 && (
              <label>
                {tr("Subir para")}
                <select
                  value={git.base ?? ""}
                  onChange={(e) =>
                    void invoke("git_base", {
                      project: id,
                      repo: repo.path,
                      branch: e.target.value,
                    }).then(
                      () => reload(),
                      (e) => fail(trm(String(e))),
                    )
                  }
                >
                  {git.bases.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </label>
            )}
            {tab === "changes" && copies.length > 0 && (
              <label>
                {tr("Pasta")}
                <select value={folder} onChange={(e) => move(e.target.value)}>
                  <option value={repo.path}>
                    {tr("Principal · {0}", git.current ?? tr("sem branch"))}
                  </option>
                  {copies.map((b) => (
                    <option key={b.name} value={b.copy!}>
                      {tr("Cópia · {0}", b.name)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {tab === "branches" ? (
            <Finder
              groups={groups}
              tasks={data.tasks}
              many={repos.length > 1}
              query={query}
              find={find}
              act={(action, target) => void act(action, target)}
              accept={(target, task) => void link(target, task.id)}
              browse={browse}
              create={(task) => open({ kind: "branch", task })}
            />
          ) : tab === "changes" ? (
            state ? (
              <ChangesView
                key={folder}
                project={id}
                repo={folder}
                branch={here?.name ?? git.current ?? ""}
                changes={state.changes}
                taskKey={isBase ? undefined : row?.key}
                revision={revision + ":" + head}
                message={message}
                write={write}
                ask={(ask) => open({ kind: "ask", ask })}
                commit={(paths, text) => {
                  const target = here?.name ?? git.current ?? "";
                  const save = async () => {
                    await invoke("git_commit", {
                      project: id,
                      repo: folder,
                      branch: target,
                      paths,
                      message: text,
                    });
                    write("");
                    say(tr("Commit feito."));
                  };
                  let saved = false;
                  open({
                    kind: "confirm",
                    title: tr("Fazer commit"),
                    text: (
                      <>
                        <p>
                          {tr(
                            "Salva {0} em",
                            plural(paths.length, tr("arquivo"), tr("arquivos")),
                          )}{" "}
                          <code>{target}</code>
                          {tr(
                            ". As verificações do projeto podem rodar antes.",
                          )}
                        </p>
                        {isBase && (
                          <p role="alert" className="gitAlert">
                            {tr(
                              "Você está em uma branch principal. O mais comum é criar uma branch para a tarefa.",
                            )}
                          </p>
                        )}
                        <pre>{text}</pre>
                      </>
                    ),
                    steps: [
                      ...(git.remote && !isBase
                        ? [
                            {
                              label: tr("Commit e enviar"),
                              run: async () => {
                                // Repetir após falha no envio não refaz o commit.
                                if (!saved) await save();
                                saved = true;
                                await invoke("git_push", {
                                  project: id,
                                  repo: repo.path,
                                  branch: target,
                                });
                                say(tr("Commit feito e enviado ao remoto."));
                              },
                            },
                          ]
                        : []),
                      {
                        label: tr("Fazer commit"),
                        run: async () => {
                          if (!saved) await save();
                          saved = true;
                        },
                      },
                    ],
                  });
                }}
              />
            ) : (
              <p role="status">{tr("Lendo as alterações…")}</p>
            )
          ) : tab === "history" ? (
            <HistoryView
              key={repo.path}
              project={id}
              repo={repo.path}
              data={git}
              branch={branch ?? git.current ?? ""}
              pick={inspect}
              ask={(ask) => open({ kind: "ask", ask })}
              chat={(session, agent) => chat({ session, agent })}
            />
          ) : (
            <PullsView repo={repo} browse={browse} />
          )}
          {git.limited && (
            <small>
              {tr("Mostrando as branches com atividade mais recente.")}
            </small>
          )}
        </>
      )}
      {modal?.kind === "ask" && (
        <AskAgent
          project={id}
          ask={modal.ask}
          preferred={preferred}
          close={() => open(undefined)}
        />
      )}
      {modal?.kind === "link" && (
        <LinkTask
          row={modal.row}
          tasks={data.tasks}
          save={(task) => void link(modal.row, task)}
          close={() => open(undefined)}
        />
      )}
      {modal?.kind === "branch" && repo && (
        <NewBranch
          project={id}
          repos={repos}
          initialRepo={repo.path}
          tasks={data.tasks}
          task={modal.task}
          close={() => open(undefined)}
          done={(name) => {
            find("");
            finish(tr("Agora você está em {0}.", name));
          }}
        />
      )}
      {modal?.kind === "pull" && (
        <NewPull
          project={id}
          row={modal.row}
          help={(use) =>
            openSide({
              kind: "pull",
              title: tr("Escrever pull request"),
              repo: modal.row.repo.path,
              target: modal.row.branch.name,
              against: modal.row.repo.data?.base ?? "",
              use,
            })
          }
          close={() => open(undefined)}
          done={() => finish(tr("Pull request aberto."), true)}
        />
      )}
      {side && (
        <AskAgent
          project={id}
          ask={side}
          preferred={preferred}
          close={() => openSide(undefined)}
        />
      )}
      {modal?.kind === "confirm" && (
        <Confirm
          title={modal.title}
          steps={modal.steps}
          close={() => {
            open(undefined);
            void reload();
          }}
          done={() => {
            open(undefined);
            void reload();
          }}
        >
          {modal.text}
        </Confirm>
      )}
    </div>
  );
}
