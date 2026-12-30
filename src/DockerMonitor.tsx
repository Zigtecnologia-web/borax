import { tr, trm, locale, useLanguage } from "./i18n";
import { RefreshIcon } from "./RefreshIcon";
import { CloseButton } from "./CloseButton";
import { memo, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Play, Square } from "lucide-react";
import { duration, useDocker, type Container } from "./docker";
import "./docker.css";

const states: Record<string, string> = {
  running: "Em execução",
  exited: "Parado",
  created: "Criado",
  dead: "Falha",
  paused: "Pausado",
  restarting: "Reiniciando",
  removing: "Removendo",
};
const columns = { name: "Nome", state: "Estado", cpu: "CPU", bytes: "Memória" };
type Sort = keyof typeof columns;
const date = (s: string) =>
  !s || s.startsWith("0001") || !Number.isFinite(Date.parse(s))
    ? "—"
    : new Date(s).toLocaleString(locale());
function memory(bytes?: number) {
  if (bytes === undefined) return "—";
  const unit =
    bytes >= 2 ** 30 ? 3 : bytes >= 2 ** 20 ? 2 : bytes >= 1024 ? 1 : 0;
  return (
    (bytes / 1024 ** unit).toFixed(unit ? 2 : 0) +
    " " +
    ["B", "KiB", "MiB", "GiB"][unit]
  );
}
const cpu = (c: Container) => (c.usage ? c.usage.cpu.toFixed(2) + "%" : "—");
const stopped = (c: Container) =>
  ["exited", "dead", "created"].includes(c.state);
const problem = (c: Container) =>
  c.restarting ||
  c.state === "dead" ||
  (c.state === "exited" && c.exit !== 0) ||
  c.status.includes("(unhealthy)");
function State({ c }: { c: Container }) {
  return (
    <span
      className={problem(c) ? "dmWarn" : c.state === "running" ? "dmLive" : ""}
    >
      ● {tr(states[c.state] ?? c.state)}
    </span>
  );
}
function Details({
  c,
  context,
  time,
}: {
  c?: Container;
  context: string;
  time: number;
}) {
  const [copy, setCopy] = useState("Copiar ID");
  if (!c)
    return (
      <div className="dmDetails">
        <strong>{tr("Container")}</strong>
        <p>{tr("Selecione um container para ver os detalhes.")}</p>
      </div>
    );
  const image = c.image.split("@")[0],
    last = image.split("/").pop()!;
  const fields = {
    Imagem: c.image,
    Tag: last.includes(":") ? last.split(":").pop() : "—",
    Status: c.status,
    "Criado em": date(c.created),
    "Iniciado em": date(c.started),
    "Encerrado em": date(c.finished),
    [stopped(c) ? tr("Última execução") : tr("Tempo ativo")]: duration(c, time),
    Reinicialização: c.policy,
    Contexto: context,
    Projeto: c.project || tr("Sem projeto"),
    Serviço: [c.service, c.number].filter(Boolean).join(" · "),
    CPU: cpu(c),
    Memória: memory(c.usage?.bytes),
    "Limite configurado": c.limit
      ? memory(c.limit)
      : tr("Sem limite explícito"),
    "Uso do limite":
      c.limit && c.usage?.percent != null ? c.usage.percent + "%" : "—",
    Processos: c.usage?.pids,
    Portas: c.ports,
  };
  return (
    <div className="dmDetails">
      <strong>{c.name}</strong>
      <p>
        <State c={c} />
      </p>
      <button
        title={c.id}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(c.id);
            setCopy("Copiado");
          } catch {
            setCopy("Falha ao copiar");
          }
        }}
      >
        <Copy size={14} />
        <span>{c.id.slice(0, 12)}</span>
        <span>{tr(copy)}</span>
      </button>
      <dl>
        {Object.entries(fields).map(([key, value]) => (
          <div key={key}>
            <dt>{tr(key)}</dt>
            <dd>
              {value ?? "—"}
              {value === "" ? "—" : ""}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
const Row = memo(function Row({
  context,
  execute,
  disabled,
  c,
  elapsed,
  selected,
  choose,
}: {
  context: string;
  execute?: ReturnType<typeof useDocker>["execute"];
  disabled: boolean;
  c: Container;
  elapsed: string;
  selected: boolean;
  choose: (id: string) => void;
}) {
  useLanguage();
  const running = c.state === "running";
  const label = running ? tr("Parar") : tr("Iniciar");
  return (
    <tr aria-selected={selected} onClick={() => choose(c.id)}>
      <td>
        <button title={c.name}>{c.name}</button>
      </td>
      <td>
        <div className="dmState">
          <State c={c} />
          {execute &&
            (running || c.state === "exited" || c.state === "created") && (
              <button
                className="dmAction"
                disabled={disabled}
                aria-label={label + " " + c.name}
                onClick={(event) => {
                  event.stopPropagation();
                  void execute(
                    context,
                    { kind: running ? "stop" : "start", id: c.id },
                    c.name,
                  );
                }}
              >
                {running ? <Square size={12} /> : <Play size={12} />} {label}
              </button>
            )}
        </div>
      </td>
      <td>{cpu(c)}</td>
      <td>{memory(c.usage?.bytes)}</td>
      <td title={stopped(c) ? tr("Última execução") : tr("Tempo ativo")}>
        {elapsed}
      </td>
      <td title={c.image}>{c.image}</td>
      <td title={c.ports}>{c.ports || "—"}</td>
      <td>{date(c.created)}</td>
    </tr>
  );
});

export function DockerMonitor({
  panel,
  visible = true,
}: {
  visible?: boolean;
  panel: HTMLDivElement | null;
}) {
  const {
    data,
    error,
    updated,
    busy,
    refresh,
    progress,
    locked,
    execute,
    failure,
    dismiss,
  } = useDocker(visible);
  const [query, search] = useState(""),
    [filter, setFilter] = useState(""),
    [id, choose] = useState("");
  const [sort, order] = useState<Sort>("name"),
    [desc, reverse] = useState(false);
  if (!visible) return null;
  const all = data?.containers ?? [],
    time = updated?.getTime() ?? 0,
    context = data?.context ?? "";
  const rows = all
    .filter(
      (c) =>
        (!filter || c.state === filter) &&
        (c.name + " " + c.image)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const sign = desc ? -1 : 1;
      if (sort === "name" || sort === "state")
        return sign * a[sort].localeCompare(b[sort]);
      if (!a.usage || !b.usage) return Number(!!b.usage) - Number(!!a.usage);
      return sign * (a.usage[sort] - b.usage[sort]);
    });
  const selected = rows.find((c) => c.id === id);
  const details = (
    <Details key={selected?.id} c={selected} context={context} time={time} />
  );
  const connection = error
    ? error.offline
      ? tr("Desconectado")
      : tr("Erro")
    : data
      ? tr("Conectado")
      : tr("Conectando…");
  return (
    <div className="dm">
      <div className="dmBar">
        <h1>{tr("Docker Monitor")}</h1>
        {error?.runtime && (
          <button
            className="dmAction"
            disabled={locked}
            onClick={() => {
              if (error.runtime)
                void execute(
                  error.context,
                  { kind: "startEngine", runtime: error.runtime },
                  error.runtime,
                );
            }}
          >
            <Play size={15} /> {tr("Iniciar {0}", error.runtime)}
          </button>
        )}
        <button
          disabled={busy || !!progress}
          onClick={() => {
            dismiss();
            refresh();
          }}
        >
          <RefreshIcon size={15} spinning={busy} />
          {busy
            ? tr("Atualizando…")
            : error
              ? tr("Tentar novamente")
              : tr("Atualizar")}
        </button>
      </div>
      <div className="dmBar">
        <span className={error ? "dmWarn" : data ? "dmLive" : ""}>
          ● {connection}
        </span>
        <span>{error?.context || context}</span>
        {updated && (
          <span>
            {tr(
              "Última atualização · {0}",
              updated.toLocaleTimeString(locale()),
            )}
          </span>
        )}
      </div>
      {progress && <p role="status">{progress}</p>}
      {failure && (
        <div className="dmBar" role="alert">
          {trm(failure)}
          <CloseButton label={tr("Fechar aviso")} onClick={dismiss} />
        </div>
      )}
      {error && !progress && !failure && (
        <p role="alert">
          {trm(error.message)} {data && tr("Dados anteriores · {0}", context)}
        </p>
      )}
      {data && (
        <>
          <div className="dmBar dmSummary">
            {[
              [tr("Total"), all.length],
              [
                tr("Em execução"),
                all.filter((c) => c.state === "running").length,
              ],
              [tr("Parados"), all.filter(stopped).length],
              [tr("Falha / reinício"), all.filter(problem).length],
            ].map(([label, n]) => (
              <span key={label}>
                <b>{n}</b> {label}
              </span>
            ))}
          </div>
          {all.some((c) => c.state === "running" && !c.usage) && (
            <p role="status">
              {tr("Métricas indisponíveis para alguns containers.")}
            </p>
          )}
          {all.length === 0 ? (
            <p>{tr("Nenhum container neste contexto.")}</p>
          ) : (
            <>
              <div className="dmBar">
                <input
                  type="search"
                  aria-label={tr("Buscar por nome ou imagem")}
                  placeholder={tr("Buscar por nome ou imagem")}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label={tr("Filtrar estado")}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">{tr("Todos os estados")}</option>
                  {[...new Set([...all.map((c) => c.state), filter])]
                    .filter(Boolean)
                    .map((s) => (
                      <option key={s} value={s}>
                        {tr(states[s] ?? s)}
                      </option>
                    ))}
                </select>
              </div>
              {rows.length ? (
                <div className="dmList">
                  <table>
                    <thead>
                      <tr>
                        {(Object.keys(columns) as Sort[]).map((k) => (
                          <th
                            key={k}
                            aria-sort={
                              sort === k
                                ? desc
                                  ? "descending"
                                  : "ascending"
                                : "none"
                            }
                          >
                            <button
                              onClick={() => {
                                order(k);
                                reverse(
                                  k === sort
                                    ? !desc
                                    : k === "cpu" || k === "bytes",
                                );
                              }}
                            >
                              {tr(columns[k])}
                              {sort === k ? (desc ? " ↓" : " ↑") : ""}
                            </button>
                          </th>
                        ))}
                        <th>{tr("Tempo ativo / último")}</th>
                        <th>{tr("Imagem")}</th>
                        <th>{tr("Portas")}</th>
                        <th>{tr("Criado em")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((c) => (
                        <Row
                          key={c.id}
                          c={c}
                          selected={selected === c}
                          elapsed={duration(c, time)}
                          context={context}
                          execute={error ? undefined : execute}
                          disabled={locked}
                          choose={choose}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>{tr("Nenhum resultado para estes filtros.")}</p>
              )}
            </>
          )}
        </>
      )}
      {panel ? createPortal(details, panel) : selected && details}
    </div>
  );
}
