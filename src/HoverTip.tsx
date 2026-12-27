import type React from "react";
import { useState } from "react";

type Tip = { text: string; x: number; y: number };

// Tooltip dos controles com data-tip. Fica em posição fixa na janela porque o
// campo de mensagem recorta o que passa da borda. Some ao clicar, para não
// cobrir a lista aberta, e quando o controle está expandido.
export function useHoverTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (e: React.SyntheticEvent) => {
    const el = (e.target as Element).closest<HTMLElement>("[data-tip]");
    const text = el?.dataset.tip;
    if (
      !el ||
      !text ||
      !e.currentTarget.contains(el) ||
      el.getAttribute("aria-expanded") === "true"
    ) {
      setTip(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    setTip((old) =>
      old && old.text === text && old.x === x && old.y === r.top
        ? old
        : { text, x, y: r.top },
    );
  };
  const hide = () => setTip(null);
  const handlers = {
    onMouseOver: show,
    onMouseLeave: hide,
    onMouseDown: hide,
    onFocus: (e: React.FocusEvent) => {
      if ((e.target as Element).matches?.(":focus-visible")) show(e);
    },
    onBlur: hide,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Escape") hide();
    },
  };
  const node = tip && (
    <div
      className="hoverTip"
      role="tooltip"
      style={{
        left: Math.min(Math.max(tip.x, 150), window.innerWidth - 150),
        bottom: window.innerHeight - tip.y + 6,
      }}
    >
      {tip.text}
    </div>
  );
  return { handlers, node };
}
