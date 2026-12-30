import { tr, trm } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import {
  ChevronLeft,
  ListChecks,
  MessageSquarePlus,
  MessagesSquare,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { ChatPosition } from "./Chat";
import {
  agentNames,
  localDay,
  Row,
  states,
  useRecent,
  when,
  type Agent,
} from "./recent";
import type { Project } from "./workspace";
import "./overview.css";

type AgentView = {
  instructions: string[];
  permissions: string | null;
  mcp: number;
  mcpGlobal: boolean;
  extras: number | null;
};
type Kind = "tests" | "types" | "lint" | "format";
export type Overview = {
  description: string | null;
  version: string | null;
  stack: string[];
  languages: { name: string; percent: number }[];
  limited: boolean;
  commands: { run: string; label: string }[];
  repos: string[];
  harness: {
    instructions: {
      path: string;
      tokens: number;
      agents: Agent[];
    }[];
    nested: number;
    global: { path: string; agent: Agent; tokens: number | null }[];
    documents: { path: string; exists: boolean }[];
    claude: AgentView;
    codex: AgentView;
    hooks: number;
    broad: boolean;
    checks: { kind: Kind; tools: string[] }[];
    verifyTold: boolean;
    ci: string[];
  };
};
type Git = {
  branch: string;
  changes: { status: string; path: string }[];
  history: string;
};
type Level = "ok" | "warn" | "bad" | "info";
type Item = { level: Level; title: string; detail?: string; side?: string };

const kinds: Record<Kind, string> = {
  tests: "testes",
  types: "tipos",
  lint: "lint",
  format: "formatação",
};
const marks: Record<Level, string> = {
  ok: "✓",
  warn: "!",
  bad: "×",
  info: "i",
};
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const readers = (agents: Agent[]) =>
  tr("lido pelo {0}", agents.map((a) => agentNames[a]).join(tr(" e pelo ")));

/** Itens de cada quadro do harness. Os formatos dos CLIs já vêm do Rust. */
export function diagnose(h: Overview["harness"]) {
  const instructions: Item[] = h.instructions.map((i) => ({
    level: "ok",
    title: i.path,
    detail: readers(i.agents),
    side: `~${i.tokens} tokens`,
  }));
  if (!h.instructions.length)
    instructions.push({
      level: "bad",
      title: tr("Nenhuma instrução para agentes"),
      detail: tr(
        "Um AGENTS.md na raiz orienta o Claude Code e o Codex neste projeto",
      ),
    });
  if (h.nested)
    instructions.push({
      level: "info",
      title: plural(
        h.nested,
        tr("instrução em subpasta"),
        tr("instruções em subpastas"),
      ),
      detail: tr("Valem só dentro da própria pasta"),
    });
  instructions.push({
    level: "info",
    title: tr("Instruções globais do Mac"),
    detail: h.global
      .map(
        (g) =>
          `${g.path} (${g.tokens === null ? tr("não existe") : g.tokens ? `~${g.tokens} tokens` : tr("vazio")})`,
      )
      .join(" · "),
  });
  const missing = h.documents.filter((d) => !d.exists);
  if (h.documents.length)
    instructions.push(
      missing.length
        ? {
            level: "warn",
            title: plural(
              missing.length,
              tr("documento citado não existe"),
              tr("documentos citados não existem"),
            ),
            detail: missing.map((d) => d.path).join(", "),
          }
        : {
            level: "ok",
            title: tr("Documentos citados"),
            detail: h.documents.map((d) => d.path).join(", "),
            side: tr("todos existem"),
          },
    );

  const permissions: Item[] = [
    h.claude.permissions
      ? {
          level: "ok",
          title: tr("Permissões do Claude Code"),
          detail: h.claude.permissions,
        }
      : {
          level: "warn",
          title: tr("Nenhuma permissão de projeto"),
          detail: tr("Cada ação do Claude Code pede aprovação na hora"),
        },
  ];
  if (h.broad)
    permissions.push({
      level: "warn",
      title: tr("Terminal liberado sem aprovação"),
      detail: tr("O Claude Code pode rodar qualquer comando sozinho"),
    });
  permissions.push(
    h.hooks
      ? {
          level: "info",
          title: plural(
            h.hooks,
            tr("hook configurado"),
            tr("hooks configurados"),
          ),
          detail: tr("Scripts que rodam sozinhos nas ações do Claude Code"),
        }
      : {
          level: "ok",
          title: tr("Nenhum hook"),
          detail: tr("Nenhum script roda sozinho nas ações do agente"),
        },
    h.claude.mcp
      ? {
          level: "ok",
          title: plural(
            h.claude.mcp,
            tr("servidor MCP do projeto"),
            tr("servidores MCP do projeto"),
          ),
          detail: ".mcp.json",
        }
      : {
          level: "info",
          title: tr("Nenhum servidor MCP do projeto"),
          detail: h.codex.mcpGlobal
            ? tr("Só os {0} globais do Codex valem aqui", h.codex.mcp)
            : undefined,
        },
  );

  const verification: Item[] = [];
  if (h.checks.length) {
    verification.push({
      level: "ok",
      title: h.checks
        .map((c) => tr(kinds[c.kind]))
        .join(", ")
        .replace(/, ([^,]*)$/, tr(" e ") + "$1")
        .replace(/^./, (c) => c.toUpperCase()),
      detail: [...new Set(h.checks.flatMap((c) => c.tools))].join(", "),
    });
    if (!h.checks.some((c) => c.kind === "tests"))
      verification.push({
        level: "warn",
        title: tr("Sem testes automáticos"),
        detail: tr("O agente só confere tipos e estilo"),
      });
    if (h.instructions.length)
      verification.push(
        h.verifyTold
          ? {
              level: "ok",
              title: tr("As instruções mandam verificar"),
              detail: h.instructions.map((i) => i.path).join(", "),
            }
          : {
              level: "warn",
              title: tr("As instruções não mandam verificar"),
              detail: tr("Peça para rodar as verificações antes de entregar"),
            },
      );
  } else
    verification.push({
      level: "bad",
      title: tr("Nenhuma verificação automática"),
      detail: tr("O agente não tem como conferir o próprio trabalho"),
    });
  verification.push(
    h.ci.length
      ? {
          level: "ok",
          title: "CI: " + h.ci.join(", "),
          detail: tr("Confere o código fora deste Mac"),
        }
      : {
          level: "bad",
          title: tr("Sem CI"),
          detail: tr("Nada confere o código fora deste Mac"),
        },
  );
  return { instructions, permissions, verification };
}

function Items({ items }: { items: Item[] }) {
  return (
    <ul className="checks">
      {items.map((i) => (
        <li key={i.title}>
          <span className={"mark " + i.level} aria-label={i.level}>
            {marks[i.level]}
          </span>
          <span className="truncate">
            {i.title}
            {i.detail && <small>{i.detail}</small>}
          </span>
          {i.side && <em>{i.side}</em>}
        </li>
      ))}
    </ul>
  );
}
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

type Repo = { path: string; info: Git | null };

function useOverview(id: number) {
  const [data, set] = useState<Overview>();
  const [repos, setRepos] = useState<Repo[]>();
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    invoke<Overview>("project_overview", { id })
      .then(async (o) => {
        if (!live) return;
        set(o);
        const found = await Promise.all(
          o.repos.slice(0, 8).map((path) =>
            invoke<Git>("git_overview", { project: id, repo: path })
              .then((info) => ({ path, info }))
              .catch(() => ({ path, info: null })),
          ),
        );
        if (live) setRepos(found);
      })
      .catch((reason) => live && fail(trm(String(reason))));
    return () => {
      live = false;
    };
  }, [id]);
  return { data, repos, error };
}

/** Branch, alterações e último commit de um repositório. */
function RepoState({ git }: { git: Git }) {
  const last = git.history.split("\n")[0]?.split(" · ");
  return (
    <>
      {tr("Branch")} <strong>{git.branch}</strong>
      <small>
        {git.changes.length
          ? plural(
              git.changes.length,
              tr("alteração não salva no Git"),
              tr("alterações não salvas no Git"),
            )
          : tr("Tudo salvo no Git")}
      </small>
      {last && last.length >= 3 && (
        <small>
          {tr("Último commit: {0} · {1}", last.slice(2).join(" · "), last[1])}
        </small>
      )}
    </>
  );
}

/** Página do projeto (ADR 095): o que é, o harness de IA e o trabalho em andamento. */
export function ProjectOverview({
  project,
  agent,
  chat,
  tasks,
  list,
}: {
  project: Project;
  agent: Agent;
  chat: (position: ChatPosition) => void;
  tasks: () => void;
  list: () => void;
}) {
  const { data, repos, error } = useOverview(project.id);
  const recent = useRecent(project.id, 5);
  const diagnosis = data && diagnose(data.harness);
  const all = diagnosis
    ? [
        ...diagnosis.instructions,
        ...diagnosis.permissions,
        ...diagnosis.verification,
      ]
    : [];
  const count = (level: Level) => all.filter((i) => i.level === level).length;
  const h = data?.harness;
  return (
    <div className="overview">
      <button className="link back" onClick={list}>
        <ChevronLeft /> {tr("Todos os projetos")}
      </button>
      <h1>{project.name}</h1>
      <p className="path truncate">{project.path}</p>
      {error && <p role="alert">{trm(error)}</p>}
      {!data && !error && <p role="status">{tr("Lendo o projeto…")}</p>}
      {data && h && diagnosis && (
        <>
          {data.description && <p className="lead">{data.description}</p>}
          {!!data.stack.length && (
            <div className="chips">
              {data.stack.map((s) => (
                <span key={s}>{s}</span>
              ))}
            </div>
          )}
          <div className="facts">
            <Card title={tr("Linguagens e comandos")}>
              {data.languages.length ? (
                <>
                  <div className="bar" aria-hidden="true">
                    {data.languages.map((l, i) => (
                      <span
                        key={l.name}
                        className={"lang" + i}
                        style={{ width: l.percent + "%" }}
                      />
                    ))}
                  </div>
                  <p className="legend">
                    {data.languages.map((l, i) => (
                      <span key={l.name}>
                        <i className={"lang" + i} />
                        {l.name} {l.percent}%
                      </span>
                    ))}
                  </p>
                  {data.limited && (
                    <small>
                      {tr("Projeto grande: proporção por amostra.")}
                    </small>
                  )}
                </>
              ) : (
                <small>{tr("Nenhum código reconhecido.")}</small>
              )}
              {!!data.commands.length && (
                <ul className="commands">
                  {data.commands.map((c) => (
                    <li key={c.run}>
                      <code>{c.run}</code>
                      {c.label && <small>{trm(c.label)}</small>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title={tr("Versão e Git")}>
              <p>
                {data.version ? (
                  <strong>{tr("Versão {0}", data.version)}</strong>
                ) : (
                  tr("Sem versão declarada")
                )}
              </p>
              {repos === undefined ? (
                <small>{tr("Lendo o Git…")}</small>
              ) : !repos.length ? (
                <p className="warn">
                  {tr("Sem repositório Git")}
                  <small>{tr("Alterações não ficam versionadas.")}</small>
                </p>
              ) : (
                repos.map((r) => (
                  <p key={r.path}>
                    {r.path && <span className="repo">{r.path}</span>}
                    {r.info ? (
                      <RepoState git={r.info} />
                    ) : (
                      <>
                        {tr("Git indisponível")}
                        <small>
                          {tr("Não foi possível ler o repositório.")}
                        </small>
                      </>
                    )}
                  </p>
                ))
              )}
            </Card>
          </div>

          <h2>{tr("Harness de IA")}</h2>
          <p className="sub">
            {tr(
              "O que molda o comportamento do Claude Code e do Codex neste projeto.",
            )}
          </p>
          <p className="score">
            <span className="ok">{tr("✓ {0} em ordem", count("ok"))}</span>
            {!!count("warn") && (
              <span className="warn">{tr("! {0} atenção", count("warn"))}</span>
            )}
            {!!count("bad") && (
              <span className="bad">{tr("× {0} faltando", count("bad"))}</span>
            )}
          </p>
          <div className="grid">
            <Card title={tr("Instruções")}>
              <Items items={diagnosis.instructions} />
            </Card>
            <Card title={tr("O que cada agente enxerga")}>
              <table>
                <thead>
                  <tr>
                    <th />
                    <th>Claude Code</th>
                    <th>Codex</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{tr("Instruções")}</td>
                    {[h.claude, h.codex].map((a, i) => (
                      <td
                        key={i}
                        className={a.instructions.length ? "yes" : "no"}
                      >
                        {a.instructions.join(", ") || tr("nenhuma")}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>{tr("Permissões")}</td>
                    <td className={h.claude.permissions ? "" : "no"}>
                      {trm(h.claude.permissions) ?? tr("nenhuma")}
                    </td>
                    <td>{trm(h.codex.permissions) ?? tr("padrão")}</td>
                  </tr>
                  <tr>
                    <td>MCP</td>
                    <td>{h.claude.mcp}</td>
                    <td>
                      {h.codex.mcp}
                      {h.codex.mcpGlobal && tr(" globais")}
                    </td>
                  </tr>
                  <tr>
                    <td>{tr("Skills e comandos")}</td>
                    <td>{h.claude.extras ?? "—"}</td>
                    <td>{h.codex.extras ?? "—"}</td>
                  </tr>
                </tbody>
              </table>
            </Card>
            <Card title={tr("Permissões e automações")}>
              <Items items={diagnosis.permissions} />
            </Card>
            <Card title={tr("Como o agente confere o trabalho")}>
              <Items items={diagnosis.verification} />
            </Card>
          </div>
        </>
      )}

      <h2>{tr("Seu trabalho aqui")}</h2>
      <div className="grid">
        <Card title={tr("Conversas recentes")}>
          <div>
            {recent?.sessions.map((s) => (
              <Row
                key={s.id}
                icon={<MessagesSquare />}
                title={s.title || tr("Conversa sem título")}
                detail={
                  (tr(states[s.status] ?? "") || agentNames[s.agent]) ?? ""
                }
                onClick={() => chat({ session: s.id, agent: s.agent })}
              />
            ))}
            <Row
              icon={<MessageSquarePlus />}
              title={tr("Nova conversa")}
              detail={tr("Em {0}", project.name)}
              onClick={() => chat({ session: null, agent })}
            />
          </div>
        </Card>
        <Card title={tr("Tarefas em aberto")}>
          <div>
            {recent?.tasks.map((t) => (
              <Row
                key={t.id}
                icon={<ListChecks />}
                title={t.body.title || tr("Tarefa sem título")}
                detail={when(t, localDay())}
                onClick={tasks}
              />
            ))}
            {recent && !recent.tasks.length && (
              <Row
                icon={<ListChecks />}
                title={tr("Nenhuma tarefa em aberto")}
                detail={tr("Abrir Tarefas")}
                onClick={tasks}
              />
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
