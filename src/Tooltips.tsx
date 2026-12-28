import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Camada única de dicas do BÓRAX (ADR 104). Montada uma vez por janela, mostra
 * a mesma dica para qualquer controle:
 * - `data-tip` ou `title`, nessa ordem;
 * - o `aria-label` de um botão, link, aba ou seletor só com ícone.
 * O `title` vira `data-tip` no primeiro passar do mouse, para o balão nativo
 * do sistema não aparecer junto. A dica some ao clicar, com Esc, ao rolar e
 * quando o controle abre uma lista (`aria-expanded`). Dentro de um ancestral
 * com `data-tip-side="right"`, aparece à direita do controle.
 */
const SELECTOR = [
  "[data-tip]",
  "[title]",
  "button[aria-label]",
  "a[aria-label]",
  "label[aria-label]",
  '[role="button"][aria-label]',
  '[role="tab"][aria-label]',
].join(",");

export function tipFor(target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(SELECTOR);
  if (!el || el.getAttribute("aria-expanded") === "true") return null;
  const title = el.getAttribute("title");
  if (title) {
    el.removeAttribute("title");
    if (!el.dataset.tip) el.dataset.tip = title;
    if (!el.hasAttribute("aria-label") && !visibleText(el))
      el.setAttribute("aria-label", title);
  }
  const text =
    el.dataset.tip ||
    (visibleText(el) ? "" : el.getAttribute("aria-label") || "");
  return text.trim() ? { el, text: text.trim() } : null;
}

function visibleText(el: Element) {
  return (el.textContent ?? "").trim() !== "";
}

type Tip = { el: HTMLElement; text: string };

export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const current = useRef<Tip | null>(null);
  current.current = tip;

  useEffect(() => {
    const show = (target: EventTarget | null) => {
      const next = tipFor(target);
      const old = current.current;
      if (old && next && old.el === next.el && old.text === next.text) return;
      setTip(next);
    };
    const hide = () => setTip(null);
    const over = (e: MouseEvent) => show(e.target);
    const out = (e: MouseEvent) => {
      const anchor = current.current?.el;
      if (!anchor) return;
      const to = e.relatedTarget;
      if (!(to instanceof Node) || !anchor.contains(to)) hide();
    };
    const focus = (e: FocusEvent) => {
      const el = e.target as Element;
      if (el.matches?.(":focus-visible")) show(el);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mouseout", out);
    document.addEventListener("mousedown", hide, true);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mouseout", out);
      document.removeEventListener("mousedown", hide, true);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("resize", hide);
    };
  }, []);

  // Acima do controle; abaixo quando não cabe. Nunca passa da borda da janela.
  useLayoutEffect(() => {
    const node = bubble.current;
    if (!tip || !node) return;
    if (!tip.el.isConnected) {
      setTip(null);
      return;
    }
    const r = tip.el.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    const center = r.left + r.width / 2;
    const left = Math.max(
      margin,
      Math.min(center - width / 2, window.innerWidth - width - margin),
    );
    // `data-tip-side="right"` num ancestral: ao lado, como no menu recolhido.
    if (
      tip.el.closest('[data-tip-side="right"]') &&
      r.right + gap + width <= window.innerWidth - margin
    ) {
      const top = Math.max(
        margin,
        Math.min(
          r.top + r.height / 2 - height / 2,
          window.innerHeight - height - margin,
        ),
      );
      node.style.left = `${r.right + gap}px`;
      node.style.top = `${top}px`;
      node.dataset.side = "right";
      return;
    }
    const above = r.top - gap - height >= margin;
    node.style.left = `${left}px`;
    node.style.top = `${above ? r.top - gap - height : r.bottom + gap}px`;
    node.dataset.side = above ? "top" : "bottom";
  }, [tip]);

  if (!tip) return null;
  // Dentro da área do tema, para herdar as cores do tema escolhido.
  const host = tip.el.closest(".studio, .opening") ?? document.body;
  return createPortal(
    <div ref={bubble} className="appTip" role="tooltip">
      {tip.text}
    </div>,
    host,
  );
}
