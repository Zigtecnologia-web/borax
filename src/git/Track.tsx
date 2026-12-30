import { Check } from "lucide-react";
import { stageOf, type Row } from "./model";

/** Caminho da branch até a principal, com os passos já cumpridos. */
export function Track({ row }: { row: Row }) {
  const { branch, repo } = row;
  const stage = stageOf(row);
  const base = repo.data?.base ?? "principal";
  const steps = [
    { label: "Neste computador", on: branch.local, need: false },
    {
      label: "No remoto",
      on: !!branch.remote || stage.done,
      need: stage.waiting,
    },
    ...(repo.pulls?.state === "ok"
      ? [
          {
            label: "Em revisão",
            on: !!stage.open || stage.done,
            need: !!stage.open?.failed,
          },
        ]
      : []),
    { label: "Na " + base, on: stage.done, need: false },
  ];
  return (
    <ol className="gitTrack" aria-label="Caminho até subir">
      {steps.map((s) => (
        <li
          key={s.label}
          data-on={s.on}
          data-need={(s.need && !stage.done) || undefined}
        >
          <i aria-hidden="true">{s.on && <Check />}</i>
          <span>
            {s.label}
            <span className="srOnly">{s.on ? ": sim" : ": ainda não"}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
