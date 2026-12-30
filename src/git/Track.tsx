import { tr } from "../i18n";
import { Check } from "lucide-react";
import { stageOf, type Row } from "./model";

/** Caminho da branch até a principal, com os passos já cumpridos. */
export function Track({ row }: { row: Row }) {
  const { branch, repo } = row;
  const stage = stageOf(row);
  const base = repo.data?.base ?? tr("principal");
  const steps = [
    { label: tr("Neste computador"), on: branch.local, need: false },
    {
      label: tr("No remoto"),
      on: !!branch.remote || stage.done,
      need: stage.waiting,
    },
    ...(repo.pulls?.state === "ok"
      ? [
          {
            label: tr("Em revisão"),
            on: !!stage.open || stage.done,
            need: !!stage.open?.failed,
          },
        ]
      : []),
    { label: tr("Na {0}", base), on: stage.done, need: false },
  ];
  return (
    <ol className="gitTrack" aria-label={tr("Caminho até subir")}>
      {steps.map((s) => (
        <li
          key={s.label}
          data-on={s.on}
          data-need={(s.need && !stage.done) || undefined}
        >
          <i aria-hidden="true">{s.on && <Check />}</i>
          <span>
            {s.label}
            <span className="srOnly">
              {s.on ? tr(": sim") : tr(": ainda não")}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
