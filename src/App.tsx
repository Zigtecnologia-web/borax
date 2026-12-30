import { tr, trm, useLanguage } from "./i18n";
import { CloseButton } from "./CloseButton";
import { version } from "../package.json";
import { UpdateControl } from "./UpdateControl";
import { useConnectionStartup } from "./mcp/Connections";
import { syncJira, useJiraAvailability } from "./TaskJira";
import { Tasks } from "./Tasks";
import { SettingsSwitch } from "./SettingsSwitch";
import { Bori } from "./Bori";
import { McpManager, useMcpStartup } from "./mcp/McpManager";
import { Unplug } from "lucide-react";
import { Changes, OpenChanges, type Target } from "./Changes";
import { ReadingActionsContext } from "./readingActions";
import { PageChecker } from "./PageFrame";
import { GitPage, type GitRequest } from "./git/GitPage";
import { lazy, Suspense } from "react";
import { SquareTerminal } from "lucide-react";
import {
  Agents,
  ChooseProject,
  type ChatPosition,
  SessionActivity,
} from "./Chat";
import { ChatTabs, type ChatTabsState } from "./ChatTabs";
import { AgentSetup } from "./AgentSetup";
import { isReady, refreshAgents, stateOf, useAgents } from "./agentStatus";
import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { useState, type CSSProperties } from "react";
import {
  House,
  Languages,
  FolderClosed,
  MessagesSquare,
  Bot,
  ListChecks,
  Settings2,
  PanelLeft,
  PanelRight,
  ChevronRight,
  GitBranch,
  Activity,
  FolderOpen,
  Monitor,
  Sun,
  Moon,
  Smartphone,
  Container,
  type LucideIcon,
} from "lucide-react";
import {
  usePreferences,
  type Preferences,
  type NavGroup,
  type Panel,
} from "./preferences";
import { useProjects, type Workspace } from "./workspace";
import { Projects, ProjectNavigation } from "./Projects";
import { Home } from "./Home";
import { ProjectOverview } from "./ProjectOverview";
import { Explorer, Preview } from "./Explorer";
import mark from "./mark.svg";
import { Valley } from "./Valley";
import { DeviceLab } from "./device-lab/DeviceLab";
import { SettingsPanel } from "./device-lab/SettingsPanel";
import { useVoice } from "./voice";
import { VoiceControl, VoiceSettingsSection } from "./VoiceControls";
import { defaults as labDefaults, type Settings } from "./device-lab/registry";

import { DockerMonitor } from "./DockerMonitor";

const TerminalPanel = lazy(() => import("./Terminal"));
const pages = {
  Início: House,
  Projetos: FolderClosed,
  Conversas: MessagesSquare,
  Tarefas: ListChecks,
  Agentes: Bot,
  Terminal: SquareTerminal,
  "Versionamento Git": GitBranch,
  "Device Lab": Smartphone,
  "Docker Monitor": Container,
  "MCP Plugins": Unplug,
  Configurações: Settings2,
};
type Page = keyof typeof pages;
const groups: { id: NavGroup; title: string; items: Page[] }[] = [
  {
    id: "workspace",
    title: "Workspace",
    items: ["Projetos", "Conversas", "Tarefas", "Agentes"],
  },
  {
    id: "development",
    title: "Desenvolvimento",
    items: ["Terminal", "Versionamento Git", "Docker Monitor", "MCP Plugins"],
  },
  { id: "testing", title: "Testes", items: ["Device Lab"] },
];
const contexts = [
  [
    "Arquivos",
    FolderOpen,
    "Nenhum projeto aberto",
    "A estrutura de arquivos aparecerá aqui.",
  ],
  [
    "Alterações",
    FolderOpen,
    "Nenhum projeto aberto",
    "Abra um projeto para revisar as execuções.",
  ],
  [
    "Atividade",
    Activity,
    "Sem atividade",
    "A atividade da conversa aparecerá aqui.",
  ],
] as const;

function Context({
  ws,
  target,
  hideChanges,
}: {
  ws: Workspace;
  target?: Target;
  hideChanges?: boolean;
}) {
  const [selected, select] = useState(target && !hideChanges ? 1 : 0);
  const index = hideChanges && selected === 1 ? 0 : selected;
  const [, Icon, title, subtitle] = contexts[index];
  return (
    <aside className="context">
      <header>{tr("Contexto")}</header>
      <div className="tabs">
        {contexts.map(([label], i) =>
          i === 1 && hideChanges ? null : (
            <button
              key={label}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              {tr(label)}
            </button>
          ),
        )}
      </div>
      {ws.current && index === 1 ? (
        <Changes project={ws.current.id} target={target} />
      ) : ws.current && index === 2 ? (
        <SessionActivity key={ws.current.id} project={ws.current.id} />
      ) : ws.current ? (
        <Explorer key={ws.current.id} ws={ws} />
      ) : (
        <div className="empty">
          <Icon size={32} strokeWidth={1.35} />
          <strong>{tr(title)}</strong>
          <p>{tr(subtitle)}</p>
        </div>
      )}
    </aside>
  );
}
function Resize({
  side,
  panel,
  save,
}: {
  side: "left" | "right";
  panel: Panel;
  save: (p: Panel) => void;
}) {
  const clamp = (width: number) =>
    save({ ...panel, width: Math.max(190, Math.min(360, Math.round(width))) });
  const direction = side === "left" ? 1 : -1;
  return (
    <div
      role="separator"
      aria-label={side === "left" ? tr("Navegação") : tr("Contexto")}
      aria-orientation="vertical"
      aria-valuenow={panel.width}
      aria-valuemin={190}
      aria-valuemax={360}
      tabIndex={0}
      className={"resize " + side}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight")
          clamp(panel.width + direction * (e.key === "ArrowLeft" ? -10 : 10));
      }}
      onPointerDown={(e) => {
        const start = e.clientX;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        el.onpointermove = (event) =>
          clamp(panel.width + direction * (event.clientX - start));
        el.onlostpointercapture = () => {
          el.onpointermove = null;
        };
      }}
    />
  );
}
function Appearance({
  prefs,
  update,
}: {
  prefs: Preferences;
  update: (p: Partial<Preferences>) => void;
}) {
  return (
    <>
      <h1>{tr("Configurações")}</h1>
      <p>{tr("Personalize a aparência do BÓRAX.")}</p>
      <h2>{tr("Tema")}</h2>
      <div className="choices">
        {(
          [
            ["system", tr("Sistema"), Monitor],
            ["light", tr("Claro"), Sun],
            ["dark", tr("Escuro"), Moon],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            aria-pressed={prefs.theme === key}
            onClick={() => update({ theme: key })}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      <h2>{tr("Idioma")}</h2>
      <p>
        {tr(
          "Automático segue o idioma do sistema. Conversas, tarefas e respostas dos agentes não são traduzidas.",
        )}
      </p>
      <div className="choices" role="group" aria-label={tr("Idioma")}>
        {(
          [
            [undefined, tr("Automático"), undefined],
            ["pt", "Português", "pt-BR"],
            ["en", "English", "en"],
          ] as const
        ).map(([value, label, lang]) => (
          <button
            key={label}
            lang={lang}
            aria-pressed={prefs.language === value}
            onClick={() => update({ language: value })}
          >
            <Languages />
            {label}
          </button>
        ))}
      </div>
      <h2>{tr("Contexto")}</h2>
      <SettingsSwitch
        label={tr("Mostrar Alterações")}
        detail={tr(
          "Exibe a aba no painel lateral e o atalho no chat. O histórico continua sendo registrado localmente.",
        )}
        on={!prefs.hideChanges}
        change={(visible) => update({ hideChanges: !visible })}
      />
      <h2>{tr("Mascote")}</h2>
      <SettingsSwitch
        label={tr("Mostrar o Bori no Início e no chat")}
        on={!prefs.hideBori}
        change={(visible) => update({ hideBori: !visible })}
      />
      <h2>{tr("Notificações")}</h2>
      <p>
        {tr(
          "Avisos do sistema quando o BÓRAX está em segundo plano. Mostram só o nome da conversa; clicar volta para ela.",
        )}
      </p>
      {(
        [
          [
            "approvals",
            tr("Aprovações e perguntas"),
            tr("Também conta os pedidos no ícone do app."),
          ],
          ["done", tr("Respostas concluídas"), undefined],
          ["failed", tr("Falhas na execução"), undefined],
        ] as const
      ).map(([key, label, detail]) => (
        <SettingsSwitch
          key={key}
          label={label}
          detail={detail}
          on={prefs.notifications?.[key] ?? true}
          change={(on) =>
            update({ notifications: { ...prefs.notifications, [key]: on } })
          }
        />
      ))}
      <h2>{tr("Agentes")}</h2>
      <SettingsSwitch
        label={tr("Usar chaves de API exportadas no shell")}
        detail={tr(
          "Repassa ANTHROPIC_API_KEY e OPENAI_API_KEY do seu perfil aos agentes, só em memória. O BÓRAX não grava nem exibe as chaves.",
        )}
        on={!prefs.ignoreShellKeys}
        change={(enabled) => {
          update({ ignoreShellKeys: !enabled });
          setTimeout(() => void refreshAgents(true), 300);
        }}
      />
    </>
  );
}
function IconButton({
  icon: Icon,
  label,
  click,
}: {
  icon: LucideIcon;
  label: string;
  click: () => void;
}) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={click}>
      <Icon />
    </button>
  );
}
export function App() {
  useLanguage();
  const { prefs, update, error } = usePreferences();

  const voice = useVoice(!!prefs);
  const [taskPanel, setTaskPanel] = useState<HTMLDivElement | null>(null);
  const [chatPositions] = useState(() => new Map<number, ChatPosition>());
  const [chatTabs] = useState(() => new Map<number, ChatTabsState>());
  const [page, setPage] = useState<Page>("Início");
  // Abrir um projeto mostra a página dele (ADR 095); o menu mostra a lista.
  const [overview, setOverview] = useState(false);
  const ws = useProjects(!!prefs, () => {
    setPage("Projetos");
    setOverview(true);
    if (prefs && !prefs.right.visible)
      update({ right: { ...prefs.right, visible: true } });
  });
  const { leave } = ws;
  useConnectionStartup(ws.current?.id);
  const jira = useJiraAvailability(ws.current?.id, page === "Tarefas");
  const startupWarning = useMcpStartup(!!prefs && ws.restored);
  useEffect(() => {
    const project = ws.current?.id;
    if (project)
      void syncJira(project).catch(() => {
        /* A Central mostra o estado ao abrir. */
      });
  }, [ws.current?.id, ws.activation]);
  const go = (target: Page) => leave(() => setPage(target));
  const [review, openReview] = useState<{
    activation: number;
    seq: number;
    target: Target;
  }>();
  const [labOpened, openLab] = useState(false);
  const [opened, openTerminal] = useState(false);
  const [dockerPanel, setDockerPanel] = useState<HTMLDivElement | null>(null);
  const [lab, setLab] = useState<Settings>(labDefaults);
  const changeLab = (patch: Partial<Settings>) =>
    setLab((current) => ({ ...current, ...patch }));
  const agentRows = useAgents(!!prefs).rows;
  const anyReady = !!agentRows?.some(isReady);
  const agentDot = !agentRows?.length
    ? "checking"
    : anyReady
      ? agentRows.some((r) => stateOf(r) !== "ready")
        ? "partial"
        : "ready"
      : "missing";
  // Mantém o cartão até o usuário fechar, para mostrar a conclusão.
  const [setupOpen, keepSetup] = useState(false);
  useEffect(() => {
    if (agentRows?.length && !anyReady) keepSetup(true);
  }, [agentRows, anyReady]);
  // Notificação clicada: abre a conversa avisada, trocando de projeto se preciso (ADR 107).
  const [chatOpen, bumpChatOpen] = useState(0);
  const latest = useRef(ws);
  latest.current = ws;
  useEffect(() => {
    const off = listen<{
      project: number;
      session: number;
      agent: ChatPosition["agent"];
    }>("notification-open", ({ payload }) => {
      const show = () => {
        chatPositions.set(payload.project, {
          session: payload.session,
          agent: payload.agent,
        });
        bumpChatOpen((n) => n + 1);
        setPage("Conversas");
      };
      const ws = latest.current;
      ws.leave(() =>
        ws.current?.id === payload.project
          ? show()
          : void ws.open(payload.project, show),
      );
    });
    return () => void off.then((stop) => stop());
  }, [chatPositions]);
  useEffect(() => {
    const open = () => leave(() => setPage("Agentes"));
    window.addEventListener("borax:open-agents", open);
    return () => window.removeEventListener("borax:open-agents", open);
  }, [leave]);
  const [gitRequest, requestGit] = useState<GitRequest>();
  function navigate(label: Page) {
    if (label === "Versionamento Git") requestGit(undefined);
    if (label === "Device Lab") openLab(true);
    if (label === "Terminal") openTerminal(true);
    if (label === "Projetos")
      ws.list(() => {
        setOverview(false);
        setPage("Projetos");
      });
    else go(label);
  }
  if (!prefs)
    return (
      <div className="opening" role="status">
        <img src={mark} width="32" alt="" />
        {error || tr("Abrindo BÓRAX…")}
      </div>
    );
  const { left, right } = prefs;
  const readingActions = ws.current
    ? { openFile: (path: string) => ws.show(path) }
    : {};
  function agentDotTitle() {
    return agentDot === "missing"
      ? tr("Nenhum agente pronto")
      : agentDot === "checking"
        ? tr("Verificando agentes")
        : tr("Agente pronto");
  }
  // Menu recolhido: só os ícones, com o nome na dica (ADR 106).
  function railItem(label: Page) {
    const Icon = pages[label];
    return (
      <button
        key={label}
        aria-label={tr(label)}
        aria-current={label === page ? "page" : undefined}
        onClick={() => navigate(label)}
      >
        <Icon aria-hidden="true" />
        {label === "Agentes" && (
          <span className="agentDot" data-state={agentDot} aria-hidden="true" />
        )}
      </button>
    );
  }
  function navItem(label: Page) {
    const Icon = pages[label];
    return (
      <div key={label}>
        <button
          aria-current={label === page ? "page" : undefined}
          onClick={() => navigate(label)}
        >
          <Icon />
          {tr(label)}
          {label === "Agentes" && (
            <span
              className="agentDot"
              data-state={agentDot}
              aria-hidden="true"
              title={agentDotTitle()}
            />
          )}
        </button>
        {label === "Agentes" && <ProjectNavigation ws={ws} />}
      </div>
    );
  }
  const style = {
    "--left": left.visible ? left.width + "px" : "56px",
    "--right": right.visible ? right.width + "px" : "0px",
  } as CSSProperties;
  return (
    <div className="studio" data-theme={prefs.theme} style={style}>
      <ReadingActionsContext.Provider value={readingActions}>
        <PageChecker />
        {!left.visible && (
          <aside className="sidebar rail" aria-label={tr("Navegação")}>
            <header>
              <img src={mark} width="24" alt="BÓRAX" />
            </header>
            <nav data-tip-side="right">
              <div className="navScroll">
                {railItem("Início")}
                {groups.map(({ id, title, items }) => (
                  <div key={id} role="group" aria-label={tr(title)}>
                    {items.map(railItem)}
                  </div>
                ))}
              </div>
              <div className="settingsLink">{railItem("Configurações")}</div>
            </nav>
          </aside>
        )}
        {left.visible && (
          <aside className="sidebar">
            <header>
              <img src={mark} width="29" alt="" />
              {"BÓRAX"}
            </header>
            <nav>
              <div className="navScroll">
                {navItem("Início")}
                {groups.map(({ id, title, items }) => {
                  const closed = prefs.collapsed?.[id] ?? false;
                  return (
                    <div key={id} className="navGroup">
                      <button
                        className="navToggle"
                        aria-expanded={!closed}
                        aria-controls={"nav-" + id}
                        data-active={closed && items.includes(page)}
                        onClick={() =>
                          update({
                            collapsed: { ...prefs.collapsed, [id]: !closed },
                          })
                        }
                      >
                        {tr(title)}
                        <ChevronRight aria-hidden="true" />
                      </button>
                      <div id={"nav-" + id} hidden={closed}>
                        {items.map(navItem)}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="settingsLink">{navItem("Configurações")}</div>
            </nav>
            <Resize
              side="left"
              panel={left}
              save={(left) => update({ left })}
            />
          </aside>
        )}
        <main>
          <header>
            <IconButton
              icon={PanelLeft}
              label={
                left.visible ? tr("Ocultar navegação") : tr("Mostrar navegação")
              }
              click={() =>
                update({ left: { ...left, visible: !left.visible } })
              }
            />
            {tr(page)}
            <UpdateControl />
            <VoiceControl
              voice={voice}
              openSettings={() => navigate("Configurações")}
            />
            <IconButton
              icon={PanelRight}
              label={
                right.visible ? tr("Ocultar contexto") : tr("Mostrar contexto")
              }
              click={() =>
                update({ right: { ...right, visible: !right.visible } })
              }
            />
          </header>
          {error && <div role="alert">{trm(error)}</div>}
          {ws.error && (
            <div role="alert" className="actions">
              {ws.error}
              <CloseButton label={tr("Fechar aviso")} onClick={ws.dismiss} />
            </div>
          )}
          {opened && (
            <Suspense fallback={<p>{tr("Abrindo terminal…")}</p>}>
              <TerminalPanel
                current={ws.current}
                showProjects={() => navigate("Projetos")}
                visible={page === "Terminal"}
              />
            </Suspense>
          )}
          {labOpened && (
            <section hidden={page !== "Device Lab"} className="labPage">
              <DeviceLab
                key={ws.current?.id}
                projectName={ws.current?.name}
                visible={page === "Device Lab"}
                settings={lab}
                change={changeLab}
                project={ws.current?.id}
              />
            </section>
          )}
          <section hidden={page !== "Docker Monitor"}>
            <DockerMonitor
              visible={page === "Docker Monitor"}
              panel={dockerPanel}
            />
          </section>
          {page !== "Terminal" &&
            page !== "Device Lab" &&
            page !== "Docker Monitor" && (
              <section
                key={page + ws.file}
                className={
                  page === "Conversas" && ws.current ? "chatStage" : undefined
                }
              >
                {page === "MCP Plugins" ? (
                  <McpManager
                    profile={prefs.mcpProfile}
                    saveProfile={(mcpProfile) => update({ mcpProfile })}
                    projects={ws.projects}
                    current={ws.current?.id}
                  />
                ) : page === "Versionamento Git" ? (
                  ws.current ? (
                    <GitPage
                      key={ws.current.id + ":" + gitRequest?.seq}
                      project={ws.current}
                      preferred={prefs.models?.agent ?? "claude"}
                      request={gitRequest}
                      revision={ws.fileRevision}
                      chat={(position) => {
                        chatPositions.set(ws.current!.id, position);
                        go("Conversas");
                      }}
                    />
                  ) : (
                    <ChooseProject projects={() => go("Projetos")} />
                  )
                ) : page === "Tarefas" ? (
                  ws.current ? (
                    <Tasks
                      jira={jira}
                      key={ws.current.id}
                      project={ws.current}
                      panel={taskPanel}
                      preferred={prefs.models?.agent ?? "claude"}
                      open={(position) => {
                        chatPositions.set(ws.current!.id, position);
                        go("Conversas");
                      }}
                      git={(query) => {
                        requestGit((last) => ({
                          query,
                          seq: (last?.seq ?? 0) + 1,
                        }));
                        go("Versionamento Git");
                      }}
                    />
                  ) : (
                    <ChooseProject tasks projects={() => go("Projetos")} />
                  )
                ) : page === "Conversas" ? (
                  ws.current ? (
                    <OpenChanges.Provider
                      value={
                        prefs.hideChanges
                          ? null
                          : (target) => {
                              openReview((prev) => ({
                                activation: ws.activation,
                                seq: (prev?.seq ?? 0) + 1,
                                target,
                              }));
                              if (!right.visible)
                                update({ right: { ...right, visible: true } });
                            }
                      }
                    >
                      <ChatTabs
                        store={chatTabs}
                        positions={chatPositions}
                        prefs={prefs}
                        update={update}
                        key={ws.current.id + ":" + chatOpen}
                        project={ws.current}
                        openConnections={() => navigate("MCP Plugins")}
                      />
                    </OpenChanges.Provider>
                  ) : (
                    <ChooseProject projects={() => go("Projetos")} />
                  )
                ) : page === "Projetos" && ws.file && ws.current ? (
                  <Preview key={ws.current.id + ":" + ws.file} ws={ws} />
                ) : (
                  <article
                    className={
                      page === "Projetos" && overview && ws.current
                        ? "wide"
                        : undefined
                    }
                  >
                    {page === "Início" ? (
                      <>
                        <div className="boriLandscape">
                          <Valley />
                          {!prefs.hideBori && <Bori pose="welcome" />}
                        </div>
                        {startupWarning && <p role="alert">{startupWarning}</p>}
                        <h1>{tr("Seja bem-vindo ao BÓRAX")}</h1>
                        <p>
                          {tr(
                            "Seu espaço para organizar projetos e conversas com agentes de programação.",
                          )}
                        </p>
                        {setupOpen && (
                          <AgentSetup
                            compact
                            onClose={
                              anyReady ? () => keepSetup(false) : undefined
                            }
                          />
                        )}
                        <Home
                          ws={ws}
                          agent={prefs.models?.agent ?? "claude"}
                          chat={(project, position) => {
                            chatPositions.set(project, position);
                            go("Conversas");
                          }}
                          tasks={() => go("Tarefas")}
                          projects={() => go("Projetos")}
                        />
                      </>
                    ) : page === "Projetos" && overview && ws.current ? (
                      <ProjectOverview
                        key={ws.current.id + ":" + ws.activation}
                        project={ws.current}
                        agent={prefs.models?.agent ?? "claude"}
                        chat={(position) => {
                          chatPositions.set(ws.current!.id, position);
                          go("Conversas");
                        }}
                        tasks={() => go("Tarefas")}
                        list={() => navigate("Projetos")}
                      />
                    ) : page === "Projetos" ? (
                      <>
                        <Projects ws={ws} chat={() => go("Conversas")} />
                        {ws.current && (
                          <button
                            className="action"
                            onClick={() => navigate("MCP Plugins")}
                          >
                            {tr("MCP Servers · {0}", ws.current.name)}
                          </button>
                        )}
                      </>
                    ) : page === "Configurações" ? (
                      <>
                        <Appearance prefs={prefs} update={update} />
                        <VoiceSettingsSection voice={voice} />
                      </>
                    ) : (
                      <Agents />
                    )}
                  </article>
                )}
              </section>
            )}
        </main>
        {right.visible && (
          <div className="rightPanel">
            <Resize
              side="right"
              panel={right}
              save={(right) => update({ right })}
            />
            {page === "Docker Monitor" ? (
              <div className="context" ref={setDockerPanel} />
            ) : page === "Tarefas" && ws.current ? (
              <div className="context" ref={setTaskPanel} />
            ) : page === "Device Lab" ? (
              <SettingsPanel settings={lab} change={changeLab} />
            ) : (
              <Context
                hideChanges={prefs.hideChanges}
                key={ws.activation + ":" + review?.seq}
                ws={ws}
                target={
                  review?.activation === ws.activation
                    ? review.target
                    : undefined
                }
              />
            )}
          </div>
        )}
        <footer>
          <i className="statusMark" aria-hidden="true" /> {tr("Ambiente local")}{" "}
          <span>{tr("BÓRAX · v{0}", version)}</span>
        </footer>
      </ReadingActionsContext.Provider>
    </div>
  );
}
