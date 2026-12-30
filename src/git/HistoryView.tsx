import { tr, trm, locale } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import {
  ChevronRight,
  GitCommitHorizontal,
  MessagesSquare,
  Search,
  Sparkles,
} from "lucide-react";
import { agentNames, type Agent } from "../recent";
import { ago, plural, type Branches } from "./model";
import { FileDiff } from "./FileDiff";
import type { Ask } from "./dialogs";

type Commit = {
  id: string;
  at: number;
  author: string;
  subject: string;
  refs: string[];
  merge: boolean;
};
type Detail = {
  message: string;
  author: string;
  at: number;
  files: {
    path: string;
    status: string;
    added: number | null;
    removed: number | null;
  }[];
  conversations: {
    session: number;
    agent: Agent;
    title: string;
    files: number;
  }[];
};
const day = (at: number) =>
  new Date(at * 1000).toLocaleDateString(locale(), {
    weekday: "long",
    day: "2-digit",
    month: "long",
  });
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("")
    .toUpperCase();

function CommitDetail({
  project,
  repo,
  id,
  ask,
  chat,
}: {
  project: number;
  repo: string;
  id: string;
  ask: (ask: Ask) => void;
  chat: (session: number, agent: Agent) => void;
}) {
  const [data, show] = useState<Detail>();
  const [error, fail] = useState("");
  const [open, toggle] = useState<string>();
  useEffect(() => {
    let live = true;
    invoke<Detail>("git_commit_detail", { project, repo, id })
      .then((d) => {
        if (!live) return;
        show(d);
        if (d.files.length === 1) toggle(d.files[0].path);
      })
      .catch((e) => live && fail(trm(String(e))));
    return () => {
      live = false;
    };
  }, [project, repo, id]);
  if (!data) return <p role="status">{error || tr("Lendo o commit…")}</p>;
  const [title, ...rest] = data.message.split("\n");
  return (
    <div className="gitDetail">
      <h3>{title}</h3>
      <small>
        {data.author} · {new Date(data.at * 1000).toLocaleString(locale())} ·{" "}
        <code>{id.slice(0, 7)}</code>
      </small>
      {rest.join("\n").trim() && <pre>{rest.join("\n").trim()}</pre>}
      <div className="gitActions start">
        <button
          className="action"
          onClick={() =>
            ask({
              kind: "commit",
              title: tr("Explicar commit"),
              repo,
              target: id,
            })
          }
        >
          <Sparkles />
          {tr("Explicar com o agente")}
        </button>
      </div>
      {data.conversations.length > 0 && (
        <div className="gitTalks">
          <h4>{tr("Conversas que mexeram nestes arquivos antes do commit")}</h4>
          {data.conversations.map((c) => (
            <button key={c.session} onClick={() => chat(c.session, c.agent)}>
              <MessagesSquare />
              <span className="truncate">{c.title}</span>
              <small>
                {agentNames[c.agent]} ·{" "}
                {plural(c.files, tr("arquivo"), tr("arquivos"))}
              </small>
            </button>
          ))}
        </div>
      )}
      <h4>{plural(data.files.length, tr("arquivo"), tr("arquivos"))}</h4>
      {data.files.slice(0, 300).map((f) => (
        <div className="gitFile" key={f.path}>
          <button
            aria-expanded={open === f.path}
            onClick={() => toggle(open === f.path ? undefined : f.path)}
          >
            <ChevronRight />
            <span>{f.path}</span>
            <b className="plus">+{f.added ?? "?"}</b>
            <b className="minus">−{f.removed ?? "?"}</b>
          </button>
          {open === f.path && (
            <FileDiff project={project} repo={repo} path={f.path} commit={id} />
          )}
        </div>
      ))}
      {data.files.length > 300 && (
        <small>{tr("Mostrando os primeiros 300 arquivos.")}</small>
      )}
    </div>
  );
}

/** Linha do tempo dos commits de uma branch. */
export function HistoryView({
  project,
  repo,
  data,
  branch,
  pick,
  ask,
  chat,
}: {
  project: number;
  repo: string;
  data: Branches;
  branch: string;
  pick: (branch: string) => void;
  ask: (ask: Ask) => void;
  chat: (session: number, agent: Agent) => void;
}) {
  const [query, find] = useState("");
  const [by, change] = useState("message");
  const [commits, list] = useState<Commit[]>();
  const [skip, more] = useState(0);
  const [end, finish] = useState(false);
  const [selected, select] = useState<string>();
  const [error, fail] = useState("");
  const tip = data.branches.find((b) => b.name === branch)?.tip;
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        invoke<Commit[]>("git_log", {
          project,
          repo,
          branch: branch || null,
          by,
          search: query,
          skip,
        })
          .then((rows) => {
            if (!live) return;
            fail("");
            finish(rows.length < 50);
            list((old) => (skip ? [...(old ?? []), ...rows] : rows));
          })
          .catch((e) => live && fail(trm(String(e)))),
      query ? 300 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [project, repo, branch, tip, by, query, skip]);
  const current = commits?.find((c) => c.id === selected) ?? commits?.[0];
  return (
    <>
      <div className="gitBar">
        <label className="gitSearch">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label={tr("Buscar commits")}
            placeholder={tr("Buscar commits")}
            value={query}
            onChange={(e) => {
              find(e.target.value);
              more(0);
            }}
          />
        </label>
        <select
          aria-label={tr("Buscar por")}
          value={by}
          onChange={(e) => {
            change(e.target.value);
            more(0);
          }}
        >
          <option value="message">{tr("Por mensagem")}</option>
          <option value="author">{tr("Por autor")}</option>
          <option value="file">{tr("Por arquivo")}</option>
        </select>
        <select
          aria-label={tr("Branch do histórico")}
          value={branch}
          onChange={(e) => {
            pick(e.target.value);
            more(0);
          }}
        >
          {!branch && <option value="">{tr("Posição atual")}</option>}
          {data.branches.map((b) => (
            <option key={b.name}>{b.name}</option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="gitAlert">
          {trm(error)}
        </p>
      )}
      {!commits ? (
        !error && <p role="status">{tr("Lendo o histórico…")}</p>
      ) : !commits.length || !current ? (
        <div className="gitEmpty">
          <GitCommitHorizontal />
          <h3>{tr("Nenhum commit encontrado")}</h3>
        </div>
      ) : (
        <div className="gitSplit">
          <div className="gitSide gitTimeline">
            {commits.map((c, i) => (
              <div key={c.id}>
                {(i === 0 || day(commits[i - 1].at) !== day(c.at)) && (
                  <h4>{day(c.at)}</h4>
                )}
                <button
                  aria-pressed={current.id === c.id}
                  data-merge={c.merge || undefined}
                  onClick={() => select(c.id)}
                >
                  <i aria-hidden="true">{initials(c.author)}</i>
                  <span>
                    {c.subject}
                    <small>
                      {c.author} · {ago(c.at)}
                    </small>
                    {c.refs.length > 0 && (
                      <span className="gitRefs">
                        {c.refs.slice(0, 3).map((r) => (
                          <span className="gitTag" key={r}>
                            {r.replace(/^tag: /, "")}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              </div>
            ))}
            {!end && (
              <button className="action" onClick={() => more(commits.length)}>
                {tr("Ver mais commits")}
              </button>
            )}
          </div>
          <div className="gitMain">
            <CommitDetail
              key={current.id}
              project={project}
              repo={repo}
              id={current.id}
              ask={ask}
              chat={chat}
            />
          </div>
        </div>
      )}
    </>
  );
}
