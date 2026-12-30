import { language, tr, trm } from "./i18n";
import {
  FilePen,
  Globe,
  Mail,
  Paperclip,
  Send,
  ShieldQuestion,
  SquarePen,
  SquareTerminal,
} from "lucide-react";
import type { Field } from "./ReplyForm";

type Style = "text" | "people" | "subject" | "body" | "html" | "files" | "code";
type Row = { label: string; style: Style; items: string[] };
export type Card = {
  kind: "mail" | "draft" | "command" | "file" | "web" | "tool";
  title: string;
  connection: string;
  confirm: string;
  remember: boolean;
  rows: Row[];
  details: Row[];
  link?: string;
};
export type Pending = {
  key: string;
  detail: string;
  fields?: Field[];
  waiting?: number;
  card?: Card;
};
const icons = {
  mail: Mail,
  draft: SquarePen,
  command: SquareTerminal,
  file: FilePen,
  web: Globe,
  tool: ShieldQuestion,
};

export function Waiting({ count = 0 }: { count?: number }) {
  if (!count) return null;
  return (
    <small className="permissionWaiting" role="status">
      {count === 1
        ? tr("Mais 1 pedido aguardando")
        : tr("Mais {0} pedidos aguardando", count)}
    </small>
  );
}

/** Texto de um e-mail em HTML, com o destino real de cada link. */
export function readable(html: string) {
  const page = new DOMParser().parseFromString(html, "text/html");
  page.querySelectorAll("style, script, title").forEach((el) => el.remove());
  page.querySelectorAll("a[href]").forEach((el) => {
    const href = el.getAttribute("href")!.replace(/^mailto:/i, "");
    if (!el.textContent?.includes(href)) el.append(` (${href})`);
  });
  page.querySelectorAll("img").forEach((el) => el.replaceWith(tr("[imagem]")));
  page.querySelectorAll("li").forEach((el) => el.prepend("• "));
  page.querySelectorAll("br").forEach((el) => el.replaceWith("\n"));
  page
    .querySelectorAll("p, div, li, tr, h1, h2, h3, h4, blockquote")
    .forEach((el) => el.append("\n"));
  return (page.body.textContent ?? "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Rótulos que em inglês dependem do contexto do pedido. */
const labelOf = (label: string) =>
  language() === "en" && label === "Início"
    ? "Start"
    : language() === "en" && label === "Local"
      ? "Location"
      : trm(label);

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl>
      {rows.map(({ label, style, items }, i) => (
        <div key={i} data-style={style}>
          <dt>{labelOf(label)}</dt>
          <dd>
            {style === "people" || style === "files"
              ? items.map((item, j) => (
                  <span key={j}>
                    {style === "files" && <Paperclip />}
                    {item === "Arquivo sem nome" ? tr(item) : item}
                  </span>
                ))
              : style === "html"
                ? readable(items[0])
                : style === "text"
                  ? items
                      .map((v) => (v === "Sim" || v === "Não" ? tr(v) : v))
                      .join(", ")
                  : items.join(", ")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function PermissionCard({
  pending: { card, detail, waiting },
  disabled,
  decide,
}: {
  pending: Pending;
  disabled: boolean;
  decide: (allow: boolean, remember?: boolean) => void;
}) {
  const Icon = icons[card?.kind ?? "tool"];
  return (
    <section
      className="permission"
      aria-label={tr("Pedido de autorização")}
      data-kind={card?.kind}
    >
      <div className="permissionHead">
        <Icon />
        <div>
          <strong>{trm(card?.title) ?? tr("Permitir esta operação?")}</strong>
          {card?.connection && <span>{card.connection}</span>}
        </div>
      </div>
      {card ? (
        <>
          {card.rows.length > 0 && <Rows rows={card.rows} />}
          {card.details.length > 0 && (
            <details>
              <summary>{tr("Ver detalhes")}</summary>
              <Rows rows={card.details} />
            </details>
          )}
        </>
      ) : (
        <pre>{detail}</pre>
      )}
      <div className="permissionActions">
        <Waiting count={waiting} />
        <button
          className="action"
          disabled={disabled}
          onClick={() => decide(false)}
        >
          {tr("Recusar")}
        </button>
        {card?.remember && (
          <button
            className="action"
            disabled={disabled}
            onClick={() => decide(true, true)}
          >
            {tr("Permitir nesta conversa")}
          </button>
        )}
        <button
          className="action primary"
          disabled={disabled}
          onClick={() => decide(true)}
        >
          {card?.kind === "mail" && <Send />}
          {trm(card?.confirm) ?? tr("Permitir uma vez")}
        </button>
      </div>
    </section>
  );
}
