import { tr } from "./i18n";
// Shared by the reading area (Diagram.tsx) and the page kit (pagekit/kit.ts): plain DOM, no React, no assets.

/** The source with a left-to-right flowchart turned top-to-bottom, or null when it isn't one. */
export function turnDown(source: string) {
  const header = /^(\s*(?:flowchart|graph)(?:-elk)?[ \t]+)(LR|RL)\b/m;
  return header.test(source) ? source.replace(header, "$1TB") : null;
}

/** Most boxes one picture can hold and still be read in the chat (as in n8n werk's canvas check). */
export const MAX_BOXES = 14;

/** Smallest scale a diagram may be shown at before its text is too small. */
export const MIN_SCALE = 0.8;

/** Lowest text contrast accepted inside a box. */
const MIN_CONTRAST = 3;

export type Rgb = [number, number, number, number];

let probe: CanvasRenderingContext2D | null | undefined;

/** A CSS colour as RGBA, through a 1px canvas; null where there's no canvas. */
export function rgb(css: string): Rgb | null {
  if (probe === undefined) {
    try {
      probe = document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true });
    } catch {
      probe = null;
    }
  }
  if (!probe || !css || css === "none") return null;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "#000";
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3] / 255];
}

function luminance([r, g, b]: Rgb) {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: Rgb, b: Rgb) {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

const label = (node: Element) => {
  const text = (node.textContent ?? "").trim().replace(/\s+/g, " ");
  return (
    '"' +
    (text.length > 28
      ? text.slice(0, 26) + "…"
      : text || node.getAttribute("data-id")) +
    '"'
  );
};

/**
 * What a person would find hard to read in a drawn diagram: too many boxes, a picture shrunk until its text is
 * small, text cut off by its box, or text that barely stands out from its fill. Runs after the SVG is in the page.
 */
export function inspectDiagram(svg: SVGSVGElement): string[] {
  const issues: string[] = [];
  const nodes = [...svg.querySelectorAll("g.node")];
  if (nodes.length > MAX_BOXES)
    issues.push(
      tr(
        "{0} caixas num só desenho, mais que as {1} que dá para ler aqui. Divida em dois diagramas ou tire detalhes.",
        nodes.length,
        MAX_BOXES,
      ),
    );
  const natural = viewBoxOf(svg).width;
  const shown = svg.getBoundingClientRect().width;
  if (natural && shown && shown / natural < MIN_SCALE)
    issues.push(
      tr(
        "O desenho aparece em {0}% do tamanho, com o texto pequeno. Use direção de cima para baixo (TB), rótulos mais curtos ou menos caixas.",
        Math.round((shown / natural) * 100),
      ),
    );
  const clipped: string[] = [];
  const faint: string[] = [];
  for (const node of nodes) {
    const shape = node.querySelector(
      ":scope > rect, :scope > path, :scope > polygon, :scope > circle, :scope > ellipse",
    );
    const texts = [...node.querySelectorAll("text")];
    if (!shape || !texts.length) continue;
    const box = shape.getBoundingClientRect();
    if (
      box.width > 1 &&
      texts.some((t) => {
        const r = t.getBoundingClientRect();
        return (
          r.width > 1 && (r.left < box.left - 2 || r.right > box.right + 2)
        );
      })
    )
      clipped.push(label(node));
    const fill = rgb(getComputedStyle(shape).fill);
    const ink = rgb(getComputedStyle(texts[0]).fill);
    if (fill && ink && fill[3] > 0.5 && contrast(fill, ink) < MIN_CONTRAST)
      faint.push(`${label(node)} (${contrast(fill, ink).toFixed(1)}:1)`);
  }
  if (clipped.length)
    issues.push(
      tr("Texto saindo da caixa: {0}.", clipped.slice(0, 3).join(", ")),
    );
  if (faint.length)
    issues.push(
      tr(
        "Pouco contraste: {0}. Evite cores fixas com style ou classDef; o tema do app já define as cores.",
        faint.slice(0, 3).join(", "),
      ),
    );
  return issues;
}

/** The drawing's own size, from its viewBox attribute. */
export function viewBoxOf(svg: SVGSVGElement) {
  const [x = 0, y = 0, width = 0, height = 0] = (
    svg.getAttribute("viewBox") ?? ""
  )
    .split(/[\s,]+/)
    .map(Number)
    .map((n) => (Number.isFinite(n) ? n : 0));
  return { x, y, width, height };
}

/** The app's tokens as Mermaid theme colours, read from where the diagram sits. */
export function diagramTheme(element: Element) {
  const style = getComputedStyle(element);
  const token = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback;
  const ink = token("--color-text-primary", "#292520");
  const muted = token("--color-text-muted", "#6c6257");
  const border = token("--color-border", "#d6cab7");
  const fill = token("--color-surface-elevated", "#eae0cf");
  const canvas = token("--color-sidebar", "#f7f4ed");
  const soft = token("--color-primary-soft", "#eae3f3");
  return {
    darkMode: style.colorScheme.includes("dark"),
    fontFamily: token("--sans", "sans-serif"),
    fontSize: "13px",
    background: canvas,
    mainBkg: fill,
    primaryColor: fill,
    primaryTextColor: ink,
    primaryBorderColor: border,
    nodeBorder: border,
    secondaryColor: soft,
    secondaryTextColor: ink,
    secondaryBorderColor: border,
    tertiaryColor: canvas,
    tertiaryTextColor: ink,
    tertiaryBorderColor: border,
    clusterBkg: canvas,
    clusterBorder: border,
    titleColor: ink,
    textColor: ink,
    lineColor: muted,
    edgeLabelBackground: canvas,
    actorBkg: fill,
    actorBorder: border,
    actorTextColor: ink,
    actorLineColor: muted,
    signalColor: muted,
    signalTextColor: ink,
    labelBoxBkgColor: fill,
    labelBoxBorderColor: border,
    labelTextColor: ink,
    loopTextColor: ink,
    noteBkgColor: soft,
    noteBorderColor: border,
    noteTextColor: ink,
  };
}
