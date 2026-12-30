import { tr, trm } from "./i18n";
import { useId, useState } from "react";
import { Waiting, type Card } from "./PermissionCard";

export type Field = {
  id: string;
  label: string;
  options: { label: string; description: string }[];
  multiple: boolean;
  custom: boolean;
  optional?: boolean;
  kind?: Kind;
  initial?: string[];
  min?: number | null;
  max?: number | null;
};
type Kind =
  | "text"
  | "email"
  | "uri"
  | "date"
  | "dateTime"
  | "number"
  | "integer"
  | "boolean";
const inputs: Partial<Record<Kind, string>> = {
  email: "email",
  uri: "url",
  date: "date",
  dateTime: "datetime-local",
  number: "number",
  integer: "number",
};
/** O campo local não tem fuso. O formulário pede data e hora com fuso. */
function outgoing(kind: Kind | undefined, text: string) {
  const value = text.trim();
  if (kind !== "dateTime" || !value) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}
function local(kind: Kind | undefined, value: string) {
  if (kind !== "dateTime") return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function ReplyForm({
  fields,
  card,
  waiting,
  disabled,
  reply,
}: {
  fields: Field[];
  card?: Card;
  waiting?: number;
  disabled: boolean;
  reply: (answers: string[][] | null) => void;
}) {
  const id = useId();
  const [choices, setChoices] = useState<string[][]>(() =>
    fields.map((f) => (f.custom ? [] : (f.initial ?? []))),
  );
  const [texts, setTexts] = useState<string[]>(() =>
    fields.map((f) => (f.custom ? local(f.kind, f.initial?.[0] ?? "") : "")),
  );
  const answers = choices.map((values, i) =>
    texts[i].trim() ? [...values, outgoing(fields[i].kind, texts[i])] : values,
  );
  const ready = answers.every(
    (row, i) =>
      (row.length
        ? !fields[i].multiple ||
          (row.length >= (fields[i].min ?? 0) &&
            row.length <= (fields[i].max ?? Infinity))
        : fields[i].optional) && new Set(row).size === row.length,
  );
  function select(i: number, values: string[]) {
    setChoices((old) => old.map((row, j) => (j === i ? values : row)));
    if (!fields[i].multiple)
      setTexts((old) => old.map((s, j) => (j === i ? "" : s)));
  }
  return (
    <form
      className="replyForm"
      aria-label={tr("Resposta guiada")}
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !disabled) reply(answers);
      }}
    >
      <strong>{trm(card?.title) ?? tr("Resposta guiada")}</strong>
      {card && <small>{tr("Pedido da conexão {0}", card.connection)}</small>}
      {fields.map((field, i) => {
        const { options, multiple, custom, optional, kind, min, max } = field;
        const label = field.label + (optional ? tr(" (opcional)") : "");
        const type = inputs[kind ?? "text"] ?? "text";
        const numeric = type === "number";
        const name = id + "-" + i;
        const values = choices[i];
        return (
          <fieldset key={name} disabled={disabled}>
            <legend>{label}</legend>
            {!multiple && options.length > 5 ? (
              <>
                <select
                  aria-label={label}
                  value={values[0] ?? ""}
                  onChange={(e) =>
                    select(i, e.target.value ? [e.target.value] : [])
                  }
                >
                  <option value="">{tr("Selecione uma opção")}</option>
                  {options.map((o) => (
                    <option key={o.label} value={o.label}>
                      {tr(o.label)}
                    </option>
                  ))}
                </select>
                <small>
                  {options.find((o) => o.label === values[0])?.description}
                </small>
              </>
            ) : (
              options.map((o) => (
                <label key={o.label}>
                  <input
                    name={name}
                    type={multiple ? "checkbox" : "radio"}
                    checked={values.includes(o.label)}
                    onChange={(e) =>
                      select(
                        i,
                        !multiple
                          ? [o.label]
                          : e.target.checked
                            ? [...values, o.label]
                            : values.filter((v) => v !== o.label),
                      )
                    }
                  />
                  <span>
                    {tr(o.label)}
                    {o.description && <small>{o.description}</small>}
                  </span>
                </label>
              ))
            )}
            {optional && !multiple && !custom && values.length > 0 && (
              <button type="button" onClick={() => select(i, [])}>
                {tr("Limpar escolha")}
              </button>
            )}
            {custom && (
              <input
                type={type}
                step={numeric ? (kind === "integer" ? 1 : "any") : undefined}
                min={numeric ? (min ?? undefined) : undefined}
                max={numeric ? (max ?? undefined) : undefined}
                minLength={
                  type === "text" && kind ? (min ?? undefined) : undefined
                }
                aria-label={
                  options.length ? tr("Outra resposta · {0}", label) : label
                }
                placeholder={
                  options.length ? tr("Outra resposta") : tr("Sua resposta")
                }
                maxLength={numeric ? undefined : Math.min(max ?? 2000, 2000)}
                value={texts[i]}
                onChange={(e) => {
                  const value = e.target.value;
                  if (!multiple && value)
                    setChoices((old) =>
                      old.map((row, j) => (j === i ? [] : row)),
                    );
                  setTexts((old) => old.map((s, j) => (j === i ? value : s)));
                }}
              />
            )}
          </fieldset>
        );
      })}
      <Waiting count={waiting} />
      <small>{tr("Não informe senhas, chaves ou outros segredos.")}</small>
      <div>
        <button
          type="submit"
          className="action primary"
          disabled={disabled || !ready}
        >
          {tr("Enviar respostas")}
        </button>
        <button type="button" disabled={disabled} onClick={() => reply(null)}>
          {tr("Recusar perguntas")}
        </button>
      </div>
    </form>
  );
}
