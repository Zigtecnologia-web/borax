// The page kit (ADR 091): the only script a show_page page may run. It draws the agent's JSON blocks (diagram,
// sequence, chart, mermaid), takes the window's theme, reports its height, turns data-open/data-ask clicks into
// messages, and checks what a person would see (as n8n werk's canvas check does) before the page is shown.
import css from "./kit.css?inline";
import interFont from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline";
import mermaid from "mermaid";
import elkLayouts from "@mermaid-js/layout-elk";
import {
  contrast,
  diagramTheme,
  inspectDiagram,
  MIN_SCALE,
  rgb,
  turnDown,
} from "../diagramShared";
import { chart, type ChartSpec, english } from "./chart";

type Message =
  | { type: "ready" }
  | { type: "height"; value: number }
  | { type: "open"; path: string }
  | { type: "ask"; text: string }
  | { type: "report"; errors: string[]; issues: string[] };

const post = (message: Message) =>
  window.parent.postMessage({ source: "borax-page", ...message }, "*");

const errors: string[] = [];
window.addEventListener("error", (e) =>
  errors.push(e.message || "Erro de script."),
);
window.addEventListener("unhandledrejection", (e) =>
  errors.push(String((e.reason as Error)?.message ?? e.reason ?? "Erro.")),
);

const root = document.documentElement;
const hashMode = /\bmode=dark\b/.test(location.hash) ? "dark" : "light";
// Same colour scheme as the window from the first paint, or the frame gets an opaque backdrop.
root.style.colorScheme = hashMode;
root.dataset.mode = hashMode;

mermaid.registerLayoutLoaders(elkLayouts);
mermaid.initialize({
  startOnLoad: false,
  securityLevel: "stricter",
  imageLabels: false,
});

const SAFE_NAME = /^--[\w-]{1,60}$/;
const SAFE_VALUE = /^[^;{}<>]{0,200}$/;

function applyTheme(vars: unknown, mode: unknown) {
  if (vars && typeof vars === "object")
    for (const [k, v] of Object.entries(vars as Record<string, unknown>))
      if (SAFE_NAME.test(k) && typeof v === "string" && SAFE_VALUE.test(v))
        root.style.setProperty(k, v);
  if (mode === "dark" || mode === "light") {
    root.style.colorScheme = mode;
    root.dataset.mode = mode;
  }
}

const esc = (text: unknown) =>
  String(text ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/"/g, "#quot;")
    .replace(/[<>]/g, (c) => (c === "<" ? "#lt;" : "#gt;"))
    .slice(0, 160);

type DiagramSpec = {
  direction?: string;
  groups?: { id?: string; label?: string; nodes?: string[] }[];
  nodes?: {
    id?: string;
    label?: string;
    note?: string;
    path?: string;
    kind?: string;
  }[];
  edges?: { from?: string; to?: string; label?: string; dashed?: boolean }[];
};

const nodeId = (raw: unknown) =>
  "n_" +
  String(raw ?? "")
    .replace(/[^\w]/g, "_")
    .slice(0, 60);

const color = (name: string) =>
  getComputedStyle(root).getPropertyValue(name).trim() || "#888888";

/** A diagram spec as a Mermaid flowchart, with the files its boxes open. */
export function diagramSource(spec: DiagramSpec) {
  const nodes = spec.nodes ?? [];
  if (!nodes.length) throw new Error("diagram precisa de nodes.");
  if (nodes.length > 40) throw new Error("diagram aceita no máximo 40 nodes.");
  const files = new Map<string, string>();
  const lines = [`flowchart ${spec.direction === "LR" ? "LR" : "TB"}`];
  const shape = (kind: string | undefined, label: string) =>
    kind === "start" || kind === "end"
      ? `(["${label}"])`
      : kind === "decision"
        ? `{"${label}"}`
        : kind === "io"
          ? `[/"${label}"/]`
          : kind === "store"
            ? `[("${label}")]`
            : `["${label}"]`;
  const marked: Record<string, string[]> = { new: [], bad: [] };
  for (const n of nodes) {
    const id = nodeId(n.id);
    const label = esc(n.label ?? n.id) + (n.note ? "<br/>" + esc(n.note) : "");
    lines.push(`  ${id}${shape(n.kind, label)}`);
    if (n.kind === "new" || n.kind === "bad") marked[n.kind].push(id);
    if (typeof n.path === "string" && n.path.length < 300)
      files.set(id, n.path);
  }
  for (const [i, g] of (spec.groups ?? []).entries()) {
    lines.push(`  subgraph g_${i}["${esc(g.label ?? g.id ?? "")}"]`);
    for (const member of g.nodes ?? []) lines.push(`    ${nodeId(member)}`);
    lines.push("  end");
  }
  for (const e of spec.edges ?? []) {
    const arrow = e.dashed ? "-.->" : "-->";
    const label = e.label ? `|"${esc(e.label)}"|` : "";
    lines.push(`  ${nodeId(e.from)} ${arrow}${label} ${nodeId(e.to)}`);
  }
  if (marked.new.length)
    lines.push(
      `  classDef new stroke:${color("--accent")},stroke-width:2px,stroke-dasharray:5 3`,
      `  class ${marked.new.join(",")} new`,
    );
  if (marked.bad.length)
    lines.push(
      `  classDef bad stroke:${color("--danger")},stroke-width:2px`,
      `  class ${marked.bad.join(",")} bad`,
    );
  return { source: lines.join("\n"), files };
}

type SequenceSpec = {
  actors?: unknown[];
  messages?: {
    from?: unknown;
    to?: unknown;
    label?: unknown;
    reply?: boolean;
  }[];
};

export function sequenceSource(spec: SequenceSpec) {
  const actors = (spec.actors ?? []).map(String);
  if (actors.length < 2)
    throw new Error("sequence precisa de pelo menos 2 actors.");
  const id = new Map(actors.map((a, i) => [a, `a${i}`]));
  const text = (t: unknown) => esc(t).replace(/[;#:]/g, " ");
  const lines = [
    "sequenceDiagram",
    ...actors.map((a) => `  participant ${id.get(a)} as ${text(a)}`),
  ];
  for (const m of spec.messages ?? []) {
    const from = id.get(String(m.from));
    const to = id.get(String(m.to));
    if (!from || !to)
      throw new Error(
        `Mensagem entre atores desconhecidos: ${String(m.from)} → ${String(m.to)}.`,
      );
    lines.push(
      `  ${from}${m.reply ? "-->>" : "->>"}${to}: ${text(m.label) || " "}`,
    );
  }
  return lines.join("\n");
}

type Block = HTMLDivElement & { kitSpec?: unknown; kitKind?: string };

let drawn = 0;

async function drawMermaid(
  block: Block,
  source: string,
  files = new Map<string, string>(),
) {
  const room = block.clientWidth || root.clientWidth;
  const draw = (text: string) =>
    mermaid.render(`kit-${++drawn}`, text, {
      config: {
        theme: "base",
        themeVariables: diagramTheme(root),
        layout: "elk",
      },
      availableWidth: room > 0 ? room : undefined,
    });
  let result = await draw(source);
  const turned = turnDown(source);
  if (turned && room > 0 && result.width * MIN_SCALE > room) {
    const down = await draw(turned).catch(() => null);
    if (down && down.width < result.width) result = down;
  }
  block.innerHTML = result.svg;
  for (const [id, path] of files) {
    const node = block.querySelector(`g.node[data-id="${id}"]`);
    if (!node) continue;
    node.classList.add("fileNode");
    node.setAttribute("data-open", path);
    const title = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "title",
    );
    title.textContent = (english() ? "Open " : "Abrir ") + path;
    node.prepend(title);
  }
}

async function drawBlock(block: Block, index: number) {
  const spec = block.kitSpec as Record<string, unknown>;
  try {
    switch (block.kitKind) {
      case "diagram": {
        const { source, files } = diagramSource(spec as DiagramSpec);
        await drawMermaid(block, source, files);
        break;
      }
      case "sequence":
        await drawMermaid(block, sequenceSource(spec as SequenceSpec));
        break;
      case "mermaid":
        if (typeof spec.source !== "string" || !spec.source.trim())
          throw new Error("mermaid precisa de source.");
        await drawMermaid(block, spec.source);
        break;
      case "chart":
        block.replaceChildren(
          chart(spec as ChartSpec, block.clientWidth || root.clientWidth),
        );
        break;
      default:
        throw new Error(
          `data-kit "${block.kitKind}" desconhecido: use diagram, sequence, chart ou mermaid.`,
        );
    }
  } catch (e) {
    const message = ((e as Error)?.message ?? String(e)).split("\n")[0];
    errors.push(`Bloco ${index + 1} (${block.kitKind}): ${message}`);
    const box = document.createElement("div");
    box.className = "kit-error";
    box.textContent = `${english() ? "Could not draw this block" : "Não foi possível desenhar este bloco"}: ${message}`;
    block.replaceChildren(box);
  }
}

/** JSON blocks become kit blocks once; their specs are kept to redraw when the theme changes. */
function collect(): Block[] {
  for (const script of document.querySelectorAll<HTMLScriptElement>(
    'script[type="application/json"][data-kit]',
  )) {
    const block = document.createElement("div") as Block;
    block.className = "kit-block";
    block.kitKind = script.dataset.kit;
    block.dataset.kind = script.dataset.kit ?? "";
    try {
      block.kitSpec = JSON.parse(script.textContent || "{}");
    } catch {
      block.kitSpec = {};
      block.kitKind = "invalid";
      errors.push(`Bloco data-kit="${script.dataset.kit}": JSON inválido.`);
    }
    script.replaceWith(block);
  }
  return [...document.querySelectorAll<Block>(".kit-block")];
}

async function drawAll() {
  const blocks = collect();
  await Promise.all(
    blocks
      .filter((b) => b.kitKind !== "invalid")
      .map((b, i) => drawBlock(b, i)),
  );
}

const label = (e: Element) => {
  const t = (e.textContent || "").trim().replace(/\s+/g, " ");
  return (
    '"' +
    (t.length > 30 ? t.slice(0, 28) + "…" : t || e.tagName.toLowerCase()) +
    '"'
  );
};

/** Problems a person would see: the page's own diagrams, width, cut-off and faint text, or nothing at all. */
export function inspectPage(): string[] {
  const issues: string[] = [];
  document
    .querySelectorAll<SVGSVGElement>(".kit-block > svg:not(.chart)")
    .forEach((svg, i, all) => {
      const prefix = all.length > 1 ? `Diagrama ${i + 1}: ` : "";
      for (const issue of inspectDiagram(svg)) issues.push(prefix + issue);
    });
  if (root.scrollWidth > window.innerWidth + 2)
    issues.push(
      `A página é mais larga que a janela (${root.scrollWidth}px para ${window.innerWidth}px) e rola para o lado. Use colunas menores, quebre tabelas ou reduza diagramas.`,
    );
  const clipped: string[] = [];
  document.querySelectorAll("h1,h2,h3,p,th,td,.badge,.card,li").forEach((e) => {
    const s = getComputedStyle(e);
    if (
      (s.overflow !== "visible" || s.textOverflow === "ellipsis") &&
      (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)
    )
      clipped.push(label(e));
  });
  if (clipped.length)
    issues.push(`Texto cortado: ${clipped.slice(0, 4).join(", ")}.`);
  const behind = rgb(
    getComputedStyle(root).getPropertyValue("--chat-background").trim() ||
      (root.dataset.mode === "dark" ? "#303030" : "#f2e9da"),
  );
  const faint = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let count = 0;
  for (let t = walker.nextNode(); t && count < 400; t = walker.nextNode()) {
    const e = t.parentElement;
    if (!e || !t.textContent?.trim() || e.closest("svg,script,style")) continue;
    count++;
    const fg = rgb(getComputedStyle(e).color);
    let bg = behind;
    for (let n: Element | null = e; n; n = n.parentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0.5) {
        bg = c;
        break;
      }
    }
    if (fg && bg && contrast(fg, bg) < 3)
      faint.add(`${label(e)} (${contrast(fg, bg).toFixed(1)}:1)`);
  }
  if (faint.size)
    issues.push(
      `Pouco contraste: ${[...faint].slice(0, 3).join(", ")}. Use var(--ink) ou var(--body) sobre o fundo do chat.`,
    );
  if (!(document.body.innerText || "").trim() && !document.querySelector("svg"))
    issues.push("A página está vazia: nada foi desenhado.");
  return issues;
}

function reportHeight() {
  post({ type: "height", value: Math.ceil(root.scrollHeight) });
}

function wire() {
  document.addEventListener("click", (e) => {
    const target = e.target as Element;
    const link = target.closest?.("a");
    if (link) e.preventDefault();
    const open = target.closest?.("[data-open]")?.getAttribute("data-open");
    if (open) return post({ type: "open", path: open.slice(0, 300) });
    const ask = target.closest?.("[data-ask]")?.getAttribute("data-ask");
    if (ask) post({ type: "ask", text: ask.slice(0, 2000) });
  });
  new ResizeObserver(reportHeight).observe(document.body);
}

async function start() {
  const style = document.createElement("style");
  style.textContent = `@font-face{font-family:"Inter Variable";font-weight:100 900;src:url(${interFont}) format("woff2")}\n${css}`;
  document.head.append(style);
  wire();
  let ready = false;
  // The window answers "ready" with its tokens; without an answer the page draws with the kit's defaults.
  let themedNow: () => void = () => undefined;
  const themed = new Promise<void>((resolve) => {
    themedNow = resolve;
    setTimeout(resolve, 800);
  });
  // One listener: the theme is applied before the first drawing is let through.
  window.addEventListener("message", (e) => {
    const data = e.data as { type?: string; vars?: unknown; mode?: unknown };
    if (e.source !== window.parent || data?.type !== "theme") return;
    const before = root.dataset.mode;
    applyTheme(data.vars, data.mode);
    themedNow();
    if (ready && before !== root.dataset.mode)
      void drawAll().then(reportHeight);
  });
  post({ type: "ready" });
  await themed;
  try {
    await drawAll();
  } catch (e) {
    errors.push(String((e as Error)?.message ?? e));
  }
  ready = true;
  // Fonts or frames can stall (a blocked resource); the report goes out regardless.
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await Promise.race([document.fonts?.ready, pause(1500)]);
  await Promise.race([
    new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60))),
    pause(300),
  ]);
  reportHeight();
  let issues: string[] = [];
  try {
    issues = inspectPage();
  } catch (e) {
    errors.push(String((e as Error)?.message ?? e));
  }
  post({ type: "report", errors: [...new Set(errors)].slice(0, 8), issues });
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", () => void start());
else void start();
