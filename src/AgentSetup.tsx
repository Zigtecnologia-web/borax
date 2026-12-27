import { lazy, Suspense, useRef, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bot, Check, RefreshCw, TriangleAlert, X } from "lucide-react";
import {
  actionLabels,
  agentNames,
  nextAction,
  refreshAgents,
  verifyLogin,
  stateOf,
  useAgents,
  type AgentId,
  type Availability,
  type SetupAction,
} from "./agentStatus";

const SetupConsole = lazy(() => import("./SetupConsole"));

const requirements: Record<AgentId, string> = {
  claude:
    "Precisa de uma conta Claude Pro, Max, Team ou Enterprise, ou de uma chave da API Anthropic.",
  codex:
    "Precisa de uma conta ChatGPT Plus, Pro, Business, Edu ou Enterprise, ou de uma chave da API OpenAI.",
};
const plans: Record<AgentId, string> = {
  claude: "https://claude.com/pricing",
  codex: "https://chatgpt.com/pricing",
};

export function describe(row?: Availability): string {
  const version = row?.version ? ` · ${row.version}` : "";
  switch (stateOf(row)) {
    case undefined:
      return "Verificando…";
    case "missing":
      return "Não instalado";
    case "needs_node":
      return "Instalado pelo npm, mas o Node não foi encontrado";
    case "outdated":
      return `Versão incompatível com o BÓRAX${version}`;
    case "login":
      return `Instalado${version} · entre com sua conta`;
    case "ready":
      return `Pronto${version}${row?.auth_source ? " · " + row.auth_source : ""}`;
    default:
      return "Não foi possível verificar";
  }
}
function hint(agent: AgentId, row?: Availability): string | undefined {
  switch (stateOf(row)) {
    case "missing":
    case "needs_node":
      return `${requirements[agent]} O instalador oficial não precisa de Node.`;
    case "login":
      return "O navegador abrirá para você entrar. Depois, volte ao BÓRAX.";
    case "outdated":
      return "A atualização usa o comando oficial do próprio CLI.";
    case "unknown":
      return "O CLI demorou a responder. Tente de novo em instantes.";
    default:
      return undefined;
  }
}
function commandFor(row: Availability | undefined, action: SetupAction) {
  return row?.commands?.[action] ?? "";
}

type Job = {
  agent: AgentId;
  action: SetupAction;
  phase: "confirm" | "running" | "done";
  error?: string;
};

export function AgentSetup({
  compact = false,
  onClose,
  reconnect,
  onConnected,
}: {
  reconnect?: AgentId;
  onConnected?: () => void;
  compact?: boolean;
  onClose?: () => void;
}) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const { rows, error, checking, recheck, lastFailure } = useAgents();
  const [job, setJob] = useState<Job | undefined>(
    reconnect
      ? { agent: reconnect, action: "login", phase: "confirm" }
      : undefined,
  );
  const order: AgentId[] = reconnect ? [reconnect] : ["claude", "codex"];
  const close = () => (reconnect ? onClose?.() : setJob(undefined));
  const finish = async (failure?: string) => {
    if (!job) return;
    if (job.action === "login" && !failure) {
      if (!(await verifyLogin(job.agent)))
        failure =
          "Não foi possível confirmar o login. Verifique sua conta e tente novamente.";
      else if (alive.current && onConnected) {
        onConnected();
        return;
      }
    } else if (!failure) void refreshAgents(true);
    setJob((j) => (j === job ? { ...j, phase: "done", error: failure } : j));
  };
  return (
    <section className={compact ? "agentSetup compact" : "agentSetup"}>
      {compact && (
        <div className="setupHeader">
          <span>
            <h2>
              {onClose ? "Agente conectado" : "Conecte um agente para começar"}
            </h2>
            <p className="setupLead">
              {onClose
                ? "Abra uma pasta para conversar. Você pode conectar o outro agente depois."
                : "Um agente basta. Você pode conectar o outro depois."}
            </p>
          </span>
          {onClose && (
            <button
              className="icon"
              aria-label="Fechar"
              title="Fechar"
              onClick={onClose}
            >
              <X />
            </button>
          )}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {order.map((agent) => {
        const row = rows?.find((r) => r.agent === agent);
        const state = stateOf(row);
        const action = nextAction(row);
        const mine = job?.agent === agent ? job : undefined;
        const text = hint(agent, row);
        const failure = lastFailure?.[agent];
        return (
          <div
            className="setupCard"
            key={agent}
            data-state={state ?? "checking"}
          >
            {!reconnect && (
              <div className="row">
                <span className="tile">
                  {state === "ready" ? <Check /> : <Bot />}
                </span>
                <span>
                  <strong>{agentNames[agent]}</strong>
                  <small>
                    {failure && !failure.resolved && state === "ready"
                      ? failure.reason === "revoked"
                        ? "Acesso revogado na última tentativa"
                        : "Login necessário na última tentativa"
                      : describe(row)}
                  </small>
                </span>
                {!mine && action && (
                  <button
                    className="action primary"
                    disabled={!!job && job.phase !== "done"}
                    onClick={() => setJob({ agent, action, phase: "confirm" })}
                  >
                    {actionLabels[action]}
                  </button>
                )}
                {!mine && state === "unknown" && (
                  <button
                    className="action"
                    disabled={checking}
                    onClick={recheck}
                  >
                    <RefreshCw />
                    Tentar de novo
                  </button>
                )}
                {!mine && state === "ready" && row?.update_recommended && (
                  <button
                    className="action"
                    disabled={!!job && job.phase !== "done"}
                    title={`Testado com a versão ${row.verified}`}
                    onClick={() =>
                      setJob({ agent, action: "update", phase: "confirm" })
                    }
                  >
                    Atualizar
                  </button>
                )}
              </div>
            )}
            {!compact &&
              !mine &&
              (state === "ready" || state === "unknown") &&
              row?.commands?.login && (
                <button
                  className="link"
                  disabled={!!job && job.phase !== "done"}
                  onClick={() =>
                    setJob({ agent, action: "login", phase: "confirm" })
                  }
                >
                  Entrar novamente
                </button>
              )}
            {!mine && text && <p className="setupHint">{text}</p>}
            {!mine && state === "ready" && row?.update_recommended && (
              <p className="setupHint">
                Atualização recomendada. O BÓRAX foi verificado com a versão{" "}
                {row.verified}.
              </p>
            )}
            {!mine && (state === "missing" || state === "needs_node") && (
              <button
                className="link"
                onClick={() =>
                  void invoke("open_link", { href: plans[agent] }).catch(
                    () => {},
                  )
                }
              >
                Ver planos
              </button>
            )}
            {!compact && !mine && !!row?.alternatives?.length && (
              <p className="setupHint">
                Em uso: {row.path}. Outras cópias encontradas:{" "}
                {row.alternatives.join(", ")}.
              </p>
            )}
            {mine?.phase === "confirm" && (
              <div className="setupConfirm">
                <p>
                  {mine.action === "login"
                    ? `O ${agentNames[agent]} abrirá o navegador. Entre com a mesma conta para retomar a conversa e volte ao BÓRAX.`
                    : "O BÓRAX vai executar o comando oficial abaixo no seu usuário."}
                </p>
                <code>{commandFor(row, mine.action)}</code>
                <div className="actions">
                  <button
                    className="action primary"
                    disabled={!commandFor(row, mine.action)}
                    onClick={() => setJob({ ...mine, phase: "running" })}
                  >
                    {actionLabels[mine.action]} agora
                  </button>
                  <button className="action" onClick={close}>
                    Cancelar
                  </button>
                </div>
              </div>
            )}
            {mine && mine.phase !== "confirm" && (
              <div className="setupRun">
                {mine.action === "login" && mine.phase === "running" && (
                  <span role="status">
                    {checking
                      ? "Verificando conta…"
                      : "Aguardando login no navegador…"}
                  </span>
                )}
                <Suspense fallback={<div role="status">Abrindo…</div>}>
                  <SetupConsole
                    agent={agent}
                    action={mine.action}
                    onEnd={finish}
                  />
                </Suspense>
                {mine.phase === "running" && (
                  <button className="action" onClick={close}>
                    Cancelar
                  </button>
                )}
                {mine.phase === "done" && (
                  <div className="setupResult" role="status">
                    {mine.error ? (
                      <span role="alert">{mine.error}</span>
                    ) : checking ? (
                      "Verificando…"
                    ) : state === "ready" ? (
                      <>
                        <Check /> {agentNames[agent]} pronto para conversar.
                      </>
                    ) : (
                      <>
                        <TriangleAlert /> {describe(row)}. Confira a saída
                        acima.
                      </>
                    )}
                    <button className="action" onClick={close}>
                      <X />
                      Fechar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {!compact && !reconnect && (
        <button className="action" disabled={checking} onClick={recheck}>
          <RefreshCw />
          {checking ? "Verificando…" : "Verificar novamente"}
        </button>
      )}
    </section>
  );
}
