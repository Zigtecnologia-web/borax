import { tr, trm } from "./i18n";
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  CodeXml,
  Copy,
  FileDown,
  ImageDown,
  Maximize2,
  MessageSquareText,
  Workflow,
} from "lucide-react";
import Code from "./Code";
import {
  describeError,
  inspectDiagram,
  MIN_SCALE,
  pngFromSvg,
  standaloneSvg,
  turnDown,
} from "./diagramTools";
import { diagramTheme } from "./diagramShared";
import { filePath, useReadingActions } from "./readingActions";

const DiagramViewer = lazy(() => import("./DiagramViewer"));

type Engine = (typeof import("mermaid"))["default"];

/** Biggest source drawn; longer blocks stay as code. */
export const MAX_DIAGRAM = 20_000;

/** Wait after the last change, so a reply still streaming is not drawn at every token. */
const SETTLE_MS = 300;

/** A block whose fence never closed (a reply that stopped mid-block) is drawn anyway after this quiet time. */
const STALLED_MS = 2500;

/** Pictures already drawn, so a block shown again (re-render, scroll, new tab) appears at once. */
const drawnCache = new Map<string, { id: string; svg: string }>();
const CACHE_SIZE = 40;

/** Forgets every drawn picture (tests start clean). */
export function forgetDiagrams() {
  drawnCache.clear();
}

function remember(key: string, id: string, svg: string) {
  drawnCache.delete(key);
  drawnCache.set(key, { id, svg });
  if (drawnCache.size > CACHE_SIZE)
    drawnCache.delete(drawnCache.keys().next().value!);
}

/** The cached picture with its ids renamed to this block's, so two copies never share ids. */
function recall(key: string, id: string) {
  const hit = drawnCache.get(key);
  if (!hit) return null;
  return hit.id === id ? hit.svg : hit.svg.split(hit.id).join(id);
}

export { diagramTheme, turnDown } from "./diagramShared";

let engine: Promise<Engine> | undefined;

/** Mermaid and its ELK layouts load on the first diagram, in their own chunk. */
function load() {
  engine ??= Promise.all([
    import("mermaid"),
    import("@mermaid-js/layout-elk"),
  ]).then(([{ default: mermaid }, { default: elk }]) => {
    mermaid.registerLayoutLoaders(elk);
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "stricter",
      imageLabels: false,
    });
    return mermaid;
  });
  engine.catch(() => (engine = undefined));
  return engine;
}

/** Changes whenever the app's light or dark look may have changed. */
function useThemeVersion(target: React.RefObject<HTMLElement | null>) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const studio = target.current?.closest(".studio");
    const observer = new MutationObserver(bump);
    if (studio)
      observer.observe(studio, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    media?.addEventListener("change", bump);
    return () => {
      observer.disconnect();
      media?.removeEventListener("change", bump);
    };
  }, [target]);
  return version;
}

const fence = (source: string) => "```mermaid\n" + source + "\n```";

/** Boxes whose label is a project file open it when clicked. */
function linkFiles(svg: SVGSVGElement, open: (path: string) => void) {
  for (const node of svg.querySelectorAll<SVGGElement>("g.node")) {
    const path = filePath(node.textContent ?? "");
    if (!path) continue;
    node.classList.add("fileNode");
    node.setAttribute("tabindex", "0");
    node.setAttribute("role", "link");
    node.setAttribute("aria-label", tr("Abrir {0}", path));
    const title = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "title",
    );
    title.textContent = tr("Abrir {0}", path);
    node.prepend(title);
    node.addEventListener("click", () => open(path));
    node.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open(path);
      }
    });
  }
}

const PICKED = "isPicked";
const NEAR = "isNear";

/** Ends of a flowchart edge, from Mermaid's data-ast "e:A>B" (or "e:A>B#2"). */
function edgeEnds(ast: string) {
  const [from, to] = ast.slice(2).replace(/#\d+$/, "").split(">");
  return to === undefined ? null : { from, to };
}

/**
 * Highlights what was clicked: a box with its arrows and their labels (the boxes they reach stay readable), or an
 * arrow with its two boxes. The rest fades. A click on the same piece or on the background clears it. Returns whether something is picked.
 */
export function pickInDiagram(svg: SVGSVGElement, target: Element | null) {
  const piece = target?.closest<SVGGElement>("g[data-ast]") ?? null;
  const wasPicked = piece?.classList.contains(PICKED) ?? false;
  for (const old of svg.querySelectorAll(`.${PICKED}, .${NEAR}`))
    old.classList.remove(PICKED, NEAR);
  if (!piece || !svg.contains(piece) || wasPicked) return false;
  const ast = piece.getAttribute("data-ast") ?? "";
  const picked: Element[] = [piece];
  const edges = [...svg.querySelectorAll<SVGGElement>('g[data-ast^="e:"]')];
  const nodeOf = (name: string) =>
    [...svg.querySelectorAll('g[data-ast^="n:"]')].find(
      (node) => node.getAttribute("data-ast") === "n:" + name,
    ) ?? null;
  if (ast.startsWith("e:")) {
    const ends = edgeEnds(ast);
    if (ends)
      picked.push(
        ...[nodeOf(ends.from), nodeOf(ends.to)].filter((n) => n !== null),
      );
  } else if (ast.startsWith("n:")) {
    const name = ast.slice(2);
    for (const edge of edges) {
      const ends = edgeEnds(edge.getAttribute("data-ast") ?? "");
      if (!ends || (ends.from !== name && ends.to !== name)) continue;
      picked.push(edge);
      // The boxes at the other end stay readable, without the accent.
      nodeOf(ends.from === name ? ends.to : ends.from)?.classList.add(NEAR);
    }
  }
  for (const edge of picked.filter((p) => p.matches('[data-ast^="e:"]'))) {
    const key = edge.getAttribute("data-id");
    if (!key) continue;
    for (const label of svg.querySelectorAll("g.edgeLabel[data-id]"))
      if (label.getAttribute("data-id") === key) picked.push(label);
  }
  for (const p of picked) p.classList.add(PICKED);
  return true;
}

/**
 * A ```mermaid block drawn as a diagram. The source is untrusted (an agent's reply or a project file): Mermaid 13's
 * output is inert by construction (no script, handlers, styles or foreignObject), the CSP blocks inline scripts, and
 * links inside the picture never navigate. While a reply is still writing the block (complete false) and until it draws,
 * a placeholder stands in for it, so Mermaid's text never flashes on screen; when it can't draw, the block shows as code.
 * After drawing, it is checked like n8n werk's canvas (too many boxes, small or cut-off text, low contrast) and what's
 * found is shown as a hint the user can hand back to the agent.
 */
export default function Diagram({
  source,
  complete = true,
}: {
  source: string;
  complete?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const id = "diagram-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const theme = useThemeVersion(frame);
  const actions = useReadingActions();
  const openRef = useRef(actions.openFile);
  openRef.current = actions.openFile;
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [showCode, setShowCode] = useState(false);
  const [zoomed, setZoomed] = useState<SVGSVGElement | null>(null);
  const [notice, setNotice] = useState("");
  const [picking, setPicking] = useState(false);
  const tooBig = source.length > MAX_DIAGRAM;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 1800);
    return () => clearTimeout(timer);
  }, [notice]);

  useLayoutEffect(() => {
    const host = frame.current;
    if (tooBig || !host) return;
    let live = true;
    const room = host.clientWidth - 32;
    const themeVariables = diagramTheme(host);
    const key = [source, JSON.stringify(themeVariables), room].join("\u0000");

    const show = (svgText: string) => {
      const target = picture.current;
      if (!target) return;
      target.innerHTML = svgText;
      setPicking(false);
      const svg = target.querySelector("svg");
      if (svg && openRef.current)
        linkFiles(svg, (path) => openRef.current?.(path));
      setError("");
      setState("drawn");
      // Measured once the picture is laid out in the page.
      requestAnimationFrame(() => {
        if (live && svg && svg.isConnected) setIssues(inspectDiagram(svg));
      });
    };

    const cached = recall(key, id);
    if (cached !== null) {
      show(cached);
      return () => {
        live = false;
      };
    }

    const timer = setTimeout(
      async () => {
        const target = picture.current;
        if (!target) return;
        try {
          const mermaid = await load();
          const draw = (text: string) =>
            mermaid.render(id, text, {
              config: {
                theme: "base",
                themeVariables,
                layout: "elk",
              },
              availableWidth: room > 0 ? room : undefined,
            });
          let result = await draw(source);
          const turned = turnDown(source);
          // Too wide to read at this width: lay it out top to bottom and keep the narrower one.
          if (turned && room > 0 && result.width * MIN_SCALE > room) {
            const down = await draw(turned).catch(() => null);
            if (down && down.width < result.width) result = down;
          }
          if (!live) return;
          remember(key, id, result.svg);
          show(result.svg);
        } catch (e) {
          if (!live) return;
          target.replaceChildren();
          setError(describeError(e));
          setIssues([]);
          setState("failed");
        }
      },
      complete ? SETTLE_MS : STALLED_MS,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, source, theme, tooBig, complete]);

  const svgElement = () =>
    picture.current?.querySelector<SVGSVGElement>("svg") ?? null;

  async function save(format: "svg" | "png") {
    const svg = svgElement();
    const host = frame.current;
    if (!svg || !host) return;
    try {
      const background =
        getComputedStyle(host).getPropertyValue("--color-sidebar").trim() ||
        "#ffffff";
      const file = await standaloneSvg(svg, background);
      const data = format === "svg" ? file.text : await pngFromSvg(file);
      const saved = await invoke<boolean>("save_diagram", { format, data });
      if (saved)
        setNotice(format === "svg" ? tr("SVG salvo") : tr("PNG salvo"));
    } catch (e) {
      setNotice(
        typeof e === "string" ? trm(e) : tr("Não foi possível salvar."),
      );
    }
  }

  async function copySource() {
    try {
      await navigator.clipboard.writeText(source);
      setNotice(tr("Código copiado"));
    } catch {
      setNotice("Falha ao copiar");
    }
  }

  const askFix = () =>
    actions.ask?.(
      tr(
        "O diagrama abaixo não pôde ser desenhado: {0}\nCorrija o código Mermaid e mande o diagrama de novo.\n\n{1}",
        error,
        fence(source),
      ),
    );
  const askAdjust = () =>
    actions.ask?.(
      tr(
        "O diagrama abaixo ficou difícil de ler no BÓRAX:\n{0}\nRefaça o diagrama Mermaid corrigindo esses pontos.\n\n{1}",
        issues.map((i) => "- " + i).join("\n"),
        fence(source),
      ),
    );

  const drawn = state === "drawn" && !tooBig;
  const waiting = state === "drawing" && !tooBig;

  const pick = (target: Element | null) => {
    const svg = svgElement();
    if (svg) setPicking(pickInDiagram(svg, target));
  };
  return (
    <figure
      ref={frame}
      className="diagram"
      data-state={tooBig ? "failed" : state}
    >
      {drawn && (
        <div className="codeBar diagramBar">
          <span>
            <Workflow aria-hidden />
            {tr("Diagrama")}
          </span>
          {notice && (
            <small className="diagramNotice" role="status">
              <Check aria-hidden />
              {trm(notice)}
            </small>
          )}
          <button
            type="button"
            title={tr("Ampliar")}
            aria-label={tr("Ampliar")}
            onClick={() => setZoomed(svgElement())}
          >
            <Maximize2 />
          </button>
          <button
            type="button"
            title={tr("Copiar código")}
            aria-label={tr("Copiar código")}
            onClick={copySource}
          >
            <Copy />
          </button>
          <button
            type="button"
            title={tr("Salvar como SVG")}
            aria-label={tr("Salvar como SVG")}
            onClick={() => void save("svg")}
          >
            <FileDown />
          </button>
          <button
            type="button"
            title={tr("Salvar como PNG")}
            aria-label={tr("Salvar como PNG")}
            onClick={() => void save("png")}
          >
            <ImageDown />
          </button>
          <button
            type="button"
            aria-pressed={showCode}
            title={showCode ? tr("Ver diagrama") : tr("Ver código")}
            aria-label={showCode ? tr("Ver diagrama") : tr("Ver código")}
            onClick={() => setShowCode((v) => !v)}
          >
            <CodeXml />
          </button>
        </div>
      )}
      <div
        ref={picture}
        className="diagramPicture"
        role="img"
        aria-label={tr("Diagrama")}
        hidden={!drawn || showCode}
        data-picking={picking || undefined}
        onClick={(e) => {
          if ((e.target as Element).closest?.("a")) e.preventDefault();
          pick(e.target as Element);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && picking) {
            e.stopPropagation();
            pick(null);
          }
        }}
        onAuxClick={(e) => e.preventDefault()}
      />
      {drawn && !showCode && issues.length > 0 && (
        <figcaption className="diagramHint">
          <span>
            <b>{tr("Difícil de ler:")}</b> {issues.join(" ")}
          </span>
          {actions.ask && (
            <button type="button" onClick={askAdjust}>
              <MessageSquareText aria-hidden />
              {tr("Pedir ajuste ao agente")}
            </button>
          )}
        </figcaption>
      )}
      {waiting && (
        <div className="diagramLoading" role="status">
          <Workflow aria-hidden />
          <span>
            {complete ? tr("Desenhando diagrama…") : tr("Gerando diagrama…")}
          </span>
        </div>
      )}
      {!waiting && (!drawn || showCode) && (
        <>
          {(state === "failed" || tooBig) && !showCode && (
            <figcaption className="diagramNote">
              <span>
                {tooBig
                  ? tr(
                      "Diagrama grande demais para desenhar. Mostrando o código.",
                    )
                  : tr(
                      "Não foi possível desenhar este diagrama: {0}",
                      error || tr("erro desconhecido"),
                    )}
              </span>
              {!tooBig && actions.ask && (
                <button type="button" onClick={askFix}>
                  <MessageSquareText aria-hidden />
                  {tr("Pedir correção ao agente")}
                </button>
              )}
            </figcaption>
          )}
          <Code language="mermaid" source={source} />
        </>
      )}
      {zoomed && (
        <Suspense fallback={null}>
          <DiagramViewer svg={zoomed} onClose={() => setZoomed(null)} />
        </Suspense>
      )}
    </figure>
  );
}
