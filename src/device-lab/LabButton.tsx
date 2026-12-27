import type { ComponentPropsWithoutRef } from "react";

type Props = ComponentPropsWithoutRef<"button"> & { "aria-label": string };

/** Botão do Device Lab: o nome acessível vira a dica padrão (ADR 104). */
export function LabButton(props: Props) {
  return <button {...props} data-tip={props["aria-label"]} />;
}
