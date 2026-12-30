import { tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import type { Jira, JiraCategory } from "./TaskJira";

export type StatusOption = {
  name: string;
  category: JiraCategory;
  count: number;
};
const order: JiraCategory[] = ["new", "indeterminate", "done", ""];
export const categoryNames: Record<JiraCategory, string> = {
  new: "Pendentes",
  indeterminate: "Em andamento",
  done: "Concluídos",
  "": "Aguardando sincronização",
};
function categoryOf(j: Pick<Jira, "category" | "completed">): JiraCategory {
  return j.category || (j.completed ? "done" : "");
}
/** Status usados pelas demandas, na ordem das categorias do Jira e depois por nome. */
export function statusOptions(
  items: Pick<Jira, "status" | "category" | "completed">[],
  keep: string[] = [],
) {
  const map = new Map<string, StatusOption>();
  for (const j of items) {
    const name = j.status.trim();
    if (!name) continue;
    const found = map.get(name);
    const category = categoryOf(j);
    if (found) {
      found.count++;
      if (!found.category) found.category = category;
    } else map.set(name, { name, category, count: 1 });
  }
  for (const name of keep)
    if (!map.has(name)) map.set(name, { name, category: "", count: 0 });
  return [...map.values()].sort(
    (a, b) =>
      order.indexOf(a.category) - order.indexOf(b.category) ||
      a.name.localeCompare(b.name, "pt-BR"),
  );
}
/** Sem seleção, tudo passa. Com seleção, tarefas locais ficam de fora. */
export function matchesStatus(jira: Jira | null, selected: string[]) {
  return !selected.length || (!!jira && selected.includes(jira.status.trim()));
}
const storeKey = (project: number) => "borax.tasks.status." + project;
export function savedStatuses(project: number): string[] {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(storeKey(project)) ?? "[]",
    );
    return Array.isArray(value)
      ? value
          .filter((v): v is string => typeof v === "string" && v.length <= 256)
          .slice(0, 100)
      : [];
  } catch {
    return [];
  }
}
export function saveStatuses(project: number, value: string[]) {
  try {
    if (value.length)
      localStorage.setItem(storeKey(project), JSON.stringify(value));
    else localStorage.removeItem(storeKey(project));
  } catch {
    // Sem armazenamento local, a escolha vale até fechar a página.
  }
}

/** Comparação sem acentos e sem caixa, para a busca dentro dos menus. */
export function fold(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}
/** Menu suspenso com busca: fecha ao clicar fora e com Esc, e foca a busca ao abrir. */
function useMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  const [term, type] = useState("");
  useEffect(() => {
    function outside(e: PointerEvent) {
      const el = ref.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return {
    ref,
    term,
    type,
    props: {
      ref,
      onToggle() {
        const el = ref.current;
        if (!el) return;
        if (el.open)
          requestAnimationFrame(() =>
            el
              .querySelector<HTMLInputElement>(".taskMenuSearch input")
              ?.focus(),
          );
        else type("");
      },
      onKeyDown(e: React.KeyboardEvent) {
        if (e.key === "Escape" && ref.current?.open) {
          e.stopPropagation();
          ref.current.open = false;
          ref.current.querySelector("summary")?.focus();
        }
      },
    },
  };
}
function MenuSearch({
  label,
  term,
  type,
}: {
  label: string;
  term: string;
  type: (v: string) => void;
}) {
  return (
    <label className="taskMenuSearch">
      <Search aria-hidden="true" />
      <input
        aria-label={label}
        placeholder={label}
        value={term}
        onChange={(e) => type(e.target.value)}
      />
    </label>
  );
}

export function StatusFilter({
  options,
  selected,
  change,
  counts = true,
}: {
  options: StatusOption[];
  selected: string[];
  change: (value: string[]) => void;
  counts?: boolean;
}) {
  const menu = useMenu();
  const q = fold(menu.term);
  const groups = order
    .map((category) => ({
      category,
      items: options.filter(
        (o) => o.category === category && (!q || fold(o.name).includes(q)),
      ),
    }))
    .filter((g) => g.items.length);
  return (
    <details className="taskStatus" {...menu.props}>
      <summary aria-label={tr("Filtrar status")}>
        {selected.length ? tr("Status · {0}", selected.length) : tr("Status")}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="taskStatusMenu" role="group" aria-label={tr("Status")}>
        {options.length > 0 && (
          <MenuSearch
            label={tr("Buscar status")}
            term={menu.term}
            type={menu.type}
          />
        )}
        {!options.length && <small>{tr("Nenhum status sincronizado.")}</small>}
        {options.length > 0 && !groups.length && (
          <small>{tr("Nenhum status encontrado.")}</small>
        )}
        {groups.map((g) => (
          <fieldset key={g.category}>
            <legend>{tr(categoryNames[g.category])}</legend>
            {g.items.map((o) => (
              <label key={o.name}>
                <input
                  type="checkbox"
                  checked={selected.includes(o.name)}
                  onChange={(e) =>
                    change(
                      e.target.checked
                        ? [...selected, o.name]
                        : selected.filter((s) => s !== o.name),
                    )
                  }
                />
                <span>{o.name}</span>
                {counts && o.count > 0 && <b>{o.count}</b>}
              </label>
            ))}
          </fieldset>
        ))}
        {selected.length > 0 && (
          <button type="button" onClick={() => change([])}>
            {tr("Limpar status")}
          </button>
        )}
      </div>
    </details>
  );
}

export type EpicOption = { key: string; name: string; done: boolean };
/** Filtro de épico com busca por chave ou título. Uma escolha por vez. */
export function EpicFilter({
  options,
  selected,
  change,
}: {
  options: EpicOption[];
  selected: string;
  change: (value: string) => void;
}) {
  const menu = useMenu();
  const q = fold(menu.term);
  const shown = options.filter(
    (e) => !q || fold(e.key + " " + e.name).includes(q),
  );
  const current = options.find((e) => e.key === selected);
  function pick(value: string) {
    change(value);
    if (menu.ref.current) menu.ref.current.open = false;
  }
  return (
    <details className="taskStatus taskEpic" {...menu.props}>
      <summary
        aria-label={tr("Filtrar épico")}
        title={current ? current.key + " · " + current.name : undefined}
      >
        <span>
          {selected ? (current ? current.name : selected) : tr("Épicos")}
        </span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="taskStatusMenu" role="group" aria-label={tr("Épicos")}>
        <MenuSearch
          label={tr("Buscar épico")}
          term={menu.term}
          type={menu.type}
        />
        {!q && (
          <label>
            <input
              type="radio"
              name="taskEpic"
              checked={!selected}
              onChange={() => pick("")}
            />
            <span>{tr("Todos os épicos")}</span>
          </label>
        )}
        {shown.map((e) => (
          <label key={e.key}>
            <input
              type="radio"
              name="taskEpic"
              checked={selected === e.key}
              onChange={() => pick(e.key)}
            />
            <span>
              {e.name}
              <small>
                {e.key}
                {e.done ? tr(" · concluído") : ""}
              </small>
            </span>
          </label>
        ))}
        {!options.length && (
          <small>{tr("Nenhum épico encontrado no projeto.")}</small>
        )}
        {options.length > 0 && !shown.length && (
          <small>{tr("Nenhum épico encontrado.")}</small>
        )}
      </div>
    </details>
  );
}
