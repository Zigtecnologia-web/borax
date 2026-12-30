import { locale, tr } from "./i18n";
import { useLayoutEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { EditorState, StateEffect, Compartment } from "@codemirror/state";
import { openSearchPanel } from "@codemirror/search";
import { indentWithTab } from "@codemirror/commands";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { editorSyntax } from "./editorSyntax";

const labels = EditorState.phrases.of({
  Find: "Buscar",
  Replace: "Substituir",
  next: "Próximo",
  previous: "Anterior",
  all: "Todos",
  "match case": "Diferenciar maiúsculas",
  regexp: "Expressão regular",
  "by word": "Palavra inteira",
  replace: "Substituir",
  "replace all": "Substituir tudo",
  close: "Fechar",
  "Go to line": "Ir para linha",
  go: "Ir",
});

type Props = {
  path: string;
  initial: string;
  onChange?: (text: string) => void;
  locked?: boolean;
  /** Só leitura: numeração e busca, sem alterar nem substituir. */
  readOnly?: boolean;
  /** Cada mudança do número abre o painel de busca. */
  search?: number;
};

export default function FileEditor({
  path,
  initial,
  onChange = () => {},
  locked = false,
  readOnly = false,
  search = 0,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const readonly = useRef(new Compartment());
  const changed = useRef(onChange);
  changed.current = onChange;
  useLayoutEffect(() => {
    const parent = host.current!;
    const breaks = initial.match(/\r\n?|\n/g) ?? [];
    const separator = breaks[0] ?? "\n";
    const mixed = breaks.some((line) => line !== separator);
    const editor = new EditorView({
      parent,
      doc: initial,
      extensions: [
        basicSetup,
        locale() === "en-US" ? [] : labels,
        EditorState.changeFilter.of(
          (transaction) => !transaction.startState.readOnly,
        ),
        keymap.of([indentWithTab]),
        editorSyntax(path),
        readonly.current.of(EditorState.readOnly.of(readOnly)),
        EditorView.contentAttributes.of({
          "aria-label": (readOnly ? tr("Visualizar ") : tr("Editar ")) + path,
          spellcheck: "false",
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const text = update.state.doc;
          if (!mixed)
            changed.current(text.sliceString(0, text.length, separator));
          else {
            let line = 0;
            changed.current(
              text.toString().replace(/\n/g, () => breaks[line++] ?? separator),
            );
          }
        }),
      ],
    });
    view.current = editor;
    const language = LanguageDescription.matchFilename(
      languages,
      path.split("/").pop()!,
    );
    void language
      ?.load()
      .then((support) => {
        if (view.current === editor)
          editor.dispatch({ effects: StateEffect.appendConfig.of(support) });
      })
      .catch(() => {}); // Texto simples continua disponível sem a gramática.
    editor.focus();
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [path, initial]);
  useLayoutEffect(() => {
    view.current?.dispatch({
      effects: readonly.current.reconfigure(
        EditorState.readOnly.of(locked || readOnly),
      ),
    });
  }, [locked, readOnly]);
  useLayoutEffect(() => {
    if (search && view.current) openSearchPanel(view.current);
  }, [search]);
  return <div ref={host} className="fileEditor" />;
}
