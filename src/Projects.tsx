import { useState } from "react";
import {
  FolderOpen,
  Folder,
  Star,
  MinusCircle,
  ArrowRight,
  Check,
  Plus,
  Eye,
} from "lucide-react";
import type { Workspace, Project } from "./workspace";

/** Atalhos da barra lateral: só os favoritos (ADR 094). */
export function ProjectNavigation({ ws }: { ws: Workspace }) {
  const favorites = ws.projects.filter((p) => p.favorite);
  if (!favorites.length) return null;
  return (
    <div className="recent">
      <h2>Favoritos</h2>
      {favorites.map((p) => (
        <button
          key={p.id}
          disabled={ws.busy}
          onClick={() => ws.open(p.id)}
          title={p.path}
          aria-pressed={ws.current?.id === p.id}
        >
          <Star />
          <span className="truncate">{p.name}</span>
        </button>
      ))}
    </div>
  );
}
function ProjectRow({ project: p, ws }: { project: Project; ws: Workspace }) {
  const [confirm, setConfirm] = useState(false);
  const active = ws.current?.id === p.id;
  const label = p.favorite ? "Desfavoritar" : "Favoritar";
  return (
    <div className="projectItem">
      <div className="projectLine">
        <button
          className="projectInfo"
          disabled={ws.busy}
          title={p.path}
          onClick={() => ws.open(p.id)}
        >
          <span className="tile">{active ? <FolderOpen /> : <Folder />}</span>
          <span className="truncate">
            <strong>{p.name}</strong>
            {active && <em>Aberto</em>}
            <small className="truncate">{p.path}</small>
          </span>
        </button>
        <button
          className="icon"
          disabled={ws.busy}
          aria-label={label + " " + p.name}
          title={label}
          onClick={() => ws.favorite(p)}
        >
          <Star fill={p.favorite ? "currentColor" : "none"} />
        </button>
        <button
          className="icon"
          disabled={ws.busy}
          aria-label={"Mostrar " + p.name + " no Finder"}
          title="Mostrar no Finder"
          onClick={() => ws.external(p.id)}
        >
          <Eye />
        </button>
        <button
          className="icon"
          disabled={ws.busy}
          aria-label={"Remover " + p.name + " da lista"}
          title="Remover da lista"
          onClick={() => setConfirm(!confirm)}
        >
          <MinusCircle />
        </button>
      </div>
      {confirm && (
        <div className="confirm">
          <p>
            Remover <strong>{p.name}</strong> da lista? Os arquivos serão
            mantidos no disco. As tarefas voltam ao cadastrar a mesma pasta.
          </p>
          <div className="actions">
            <button className="action" onClick={() => setConfirm(false)}>
              Cancelar
            </button>
            <button
              className="action"
              disabled={ws.busy}
              onClick={() => ws.remove(p.id)}
            >
              Remover da lista
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Mesmas regras do Rust (valid_name): até 255 bytes, sem barras nem dois-pontos. */
function nameProblem(value: string) {
  if (!value) return "";
  if (value.startsWith(".")) return "O nome não pode começar com ponto.";
  if (/[/:\\]/.test(value) || /\p{Cc}/u.test(value))
    return "Use um nome sem barras ou dois-pontos.";
  if (new TextEncoder().encode(value).length > 255) return "Use um nome menor.";
  return "";
}

export function ProjectActions({
  ws,
  first,
}: {
  ws: Workspace;
  /** Primeiro uso: um botão grande e a abertura de pasta como link. */
  first?: boolean;
}) {
  const [creating, toggle] = useState(false);
  const [name, change] = useState("");
  const [exists, setExists] = useState("");
  const value = name.trim();
  const problem = nameProblem(value);
  const valid = !!value && !problem;
  async function create(reuse = false) {
    const result = await ws.create(reuse ? exists : value, reuse);
    if (result === "exists") setExists(value);
    if (result === "ok") {
      toggle(false);
      change("");
      setExists("");
    }
  }
  if (creating)
    return (
      <form
        className="newProject"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void create();
        }}
      >
        <label>
          Nome do projeto
          <input
            autoFocus
            value={name}
            onChange={(e) => {
              change(e.target.value);
              setExists("");
            }}
            placeholder="Meu projeto"
            maxLength={255}
          />
        </label>
        {exists ? (
          <small role="alert">
            Já existe um projeto chamado “{exists}”. Abra esse projeto ou digite
            outro nome.
          </small>
        ) : (
          <small>{problem || "O projeto fica em Documentos › BÓRAX."}</small>
        )}
        <div className="actions">
          {exists ? (
            <button
              className="action primary"
              type="button"
              disabled={ws.busy}
              onClick={() => void create(true)}
            >
              <FolderOpen />
              Abrir “{exists}”
            </button>
          ) : (
            <button
              className="action primary"
              type="submit"
              disabled={!valid || ws.busy}
            >
              Criar projeto <ArrowRight />
            </button>
          )}
          <button
            className="action"
            type="button"
            disabled={ws.busy}
            onClick={() => {
              toggle(false);
              change("");
              setExists("");
              ws.dismiss();
            }}
          >
            Cancelar
          </button>
          <button
            className="link"
            type="button"
            disabled={!valid || ws.busy}
            onClick={() => ws.pick(value)}
          >
            Criar em outro local…
          </button>
        </div>
      </form>
    );
  if (first)
    return (
      <div className="actions">
        <button
          className="action primary"
          disabled={ws.busy}
          onClick={() => toggle(true)}
        >
          <Plus />
          Criar meu primeiro projeto
        </button>
        <button
          className="link"
          disabled={ws.busy}
          onClick={() => ws.pick(null)}
        >
          ou abra uma pasta que já existe
        </button>
      </div>
    );
  return (
    <div className="actions">
      <button
        className="action primary"
        disabled={ws.busy}
        onClick={() => toggle(true)}
      >
        <Plus />
        Novo projeto
      </button>
      <button
        className="action"
        disabled={ws.busy}
        onClick={() => ws.pick(null)}
      >
        <FolderOpen />
        Abrir projeto existente
      </button>
    </div>
  );
}

export function Projects({ ws, chat }: { ws: Workspace; chat: () => void }) {
  return (
    <>
      <h1>Projetos</h1>
      <p>Crie uma pasta ou abra um projeto do seu Mac.</p>
      <ProjectActions key={ws.activation} ws={ws} />
      {ws.current && (
        <div className="activeHint">
          <Check /> <span className="truncate">{ws.current.name}</span> ·
          Projeto ativo{" "}
          <button className="action" onClick={chat}>
            Iniciar conversa <ArrowRight />
          </button>
        </div>
      )}
      {!ws.projects.length ? (
        <div className="empty">
          <FolderOpen size={32} strokeWidth={1.35} />
          <strong>Nenhum projeto cadastrado</strong>
          <p>Seus projetos recentes e favoritos aparecerão aqui.</p>
        </div>
      ) : (
        <>
          <h2>Últimos acessos</h2>
          {ws.projects.map((p) => (
            <ProjectRow key={p.id} project={p} ws={ws} />
          ))}
        </>
      )}
    </>
  );
}
