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
          aria-label="Buscar capacidades"
          placeholder="Nome, descrição ou URI"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="Servidor" onChange={(e) => filter(+e.target.value)}>
          <option value={0}>Todos os servidores</option>
          {rows.map((r) => (
            <option value={r.id} key={r.id}>
              {r.config.name}
            </option>
          ))}
        </select>
        <select aria-label="Projeto" onChange={(e) => scope(+e.target.value)}>
          <option value={0}>Todos os projetos</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="Tipo" onChange={(e) => set(e.target.value)}>
          <option value="">Todos os tipos</option>
          {groups.map((k) => (
            <option key={k} value={k}>
              {kinds[k]}
            </option>
          ))}
        </select>
        <select aria-label="Estado" onChange={(e) => state(e.target.value)}>
          <option value="">Todos os estados</option>
          <option value="connected">Conectados</option>
          <option value="offline">Indisponíveis</option>
        </select>
      </div>
      <p>
        {items.length} capacidades · {visible.length} servidores
      </p>
      {visible
        .filter((s) => !s.live.catalog)
        .map((s) => (
          <p key={s.id}>{s.config.name} · Catálogo indisponível</p>
        ))}
      {items.map(({ server, item, k }, i) => (
        <div key={i} className="mcpItem">
          <button onClick={() => select(server.id, k)}>
            {server.config.name} · {kinds[k]} · {item.name}
          </button>
          <code>{item.uri}</code>
          {item.description}
        </div>
      ))}
    </>
  );
}
