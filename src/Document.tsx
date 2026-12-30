import { tr } from "./i18n";
import { createContext, useContext, useState } from "react";
import Markdown, {
  type Components,
  type ExtraProps,
  type Options,
} from "react-markdown";
import { invoke } from "@tauri-apps/api/core";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import remarkGfm from "remark-gfm";
import { BookOpen, CodeXml } from "lucide-react";
import Code from "./Code";
import Diagram from "./Diagram";
import { fileLanguage } from "./codeSyntax";

function Link({
  href,
  children,
}: {
  href?: string;
  children?: React.ReactNode;
}) {
  const [failed, fail] = useState(false);
  if (!href || !/^https?:\/\//i.test(href))
    return <span title={href}>{children}</span>;
  return (
    <>
      <button
        type="button"
        className="linkText"
        title={href}
        onClick={(e) => {
          e.preventDefault();
          void invoke("open_link", { href }).catch(() => fail(true));
        }}
        onAuxClick={(e) => e.preventDefault()}
      >
        {children}
      </button>
      {failed && <small>{tr("Não foi possível abrir este endereço.")}</small>}
    </>
  );
}

/** Turns single line breaks into hard breaks, outside fenced code. */
export function keepLineBreaks(source: string) {
  let fenced = false;
  return source
    .split("\n")
    .map((line, i, all) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      const next = all[i + 1];
      if (fenced || !line.trim() || !next?.trim() || /^\s*(```|~~~)/.test(line))
        return line;
      return line.replace(/\s*$/, "  ");
    })
    .join("\n");
}

/** The Markdown being drawn, so a code block can tell whether its fence is closed yet. */
const MarkdownText = createContext("");

/** A fenced block is open while a reply is still streaming it: its last line is not the closing fence. */
export function fenceClosed(markdown: string, start?: number, end?: number) {
  if (start == null || end == null) return true;
  const lines = markdown
    .slice(start, end)
    .split("\n")
    .map((line) => line.replace(/^[\s>]*/, "").trimEnd());
  const open = /^(`{3,}|~{3,})/.exec(lines[0] ?? "");
  if (!open || lines.length < 2) return !open;
  const mark = open[1];
  const last = lines[lines.length - 1];
  return last.length >= mark.length && [...last].every((c) => c === mark[0]);
}

function Pre({ node, children }: ExtraProps & { children?: React.ReactNode }) {
  const markdown = useContext(MarkdownText);
  const code = node?.children[0];
  if (code?.type !== "element" || code.tagName !== "code")
    return <pre>{children}</pre>;
  const classes = code.properties.className;
  const label = Array.isArray(classes)
    ? classes.find((name) => String(name).startsWith("language-"))
    : undefined;
  const text = code.children
    .map((child) => (child.type === "text" ? child.value : ""))
    .join("");
  const language = String(label ?? "")
    .slice(9)
    .toLowerCase();
  const source = text.replace(/\n$/, "");
  if (language === "mermaid")
    return (
      <Diagram
        source={source}
        complete={fenceClosed(
          markdown,
          node?.position?.start.offset,
          node?.position?.end.offset,
        )}
      />
    );
  return <Code language={language} source={source} />;
}

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins: Options["rehypePlugins"] = [
  [
    rehypeKatex,
    {
      trust: false,
      strict: "ignore",
      maxSize: 20,
      maxExpand: 300,
      output: "htmlAndMathml",
    },
  ],
];
// Built once: a new object each render would give React new component types, and every diagram, link and code
// block would be thrown away and drawn again whenever the screen around them re-renders.
const components: Components = {
  a: Link,
  img: ({ alt }) => <span className="imageAlt">{alt || tr("Imagem")}</span>,
  pre: Pre,
  table: ({ children }) => (
    <div className="tableFrame">
      <table>{children}</table>
    </div>
  ),
};

export function Reading({
  source,
  breaks = false,
  className = "",
}: {
  source: string;
  breaks?: boolean;
  className?: string;
}) {
  const markdown = breaks ? keepLineBreaks(source) : source;
  return (
    <div className={("reading " + className).trim()}>
      <MarkdownText.Provider value={markdown}>
        <Markdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          skipHtml
          components={components}
        >
          {markdown}
        </Markdown>
      </MarkdownText.Provider>
    </div>
  );
}

export default function Document({
  path,
  source,
}: {
  path: string;
  source: string;
}) {
  const [raw, setRaw] = useState(false);
  const extension = fileLanguage(path);
  const markdown = ["md", "markdown", "mdown", "mkd", "mdx"].includes(
    extension,
  );
  return (
    <>
      {markdown && (
        <div
          className="readMode"
          role="group"
          aria-label={tr("Visualização do Markdown")}
        >
          <button aria-pressed={!raw} onClick={() => setRaw(false)}>
            <BookOpen />
            {tr("Leitura")}
          </button>
          <button aria-pressed={raw} onClick={() => setRaw(true)}>
            <CodeXml />
            {tr("Código-fonte")}
          </button>
        </div>
      )}
      {markdown && !raw ? (
        <Reading source={source} />
      ) : (
        <Code language={extension} source={source} />
      )}
    </>
  );
}
