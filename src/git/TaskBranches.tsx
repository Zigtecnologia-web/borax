import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { GitBranch, Plus } from "lucide-react";
import type { Task } from "../Tasks";
import { loadGit, type Data } from "./data";
import { ago, groupRows, stageOf, type Row } from "./model";

// Percorrer a lista de tarefas não relê o Git a cada clique.
let last: { project: number; at: number; data: Promise<Data> } | undefined;
function cached(project: number) {
  if (last?.project !== project || Date.now() - last.at > 20000)
    last = { project, at: Date.now(), data: loadGit(project) };
  return last.data;
}
/** Branches e commits da tarefa, com atalho para a página Git. */
export function TaskBranches({
  project,
  task,
  open,
}: {
  project: number;
  task: Task;
  open: (query: string) => void;
}) {
  const [rows, show] = useState<Row[]>();
  useEffect(() => {
    let live = true;
    cached(project)
      .then(({ repos, tasks, links }) => {
        if (!live || !repos.some((r) => r.data)) return;
        show(
          groupRows(repos, tasks, links).find((g) => g.task?.id === task.id)
            ?.rows ?? [],
        );
      })
      .catch(() => {
        /* Sem Git, a tarefa segue sem esta seção. */
      });
    return () => {
      live = false;
    };
  }, [project, task.id]);
  if (!rows) return null;
  const query = task.body.jira?.key ?? task.body.title;
  return (
    <div className="taskBranches">
      <h4>{tr("Branch")}</h4>
      {rows.map((row) => (
        <button
          key={row.repo.path + ":" + row.branch.name}
          className="taskWide"
          onClick={() => open(query)}
        >
          <GitBranch />
          <span>
            <strong>{row.branch.name}</strong>
            <small>
              {stageOf(row).text} {ago(row.branch.at)}
            </small>
            {row.branch.subjects.slice(0, 3).map((s, i) => (
              <small key={i}>• {s}</small>
            ))}
          </span>
        </button>
      ))}
      {!rows.length && (
        <button className="taskWide" onClick={() => open(query)}>
          <Plus />
          {tr("Criar branch para esta tarefa")}
        </button>
      )}
    </div>
  );
}
