import { tr } from "./i18n";
import {
  Fragment,
  useMemo,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import type { RootContent } from "hast";
import { highlighter } from "./codeSyntax";
import type { unified } from "./Changes";

type View = ReturnType<typeof unified>;

// Tokenize blocks before splitting them so comments and strings retain their
// syntax across lines. Keep large files bounded and only render visible rows.
function paint(lines: string[], language: string, wanted: Set<number>) {
  const result = new Map<number, ReactNode[]>();
  if (!highlighter.registered(language)) return result;
  let start = 0;
  while (start < lines.length) {
    let end = start,
      length = 0,
      needed = false;
    do {
      length += lines[end].length + 1;
      needed ||= wanted.has(end);
      end++;
    } while (end < lines.length && length < 48000);
    if (needed && length <= 96000) {
      let index = start;
      function walk(nodes: RootContent[], classes: string) {
        for (const node of nodes) {
          if (node.type === "element") {
            const names = node.properties.className;
            walk(
              node.children,
              classes + " " + (Array.isArray(names) ? names.join(" ") : ""),
            );
          } else if (node.type === "text") {
            node.value.split("\n").forEach((part, i) => {
              if (i) index++;
              if (!part || !wanted.has(index)) return;
              const row = result.get(index) ?? [];
              row.push(
                classes ? (
                  <span className={classes} key={row.length}>
                    {part}
                  </span>
                ) : (
                  part
                ),
              );
              result.set(index, row);
            });
          }
        }
      }
      try {
        walk(
          highlighter.highlight(language, lines.slice(start, end).join("\n"))
            .children,
          "",
        );
      } catch {
        for (let i = start; i < end; i++) result.delete(i);
      }
    }
    start = end;
  }
  return result;
}

export default function DiffCode({
  view,
  visible,
  start,
  size,
  language,
}: {
  view: View;
  visible: View["rows"];
  start: number;
  size: number;
  language: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () => visible.slice(start, start + size),
    [visible, start, size],
  );
  const colors = useMemo(() => {
    const old = new Set<number>(),
      next = new Set<number>();
    for (const { a, b } of rows)
      if (b !== undefined) next.add(b);
      else if (a !== undefined) old.add(a);
    return {
      old: paint(view.old, language, old),
      next: paint(view.next, language, next),
    };
  }, [view, rows, language]);
  useLayoutEffect(() => {
    const pane = ref.current!;
    pane.scrollTo(0, 0);
    const first = pane.querySelector("[data-tone]");
    if (first && start === 0) {
      const offset =
        first.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (offset > pane.clientHeight * 0.6)
        pane.scrollTop = Math.max(0, offset - 80);
    }
  }, [rows, start]);
  return (
    <div
      className="preview diffCode"
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label={tr("Alterações no código")}
    >
      <div className="diffLines">
        {rows.map(({ a, b, change }, i) => {
          const removed = b === undefined;
          const n = b ?? a!;
          const side = removed ? "old" : "next";
          const prev = rows[i - 1];
          const gap =
            prev && a !== undefined && prev.a !== undefined
              ? a - prev.a - 1
              : prev && b !== undefined && prev.b !== undefined
                ? b - prev.b - 1
                : 0;
          const noBreak = removed ? view.oldNoNewline : view.newNoNewline;
          return (
            <Fragment key={i}>
              {gap > 0 && (
                <div className="diffGap">
                  ···{" "}
                  {gap === 1
                    ? tr("1 linha sem alteração")
                    : tr("{0} linhas sem alteração", gap)}
                </div>
              )}
              <div
                className="diffLine"
                data-tone={change ? (removed ? "minus" : "plus") : undefined}
              >
                <i>
                  {n + 1}
                  <b>{change ? (removed ? "−" : "+") : ""}</b>
                </i>
                <code>{colors[side].get(n) ?? view[side][n]}</code>
                {noBreak && n === view[side].length - 1 && (
                  <small> {tr("· Sem quebra final")}</small>
                )}
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
