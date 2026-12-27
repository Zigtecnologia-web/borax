import type { Jira } from "./TaskJira";

type Row = Record<string, unknown>;
function record(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
}
function image(value: unknown) {
  if (typeof value !== "string" || value.length > 1024) return "";
  const gravatar = value.match(
    /^https:\/\/secure\.gravatar\.com\/avatar\/([a-f0-9]{32}|[a-f0-9]{64})(?:\?.*)?$/i,
  );
  if (gravatar)
    return "https://secure.gravatar.com/avatar/" + gravatar[1] + "?d=404";
  return /^https:\/\/avatar-management--avatars\.us-west-2\.prod\.public\.atl-paas\.net\/[^?#]+$/.test(
    value,
  ) && !value.includes("/initials/")
    ? value
    : "";
}
function person(raw: unknown) {
  const user = record(raw),
    urls = record(user.avatarUrls);
  const name =
    [user.displayName, user.name, raw]
      .find((n): n is string => typeof n === "string" && !!n.trim())
      ?.trim() ?? "";
  const avatar =
    ["48x48", "32x32", "24x24", "16x16"]
      .map((size) => urls[size])
      .concat(user.avatarUrl, user.picture)
      .map(image)
      .find(Boolean) ?? "";
  return { name, avatar };
}
export function people(fields: Row) {
  const a = person(fields.assignee),
    r = person(fields.reporter);
  return {
    assignee: a.name,
    avatar: a.avatar,
    reporter: r.name,
    reporterAvatar: r.avatar,
  };
}
export class JiraPhotos {
  private pending = new Map<
    string,
    Array<{ jira: Jira; field: "avatar" | "reporterAvatar" }>
  >();
  collect(jira: Jira, fields: Row) {
    for (const role of ["assignee", "reporter"] as const) {
      const id = record(fields[role]).accountId,
        field = role === "reporter" ? "reporterAvatar" : "avatar";
      if (
        !jira[role] ||
        jira[field] ||
        typeof id !== "string" ||
        !/^[a-zA-Z0-9:_-]{1,128}$/.test(id)
      )
        continue;
      const group = this.pending.get(id) ?? [];
      group.push({ jira, field });
      this.pending.set(id, group);
    }
  }
  async fill(read: (ids: string[]) => Promise<unknown>) {
    const found = await peoplePhotos([...this.pending.keys()], read);
    for (const [id, url] of found)
      for (const { jira, field } of this.pending.get(id) ?? []) jira[field] = url;
  }
}
/** Busca fotos por accountId em lotes de 10. Falhas encerram a busca sem afetar o restante. */
export async function peoplePhotos(
  ids: string[],
  read: (ids: string[]) => Promise<unknown>,
) {
  const found = new Map<string, string>();
  const valid = [...new Set(ids)].filter((id) =>
    /^[a-zA-Z0-9:_-]{1,128}$/.test(id),
  );
  for (let i = 0; i < valid.length; i += 10) {
    const batch = valid.slice(i, i + 10);
    try {
      const { items } = record(await read(batch));
      if (!Array.isArray(items)) break;
      for (const item of items) {
        const data = record(record(record(item).data).data);
        const identity = record(record(record(data.facets).identity).data);
        const id = identity.accountId;
        const url = image(identity.picture);
        if (url && typeof id === "string" && batch.includes(id)) found.set(id, url);
      }
    } catch {
      break;
    }
  }
  return found;
}
