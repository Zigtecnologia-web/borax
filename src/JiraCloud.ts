// Conector de leitura. Nenhuma credencial OAuth chega ao JavaScript.
import { invoke } from "@tauri-apps/api/core";
import { jiraAccount, projectPage, obj, validKey } from "./JiraCatalog";

type Site = { id: string; name: string; url: string };
type Login = { session: string; sites: Site[] };
type Query =
  | { type: "account" }
  | { type: "projects"; offset: number }
  | { type: "assigned"; code: string; token?: string };

export type CloudIssue = {
  id: string;
  key: string;
  title: string;
  status: string;
  url: string;
};

export function cloudAvailable() {
  return invoke<boolean>("jira_cloud_available");
}

export async function connectCloud(project: number) {
  const { session, sites } = await invoke<Login>("jira_cloud_connect", {
    project,
  });
  let connected = true;
  function check() {
    if (!connected) throw Error("Conexão Jira encerrada.");
  }
  return {
    sites,
    async disconnect() {
      if (!connected) return;
      connected = false;
      await invoke("jira_cloud_disconnect", { project, session });
    },
    site(cloud: string) {
      check();
      const site = sites.find((row) => row.id === cloud);
      if (!site) throw Error("Site Jira não autorizado.");
      async function read(query: Query) {
        check();
        const result = await invoke<unknown>("jira_cloud_read", {
          project,
          session,
          cloud,
          query,
        });
        check();
        return result;
      }
      const account = async () => jiraAccount(await read({ type: "account" }));
      return {
        account,
        async projects(offset = 0) {
          return projectPage(await read({ type: "projects", offset }), offset);
        },
        // A prévia não tem identificador MCP nem é uma tarefa persistida.
        async preview(code: string) {
          if (!validKey.test(code)) throw Error("Projeto Jira inválido.");
          const user = await account();
          const results = new Map<string, CloudIssue>();
          const seen = new Set<string>();
          let skipped = 0;
          let token: string | undefined;
          do {
            if (seen.size >= 200 || seen.has(token ?? ""))
              throw Error("Paginação incompleta do Jira. Tente novamente.");
            seen.add(token ?? "");
            const page = obj(await read({ type: "assigned", code, token }));
            if (!Array.isArray(page.issues) || page.issues.length > 25)
              throw Error("Página de demandas inválida.");
            for (const raw of page.issues) {
              try {
                const { key, id, fields } = obj(raw);
                const { summary, status } = obj(fields);
                const label = obj(status).name;
                if (
                  typeof key !== "string" ||
                  !key.startsWith(code + "-") ||
                  !/^[A-Z][A-Z0-9_]*-\d+$/.test(key) ||
                  typeof id !== "string" ||
                  !id ||
                  typeof summary !== "string" ||
                  !summary.trim() ||
                  typeof label !== "string" ||
                  !label
                ) {
                  skipped++;
                  continue;
                }
                results.set(id, {
                  id,
                  key,
                  title: summary,
                  status: label,
                  url: site.url + "/browse/" + key,
                });
              } catch {
                skipped++;
              }
            }
            token =
              page.isLast !== true && typeof page.nextPageToken === "string"
                ? page.nextPageToken
                : undefined;
            if (!token && page.isLast === false)
              throw Error("Falta a próxima página do Jira.");
          } while (token);
          return { user, items: [...results.values()], skipped };
        },
      };
    },
  };
}
