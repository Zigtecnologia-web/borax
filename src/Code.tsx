import { tr } from "./i18n";
import { memo, useEffect, useRef, useState } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { Check, Copy, ListOrdered, WrapText } from "lucide-react";

import { codeChunks, highlighter } from "./codeSyntax";
import type { Root, ElementContent, RootContent } from "hast";
function numberLines(node: Root | Extract<RootContent, { type: "element" }>) {
  const result: ElementContent[] = [];
  for (const child of node.children) {
    if (child.type === "element") {
      numberLines(child);
      result.push(child);
    }
    if (child.type === "text") {
      child.value.split("\n").forEach((line, i) => {
        if (i)
          result.push(
            { type: "text", value: "\n" },
            {
              type: "element",
              tagName: "span",
              properties: { className: ["lineMark"] },
              children: [],
            },
          );
        result.push({ type: "text", value: line });
      });
    }
  }
  node.children = result;
}
function highlight(source: string, language: string, numbered: boolean) {
  try {
    const tree = highlighter.highlight(language, source);
    if (numbered) numberLines(tree);
    return toJsxRuntime(tree, { Fragment, jsx, jsxs });
  } catch {
    return source;
  }
}

// Keep the text searchable even before a distant block enters the viewport.
const Chunk = memo(function Chunk({
  source,
  language,
  first,
  numbered,
}: {
  source: string;
  language: string;
  first: boolean;
  numbered: boolean;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(
    first || typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (ready || !element.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setReady(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [ready]);
  return (
    <span ref={element}>
      {ready
        ? highlight(source, language, numbered)
        : numbered
          ? highlight(source, "plaintext", true)
          : source}
    </span>
  );
});

export default function Code({
  minimal = false,
  source,
  language,
}: {
  minimal?: boolean;
  source: string;
  language: string;
}) {
  const [state, status] = useState<"Copiar" | "Copiado" | "Falha ao copiar">(
    "Copiar",
  );
  useEffect(() => {
    if (state === "Copiar") return;
    const timer = setTimeout(() => status("Copiar"), 1800);
    return () => clearTimeout(timer);
  }, [state]);
  const [numbered, numbers] = useState(minimal);
  const [wrap, setWrap] = useState(true);
  const known = highlighter.registered(language);
  return (
    <div className="codeBlock">
      {!minimal && (
        <div className="codeBar">
          <span>{known ? language : tr("Texto")}</span>
          <button
            aria-label={tr("Numerar linhas")}
            title={tr("Numerar linhas")}
            aria-pressed={numbered}
            onClick={() => numbers(!numbered)}
          >
            <ListOrdered />
          </button>
          <button
            aria-label={tr("Quebrar linhas")}
            title={tr("Quebrar linhas")}
            aria-pressed={wrap}
            onClick={() => setWrap(!wrap)}
          >
            <WrapText />
          </button>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(source);
                status("Copiado");
              } catch {
                status("Falha ao copiar");
              }
            }}
          >
            {state === "Copiado" ? <Check /> : <Copy />}
            {tr(state)}
          </button>
        </div>
      )}
      <pre
        className={(numbered ? "numbered " : "") + (wrap ? "" : "unwrapped")}
      >
        <code>
          {numbered && <span className="lineMark" />}
          {known || numbered
            ? codeChunks(source).map((part, i) => (
                <Chunk
                  key={i}
                  source={part}
                  language={known ? language : "plaintext"}
                  numbered={numbered}
                  first={i === 0}
                />
              ))
            : source}
        </code>
      </pre>
    </div>
  );
}
