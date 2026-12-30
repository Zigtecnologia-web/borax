import { tr } from "./i18n";
import {
  FolderOpen,
  ListChecks,
  MessageSquarePlus,
  MessagesSquare,
} from "lucide-react";
import type { ChatPosition } from "./Chat";
import { ProjectActions } from "./Projects";
import {
  agentNames,
  localDay,
  Row,
  states,
  useRecent,
  when,
  type Agent,
} from "./recent";
import type { Project, Workspace } from "./workspace";

/**
 * Início (ADR 093). Sem projetos, um único caminho: criar o primeiro. Com
 * projetos, "Continue de onde parou" leva direto ao último trabalho.
 */
export function Home({
  ws,
  agent,
  chat,
  tasks,
  projects,
}: {
  ws: Workspace;
  agent: Agent;
  /** Abre Conversas no projeto ativo, na conversa indicada. */
  chat: (project: number, position: ChatPosition) => void;
  tasks: () => void;
  projects: () => void;
}) {
  const project: Project | undefined = ws.current ?? ws.projects[0];
  const recent = useRecent(project?.id);
  if (!ws.restored) return null;
  if (!project)
    return (
      <>
        <h2>{tr("Comece por aqui")}</h2>
        <p>
          {tr(
            "Um projeto é uma pasta do seu Mac onde você conversa com os agentes, organiza tarefas e vê os arquivos.",
          )}
        </p>
        <ProjectActions ws={ws} first />
      </>
    );
  /** Ativa o projeto, se preciso, antes de seguir. */
  const within = (next: () => void) => {
    if (ws.current?.id === project.id) next();
    else ws.open(project.id, next);
  };
  return (
    <>
      <h2>{tr("Continue de onde parou")}</h2>
      <div>
        <Row
          icon={<FolderOpen />}
          title={project.name}
          detail={tr("Ver informações do projeto")}
          disabled={ws.busy}
          onClick={() => ws.open(project.id)}
        />
        {recent?.sessions.map((s) => (
          <Row
            key={s.id}
            icon={<MessagesSquare />}
            title={s.title || tr("Conversa sem título")}
            detail={(tr(states[s.status] ?? "") || agentNames[s.agent]) ?? ""}
            disabled={ws.busy}
            onClick={() =>
              within(() => chat(project.id, { session: s.id, agent: s.agent }))
            }
          />
        ))}
        <Row
          icon={<MessageSquarePlus />}
          title={tr("Nova conversa")}
          detail={tr("Em {0}", project.name)}
          disabled={ws.busy}
          onClick={() =>
            within(() => chat(project.id, { session: null, agent }))
          }
        />
      </div>
      {!!recent?.tasks.length && (
        <>
          <h2>{tr("Tarefas em aberto")}</h2>
          <div>
            {recent.tasks.map((t) => (
              <Row
                key={t.id}
                icon={<ListChecks />}
                title={t.body.title || tr("Tarefa sem título")}
                detail={when(t, localDay())}
                disabled={ws.busy}
                onClick={() => within(tasks)}
              />
            ))}
          </div>
        </>
      )}
      <div className="actions">
        <button className="link" onClick={projects}>
          {tr("Ver todos os projetos")}
        </button>
      </div>
    </>
  );
}
