import { useId, useState } from "react";

export type Field = {
  id: string;
  label: string;
  options: { label: string; description: string }[];
  multiple: boolean;
  custom: boolean;
};

export function ReplyForm({
  fields,
  disabled,
  reply,
}: {
  fields: Field[];
  disabled: boolean;
  reply: (answers: string[][] | null) => void;
}) {
  const id = useId();
  const [choices, setChoices] = useState<string[][]>(() =>
    fields.map(() => []),
  );
  const [texts, setTexts] = useState<string[]>(() => fields.map(() => ""));
  const answers = choices.map((values, i) =>
    texts[i].trim() ? [...values, texts[i].trim()] : values,
  );
  const ready = answers.every(
    (row) => row.length && new Set(row).size === row.length,
  );
  function select(i: number, values: string[]) {
    setChoices((old) => old.map((row, j) => (j === i ? values : row)));
    if (!fields[i].multiple)
      setTexts((old) => old.map((s, j) => (j === i ? "" : s)));
  }
  return (
    <form
      className="replyForm"
      aria-label="Resposta guiada"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !disabled) reply(answers);
      }}
    >
      <strong>Resposta guiada</strong>
      {fields.map(({ label, options, multiple, custom }, i) => {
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
                  <option value="">Selecione uma opção</option>
                  {options.map((o) => (
                    <option key={o.label}>{o.label}</option>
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
                    {o.label}
                    {o.description && <small>{o.description}</small>}
                  </span>
                </label>
              ))
            )}
            {custom && (
              <input
                type="text"
                aria-label={
                  options.length ? "Outra resposta · " + label : label
                }
                placeholder={options.length ? "Outra resposta" : "Sua resposta"}
                maxLength={2000}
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
      <small>Não informe senhas, chaves ou outros segredos.</small>
      <div>
        <button
          type="submit"
          className="action primary"
          disabled={disabled || !ready}
        >
          Enviar respostas
        </button>
        <button type="button" disabled={disabled} onClick={() => reply(null)}>
          Recusar perguntas
        </button>
      </div>
    </form>
  );
}
