import { tr } from "./i18n";
import { CloseButton } from "./CloseButton";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { Maximize2, PanelsTopLeft } from "lucide-react";
import { filePath, useReadingActions } from "./readingActions";

/** Where show_page pages are served from (pages.rs): their own scheme, sandboxed, without network. */
export const pageUrl = (id: number, mode: string, check = false) =>
  `borax-page://localhost/${id}#mode=${mode}${check ? "&check" : ""}`;

/** The app's tokens the kit reads, sent to each page so it matches the window's light or dark look. */
const TOKENS = [
  "--color-text-primary",
  "--color-text-secondary",
  "--color-text-muted",
  "--color-border",
  "--color-surface-elevated",
  "--color-sidebar",
  "--color-accent",
  "--color-secondary",
  "--color-primary-soft",
  "--color-danger",
  "--color-success",
  "--color-warning",
  "--chat-background",
  "--sans",
];

export function pageTheme(
  from: Element = document.querySelector(".studio") ?? document.documentElement,
) {
  const style = getComputedStyle(from);
  const vars: Record<string, string> = {};
  for (const name of TOKENS) {
    const value = style.getPropertyValue(name).trim();
    if (value) vars[name] = value;
  }
  return { vars, mode: style.colorScheme.includes("dark") ? "dark" : "light" };
}

type KitMessage = {
  source?: string;
  type?: string;
  value?: unknown;
  path?: unknown;
  text?: unknown;
  errors?: unknown;
  issues?: unknown;
};

/** Messages from one frame only, in the kit's shape. A page can't reach anything else. */
function fromFrame(
  e: MessageEvent,
  frame: HTMLIFrameElement | null,
): KitMessage | null {
  if (!frame || e.source !== frame.contentWindow) return null;
  const data = e.data as KitMessage;
  return data && typeof data === "object" && data.source === "borax-page"
    ? data
    : null;
}

const strings = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === "string")
        .slice(0, 10)
        .map((s) => s.slice(0, 400))
    : [];

/** A page frame: sends the theme when the kit is ready, follows its height, and turns its clicks into actions. */
function useFrame(
  frame: React.RefObject<HTMLIFrameElement | null>,
  onReport?: (r: { errors: string[]; issues: string[] }) => void,
) {
  const [height, setHeight] = useState(120);
  const actions = useReadingActions();
  const latest = useRef({ actions, onReport });
  latest.current = { actions, onReport };
  useEffect(() => {
    const send = () =>
      frame.current?.contentWindow?.postMessage(
        { type: "theme", ...pageTheme() },
        "*",
      );
    const receive = (e: MessageEvent) => {
      const data = fromFrame(e, frame.current);
      if (!data) return;
      const { actions, onReport } = latest.current;
      if (data.type === "ready") send();
      else if (data.type === "height" && typeof data.value === "number")
        setHeight(Math.min(Math.max(Math.ceil(data.value), 40), 4000));
      else if (data.type === "open" && typeof data.path === "string") {
        const path = filePath(data.path);
        if (path) actions.openFile?.(path);
      } else if (
        data.type === "ask" &&
        typeof data.text === "string" &&
        data.text.trim()
      )
        actions.ask?.(data.text.slice(0, 2000));
      else if (data.type === "report")
        onReport?.({
          errors: strings(data.errors),
          issues: strings(data.issues),
        });
    };
    window.addEventListener("message", receive);
    // A theme change in the window reaches pages already open.
    const studio = document.querySelector(".studio");
    const observer = new MutationObserver(send);
    if (studio)
      observer.observe(studio, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    media?.addEventListener("change", send);
    return () => {
      window.removeEventListener("message", receive);
      observer.disconnect();
      media?.removeEventListener("change", send);
    };
  }, [frame]);
  return height;
}

function Frame({
  id,
  title,
  className,
}: {
  id: number;
  title: string;
  className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const height = useFrame(frame);
  const [mode] = useState(() => pageTheme().mode);
  return (
    <iframe
      ref={frame}
      className={className}
      title={title}
      src={pageUrl(id, mode)}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      style={className === "pageFull" ? undefined : { height }}
    />
  );
}

/** A page an agent showed with show_page, inside the reply. */
export function PageFrame({ id, title }: { id: number; title: string }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const keys = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [full]);
  return (
    <figure className="page" aria-label={title}>
      <div className="codeBar pageBar">
        <span>
          <PanelsTopLeft aria-hidden />
          {title}
        </span>
        <button
          type="button"
          title={tr("Ampliar")}
          aria-label={tr("Ampliar página")}
          onClick={() => setFull(true)}
        >
          <Maximize2 />
        </button>
      </div>
      <Frame id={id} title={title} className="pageInline" />
      {full &&
        createPortal(
          <div
            className="diagramViewer"
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            <div className="diagramViewerBar">
              <span>{title}</span>
              <CloseButton
                className=""
                hint={tr("Fechar (Esc)")}
                onClick={() => setFull(false)}
              />
            </div>
            <div className="pageStage">
              <Frame id={id} title={title} className="pageFull" />
            </div>
          </div>,
          document.querySelector(".studio") ?? document.body,
        )}
    </figure>
  );
}

/** Longest the window waits for a page's report before the agent hears it couldn't be checked. */
const CHECK_MS = 10_000;

/** Width pages are checked at: the chat's reading column, as the user will see them. */
function checkWidth() {
  const column = document.querySelector(".chatEntries .reading, .reading");
  const width = column?.getBoundingClientRect().width ?? 0;
  return Math.round(width > 200 ? width : 720);
}

function Check({ id, done }: { id: number; done: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const finished = useRef(false);
  const [mode] = useState(() => pageTheme().mode);
  const [width] = useState(checkWidth);
  const finish = (report: { errors: string[]; issues: string[] } | null) => {
    if (finished.current) return;
    finished.current = true;
    if (report)
      void invoke("page_report", { id, report }).catch(() => undefined);
    done();
  };
  useFrame(frame, finish);
  useEffect(() => {
    const timer = setTimeout(() => finish(null), CHECK_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <iframe
      ref={frame}
      className="pageCheck"
      title={tr("Verificação da página")}
      aria-hidden="true"
      tabIndex={-1}
      src={pageUrl(id, mode, true)}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      style={{ width }}
    />
  );
}

/**
 * Draws each page the agent asks to show out of sight, at the chat's width, and hands the kit's report back to the
 * show_page tool (pages.rs), which decides whether the user sees it. One page at a time.
 */
export function PageChecker() {
  const [queue, setQueue] = useState<number[]>([]);
  useEffect(() => {
    const off = listen<number>("page-check", (e) => {
      if (Number.isSafeInteger(e.payload)) setQueue((q) => [...q, e.payload]);
    });
    return () => void off.then((f) => f());
  }, []);
  const current = queue[0];
  if (current === undefined) return null;
  return (
    <Check
      key={current}
      id={current}
      done={() => setQueue((q) => q.slice(1))}
    />
  );
}
