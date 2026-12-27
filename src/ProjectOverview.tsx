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
  "lido pelo " + agents.map((a) => agentNames[a]).join(" e pelo ");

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
      title: "Nenhuma instrução para agentes",
      detail:
        "Um AGENTS.md na raiz orienta o Claude Code e o Codex neste projeto",
    });
  if (h.nested)
    instructions.push({
      level: "info",
      title: plural(
        h.nested,
        "instrução em subpasta",
        "instruções em subpastas",
      ),
      detail: "Valem só dentro da própria pasta",
    });
  instructions.push({
    level: "info",
    title: "Instruções globais do Mac",
    detail: h.global
      .map(
        (g) =>
          `${g.path} (${g.tokens === null ? "não existe" : g.tokens ? `~${g.tokens} tokens` : "vazio"})`,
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
              "documento citado não existe",
              "documentos citados não existem",
            ),
            detail: missing.map((d) => d.path).join(", "),
          }
        : {
            level: "ok",
            title: "Documentos citados",
            detail: h.documents.map((d) => d.path).join(", "),
            side: "todos existem",
          },
    );

  const permissions: Item[] = [
    h.claude.permissions
      ? {
          level: "ok",
          title: "Permissões do Claude Code",
          detail: h.claude.permissions,
        }
      : {
          level: "warn",
          title: "Nenhuma permissão de projeto",
          detail: "Cada ação do Claude Code pede aprovação na hora",
        },
  ];
  if (h.broad)
    permissions.push({
      level: "warn",
      title: "Terminal liberado sem aprovação",
      detail: "O Claude Code pode rodar qualquer comando sozinho",
    });
  permissions.push(
    h.hooks
      ? {
          level: "info",
          title: plural(h.hooks, "hook configurado", "hooks configurados"),
          detail: "Scripts que rodam sozinhos nas ações do Claude Code",
        }
      : {
          level: "ok",
          title: "Nenhum hook",
          detail: "Nenhum script roda sozinho nas ações do agente",
        },
    h.claude.mcp
      ? {
          level: "ok",
          title: plural(
            h.claude.mcp,
            "servidor MCP do projeto",
            "servidores MCP do projeto",
          ),
          detail: ".mcp.json",
        }
      : {
          level: "info",
          title: "Nenhum servidor MCP do projeto",
          detail: h.codex.mcpGlobal
            ? `Só os ${h.codex.mcp} globais do Codex valem aqui`
            : undefined,
        },
  );

  const verification: Item[] = [];
  if (h.checks.length) {
    verification.push({
      level: "ok",
      title: h.checks
        .map((c) => kinds[c.kind])
        .join(", ")
        .replace(/, ([^,]*)$/, " e $1")
        .replace(/^./, (c) => c.toUpperCase()),
      detail: [...new Set(h.checks.flatMap((c) => c.tools))].join(", "),
    });
    if (!h.checks.some((c) => c.kind === "tests"))
      verification.push({
        level: "warn",
        title: "Sem testes automáticos",
        detail: "O agente só confere tipos e estilo",
      });
    if (h.instructions.length)
      verification.push(
        h.verifyTold
          ? {
              level: "ok",
              title: "As instruções mandam verificar",
              detail: h.instructions.map((i) => i.path).join(", "),
            }
          : {
              level: "warn",
              title: "As instruções não mandam verificar",
              detail: "Peça para rodar as verificações antes de entregar",
            },
      );
  } else
    verification.push({
      level: "bad",
      title: "Nenhuma verificação automática",
      detail: "O agente não tem como conferir o próprio trabalho",
    });
  verification.push(
    h.ci.length
      ? {
          level: "ok",
          title: "CI: " + h.ci.join(", "),
          detail: "Confere o código fora deste Mac",
        }
      : {
          level: "bad",
          title: "Sem CI",
          detail: "Nada confere o código fora deste Mac",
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
      .catch((reason) => live && fail(String(reason)));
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
      Branch <strong>{git.branch}</strong>
      <small>
        {git.changes.length
          ? plural(
              git.changes.length,
              "alteração não salva no Git",
              "alterações não salvas no Git",
            )
          : "Tudo salvo no Git"}
      </small>
      {last && last.length >= 3 && (
        <small>
          Último commit: {last.slice(2).join(" · ")} · {last[1]}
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
        <ChevronLeft /> Todos os projetos
      </button>
      <h1>{project.name}</h1>
      <p className="path truncate">{project.path}</p>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Lendo o projeto…</p>}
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
            <Card title="Linguagens e comandos">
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
                    <small>Projeto grande: proporção por amostra.</small>
                  )}
                </>
              ) : (
                <small>Nenhum código reconhecido.</small>
              )}
              {!!data.commands.length && (
                <ul className="commands">
                  {data.commands.map((c) => (
                    <li key={c.run}>
                      <code>{c.run}</code>
                      {c.label && <small>{c.label}</small>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Versão e Git">
              <p>
                {data.version ? (
                  <strong>Versão {data.version}</strong>
                ) : (
                  "Sem versão declarada"
                )}
              </p>
              {repos === undefined ? (
                <small>Lendo o Git…</small>
              ) : !repos.length ? (
                <p className="warn">
                  Sem repositório Git
                  <small>Alterações não ficam versionadas.</small>
                </p>
              ) : (
                repos.map((r) => (
                  <p key={r.path}>
                    {r.path && <span className="repo">{r.path}</span>}
                    {r.info ? (
                      <RepoState git={r.info} />
                    ) : (
                      <>
                        Git indisponível
                        <small>Não foi possível ler o repositório.</small>
                      </>
                    )}
                  </p>
                ))
              )}
            </Card>
          </div>

          <h2>Harness de IA</h2>
          <p className="sub">
            O que molda o comportamento do Claude Code e do Codex neste projeto.
          </p>
          <p className="score">
            <span className="ok">✓ {count("ok")} em ordem</span>
            {!!count("warn") && (
              <span className="warn">! {count("warn")} atenção</span>
            )}
            {!!count("bad") && (
              <span className="bad">× {count("bad")} faltando</span>
            )}
          </p>
          <div className="grid">
            <Card title="Instruções">
              <Items items={diagnosis.instructions} />
            </Card>
            <Card title="O que cada agente enxerga">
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
                    <td>Instruções</td>
                    {[h.claude, h.codex].map((a, i) => (
                      <td
                        key={i}
                        className={a.instructions.length ? "yes" : "no"}
                      >
                        {a.instructions.join(", ") || "nenhuma"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Permissões</td>
                    <td className={h.claude.permissions ? "" : "no"}>
                      {h.claude.permissions ?? "nenhuma"}
                    </td>
                    <td>{h.codex.permissions ?? "padrão"}</td>
                  </tr>
                  <tr>
                    <td>MCP</td>
                    <td>{h.claude.mcp}</td>
                    <td>
                      {h.codex.mcp}
                      {h.codex.mcpGlobal && " globais"}
                    </td>
                  </tr>
                  <tr>
                    <td>Skills e comandos</td>
                    <td>{h.claude.extras ?? "—"}</td>
                    <td>{h.codex.extras ?? "—"}</td>
                  </tr>
                </tbody>
              </table>
            </Card>
            <Card title="Permissões e automações">
              <Items items={diagnosis.permissions} />
            </Card>
            <Card title="Como o agente confere o trabalho">
              <Items items={diagnosis.verification} />
            </Card>
          </div>
        </>
      )}

      <h2>Seu trabalho aqui</h2>
      <div className="grid">
        <Card title="Conversas recentes">
          <div>
            {recent?.sessions.map((s) => (
              <Row
                key={s.id}
                icon={<MessagesSquare />}
                title={s.title || "Conversa sem título"}
                detail={states[s.status] ?? agentNames[s.agent] ?? ""}
                onClick={() => chat({ session: s.id, agent: s.agent })}
              />
            ))}
            <Row
              icon={<MessageSquarePlus />}
              title="Nova conversa"
              detail={"Em " + project.name}
              onClick={() => chat({ session: null, agent })}
            />
          </div>
        </Card>
        <Card title="Tarefas em aberto">
          <div>
            {recent?.tasks.map((t) => (
              <Row
                key={t.id}
                icon={<ListChecks />}
                title={t.body.title || "Tarefa sem título"}
                detail={when(t, localDay())}
                onClick={tasks}
              />
            ))}
            {recent && !recent.tasks.length && (
              <Row
                icon={<ListChecks />}
                title="Nenhuma tarefa em aberto"
                detail="Abrir Tarefas"
                onClick={tasks}
              />
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
