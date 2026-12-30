import { tr } from "../i18n";
import { useState } from "react";
import { groups, kinds, type Server } from "./McpManager";
import type { Link } from "./Access";
import type { Project } from "../workspace";
export function Explorer({
  rows,
  links,
  projects,
  select,
}: {
  rows: Server[];
  links: Link[];
  projects: Project[];
  select: (id: number, kind: (typeof groups)[number]) => void;
}) {
  const [query, search] = useState("");
  const [source, filter] = useState(0);
  const [kind, set] = useState("");
  const [project, scope] = useState(0);
  const [status, state] = useState("");
  const visible = rows.filter(
    (s) =>
      (!source || s.id === source) &&
      (!project ||
        links.some((l) => l.project === project && l.server === s.id)) &&
      (!status || (status === "connected") === (s.live.status === "connected")),
  );
  const items = visible.flatMap((server) =>
    groups
      .filter((k) => !kind || k === kind)
      .flatMap((k) =>
        (server.live.catalog?.[k] ?? [])
          .filter((i) =>
            [i.name, i.description, i.uri]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase()),
          )
          .map((item) => ({ server, item, k })),
      ),
  );
  return (
    <>
      <div className="mcpActions">
        <input
          aria-label={tr("Buscar capacidades")}
          placeholder={tr("Nome, descrição ou URI")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label={tr("Servidor")}
          onChange={(e) => filter(+e.target.value)}
        >
          <option value={0}>{tr("Todos os servidores")}</option>
          {rows.map((r) => (
            <option value={r.id} key={r.id}>
              {r.config.name}
            </option>
          ))}
        </select>
        <select
          aria-label={tr("Projeto")}
          onChange={(e) => scope(+e.target.value)}
        >
          <option value={0}>{tr("Todos os projetos")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label={tr("Tipo")} onChange={(e) => set(e.target.value)}>
          <option value="">{tr("Todos os tipos")}</option>
          {groups.map((k) => (
            <option key={k} value={k}>
              {tr(kinds[k])}
            </option>
          ))}
        </select>
        <select
          aria-label={tr("Estado")}
          onChange={(e) => state(e.target.value)}
        >
          <option value="">{tr("Todos os estados")}</option>
          <option value="connected">{tr("Conectados")}</option>
          <option value="offline">{tr("Indisponíveis")}</option>
        </select>
      </div>
      <p>
        {tr("{0} capacidades · {1} servidores", items.length, visible.length)}
      </p>
      {visible
        .filter((s) => !s.live.catalog)
        .map((s) => (
          <p key={s.id}>{tr("{0} · Catálogo indisponível", s.config.name)}</p>
        ))}
      {items.map(({ server, item, k }, i) => (
        <div key={i} className="mcpItem">
          <button onClick={() => select(server.id, k)}>
            {server.config.name} · {tr(kinds[k])} · {item.name}
          </button>
          <code>{item.uri}</code>
          {item.description}
        </div>
      ))}
    </>
  );
}
