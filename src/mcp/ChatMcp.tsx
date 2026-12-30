import { tr, trm } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useState, useEffect } from "react";
type Choice = {
  id: number;
  server: string;
  kind: "prompts" | "resources" | "tools";
  key: string;
  name: string;
  schema?: unknown;
};
type Message = { role: string; content: { text?: string } };
export function useChatMcp(
  project: number,
  agent: string,
  scope: string,
  token: string | undefined,
) {
  const [items, set] = useState<{ scope: string; items: Choice[] }>();
  const [rev, update] = useState(0);
  const [error, fail] = useState(false);
  useEffect(() => {
    let gone = false;
    const sub = listen("mcp-change", () => {
      if (!gone) update((n) => n + 1);
    });
    return () => {
      gone = true;
      sub.then((fn) => fn()).catch(() => {});
    };
  }, []);
  useEffect(() => {
    let live = true;
    invoke<Choice[]>("mcp_chat", { project, agent })
      .then((data) => {
        if (live) {
          set({ scope, items: Array.isArray(data) ? data : [] });
          fail(false);
        }
      })
      .catch(() => {
        if (live) {
          set(undefined);
          fail(true);
        }
      });
    return () => {
      live = false;
    };
  }, [scope, project, agent, rev]);
  const available = scope === items?.scope ? items.items : [];
  const choices = new Map<string, Choice>();
  for (const item of available) {
    const prefix =
      item.kind === "prompts" ? "/" : item.kind === "resources" ? "@" : "";
    if (!prefix || !token?.startsWith(prefix)) continue;
    const query = token.slice(1).toLowerCase();
    if (
      ![item.name, item.key, item.server].some((value) =>
        value.toLowerCase().includes(query),
      )
    )
      continue;
    choices.set(
      prefix + (prefix === "@" ? item.key : item.name) + " · " + item.server,
      item,
    );
  }
  return { choices, error, available };
}
function argumentsFor(item: Choice) {
  return Array.isArray(item.schema)
    ? (item.schema as {
        name: string;
        required?: boolean;
        description?: string;
      }[])
    : [];
}

async function readItem(
  item: Choice,
  project: number,
  agent: string,
  args: Record<string, string>,
) {
  const data = await invoke<{
    messages?: Message[];
    contents?: { text?: string }[];
  }>("mcp_execute", {
    op: {
      id: item.id,
      kind: item.kind,
      key: item.key,
      agent,
      project,
      args,
    },
  });
  const parts =
    item.kind === "prompts"
      ? data.messages?.map(
          (m) =>
            m.content.text &&
            (data.messages!.length > 1 || m.role !== "user"
              ? "[" + m.role + "] "
              : "") + m.content.text,
        )
      : data.contents?.map((c) => c.text);
  if (!parts?.length || parts.some((s) => typeof s !== "string"))
    throw Error(tr("Conteúdo não textual. Consulte o Inspector."));
  const body = parts.join("\n\n");
  if (!body.trim()) throw Error(tr("Resposta vazia."));
  return body;
}

export function useMcpPrompt(
  scope: string,
  project: number,
  agent: string,
  locked: boolean,
) {
  const [selection, select] = useState<{
    scope: string;
    item: Choice;
    args: Record<string, string>;
    preview?: string;
  }>();
  const current = selection?.scope === scope ? selection : undefined;
  const [loading, load] = useState(false);
  const [preparing, prepareStatus] = useState(false);
  const [error, fail] = useState("");
  function clear() {
    select(undefined);
    fail("");
  }
  useEffect(clear, [scope]);
  const fields = current ? argumentsFor(current.item) : [];
  const missing = fields.some(
    (f) => f.required && !current?.args[f.name]?.trim(),
  );
  async function review() {
    if (!current) return;
    load(true);
    fail("");
    try {
      const preview = await readItem(
        current.item,
        project,
        agent,
        current.args,
      );
      select((old) => (old === current ? { ...current, preview } : old));
    } catch (err) {
      fail(trm(String(err)));
    } finally {
      load(false);
    }
  }
  async function prepare(message: string) {
    if (!current) return message;
    const { item, args, preview } = current;
    prepareStatus(true);
    const body = await readItem(item, project, agent, args).finally(() =>
      prepareStatus(false),
    );
    if (preview !== undefined && preview !== body) {
      select((old) => (old === current ? { ...current, preview: body } : old));
      throw Error(
        tr(
          "O servidor alterou as instruções. Revise a nova versão antes de enviar.",
        ),
      );
    }
    return tr(
      "Execute /{0} (MCP · {1})\n{2}\n\nInstruções do prompt MCP:\n{3}",
      item.key,
      item.server,
      message,
      body,
    );
  }
  return {
    active: !!current,
    blocked: loading || missing,
    prepare,
    clear,
    pick(item: Choice) {
      fail("");
      select({ scope, item, args: {} });
    },
    card: current && (
      <div className="commandMenu mcpReview">
        <strong>
          /{current.item.key} · {current.item.server}
        </strong>
        {preparing ? (
          <small role="status"> {tr("· Consultando o servidor…")}</small>
        ) : (
          <small>
            {" "}
            {tr("· Ao enviar, o agente receberá as instruções do MCP.")}
          </small>
        )}
        {fields.map((f) => (
          <label key={f.name}>
            {f.name} {f.required ? "*" : ""}
            <input
              disabled={locked || loading}
              placeholder={f.description}
              value={current.args[f.name] ?? ""}
              onChange={(e) =>
                select({
                  ...current,
                  preview: undefined,
                  args: { ...current.args, [f.name]: e.target.value },
                })
              }
            />
          </label>
        ))}
        {current.preview && <pre>{current.preview}</pre>}
        {!current.preview && (
          <button
            type="button"
            disabled={locked || loading || missing}
            onClick={review}
          >
            {loading ? tr("Consultando…") : tr("Revisar instruções")}
          </button>
        )}
        {error && <small role="alert">{trm(error)}</small>}
        <button type="button" disabled={locked || loading} onClick={clear}>
          {tr("Remover prompt")}
        </button>
      </div>
    ),
  };
}

export function Review({
  item,
  project,
  agent,
  insert,
  close,
}: {
  item: Choice;
  project: number;
  agent: string;
  insert: (s: string) => void;
  close: () => void;
}) {
  const [text, show] = useState("");
  const [error, fail] = useState("");
  const [busy, work] = useState(false);
  async function read() {
    work(true);
    fail("");
    try {
      const body = await readItem(item, project, agent, {});
      show(body);
    } catch (e) {
      fail(trm(String(e)));
    } finally {
      work(false);
    }
  }
  return (
    <div className="commandMenu mcpReview">
      <strong>
        {item.server} · {item.key}
      </strong>
      {text ? (
        <>
          <pre>{text}</pre>
          <button type="button" onClick={() => insert(text)}>
            {tr("Inserir no rascunho · revisar antes de enviar")}
          </button>
        </>
      ) : (
        <>
          <button type="button" disabled={busy} onClick={read}>
            {busy ? tr("Consultando…") : tr("Consultar servidor")}
          </button>
        </>
      )}
      {error && <small role="alert">{trm(error)}</small>}
      <button type="button" onClick={close}>
        {tr("Cancelar")}
      </button>
    </div>
  );
}
