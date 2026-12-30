import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { cloudAvailable, connectCloud } from "./JiraCloud";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const ipc = vi.mocked(invoke);
const site = { id: "demo", url: "https://demo.atlassian.net", name: "Demo" };
const grant = { session: "session-a", sites: [site] };
const login = { accountId: "demo-account", displayName: "Teste" };
function issue(id: string) {
  return {
    id,
    key: "APP-" + id,
    fields: { summary: "Atividade " + id, status: { name: "Aberta" } },
  };
}
it("consulta o projeto sem acessar MCP, credenciais ou o cadastro de tarefas", async () => {
  ipc
    .mockReset()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(grant)
    .mockResolvedValueOnce({
      values: [{ name: "Aplicativo", key: "APP" }],
      startAt: 0,
      isLast: false,
    })
    .mockResolvedValueOnce(login)
    .mockResolvedValueOnce({
      issues: [issue("1"), {}, { ...issue("7"), key: "OUTRO-7" }],
      nextPageToken: "page-2",
    })
    .mockResolvedValueOnce({ issues: [issue("1"), issue("2")], isLast: true });
  expect(await cloudAvailable()).toBe(true);
  const connection = await connectCloud(7);
  const api = connection.site(site.id);
  expect((await api.projects()).next).toBe(1);
  const result = await api.preview("APP");
  expect(result.skipped).toBe(2);
  expect(result.items.map((i) => i.key)).toEqual(["APP-1", "APP-2"]);
  expect(ipc).toHaveBeenLastCalledWith("jira_cloud_read", {
    project: 7,
    session: grant.session,
    cloud: "demo",
    query: { type: "assigned", code: "APP", token: "page-2" },
  });
  await connection.disconnect();
  await expect(api.account()).rejects.toThrow(/encerrada/);
  expect(ipc.mock.calls.every(([cmd]) => cmd.startsWith("jira_cloud_"))).toBe(
    true,
  );
});
it("rejeita site alheio, siglas inválidas, página repetida e falta de cursor", async () => {
  ipc.mockReset().mockResolvedValueOnce(grant);
  const connection = await connectCloud(4);
  expect(() => connection.site("other")).toThrow(/autorizado/);
  const api = connection.site("demo");
  await expect(api.preview('APP" OR')).rejects.toThrow(/inválido/);
  expect(ipc).toHaveBeenCalledTimes(1);
  ipc
    .mockResolvedValueOnce(login)
    .mockResolvedValueOnce({ issues: [], isLast: false });
  await expect(api.preview("APP")).rejects.toThrow(/próxima/);
  ipc
    .mockResolvedValueOnce(login)
    .mockResolvedValue({ issues: [], nextPageToken: "same" });
  await expect(api.preview("APP")).rejects.toThrow(/incompleta/);
});
it("descarta resposta de uma conexão encerrada durante a leitura", async () => {
  let resolve!: (value: unknown) => void;
  ipc
    .mockReset()
    .mockResolvedValueOnce(grant)
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
  const c = await connectCloud(2);
  const request = c.site("demo").account();
  await c.disconnect();
  resolve(login);
  await expect(request).rejects.toThrow(/encerrada/);
});
