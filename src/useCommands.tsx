import { tr, trm } from "./i18n";
import { Review, useChatMcp, useMcpPrompt } from "./mcp/ChatMcp";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useId, useState, type KeyboardEvent } from "react";

export function useCommands(
  project: number,
  subdir: string,
  agent: "claude" | "codex",
  session: number,
  prompt: string,
  setPrompt: (value: string) => void,
  resumable: boolean,
  locked: boolean,
) {
  const id = useId();
  const scope = JSON.stringify([project, subdir, agent, session]);
  const [catalog, save] = useState<{
    scope: string;
    names: string[];
    failed?: boolean;
  }>();
  const [index, highlight] = useState(0);
  const [dismissed, dismiss] = useState(false);
  const token =
    prompt.match(/^\/[\w.:-]*$/)?.[0] ??
    prompt.match(/(?:^|\s)(@[^\s]*)$/)?.[1] ??
    (agent === "codex"
      ? prompt.match(/(?:^|\s)(\$[\w.:-]*)$/)?.[1]
      : undefined);
  const remote =
    !!token &&
    !token.startsWith("@") &&
    token !== "/clear" &&
    token !== "/compact" &&
    (agent === "claude" || token.startsWith("$"));
  const current = catalog?.scope === scope ? catalog : undefined;
  useEffect(() => {
    if (!remote || current) return;
    let live = true;
    invoke<string[]>("agent_commands", { project, subdir, agent })
      .then((names) => {
        if (live) save({ scope, names: names ?? [] });
      })
      .catch(() => {
        if (live) save({ scope, names: [], failed: true });
      });
    return () => {
      live = false;
    };
  }, [remote, current, scope, agent, project, subdir]);
  useEffect(() => {
    highlight(0);
    dismiss(false);
  }, [prompt, scope]);
  const skill = useMcpPrompt(scope, project, agent, locked);
  const mcp = useChatMcp(project, agent, scope, token);
  const [picked, choose] = useState<{
    label: string;
    scope: string;
    prompt: string;
  }>();
  const review =
    picked?.scope === scope && picked.prompt === prompt
      ? mcp.choices.get(picked.label)
      : undefined;
  const clear = () => {
    choose(undefined);
    dismiss(true);
  };
  const names =
    token && !dismissed
      ? [
          ...[
            "/clear",
            ...(resumable ? ["/compact"] : []),
            ...(current?.names ?? []).filter(
              (n) => n !== "/compact" && n !== "/clear",
            ),
          ].filter((n) => n.toLowerCase().startsWith(token.toLowerCase())),
          ...mcp.choices.keys(),
        ]
      : [];
  const selected = index < names.length ? index : 0;
  function pick(name: string) {
    if (!token) return;
    const item = mcp.choices.get(name);
    if (item?.kind === "prompts") {
      skill.pick(item);
      setPrompt("");
      return;
    }
    if (item) {
      choose({ label: name, scope, prompt });
      return;
    }
    setPrompt(prompt.slice(0, -token.length) + name + " ");
  }
  function handle(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (review) {
      if (e.key === "Escape") clear();
      if (e.key === "Enter") e.preventDefault();
      return e.key === "Escape" || e.key === "Enter";
    }
    if (
      !token ||
      dismissed ||
      e.nativeEvent.isComposing ||
      e.shiftKey ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return false;
    if (e.currentTarget.selectionStart !== prompt.length && e.key !== "Escape")
      return false;
    if (e.key === "Escape") dismiss(true);
    else if (token === "$" && !names.length && e.key === "Enter") {
      e.preventDefault();
      return true;
    } else if (!names.length) return false;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next =
        (selected + (e.key === "ArrowDown" ? 1 : -1) + names.length) %
        names.length;
      highlight(next);
      document
        .getElementById(id + next)
        ?.scrollIntoView?.({ block: "nearest" });
    } else if (
      e.key === "Tab" ||
      (e.key === "Enter" && names[selected] !== token)
    )
      pick(names[selected]);
    else return false;
    e.preventDefault();
    return true;
  }
  const notice =
    remote &&
    !dismissed &&
    (!current
      ? tr("Buscando comandos…")
      : current.failed
        ? tr("Sugestões indisponíveis. Digite o comando completo.")
        : !names.length && token === "$"
          ? tr("Nenhuma skill disponível.")
          : "");
  const menu = review ? (
    <Review
      key={picked?.label}
      item={review}
      agent={agent}
      project={project}
      close={clear}
      insert={(value) => {
        setPrompt(
          prompt.slice(0, -token!.length) +
            "[MCP · " +
            review.server +
            " · " +
            review.key +
            "]\n" +
            value,
        );
        clear();
      }}
    />
  ) : names.length > 0 || notice ? (
    <div className="commandMenu">
      {names.length > 0 && (
        <div id={id} role="listbox" aria-label={tr("Comandos e skills")}>
          {names.map((name, i) => (
            <button
              type="button"
              tabIndex={-1}
              role="option"
              id={id + i}
              key={name}
              aria-selected={i === selected}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(name)}
            >
              <code>{name}</code>
              <small>
                {mcp.choices.has(name)
                  ? "MCP"
                  : name === "/clear"
                    ? tr("Nova conversa · mantém o histórico")
                    : name === "/compact"
                      ? tr("Compactar contexto")
                      : name.startsWith("$")
                        ? tr("Skill")
                        : "Claude Code"}
              </small>
            </button>
          ))}
        </div>
      )}
      {notice && <small role="status">{trm(notice)}</small>}
    </div>
  ) : null;
  return {
    skill,
    reviewing: !!review,
    menu:
      menu ??
      (mcp.available.length ? (
        <details className="mcpAvailable">
          <summary>
            {tr(
              "MCP · {0} autorizadas · / prompts · @ recursos",
              mcp.available.length,
            )}
          </summary>
          {mcp.available
            .filter((x) => x.kind === "tools")
            .map((t) => (
              <div key={t.id + t.key}>
                {tr("{0} · {1} · ferramenta autorizada", t.server, t.name)}
              </div>
            ))}
        </details>
      ) : mcp.error && token ? (
        <small>{tr("Catálogo MCP indisponível.")}</small>
      ) : null),
    handle,
    refresh: () => save(undefined),
    aria: names.length
      ? {
          "aria-controls": id,
          "aria-activedescendant": id + selected,
          "aria-autocomplete": "list" as const,
        }
      : {},
  };
}
