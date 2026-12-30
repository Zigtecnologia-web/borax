import { tr, trm, locale, useLanguage } from "./i18n";
import { AgentLogo } from "./AgentLogo";
import { CloseButton } from "./CloseButton";
import { ChangeBar, type Summary } from "./Changes";
import { ChatTools } from "./mcp/ChatTools";
import { TurnProgress, type Block } from "./TurnProgress";
import { Bori } from "./Bori";
import { ChatImages, ChatSurface, Thumbnail } from "./ChatImages";
import { PermissionCard, type Pending } from "./PermissionCard";
import { ReplyForm } from "./ReplyForm";
import { useDictation } from "./useDictation";
import { useCommands } from "./useCommands";
import { ConversationMeter, type Measurement } from "./ConversationMeter";
import { SessionPicker } from "./SessionPicker";
import {
  useEffect,
  useState,
  useRef,
  useLayoutEffect,
  memo,
  lazy,
  Suspense,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUp,
  Layers3,
  ShieldCheck,
  Shield,
  type LucideIcon,
  Paperclip,
  FileSpreadsheet,
  FileText,
  Film,
  Presentation,
  Mic,
  Folder,
  X,
  Square,
  Plus,
  Settings2,
  MessagesSquare,
  FolderOpen,
  ShieldQuestion,
  Activity,
  Check,
  Clipboard,
  ListChecks,
} from "lucide-react";
import type { Project } from "./workspace";
import "./chat.css";
import { stripAudioBrief } from "./voice";
import { ReadingActionsContext, useReadingActions } from "./readingActions";
import { PageFrame } from "./PageFrame";
import { AgentSetup, describe } from "./AgentSetup";
import {
  actionLabels,
  isReady,
  nextAction,
  noteLoginFailure,
  useAgents,
  type Availability,
} from "./agentStatus";

const Reading = lazy(() =>
  import("./Document").then((module) => ({ default: module.Reading })),
);
const agents = { claude: "Claude Code", codex: "OpenAI Codex" };
type Agent = keyof typeof agents;
type ModelOption = {
  id: string;
  label: string;
  default: boolean;
  unverified?: boolean;
};
type Catalog = { items: ModelOption[]; failed?: boolean };
export type ChatPosition = {
  session: number | null;
  agent: Agent;
  /** Subpasta inicial de uma conversa nova, como uma cópia isolada do Git. */
  subdir?: string;
  task?: {
    id: number;
    version: number;
    prompt: string;
    title: string;
    plan?: boolean;
  };
};
function useModels(agent: Agent) {
  const [data, set] = useState<Partial<Record<Agent, Catalog>>>({});
  const [revision, refresh] = useState(0);
  const current = data[agent];
  useEffect(() => {
    if (current) return;
    let live = true;
    invoke<ModelOption[]>("agent_models", { agent })
      .then((items) => {
        if (live)
          set((old) => ({
            ...old,
            [agent]: items?.length ? { items } : { items: [], failed: true },
          }));
      })
      .catch(() => {
        if (live)
          set((old) => ({ ...old, [agent]: { items: [], failed: true } }));
      });
    return () => {
      live = false;
    };
  }, [agent, current, revision]);
  return {
    catalog: current,
    reload: () => {
      set({});
      refresh((n) => n + 1);
    },
  };
}
type Status = "running" | "permission" | "done" | "failed" | "stopped";
type Attachment = {
  path: string;
  external: boolean;
  text: string | null;
  image: { mime: string; data: string } | null;
  // Videos stay on disk: only Rust knows the path (ADR 105).
  video?: { token: number; size: number } | null;
};
type AttachmentSelection = { files: Attachment[]; warnings: string[] };
function attachmentLabel(path: string) {
  if (/\.(xlsx?|ods|csv)$/i.test(path)) return tr("Planilha");
  if (/\.pptx$/i.test(path)) return tr("Texto dos slides");
  if (/\.docx$/i.test(path)) return tr("Texto do Word");
  if (/\.pdf$/i.test(path)) return tr("Texto do PDF");
  return tr("Texto");
}
const VIDEO_DEFAULT = "Pergunte o que fazer com o vídeo anexado.";
function fileSize(bytes: number) {
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return (
    value.toLocaleString(locale(), {
      maximumFractionDigits: value < 10 ? 1 : 0,
    }) +
    " " +
    units[unit]
  );
}
// `placed` is the path in the conversation folder returned by stage_videos.
function attachmentContent(f: Attachment, placed?: string) {
  if (f.video)
    return `\n\n[Vídeo anexado: ${JSON.stringify(placed ?? f.path)}]`;
  // O Rust reconhece estes marcadores: eles não mudam com o idioma.
  return f.image
    ? `\n\n[Imagem anexada: ${JSON.stringify(f.path)}]`
    : `\n\n--- Arquivo anexado: ${JSON.stringify(f.path)} ---\n${f.text}\n--- Fim do arquivo ---`;
}
type Session = Measurement & {
  task?: { id: number; version: number };
  queued?: { id: number; text: string; image_count?: number }[];
  paused?: string | null;
  turn_id?: number;
  live_mode?: Mode | "plan" | null;
  subdir?: string;
  id: number;
  agent: Agent;
  title: string;
  archived: boolean;
  status: Status;
};
type SentFile = { name: string; image: boolean; video?: boolean };
function SentDocument({ name, video }: { name: string; video?: boolean }) {
  const Icon = video
    ? Film
    : /\.(xlsx?|ods|csv)$/i.test(name)
      ? FileSpreadsheet
      : /\.pptx$/i.test(name)
        ? Presentation
        : FileText;
  return (
    <li title={name}>
      <Icon size={19} aria-hidden="true" />
      <span>{name.split("/").pop()}</span>
    </li>
  );
}
type Turn = {
  attachments?: SentFile[];
  recovery?: "login" | "revoked" | "network" | "limit" | null;
  plan?: boolean;
  changes?: Summary | null;
  image_count?: number;
  reply_image_count?: number;
  pages?: { id: number; title: string }[];
  id: number;
  prompt: string;
  started_at?: number;
  finished_at?: number | null;
  blocks: Block[];
  status: Status;
  error: string | null;
  model: string | null;
  permission: Pending | null;
};
const labels: Record<Status, string> = {
  running: "Processando…",
  permission: "Aguardando decisão",
  done: "Concluída",
  failed: "Com erro",
  stopped: "Interrompida",
};
function running(status?: Status) {
  return status === "running" || status === "permission";
}

function availability(row?: Availability) {
  return describe(row);
}
export function Agents() {
  return (
    <>
      <h1>{tr("Agentes")}</h1>
      <p>
        {tr(
          "O BÓRAX usa o Claude Code e o Codex oficiais, com as contas deste Mac. Um agente basta para conversar.",
        )}
      </p>
      <AgentSetup />
      <h2>{tr("Permissões e histórico")}</h2>
      <p>
        {tr(
          "Abra apenas projetos de confiança. Os CLIs podem ler arquivos, usar ferramentas configuradas e enviar contexto ao serviço escolhido. As mensagens e atividades ficam no banco local. Evite enviar senhas e chaves.",
        )}
      </p>
    </>
  );
}
/** Conversas e Tarefas sem projeto aberto: leva a Projetos (ADR 093). */
export function ChooseProject({
  tasks,
  projects,
}: {
  tasks?: boolean;
  projects: () => void;
}) {
  return (
    <article>
      <h1>{tasks ? "Tarefas" : "Conversas"}</h1>
      <div className="empty">
        <FolderOpen />
        <strong>
          {tr(
            "Abra um projeto para {0}",
            tasks ? tr("ver as tarefas") : tr("conversar"),
          )}
        </strong>
        <p>
          {tr(
            "{0} ficam dentro de cada projeto.",
            tasks ? tr("As tarefas") : tr("As conversas"),
          )}
        </p>
        <div className="actions">
          <button className="action primary" onClick={projects}>
            {tr("Ir para Projetos")}
          </button>
        </div>
      </div>
    </article>
  );
}

function useHistory(project: number, initial?: ChatPosition) {
  const [sessions, list] = useState<Session[]>([]);
  const [selected, select] = useState<number | null>();
  const [entries, show] = useState<Turn[]>([]);
  const [older, more] = useState(false);
  const [error, fail] = useState("");
  const [revision, refresh] = useState(0);
  const session = sessions.find((s) => s.id === selected);
  const reload = () => refresh((n) => n + 1);
  useEffect(() => {
    let live = true,
      loaded = false,
      loading = false,
      pending = false;
    let lastId: number | undefined;
    const load = async (changed?: number) => {
      if (loading) {
        pending = true;
        return;
      }
      loading = true;
      try {
        const all = await invoke<Session[]>("list_sessions", { project });
        if (!live) return;
        list(all);
        if (selected === undefined) {
          const last = initial
            ? all.find((s) => s.id === initial.session)
            : all.find((s) => !s.archived);
          select(last?.id ?? null);
          return;
        }
        if (!selected) return;
        const turnId = all.find((s) => s.id === selected)?.turn_id;
        const latest =
          loaded && !!changed && (turnId === undefined || turnId === lastId);
        let rows = await invoke<Turn[]>("get_turns", {
          project,
          session: selected,
          before: null,
          latest,
        });
        if (!live) return;
        // A queued turn can begin between the session and history reads.
        if (latest && rows.at(-1)?.id !== lastId) {
          rows = await invoke<Turn[]>("get_turns", {
            project,
            session: selected,
            before: null,
            latest: false,
          });
          if (!live) return;
        }
        lastId = rows.at(-1)?.id;
        if (loaded && rows.length) {
          show((old) => [
            ...old.filter((entry) => entry.id < rows[0].id),
            ...rows,
          ]);
        } else {
          show(rows);
          more(rows.length === 20);
          loaded = true;
        }
      } catch (e) {
        if (live) fail(trm(String(e)));
      } finally {
        loading = false;
        if (live && pending) {
          pending = false;
          void load(selected ?? undefined);
        }
      }
    };
    const updates = listen<[number, number]>(
      "chat-change",
      ({ payload: [id, changed] }) => {
        if (live && id === project) void load(changed);
      },
    );
    const errors = listen<number>("chat-storage-error", ({ payload }) => {
      if (live && payload === project)
        fail(tr("Não foi possível salvar a última resposta."));
    });
    Promise.all([updates, errors])
      .then(() => {
        if (live) void load();
      })
      .catch(() => {
        if (live) fail(tr("Falha ao conectar aos eventos do aplicativo."));
      });
    const reconcile = () => {
      if (live) void load(selected ?? undefined);
    };
    window.addEventListener("focus", reconcile);
    return () => {
      live = false;
      window.removeEventListener("focus", reconcile);
      for (const promise of [updates, errors])
        promise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [project, selected, revision, initial]);
  function switchTo(id: number | null) {
    if (id !== selected) {
      show([]);
      more(false);
    }
    fail("");
    select(id);
    reload();
  }
  async function earlier() {
    if (!session || !entries.length) return;
    const before = entries[0].id;
    try {
      const rows = await invoke<Turn[]>("get_turns", {
        project,
        session: session.id,
        before,
        latest: false,
      });
      show((prev) => (prev[0]?.id === before ? [...rows, ...prev] : prev));
      more(rows.length === 20);
    } catch (e) {
      fail(trm(String(e)));
    }
  }
  return {
    sessions,
    session,
    entries,
    selected,
    error,
    older,
    earlier,
    fail,
    switchTo,
    reload,
  };
}

/** Pede ao App para mostrar a página Agentes. */
export function openAgents() {
  window.dispatchEvent(new CustomEvent("borax:open-agents"));
}
type RecoveryActions = {
  retry: () => void;
  switchAgent: () => void;
  reload: () => void;
  settings: string;
  disabled: boolean;
  queued: boolean;
};
function Recovery({
  entry,
  agent,
  actions,
}: {
  entry: Turn;
  agent: Agent;
  actions: RecoveryActions;
}) {
  const [phase, setPhase] = useState<"idle" | "login" | "ready" | "dismissed">(
    "idle",
  );
  const { rows, lastFailure } = useAgents();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (entry.recovery === "login" || entry.recovery === "revoked")
      noteLoginFailure(agent, entry.id, entry.recovery);
  }, [agent, entry.id, entry.recovery]);
  useLayoutEffect(() => {
    if (phase === "login") dialog.current?.showModal?.();
  }, [phase]);
  const row = rows?.find((r) => r.agent === agent);
  const network = entry.recovery === "network";
  const limit = entry.recovery === "limit";
  const last = lastFailure?.[agent];
  const ready =
    phase === "ready" ||
    (phase === "idle" && last?.id === entry.id && last.resolved);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (phase !== "login") panel.current?.scrollIntoView?.({ block: "end" });
  }, [phase]);
  if (phase === "dismissed")
    return (
      <button className="link" onClick={() => setPhase("ready")}>
        {tr("Rever opções de reenvio")}
      </button>
    );
  const title = limit
    ? tr("Limite de uso atingido")
    : network
      ? tr("Falha de conexão")
      : ready
        ? tr("Conta reconectada")
        : entry.recovery === "revoked"
          ? tr("Acesso revogado")
          : tr("Login necessário");
  return (
    <div className="recovery" ref={panel}>
      <strong role="status">
        {title} · {agents[agent]}
      </strong>
      {limit ? (
        <>
          <span>
            {tr(
              "Aguarde a renovação do limite ou inicie outra conversa com o outro agente.",
            )}
          </span>
          <button className="action" onClick={actions.switchAgent}>
            {tr("Trocar agente")}
          </button>
        </>
      ) : network || ready ? (
        <>
          <span>
            {tr(
              "{0}Revise o que já foi executado antes de reenviar a mensagem salva.",
              network ? tr("Confira sua conexão. ") : "",
            )}{" "}
            {actions.queued && tr("A fila continuará pausada.")}
          </span>
          <small>{actions.settings}</small>
          <div className="actions">
            <button
              className="action primary"
              disabled={actions.disabled}
              onClick={actions.retry}
            >
              {network ? tr("Tentar novamente") : tr("Reenviar mensagem")}
            </button>
            {ready && (
              <button className="action" onClick={() => setPhase("dismissed")}>
                {tr("Agora não")}
              </button>
            )}
          </div>
        </>
      ) : phase === "login" ? (
        <dialog
          className="loginDialog"
          ref={dialog}
          aria-labelledby="login-title"
          onCancel={() => setPhase("idle")}
        >
          <strong id="login-title">
            {tr("Entrar novamente · {0}", agents[agent])}
          </strong>
          <AgentSetup
            reconnect={agent}
            onClose={() => setPhase("idle")}
            onConnected={() => {
              actions.reload();
              setPhase("ready");
            }}
          />
        </dialog>
      ) : (
        <>
          <span>
            {tr(
              "Entre novamente para continuar nesta conversa. Se o acesso continuar bloqueado, fale com o administrador.",
            )}
          </span>
          {row?.commands?.login && row.installed ? (
            <button
              className="action primary"
              onClick={() => setPhase("login")}
            >
              {tr("Entrar novamente")}
            </button>
          ) : (
            <button className="action" onClick={openAgents}>
              {tr("Abrir Agentes")}
            </button>
          )}
        </>
      )}
      {entry.error && (
        <details>
          <summary>{tr("Detalhes técnicos")}</summary>
          <pre>{entry.error.split("\n\nDetalhes: ").at(-1)}</pre>
        </details>
      )}
    </div>
  );
}
/** Erros que pedem uma ação em Agentes ganham um atalho para lá. */
function TurnError({ text }: { text: string }) {
  const [summary, detail] = text.split("\n\nDetalhes: ");
  return (
    <div role="alert">
      {trm(summary)}
      {/Abra Agentes|em Agentes/.test(summary) && (
        <>
          {" "}
          <button className="link" onClick={openAgents}>
            {tr("Abrir Agentes")}
          </button>
        </>
      )}
      {detail && (
        <details>
          <summary>{tr("Detalhes técnicos")}</summary>
          <pre>{detail}</pre>
        </details>
      )}
    </div>
  );
}
/** Instruction sent with an approved plan, as a new message (ADR 050). */
export function approvedPlanPrompt(plan: string) {
  return tr(
    "Execute o plano aprovado abaixo, na ordem. Não faça mudanças fora dele. Se precisar desviar, pare e explique.\n\nPlano aprovado:\n{0}",
    plan.trim(),
  );
}
/** The plan Claude handed over, or the reply when the agent wrote it as text. */
export function planText(blocks: Block[]) {
  const handed = blocks.filter((b) => b.kind === "plan").at(-1);
  if (handed) return handed.text;
  return blocks
    .filter((b) => b.kind === "assistant")
    .map((b) => stripAudioBrief(b.text))
    .join("\n\n");
}
function PlanCard({
  text,
  changed,
  disabled,
  approve,
}: {
  text: string;
  changed: boolean;
  disabled: boolean;
  approve: (plan: string) => void;
}) {
  const [draft, setDraft] = useState(text);
  return (
    <section className="planCard" aria-label={tr("Plano proposto")}>
      <strong>{tr("Plano proposto")}</strong>
      <p>
        {tr(
          "Revise e ajuste as etapas. Nada é executado antes da sua aprovação.",
        )}
      </p>
      {changed && (
        <p role="alert">
          {tr(
            "O planejamento alterou arquivos. Confira em Alterações antes de aprovar.",
          )}
        </p>
      )}
      <textarea
        aria-label={tr("Etapas do plano")}
        value={draft}
        rows={Math.min(14, Math.max(4, draft.split("\n").length + 1))}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button
        type="button"
        className="action primary"
        disabled={disabled || !draft.trim()}
        onClick={() => approve(draft)}
      >
        <Check aria-hidden="true" />
        {tr("Aprovar e executar")}
      </button>
    </section>
  );
}
const Message = memo(function Message({
  project,
  session,
  entry,
  showBori,
  agent,
  approve,
  recovery,
  approving = false,
}: {
  project: number;
  session: number;
  entry: Turn;
  showBori: boolean;
  agent: Agent;
  approve?: (plan: string) => void;
  recovery?: RecoveryActions;
  approving?: boolean;
}) {
  useLanguage();
  const [copied, copy] = useState(false);
  // Celebrate only a transition observed here, never a restored reply.
  const [recent, setRecent] = useState(running(entry.status));
  useEffect(() => {
    if (entry.status !== "done") {
      setRecent(running(entry.status));
    } else if (recent) {
      const timer = setTimeout(() => setRecent(false), 3500);
      return () => clearTimeout(timer);
    }
  }, [entry.status, recent]);
  const showPose = showBori && (entry.status !== "done" || recent);
  const documents = entry.attachments?.filter(
    (file) => !file.image || !entry.image_count,
  );
  const mcp = entry.prompt.match(
    /^Execute (\/[^\n]+?) \(MCP · ([^\n]+)\)\n([\s\S]*?)\n\nInstruções do prompt MCP:\n([\s\S]+)$/,
  );
  const legacy = entry.prompt.match(
    /^\[MCP · ([^\n]+?) · ([\w.:-]+)\]\n([\s\S]+)$/,
  );
  const command =
    mcp?.[1] ??
    entry.prompt.match(
      agent === "codex"
        ? /^(\$[a-zA-Z_][\w.:-]*)(?:\s|$)/
        : /^(\/(?!compact(?:\s|$))[\w.:-]+)(?:\s|$)/,
    )?.[1];
  const answer = entry.blocks
    .filter((b) => b.kind === "assistant" || b.kind === "plan")
    .map((b) => stripAudioBrief(b.text))
    .join("\n\n");
  const plan =
    entry.plan && entry.status === "done" ? planText(entry.blocks) : "";
  return (
    <div className="exchange">
      <div className="question">
        {!!documents?.length && (
          <ul className="sentDocuments" aria-label={tr("Arquivos anexados")}>
            {documents.map((file, i) => (
              <SentDocument key={i} name={file.name} video={file.video} />
            ))}
          </ul>
        )}
        {mcp || legacy ? (
          <>
            <strong>
              {mcp
                ? mcp[1] + " · " + mcp[2]
                : "/" + legacy![2] + " · " + legacy![1]}
            </strong>
            {mcp?.[3] && <div>{mcp[3]}</div>}
            <details>
              <summary>{tr("Instruções enviadas ao agente")}</summary>
              <div>{mcp ? mcp[4] : legacy![3]}</div>
            </details>
          </>
        ) : (
          entry.prompt && <div>{entry.prompt}</div>
        )}
        <ChatImages
          project={project}
          session={session}
          kind="turn"
          id={entry.id}
          count={entry.image_count}
        />
      </div>
      <div className="byline">
        <AgentLogo agent={agent} />
        {agents[agent]}
        {entry.model && <span>{entry.model}</span>}
        {entry.plan && <span>{tr("Plano")}</span>}
        {answer && (
          <button
            className="icon"
            title={tr("Copiar resposta")}
            aria-label={tr("Copiar resposta")}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(answer);
                copy(true);
                setTimeout(() => copy(false), 1500);
              } catch {
                copy(false);
              }
            }}
          >
            {copied ? <Check /> : <Clipboard />}
          </button>
        )}
      </div>
      {entry.blocks.map((b, i) =>
        // While the card is open it holds the plan; history shows it afterwards.
        (entry.recovery &&
          b.kind === "assistant" &&
          b.text.trim() ===
            entry.error?.split("\n\nDetalhes: ").at(-1)?.trim()) ||
        b.kind === "activity" ||
        (b.kind === "plan" && approve) ? null : b.kind === "image_notice" ? (
          <div className="imageNotice" role="status" key={i}>
            {trm(b.text)}
          </div>
        ) : (
          <Suspense
            key={i}
            fallback={<div className="partial">{stripAudioBrief(b.text)}</div>}
          >
            <Reading source={stripAudioBrief(b.text)} />
          </Suspense>
        ),
      )}
      <ChatImages
        project={project}
        session={session}
        kind="reply"
        id={entry.id}
        count={entry.reply_image_count}
      />
      {entry.pages?.map((page) => (
        <PageFrame key={page.id} id={page.id} title={page.title} />
      ))}
      {entry.error &&
        (recovery && entry.recovery ? (
          <Recovery entry={entry} agent={agent} actions={recovery} />
        ) : (
          <TurnError text={entry.error} />
        ))}
      <TurnProgress entry={entry} showPose={showPose} command={command} />
      {entry.changes && entry.changes.count > 0 && !running(entry.status) && (
        <ChangeBar id={entry.id} summary={entry.changes} />
      )}
      {approve && plan.trim() && (
        <PlanCard
          text={plan}
          changed={!!entry.changes?.count}
          disabled={approving}
          approve={approve}
        />
      )}
    </div>
  );
});

import type { Mode, Preferences } from "./preferences";
const modeHints: Record<Mode, string> = {
  manual: "Aprovações sob demanda",
  auto: "O Claude avalia comandos e edições e pode executá-los sem perguntar. Pode haver recusas ou pedidos adicionais.",
  acceptEdits:
    "O Claude pode editar arquivos e executar operações comuns de arquivos sem perguntar.",
  workspaceWrite:
    "O Codex pode gravar na área de trabalho e executar comandos na sandbox. Ações externas podem pedir autorização.",
};
// Só o ícone fica visível. O nome e a escolha atual aparecem no tooltip, e a
// lista nativa mostra as opções com a selecionada marcada.
function Picker({
  icon: Icon,
  tip,
  children,
}: {
  icon: LucideIcon | (() => React.ReactNode);
  tip: string;
  children: React.ReactNode;
}) {
  return (
    <label className="chatPicker" data-tip={tip}>
      <Icon aria-hidden="true" />
      {children}
    </label>
  );
}
const modeLabels: Record<Mode | "plan", string> = {
  manual: "Pedir aprovação",
  auto: "Automático",
  acceptEdits: "Aceitar edições",
  workspaceWrite: "Editar projeto",
  plan: "Planejamento",
};
export function Chat({
  positions,
  position,
  onPosition,
  claim,
  visible = true,
  project,
  prefs,
  update,
  openConnections,
}: {
  positions?: Map<number, ChatPosition>;
  /** Posição inicial de uma aba; tem precedência sobre positions (ADR 098). */
  position?: ChatPosition;
  /** Informa a conversa mostrada, para a aba acompanhar o título. */
  onPosition?: (position: ChatPosition) => void;
  /** Pede para mostrar a conversa em outra aba que já a tenha aberta. */
  claim?: (session: number) => boolean;
  visible?: boolean;
  project: Project;
  prefs?: Preferences;
  update?: (v: Partial<Preferences>) => void;
  openConnections?: () => void;
}) {
  const [initial] = useState(() => position ?? positions?.get(project.id));
  const reportPosition = useRef(onPosition);
  reportPosition.current = onPosition;
  const history = useHistory(project.id, initial);
  const parentActions = useReadingActions();
  const { session, sessions, selected, entries, fail, switchTo } = history;
  const [choice, choose] = useState<Agent>(
    initial?.agent ?? prefs?.models?.agent ?? "claude",
  );
  const [task, bindTask] = useState(initial?.task);
  const [drafts, write] = useState<Record<number, string>>(
    initial?.task ? { 0: initial.task.prompt } : {},
  );
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState(false);
  const { rows, error, recheck, lastFailure } = useAgents();
  const picked = useRef(!!initial || !!prefs?.models);
  const [override, overrideAgent] = useState<Agent | undefined>(
    initial?.session ? initial.agent : undefined,
  );
  const agent = override ?? session?.agent ?? choice;
  useLayoutEffect(() => {
    if (selected !== undefined && (selected === null || session)) {
      positions?.set(project.id, { session: selected, agent });
      reportPosition.current?.({ session: selected, agent });
    }
  }, [positions, project.id, selected, session, agent]);
  const switching = !!session && agent !== session.agent;
  const { catalog, reload: reloadModels } = useModels(agent);
  const row = rows?.find((a) => a.agent === agent);
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const scope = [
    project.id,
    agent,
    switching ? -selected! : (selected ?? 0),
  ].join(":");
  const [localModels, setLocalModels] = useState<Preferences["models"]>();
  const models = localModels ?? prefs?.models;
  const model = models?.[agent] ?? "";
  const option = catalog?.items.find((m) => m.id === model);
  const defaultLabel = catalog?.items.find((m) => m.default)?.label;
  const modelLabel =
    option?.label ||
    model ||
    defaultLabel ||
    (catalog ? tr("Padrão") : tr("Buscando…"));
  const awaitingModel = !!model && !option;
  function saveChoice(next: Agent, value?: string) {
    picked.current = true;
    const choices = {
      ...models,
      agent: next,
      ...(value === undefined ? {} : { [next]: value || undefined }),
    };
    if (update) update({ models: choices });
    else setLocalModels(choices);
  }
  function setAgent(next: Agent) {
    saveChoice(next);
    if (session) overrideAgent(next === session.agent ? undefined : next);
    else choose(next);
  }
  // Sem conversa e sem escolha explícita, começa pelo agente que está pronto.
  useEffect(() => {
    if (session || picked.current || !rows) return;
    const current = rows.find((r) => r.agent === choice);
    if (isReady(current)) return;
    const other = rows.find((r) => r.agent !== choice && isReady(r));
    if (other) choose(other.agent);
  }, [rows, session, choice]);
  const mode = prefs?.[agent] ?? modes[agent] ?? "manual";
  const [modeChange, setModeChange] = useState<{
    id: number;
    pending: boolean;
    error?: string;
  }>();
  async function applyMode(id: number, value: Mode) {
    if (!session || session.agent !== "claude" || switching) return;
    setModeChange({ id, pending: true });
    try {
      await invoke("set_turn_mode", {
        project: project.id,
        session: session.id,
        id,
        mode: value,
      });
      setModeChange((prev) => (prev?.id === id ? undefined : prev));
    } catch (error) {
      setModeChange((prev) =>
        prev?.id === id
          ? { id, pending: false, error: trm(String(error)) }
          : prev,
      );
    }
  }
  function pickMode(value: Mode) {
    if (update) update({ [agent]: value });
    else setModes((old) => ({ ...old, [agent]: value }));
    if (liveClaude && turnId) void applyMode(turnId, value);
  }
  const key = selected ?? 0;
  const [files, setFiles] = useState<Record<number, Attachment[]>>({});
  const [dir, setDir] = useState(initial?.subdir ?? "");
  const folder = session?.subdir ?? dir;
  const attached = files[key] ?? [];
  const [attachmentIssue, warnAttachment] = useState<{
    key: number;
    warnings: string[];
  }>();
  const warnings = attachmentIssue?.key === key ? attachmentIssue.warnings : [];

  const attach = (items: Attachment[]) =>
    setFiles((prev) => ({ ...prev, [key]: items }));
  // Optional and off by default, per conversation (ADR 050).
  const [plans, setPlans] = useState<Record<number, boolean>>(
    initial?.task?.plan ? { 0: true } : {},
  );
  const planning = !!plans[key];
  const prompt = drafts[key] ?? "";
  const setPrompt = (text: string) => write((old) => ({ ...old, [key]: text }));
  const latest = entries.at(-1);
  const lastLoginFailure = lastFailure?.[agent];
  const loginIssue =
    !switching &&
    lastLoginFailure &&
    !lastLoginFailure.resolved &&
    latest?.id === lastLoginFailure.id;
  const active = running(session?.status) || running(latest?.status);
  const turnId = session?.turn_id ?? latest?.id;
  const liveClaude =
    active && !switching && session?.agent === "claude" && !!turnId;
  const changing =
    liveClaude && modeChange?.id === turnId ? modeChange : undefined;
  const queue = session?.queued ?? [];
  const permission = latest?.permission;
  const input = useRef<HTMLTextAreaElement>(null);
  const voice = useDictation(scope, input, prompt, setPrompt);
  const dictating = !!voice.phase;
  const locked =
    busy || dictating || selected === undefined || !!(selected && !session);
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [entries, permission, visible]);
  function change(id: number | null) {
    if (id !== null && id !== selected && claim?.(id)) return;
    follow.current = true;
    edit(false);
    if (id === null) {
      choose(agent);
      picked.current = true;
    }
    overrideAgent(undefined);
    switchTo(id);
    setDir("");
  }
  async function perform(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(trm(String(e)));
    } finally {
      setBusy(false);
    }
  }
  const resumable = !!session?.resumable && !switching;
  const commands = useCommands(
    project.id,
    folder,
    agent,
    key,
    prompt,
    setPrompt,
    resumable,
    locked,
  );
  const { skill } = commands;
  const emptyMessage =
    skill.blocked || (!skill.active && !prompt.trim() && !attached.length);
  const clearing = prompt.trim() === "/clear";
  async function send(compact = false) {
    if (
      locked ||
      commands.reviewing ||
      session?.archived ||
      (active && compact)
    )
      return;
    if (!compact && (clearing || prompt.trim() === "/compact")) {
      if (skill.active)
        return fail(tr("Remova o prompt MCP antes de usar este comando."));
      if (attached.length)
        return fail(tr("Remova os anexos antes de usar este comando."));
      if (clearing) {
        if (selected && (drafts[0] || files[0]?.length))
          return fail(
            tr(
              "Há um rascunho em Nova conversa. Abra-o antes de limpar o contexto.",
            ),
          );
        setPrompt("");
        if (!key) bindTask(undefined);
        change(null);
        setDir(folder);
        input.current?.focus();
        return;
      }
      if (!resumable)
        return fail(tr("É preciso uma conversa iniciada para compactar."));
    }
    if (
      awaitingModel ||
      (compact ? !session?.resumable || switching : emptyMessage) ||
      unavailable
    )
      return;
    await perform(async () => {
      const images = compact
        ? []
        : attached.flatMap((f) => (f.image ? [f.image] : []));
      const onlyVideos = attached.every((f) => f.video);
      const message =
        compact || prompt.trim() === "/compact"
          ? "/compact"
          : await skill.prepare(
              prompt.trim() || skill.active
                ? prompt
                : onlyVideos
                  ? VIDEO_DEFAULT
                  : "Analise o material anexado.",
            );
      const sent = planning && message !== "/compact" ? "plan" : mode;
      // Copy external videos into the conversation folder before the send.
      const videos = compact ? [] : attached.filter((f) => f.video);
      const placed = videos.length
        ? await invoke<string[]>("stage_videos", {
            project: project.id,
            ...(folder ? { subdir: folder } : {}),
            tokens: videos.map((f) => f.video!.token),
          })
        : [];
      const content = (f: Attachment) =>
        attachmentContent(f, f.video ? placed[videos.indexOf(f)] : undefined);
      const id = await invoke<number>("send_message", {
        ...(images.length ? { images } : {}),
        ...(switching && session?.task ? { task: session.task } : {}),
        ...(task && !key
          ? { task: { id: task.id, version: task.version } }
          : {}),
        project: project.id,
        agent,
        session: switching ? null : (selected ?? null),
        ...(model ? { model } : {}),
        ...(folder ? { subdir: folder } : {}),
        ...(sent === "manual" ? {} : { mode: sent }),
        prompt:
          message === "/compact"
            ? message
            : message + attached.map(content).join(""),
      });
      choose(agent);
      if (!key) bindTask(undefined);
      // A new conversation keeps the choice made before its first message.
      if (planning && id !== key) setPlans((old) => ({ ...old, [id]: true }));
      if (!compact) {
        attach([]);
        warnAttachment(undefined);
        skill.clear();
        setPrompt("");
      }
      if (active && selected === id) {
        input.current?.focus();
      } else change(id);
    });
  }
  // The approved plan runs as a new message with the conversation's own
  // permission mode, never in the planning turn itself (ADR 050).
  async function approvePlan(plan: string) {
    if (!session || switching || locked || session.archived) return;
    await perform(async () => {
      follow.current = true;
      await invoke<number>("send_message", {
        project: project.id,
        agent: session.agent,
        session: session.id,
        ...(model ? { model } : {}),
        ...(session.subdir ? { subdir: session.subdir } : {}),
        ...(mode === "manual" ? {} : { mode }),
        prompt: approvedPlanPrompt(plan),
      });
    });
  }
  function manageQueue(
    action:
      | { kind: "remove"; id: number }
      | { kind: "resume" }
      | { kind: "retry"; id: number; model?: string; mode: Mode },
  ) {
    if (!session) return;
    void perform(async () => {
      await invoke("manage_queue", {
        project: project.id,
        session: session.id,
        action,
      });
    });
  }
  function modify(title: string, archived: boolean) {
    if (!session) return;
    void perform(async () => {
      await invoke("edit_session", {
        project: project.id,
        session: session.id,
        title,
        archived,
      });
      change(session.id);
    });
  }
  function decide(allow: boolean, remember = false) {
    if (latest && permission)
      void perform(async () => {
        await invoke("decide_turn", {
          id: latest.id,
          key: permission.key,
          allow,
          ...(remember ? { remember } : {}),
        });
      });
  }
  const other = sessions.find(
    (s) => s.id !== selected && s.status === "permission",
  );
  const unavailable = !!nextAction(row);
  const ask = (text: string) => {
    setPrompt(text);
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  };
  return (
    <ReadingActionsContext.Provider value={{ ...parentActions, ask }}>
      <ChatSurface>
        <div className="sessionBar">
          <SessionPicker
            disabled={busy}
            sessions={sessions}
            selected={selected}
            agents={agents}
            labels={labels}
            onPick={change}
          />
          {session && (
            <button
              className="icon"
              disabled={active || !!queue.length || busy || dictating}
              aria-label={tr("Gerenciar conversa")}
              title={tr("Gerenciar conversa")}
              onClick={() => edit(!editing)}
            >
              <Settings2 />
            </button>
          )}
          <button
            className="action"
            disabled={busy || dictating}
            onClick={() => {
              change(null);
              input.current?.focus();
            }}
          >
            <Plus />
            {tr("Nova conversa")}
          </button>
        </div>
        {editing && session && (
          <form
            className="rename"
            onSubmit={(e) => {
              e.preventDefault();
              modify(
                String(new FormData(e.currentTarget).get("title")),
                session.archived,
              );
            }}
          >
            <input
              name="title"
              aria-label={tr("Título da conversa")}
              defaultValue={session.title}
              maxLength={120}
              required
            />
            <button className="action">{tr("Salvar")}</button>
            <button
              className="action"
              type="button"
              onClick={() => modify(session.title, !session.archived)}
            >
              {session.archived
                ? tr("Reabrir conversa")
                : tr("Encerrar conversa")}
            </button>
          </form>
        )}
        {other && (
          <button className="awaiting" onClick={() => change(other.id)}>
            <ShieldQuestion />
            {tr("Aguardando decisão · {0}", other.title)}
          </button>
        )}
        <div
          ref={scroller}
          className="transcript preview"
          onScroll={(e) => {
            const n = e.currentTarget;
            follow.current = n.scrollHeight - n.scrollTop - n.clientHeight < 80;
          }}
        >
          <div className="thread">
            {history.older && (
              <button className="action" onClick={history.earlier}>
                {tr("Carregar anteriores")}
              </button>
            )}
            {selected === null && (
              <div className="welcome">
                {prefs?.hideBori ? (
                  <span className="tile">
                    <MessagesSquare />
                  </span>
                ) : (
                  <Bori pose="ready" />
                )}
                <h1>{tr("Converse sobre {0}", project.name)}</h1>
                <p>{tr("Escolha o agente e escreva sua primeira mensagem.")}</p>
                <small className="trust">
                  {tr(
                    "Use projetos de confiança. O agente pode ler arquivos e enviar contexto ao serviço escolhido.",
                  )}
                </small>
              </div>
            )}
            {entries.map((entry) => (
              <Message
                key={entry.id}
                project={project.id}
                session={key}
                entry={entry}
                showBori={!prefs?.hideBori && entry === latest}
                agent={session?.agent ?? agent}
                recovery={
                  entry === latest &&
                  entry.recovery &&
                  session &&
                  !session.archived &&
                  !active &&
                  !switching
                    ? {
                        retry: () =>
                          manageQueue({
                            kind: "retry",
                            id: entry.id,
                            mode,
                            model: model || undefined,
                          }),
                        switchAgent: () =>
                          setAgent(agent === "claude" ? "codex" : "claude"),
                        reload: reloadModels,
                        queued: !!queue.length,
                        settings: awaitingModel
                          ? tr("Selecione um modelo disponível para reenviar.")
                          : modelLabel +
                            " · " +
                            tr(modeLabels[entry.plan ? "plan" : mode]),
                        disabled: locked || awaitingModel || unavailable,
                      }
                    : undefined
                }
                approve={
                  entry === latest &&
                  entry.plan &&
                  !active &&
                  !switching &&
                  !session?.archived
                    ? approvePlan
                    : undefined
                }
                approving={busy}
              />
            ))}
          </div>
        </div>
        <div className="composeArea">
          {history.error && (
            <div role="alert">
              {trm(history.error)}
              <button
                onClick={() => {
                  fail("");
                  history.reload();
                }}
              >
                {tr("Atualizar")}
              </button>
            </div>
          )}
          {permission && switching && session && (
            <div className="agentNotice">
              {tr("Pedido da conversa atual · {0}", agents[session.agent])}
            </div>
          )}
          {permission?.fields && latest ? (
            <ReplyForm
              key={latest.id + ":" + permission.key}
              fields={permission.fields}
              card={permission.card}
              waiting={permission.waiting}
              disabled={locked || !!session?.archived}
              reply={(answers) =>
                void perform(async () => {
                  await invoke("reply_turn", {
                    id: latest.id,
                    key: permission.key,
                    answers,
                  });
                })
              }
            />
          ) : (
            permission && (
              <PermissionCard
                key={permission.key}
                pending={permission}
                disabled={busy}
                decide={decide}
              />
            )
          )}
          {session?.archived ? (
            <button
              className="action"
              onClick={() => modify(session.title, false)}
            >
              {tr("Reabrir conversa")}
            </button>
          ) : (
            <>
              {queue.length > 0 && (
                <div
                  role="region"
                  className="chatQueue"
                  aria-label={tr("Fila de mensagens")}
                >
                  <div className="queueHeading">
                    <strong role="status">
                      {tr("{0} na fila", queue.length)}
                    </strong>
                    {session?.paused ? (
                      <>
                        <span>{session.paused}</span>
                        <button
                          className="action"
                          disabled={busy}
                          onClick={() => manageQueue({ kind: "resume" })}
                        >
                          {tr("Retomar fila")}
                        </button>
                      </>
                    ) : (
                      <span>{tr("Envio em ordem após a resposta")}</span>
                    )}
                  </div>
                  <ol>
                    {queue.map((item, i) => (
                      <li key={item.id}>
                        <div>
                          <ChatImages
                            project={project.id}
                            session={key}
                            kind="queue"
                            id={item.id}
                            count={item.image_count}
                          />
                          <span className="truncate" title={item.text}>
                            {item.text}
                          </span>
                          <button
                            className="icon"
                            disabled={busy}
                            aria-label={tr(
                              "Remover mensagem {0} da fila",
                              i + 1,
                            )}
                            title={tr("Remover da fila")}
                            onClick={() =>
                              manageQueue({ kind: "remove", id: item.id })
                            }
                          >
                            <X />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="composer">
                {unavailable && (
                  <div role="status" className="agentNotice">
                    {agents[agent]}: {describe(row)}.{" "}
                    <button className="link" onClick={openAgents}>
                      {tr("{0} em Agentes", tr(actionLabels[nextAction(row)!]))}
                    </button>
                  </div>
                )}
                {switching && (
                  <div role="status" className="agentNotice">
                    {active && session && (
                      <>
                        {tr(
                          "{0} continua nesta conversa.",
                          agents[session.agent],
                        )}{" "}
                      </>
                    )}
                    {tr(
                      "Ao enviar, você inicia uma nova conversa com {0} na mesma pasta. O histórico anterior fica salvo e não é compartilhado.",
                      agents[agent],
                    )}
                  </div>
                )}
                {active && !switching && session && (
                  <div className="agentNotice" role="status">
                    {session.live_mode && (
                      <>
                        {tr(
                          "Neste turno · {0}.",
                          tr(modeLabels[session.live_mode]),
                        )}{" "}
                      </>
                    )}
                    {liveClaude ? (
                      <>
                        {tr("O modelo vale para o próximo envio.")}{" "}
                        {changing?.pending ? (
                          tr("Alterando permissões no Claude…")
                        ) : (
                          <>
                            {changing?.error && <>{trm(changing.error)} </>}
                            {turnId &&
                              session.live_mode &&
                              session.live_mode !== "plan" &&
                              session.live_mode !== mode && (
                                <button
                                  type="button"
                                  onClick={() => void applyMode(turnId, mode)}
                                >
                                  {tr(
                                    "Aplicar {0} agora",
                                    tr(modeLabels[mode]),
                                  )}
                                </button>
                              )}
                          </>
                        )}
                      </>
                    ) : (
                      tr("Modelo e permissões valem para o próximo envio.")
                    )}
                    {queue.length > 0 &&
                      tr(" A fila mantém as escolhas anteriores.")}
                  </div>
                )}
                {planning && !active && (
                  <div className="agentNotice" role="status">
                    {tr(
                      "Planejar está ligado. O agente vai propor um plano sem alterar arquivos, e a execução só começa depois da sua aprovação.",
                    )}
                  </div>
                )}
                {catalog?.items.some((m) => m.id === model && m.unverified) && (
                  <div className="agentNotice" role="status">
                    {tr(
                      "Acesso não confirmado. O agente pode recusar este modelo. Se isso acontecer, escolha outro ou use o padrão.",
                    )}
                  </div>
                )}
                {catalog && (catalog.failed || awaitingModel) && (
                  <div className="agentNotice" role="status">
                    {awaitingModel
                      ? tr(
                          "Não foi possível confirmar o modelo selecionado. Você pode escolher outro ou ",
                        )
                      : tr(
                          "Modelos indisponíveis. Você pode usar o padrão ou ",
                        )}
                    <button onClick={reloadModels}>
                      {tr("tentar novamente")}
                    </button>
                    .
                  </div>
                )}
                {attached.map((file) => {
                  const fileKey = String(file.external) + file.path;
                  const remove = (
                    <button
                      type="button"
                      className="action"
                      disabled={busy}
                      onClick={() => attach(attached.filter((f) => f !== file))}
                    >
                      <X />
                      {tr("Remover")}
                    </button>
                  );
                  const note = file.external ? tr(" · Fora do projeto") : "";
                  if (file.video)
                    return (
                      <details key={fileKey} className="attachment">
                        <summary>
                          {tr(
                            "{0} · Vídeo · {1}{2}",
                            file.path,
                            fileSize(file.video.size),
                            note,
                          )}
                        </summary>
                        {remove}
                        <pre>
                          {file.external
                            ? tr(
                                "Ao enviar, o BÓRAX copia o vídeo para anexos/ na pasta da conversa. O agente recebe o caminho do arquivo, não o vídeo.",
                              )
                            : tr(
                                "O agente recebe o caminho do arquivo, não o vídeo.",
                              )}
                        </pre>
                      </details>
                    );
                  return file.image ? (
                    <div className="imageDraft" key={fileKey}>
                      <Thumbnail image={file.image} label={file.path} />
                      <span className="truncate" title={file.path + note}>
                        {file.path}
                        {note}
                      </span>
                      {remove}
                    </div>
                  ) : (
                    <details key={fileKey} className="attachment">
                      <summary>
                        {file.path} · {attachmentLabel(file.path)}
                        {note}
                      </summary>
                      {remove}
                      <pre>{file.text}</pre>
                    </details>
                  );
                })}
                {attached.length > 0 && (
                  <div className="attachmentNote">
                    {attached.some((f) => f.image)
                      ? tr(
                          "Clique na imagem para ampliar. As imagens enviadas ficam salvas no histórico local.",
                        )
                      : tr("Confira os anexos antes de enviar.")}
                  </div>
                )}
                {warnings.length > 0 && (
                  <div className="voiceNotice" role="alert">
                    <div className="attachmentWarnings">
                      {warnings.map((warning, i) => (
                        <div key={i}>{trm(warning)}</div>
                      ))}
                    </div>
                    <CloseButton
                      label={tr("Fechar aviso de anexos")}
                      onClick={() => warnAttachment(undefined)}
                    />
                  </div>
                )}
                {voice.error && (
                  <div role="alert" className="voiceNotice">
                    {trm(voice.error)}
                    <CloseButton
                      label={tr("Fechar aviso de ditado")}
                      onClick={voice.dismiss}
                    />
                  </div>
                )}
                {skill.card}
                {dictating ? (
                  <div className="voiceNotice">
                    <span role="status">
                      {voice.phase === "starting"
                        ? tr("Preparando microfone…")
                        : voice.phase === "finishing"
                          ? tr("Finalizando ditado…")
                          : tr("Ouvindo · Português (Brasil)")}
                    </span>
                    <button type="button" onClick={() => void voice.stop(true)}>
                      {tr("Cancelar ditado")}
                    </button>
                  </div>
                ) : (
                  commands.menu
                )}
                {task && !key && (
                  <button
                    type="button"
                    className="taskLink"
                    title={tr("Desvincular tarefa")}
                    onClick={() => bindTask(undefined)}
                  >
                    {tr("Tarefa · {0} ×", task.title)}
                  </button>
                )}
                <textarea
                  {...commands.aria}
                  ref={input}
                  readOnly={busy || dictating}
                  aria-label={tr("Mensagem")}
                  placeholder={
                    agent === "codex"
                      ? tr("Mensagem para Codex · / comandos · $ skills")
                      : tr("Mensagem para Claude Code · / comandos e skills")
                  }
                  value={dictating && voice.preview ? voice.preview : prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                  onKeyDown={(e) => {
                    if (dictating) {
                      if (e.key === "Escape") void voice.stop(true);
                      return;
                    }
                    if (commands.handle(e)) return;
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <div className="composerBar">
                  <button
                    className="icon voiceButton"
                    aria-pressed={dictating}
                    disabled={
                      dictating ? voice.phase !== "listening" : active || locked
                    }
                    aria-label={
                      dictating ? tr("Parar ditado") : tr("Ditar mensagem")
                    }
                    title={
                      dictating
                        ? tr("Parar e revisar texto")
                        : tr(
                            "Ditar mensagem em português (Brasil) · até 1 minuto",
                          )
                    }
                    onClick={() =>
                      dictating ? void voice.stop(false) : void voice.start()
                    }
                  >
                    {dictating ? <Square /> : <Mic />}
                  </button>
                  <button
                    className="icon"
                    disabled={busy || dictating}
                    title={tr(
                      "Anexar planilhas, Word, PowerPoint, PDF, texto, imagens ou vídeos (⌘ ou Shift para selecionar vários)",
                    )}
                    aria-label={tr("Anexar arquivos")}
                    onClick={() =>
                      perform(async () => {
                        const result = await invoke<
                          AttachmentSelection | Attachment[]
                        >("choose_attachments", { project: project.id });
                        const { files: picked, warnings } = Array.isArray(
                          result,
                        )
                          ? { files: result, warnings: [] }
                          : result;
                        if (!picked.length && !warnings.length) return;
                        const issues = warnings.map((w) =>
                          tr("Não anexado: {0}", w),
                        );
                        const next = [...attached];
                        const encoder = new TextEncoder();
                        const bytes = (f: Attachment) =>
                          encoder.encode(attachmentContent(f)).length;
                        const size = (f: Attachment) =>
                          f.image
                            ? Math.floor(
                                (f.image.data.replace(/=+$/, "").length * 3) /
                                  4,
                              )
                            : 0;
                        let total = next.reduce((sum, f) => sum + bytes(f), 0);
                        let images = next.reduce((sum, f) => sum + size(f), 0);
                        const clip = (f: Attachment) => f.video?.size ?? 0;
                        let videos = next.reduce((sum, f) => sum + clip(f), 0);
                        let repeated = false;
                        for (const file of picked) {
                          if (
                            next.some(
                              (f) =>
                                f.path === file.path &&
                                f.external === file.external,
                            )
                          ) {
                            repeated = true;
                            continue;
                          }
                          if (
                            total + bytes(file) > 256 * 1024 ||
                            images + size(file) > 5 * 1024 * 1024 ||
                            videos + clip(file) > 4 * 1024 ** 3
                          ) {
                            issues.push(
                              tr(
                                "Não anexado: {0} — limite de texto, imagens ou vídeos atingido. Envie em outra mensagem.",
                                file.path,
                              ),
                            );
                            continue;
                          }
                          total += bytes(file);
                          images += size(file);
                          videos += clip(file);
                          next.push(file);
                        }
                        if (repeated)
                          issues.push(
                            tr(
                              "Nomes repetidos foram ignorados. Remova o anexo anterior para substituí-lo.",
                            ),
                          );
                        warnAttachment({ key, warnings: issues });
                        attach(next);
                        input.current?.focus();
                      })
                    }
                  >
                    <Paperclip />
                  </button>
                  <ChatTools
                    project={project.id}
                    agent={agent}
                    manage={openConnections}
                  />
                  {!session && (
                    <button
                      className="icon"
                      disabled={busy || dictating}
                      aria-label={tr("Pasta da conversa")}
                      title={tr("Pasta da conversa")}
                      onClick={() =>
                        perform(async () => {
                          const path = await invoke<string | null>(
                            "choose_directory",
                            { project: project.id },
                          );
                          if (path !== null) setDir(path);
                        })
                      }
                    >
                      <Folder />
                    </button>
                  )}
                  <div className="pickerGroup">
                    <Picker
                      icon={() => <AgentLogo agent={agent} />}
                      tip={tr("Agente · {0}", agents[agent])}
                    >
                      <select
                        aria-label={tr("Agente")}
                        disabled={locked}
                        value={agent}
                        onChange={(e) => setAgent(e.target.value as Agent)}
                      >
                        {(Object.keys(agents) as Agent[]).map((a) => (
                          <option key={a} value={a}>
                            {agents[a]}
                          </option>
                        ))}
                      </select>
                    </Picker>
                    <Picker
                      icon={Layers3}
                      tip={
                        (model ? tr("Modelo · ") : tr("Modelo padrão · ")) +
                        modelLabel
                      }
                    >
                      <select
                        aria-label={tr("Modelo")}
                        disabled={locked || (!catalog?.items.length && !model)}
                        value={model}
                        onChange={(e) => saveChoice(agent, e.target.value)}
                      >
                        {awaitingModel && (
                          <option value={model} disabled>
                            {model}
                          </option>
                        )}
                        <option value="">
                          {!catalog && !model
                            ? tr("Buscando modelos…")
                            : defaultLabel
                              ? tr("Padrão · {0}", defaultLabel)
                              : tr("Modelo padrão")}
                        </option>
                        {catalog?.items.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                            {m.unverified && tr(" · Acesso não confirmado")}
                          </option>
                        ))}
                      </select>
                    </Picker>
                    <Picker
                      icon={mode === "manual" ? Shield : ShieldCheck}
                      tip={tr(
                        "Permissões · {0} · {1}",
                        tr(modeLabels[mode]),
                        modeHints[mode],
                      )}
                    >
                      <select
                        aria-label={tr("Permissões")}
                        value={mode}
                        disabled={locked || !!changing?.pending}
                        onChange={(e) => pickMode(e.target.value as Mode)}
                      >
                        <option value="manual">{tr("Pedir aprovação")}</option>
                        {agent === "claude" ? (
                          <>
                            <option value="auto">{tr("Automático")}</option>
                            <option value="acceptEdits">
                              {tr("Aceitar edições")}
                            </option>
                          </>
                        ) : (
                          <option value="workspaceWrite">
                            {tr("Editar projeto")}
                          </option>
                        )}
                      </select>
                    </Picker>
                    <button
                      type="button"
                      className="planToggle"
                      aria-label={tr("Planejar antes de executar")}
                      aria-pressed={planning}
                      disabled={locked}
                      data-tip={tr(
                        "{0}o agente propõe um plano sem alterar arquivos, e a execução só começa depois da sua aprovação.",
                        planning ? tr("Planejar ligado · ") : tr("Planejar · "),
                      )}
                      onClick={() =>
                        setPlans((old) => ({ ...old, [key]: !planning }))
                      }
                    >
                      <ListChecks aria-hidden="true" />
                    </button>
                  </div>
                  {active && (
                    <button
                      className="action"
                      title={
                        session
                          ? tr("Parar {0}", agents[session.agent])
                          : undefined
                      }
                      disabled={busy || !latest || !running(latest.status)}
                      onClick={() =>
                        void perform(async () => {
                          await invoke("cancel_turn", { id: latest!.id });
                        })
                      }
                    >
                      <Square />
                      {tr(
                        "Parar{0}",
                        switching && session ? " " + agents[session.agent] : "",
                      )}
                    </button>
                  )}
                  <ConversationMeter
                    key={switching ? "switch" : key}
                    session={switching ? undefined : session}
                    busy={active || locked || awaitingModel || unavailable}
                    compacting={active && latest?.prompt === "/compact"}
                    onCompact={() => void send(true)}
                    onNew={() => {
                      change(null);
                      input.current?.focus();
                    }}
                  />
                  <button
                    className="action primary sendArrow"
                    title={
                      switching
                        ? tr("Enviar em nova conversa (Enter)")
                        : active || queue.length
                          ? tr("Adicionar à fila (Enter)")
                          : tr("Enviar mensagem (Enter)")
                    }
                    aria-label={tr("Enviar mensagem")}
                    disabled={
                      locked ||
                      emptyMessage ||
                      (!clearing && (awaitingModel || unavailable))
                    }
                    onClick={() => void send()}
                  >
                    <ArrowUp />
                  </button>
                </div>
              </div>
            </>
          )}
          <small className="chatHint">
            <button
              className="availability"
              data-ready={row?.authenticated === true && !error && !loginIssue}
              title={tr("Verificar novamente")}
              onClick={() => {
                commands.refresh();
                recheck();
                reloadModels();
              }}
            >
              {trm(error) ||
                (loginIssue ? tr("Verifique o login") : availability(row))}
            </button>
            <span aria-hidden="true">·</span>
            <Folder />
            <span className="truncate" title={project.path + "/" + folder}>
              {project.name}
              {folder ? "/" + folder : ""}
            </span>{" "}
            ·{" "}
            {unavailable ? (
              <button className="link" onClick={openAgents}>
                {nextAction(row)
                  ? tr("{0} em Agentes", tr(actionLabels[nextAction(row)!]))
                  : tr("Consulte Agentes")}
              </button>
            ) : (
              tr(modeHints[mode])
            )}
          </small>
        </div>
      </ChatSurface>
    </ReadingActionsContext.Provider>
  );
}

export function SessionActivity({ project }: { project: number }) {
  const [sessions, set] = useState<Session[]>();
  const [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () =>
      invoke<Session[]>("list_sessions", { project })
        .then((rows) => {
          if (live) set(rows.filter((s) => !s.archived));
        })
        .catch(() => fail(true));
    const listener = listen<[number, number]>("chat-change", (event) => {
      if (live && event.payload[0] === project) void load();
    });
    listener.then(load).catch(() => fail(true));
    return () => {
      live = false;
      listener.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [project]);
  if (error)
    return <p role="alert">{tr("Falha ao consultar as conversas.")}</p>;
  return (
    <div className="explorer">
      {sessions?.length === 0 && (
        <small>{tr("Nenhuma conversa aberta neste projeto.")}</small>
      )}
      {sessions?.map((s) => (
        <div className="repository" key={s.id}>
          <Activity />
          <span>
            {s.title}
            <small>
              {agents[s.agent]} · {tr(labels[s.status])}
            </small>
          </span>
        </div>
      ))}
    </div>
  );
}
