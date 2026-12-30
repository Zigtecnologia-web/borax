import { useSyncExternalStore } from "react";
import en from "./en.json";

/** Escolha gravada nas preferências; ausente = seguir o sistema (ADR 118). */
export type LanguageChoice = "pt" | "en";
export type Language = LanguageChoice;
type Arg = string | number | null | undefined;

const catalog = en as Record<string, string>;
let current: Language = "pt";
const watchers = new Set<() => void>();

export const language = () => current;
/** Localidade para datas e números. */
export const locale = () => (current === "en" ? "en-US" : "pt-BR");

export function resolveLanguage(
  choice: LanguageChoice | undefined,
  system: string = navigator.language,
): Language {
  return choice ?? (/^pt\b/i.test(system) ? "pt" : "en");
}
export function setLanguage(next: Language) {
  if (typeof document !== "undefined")
    document.documentElement.lang = next === "en" ? "en" : "pt-BR";
  if (next === current) return;
  current = next;
  watchers.forEach((notify) => notify());
}
/** Redesenha o componente quando o idioma muda. */
export const useLanguage = () =>
  useSyncExternalStore((notify) => {
    watchers.add(notify);
    return () => void watchers.delete(notify);
  }, language);

const fill = (text: string, args: readonly Arg[]) =>
  text.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? ""));

/**
 * Traduz um texto do BÓRAX. A chave é o próprio texto em português, com {0},
 * {1}… nos valores. Um texto fora do catálogo volta como veio, então nomes e
 * conteúdos do usuário não mudam. Os valores nunca são traduzidos.
 */
export function tr(text: string, ...args: Arg[]): string {
  const found =
    current === "en" && Object.hasOwn(catalog, text) ? catalog[text] : text;
  return args.length ? fill(found, args) : found;
}

type Pattern = { match: RegExp; text: string };
let patterns: Pattern[] | undefined;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Modelos do catálogo com valores, do mais específico ao mais genérico. */
function templates() {
  return (patterns ??= Object.entries(catalog)
    .filter(
      ([key]) =>
        /\{\d+\}/.test(key) && key.replace(/\{\d+\}/g, "").trim().length > 7,
    )
    .sort(
      ([a], [b]) =>
        b.replace(/\{\d+\}/g, "").length - a.replace(/\{\d+\}/g, "").length,
    )
    .map(([key, text]) => {
      const order: string[] = [];
      const source = key
        .split(/(\{\d+\})/)
        .map((part) => {
          const slot = /^\{(\d+)\}$/.exec(part);
          if (!slot) return escape(part);
          order.push(slot[1]);
          return "([\\s\\S]*?)";
        })
        .join("");
      return {
        match: new RegExp(`^${source}$`),
        text: text.replace(
          /\{(\d+)\}/g,
          (_, i: string) => `{${order.indexOf(i)}}`,
        ),
      };
    }));
}

const known = new Map<string, string>();
/**
 * Traduz uma mensagem pronta, vinda do Rust ou do histórico. O Rust escreve em
 * português; a tradução acontece só na exibição, e mensagens já gravadas também
 * mudam de idioma. O que não é do BÓRAX, como a saída de um CLI, fica igual.
 */
export function trm(message: string): string;
export function trm(message: string | null | undefined): string | undefined;
export function trm(message: string | null | undefined) {
  if (current !== "en" || !message) return message ?? undefined;
  const cached = known.get(message);
  if (cached !== undefined) return cached;
  const result = translate(message);
  if (known.size > 500) known.clear();
  known.set(message, result);
  return result;
}
function translate(message: string): string {
  if (Object.hasOwn(catalog, message)) return catalog[message];
  const prefix = /^Error: /.exec(message);
  if (prefix) return prefix[0] + translate(message.slice(prefix[0].length));
  const cut = message.indexOf("\n\nDetalhes: ");
  if (cut > 0)
    return `${translate(message.slice(0, cut))}\n\nDetails: ${message.slice(cut + 12)}`;
  if (message.length > 2000) return message;
  const asked = action(message);
  if (asked) return asked;
  for (const { match, text } of templates()) {
    const found = match.exec(message);
    if (found) return fill(text, found.slice(1).map(sentence));
  }
  // "arquivo.pdf: motivo": o nome fica como está.
  const colon = message.lastIndexOf(": ");
  const reason = message.slice(colon + 2);
  if (colon > 0 && sentence(reason) !== reason)
    return `${message.slice(0, colon)}: ${sentence(reason)}`;
  // Mensagem do BÓRAX seguida da saída de outro programa.
  const line = message.indexOf("\n");
  if (line > 0 && sentence(message.slice(0, line)) !== message.slice(0, line))
    return sentence(message.slice(0, line)) + message.slice(line);
  return message;
}
/** Traduz só frases inteiras. Um valor curto pode ser um nome dado pela pessoa. */
const sentence = (text: string) =>
  text.length > 15 && Object.hasOwn(catalog, text) ? catalog[text] : text;

/** Vocabulário de `action` em src-tauri/src/agents/card.rs: "Criar evento?". */
const vocabulary: Record<string, string> = {
  criar: "create",
  adicionar: "add",
  alterar: "update",
  excluir: "delete",
  enviar: "send",
  responder: "reply",
  encaminhar: "forward",
  mover: "move",
  pesquisar: "search",
  consultar: "read",
  evento: "event",
  eventos: "events",
  agenda: "calendar",
  "e-mail": "email",
  "e-mails": "emails",
  mensagem: "message",
  mensagens: "messages",
  rascunho: "draft",
  rascunhos: "drafts",
  marcador: "label",
  marcadores: "labels",
  comentário: "comment",
  arquivo: "file",
  arquivos: "files",
  página: "page",
  páginas: "pages",
  tarefa: "task",
  tarefas: "tasks",
};
function action(message: string) {
  if (!message.endsWith("?")) return;
  const words = message.slice(0, -1).toLowerCase().split(" ");
  if (!words.every((word) => Object.hasOwn(vocabulary, word))) return;
  const text = words.map((word) => vocabulary[word]).join(" ");
  return `${text[0].toUpperCase()}${text.slice(1)}?`;
}
