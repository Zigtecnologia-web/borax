import { tr, trm } from "./i18n";
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Jira } from "./TaskJira";

type Fields = Record<string, unknown>;
type Suggestion = { title: string; notes: string };
export function proposals(text: string): Suggestion[] {
  return text
    .split(/\r?\n/)
    .flatMap((line) => {
      const m = line.match(
        /^\s*(?:[-*]\s*)?SUBTAREFA\s*\|\s*([^|]+)\|\s*(.+)$/i,
      );
      return m && m[1].trim()
        ? [{ title: m[1].trim(), notes: m[2].trim() }]
        : [];
    })
    .slice(0, 30);
}
export function childArgs(
  j: Jira,
  props: Fields,
  kind: string,
  title: string,
  notes: string,
) {
  if (j.subtask || j.parent || !kind.trim() || !title.trim())
    throw Error(tr("Confira o tipo e o título da subtarefa."));
  const args: Fields = {
    cloudId: j.cloud,
    summary: title.trim(),
    description: notes.trim(),
  };
  const code = j.key.split("-")[0];
  if ("projectKeyOrId" in props) args.projectKeyOrId = code;
  else if ("projectKey" in props) args.projectKey = code;
  else if ("project" in props) args.project = code;
  else throw Error(tr("O conector não informa como selecionar o projeto."));
  const typeKey = [
    "issueTypeName",
    "issueType",
    "issueTypeIdOrName",
    "issueTypeNameOrId",
    "issueTypeId",
  ].find((k) => k in props);
  if (!typeKey) throw Error(tr("O conector não informa o tipo de demanda."));
  args[typeKey] = kind.trim();
  const parentKey = [
    "parentIssueIdOrKey",
    "parentIssueKey",
    "parentKey",
    "parent",
  ].find((k) => k in props);
  if (parentKey) args[parentKey] = j.key;
  else if ("parentIssueId" in props) args.parentIssueId = j.issue;
  else if ("additional_fields" in props)
    args.additional_fields = { parent: { key: j.key } };
  else if ("additionalFields" in props)
    args.additionalFields = { parent: { key: j.key } };
  else if ("fields" in props) args.fields = { parent: { key: j.key } };
  else
    throw Error(tr("O conector não permite vincular a subtarefa à história."));
  return args;
}
export function SubtaskForm({
  project,
  jira,
  session,
  props,
  create,
}: {
  project: number;
  jira: Jira;
  session: number | null;
  props: Fields;
  create: (args: Fields) => Promise<void>;
}) {
  const idOnly =
    "issueTypeId" in props &&
    !("issueTypeName" in props || "issueType" in props);
  const [kind, type] = useState(idOnly ? "" : tr("Subtarefa")),
    [title, edit] = useState(""),
    [notes, describe] = useState(""),
    [suggestions, suggest] = useState<Suggestion[]>([]),
    [error, fail] = useState("");
  async function load() {
    try {
      const turns = await invoke<
        { status: string; blocks: { kind: string; text: string }[] }[]
      >("get_turns", { project, session, before: null, latest: false });
      const result = turns
        .filter((t) => t.status === "done")
        .reverse()
        .map((t) =>
          proposals(
            t.blocks
              .filter((b) => ["assistant", "plan"].includes(b.kind))
              .map((b) => b.text)
              .join("\n"),
          ),
        )
        .find((a) => a.length);
      if (!result)
        throw Error(
          tr("Na conversa, use Sugerir subtarefas e aguarde a resposta."),
        );
      suggest(result);
      fail("");
    } catch (e) {
      fail(trm(String(e)));
    }
  }
  return (
    <details className="subtaskForm">
      <summary>{tr("Criar subtarefa em {0}", jira.key)}</summary>
      {session && (
        <button className="taskWide" onClick={() => void load()}>
          {tr("Ler sugestões da conversa")}
        </button>
      )}
      {suggestions.map((s, i) => (
        <button
          className="taskWide"
          key={i}
          onClick={() => {
            edit(s.title);
            describe(s.notes);
          }}
        >
          {s.title}
        </button>
      ))}
      <label>
        {idOnly
          ? tr("ID do tipo de subtarefa")
          : tr("Tipo de subtarefa no Jira")}
        <input
          value={kind}
          maxLength={80}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <label>
        {tr("Título da subtarefa")}
        <input
          maxLength={240}
          value={title}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <label>
        {tr("Descrição e critérios de aceite")}
        <textarea
          rows={4}
          maxLength={2000}
          value={notes}
          onChange={(e) => describe(e.target.value)}
        />
      </label>
      <button
        className="taskPrimary"
        disabled={!kind.trim() || !title.trim()}
        onClick={async () => {
          fail("");
          try {
            await create(childArgs(jira, props, kind, title, notes));
            edit("");
            describe("");
            suggest((old) => old.filter((s) => s.title !== title));
          } catch (e) {
            fail(trm(String(e)));
          }
        }}
      >
        {tr("Revisar criação em {0}", jira.key)}
      </button>
      {error && <p role="alert">{trm(error)}</p>}
    </details>
  );
}
