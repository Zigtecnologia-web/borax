import { tr } from "./i18n";
import { forwardRef } from "react";
import { X } from "lucide-react";

/**
 * Botão de fechar do BÓRAX: só o ícone X, sem texto visível (ADR 100).
 * O rótulo vai para leitores de tela e para a dica ao passar o mouse.
 */
export const CloseButton = forwardRef<
  HTMLButtonElement,
  {
    onClick: () => void;
    /** Nome acessível, por exemplo "Fechar arquivo". */
    label?: string;
    /** Dica ao passar o mouse; por padrão, o próprio rótulo. */
    hint?: string;
    disabled?: boolean;
    /** Classe do contexto; por padrão, o botão de ícone comum. */
    className?: string;
  }
>(function CloseButton(
  { onClick, label = tr("Fechar"), hint, disabled, className = "icon" },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={className ? className + " closeButton" : "closeButton"}
      aria-label={label}
      title={hint ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      <X aria-hidden="true" />
    </button>
  );
});
