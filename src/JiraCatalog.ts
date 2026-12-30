export type Row = Record<string, unknown>;
export function obj(v: unknown): Row {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("Resposta inesperada do Jira.");
  return v as Row;
}
export function str(v: unknown, field = "campo obrigatório") {
  if (typeof v !== "string" || !v.trim())
    throw Error(`O Jira não retornou ${field}.`);
  return v;
}
export function array(v: unknown) {
  if (!Array.isArray(v)) throw Error("Lista ausente na resposta do Jira.");
  return v.map(obj);
}
export function jiraAccount(value: unknown) {
  const u = obj(value);
  const id = str(
    u.account_id ?? u.accountId,
    "o identificador da conta (accountId)",
  );
  return { id, name: String(u.name ?? u.displayName ?? id) };
}
export type JiraProject = { key: string; name: string };
export const validKey = /^[A-Z][A-Z0-9_]{0,49}$/;
export function projectPage(payload: unknown, offset: number) {
  const data = obj(payload);
  const values = array(data.values ?? data.projects);
  if (data.startAt != null && data.startAt !== offset)
    throw Error("O Jira retornou uma página fora de ordem.");
  const items = values.map((row) => {
    const key = str(row.key, "a sigla do projeto");
    if (!validKey.test(key))
      throw Error("O Jira retornou uma sigla de projeto inválida.");
    return { key, name: str(row.name, "o nome do projeto") };
  });
  const end = offset + values.length;
  const more =
    data.isLast === false ||
    (data.isLast == null && typeof data.total === "number" && end < data.total);
  if (more && !items.length)
    throw Error("A página de projetos está incompleta. Tente novamente.");
  return { items, next: more ? end : null };
}
export function filterProjects(items: JiraProject[], query: string) {
  const normalize = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = normalize(query.trim());
  return items.filter((p) => normalize(p.name + " " + p.key).includes(q));
}
