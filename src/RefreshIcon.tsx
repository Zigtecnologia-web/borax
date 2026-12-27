import { useEffect, useRef, useState } from "react";
import { RefreshCw, type LucideProps } from "lucide-react";

/**
 * Ícone de atualizar que gira enquanto `spinning` estiver ativo (ADR 103).
 * Ao terminar, completa a volta em andamento em vez de parar torto, então
 * uma atualização instantânea ainda mostra uma volta inteira.
 */
export function RefreshIcon({
  spinning = false,
  className,
  ...props
}: { spinning?: boolean } & LucideProps) {
  const [active, setActive] = useState(spinning);
  const wanted = useRef(spinning);
  wanted.current = spinning;
  useEffect(() => {
    if (spinning) setActive(true);
  }, [spinning]);
  return (
    <RefreshCw
      aria-hidden="true"
      {...props}
      data-spinning={active || undefined}
      className={[className, active && "refreshSpin"].filter(Boolean).join(" ")}
      onAnimationIteration={() => {
        if (!wanted.current) setActive(false);
      }}
    />
  );
}
