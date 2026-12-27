import { syntaxHighlighting } from "@codemirror/language";
import { StateEffect, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { RootContent } from "hast";
import { codeChunks, fileLanguage, highlighter } from "./codeSyntax";

// Reuse the preview's token tree, including nested scopes such as PHP strings.
function marks(source: string, language: string, offset: number) {
  const ranges: Range<Decoration>[] = [];
  function walk(nodes: RootContent[]) {
    for (const node of nodes) {
      if (node.type === "text") offset += node.value.length;
      if (node.type !== "element") continue;
      const from = offset;
      walk(node.children);
      const names = node.properties.className;
      if (from < offset && Array.isArray(names))
        ranges.push(
          Decoration.mark({ class: names.join(" ") }).range(from, offset),
        );
    }
  }
  try {
    walk(highlighter.highlight(language, source).children);
    return ranges;
  } catch {
    return [];
  }
}

const repaint = StateEffect.define<null>();

export function editorSyntax(path: string) {
  const language = fileLanguage(path);
  // Keep language support for indentation and folding without a second palette.
  const base = syntaxHighlighting({ style: () => null });
  if (!highlighter.registered(language)) return base;
  return [
    base,
    ViewPlugin.fromClass(
      class {
        decorations = Decoration.none;
        timer?: number;
        from = 0;
        to = 0;

        constructor(view: EditorView) {
          this.paint(view);
        }

        paint(view: EditorView) {
          const ranges: Range<Decoration>[] = [];
          let start = 0;
          this.from = view.viewport.from;
          this.to = view.viewport.to;
          for (const part of codeChunks(view.state.doc.toString())) {
            const end = start + part.length;
            if (end > view.viewport.from && start < view.viewport.to) {
              this.from = Math.min(this.from, start);
              this.to = Math.max(this.to, end);
              ranges.push(...marks(part, language, start));
            }
            start = end;
            if (end >= view.viewport.to) break;
          }
          this.decorations = Decoration.set(ranges, true);
        }

        update(update: ViewUpdate) {
          if (update.docChanged) {
            this.decorations = this.decorations.map(update.changes);
            clearTimeout(this.timer);
            this.timer = window.setTimeout(() => {
              update.view.dispatch({ effects: repaint.of(null) });
            }, 80);
          } else if (
            update.transactions.some((t) =>
              t.effects.some((e) => e.is(repaint)),
            ) ||
            (update.viewportChanged &&
              (update.view.viewport.from < this.from ||
                update.view.viewport.to > this.to))
          ) {
            this.paint(update.view);
          }
        }

        destroy() {
          clearTimeout(this.timer);
        }
      },
      { decorations: (plugin) => plugin.decorations },
    ),
  ];
}
