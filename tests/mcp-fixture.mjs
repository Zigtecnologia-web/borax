import { createInterface } from "node:readline";
const mode = process.argv[2];
let revision = 0;
console.error("private-marker");
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id == null || mode === "timeout") continue;
  const message = { id, jsonrpc: "2.0" };
  switch (method) {
    case "server/discover":
      if (mode === "modern")
        message.result = {
          resultType: "complete",
          supportedVersions: ["2026-07-28"],
          capabilities: {},
          ttlMs: 0,
          cacheScope: "private",
        };
      else message.error = { code: -32601, message: "Method not found" };
      break;
    case "initialize":
      message.result = {
        protocolVersion: "2025-11-25",
        serverInfo: { name: "fixture", version: "1" },
        capabilities: {
          tools: { listChanged: true },
          resources: {},
          prompts: {},
        },
      };
      break;
    case "tools/list":
      message.result = {
        tools: (mode === "jira-fixture"
          ? ["atlassianUserInfo", "getAccessibleAtlassianResources", "searchJiraIssuesUsingJql"]
          : ["test" + ++revision]
        ).map((name) => ({ name, inputSchema: { type: "object" } })),
      };
      break;
    case "resources/templates/list":
      message.result = {
        resourceTemplates: [{ name: "sample", uriTemplate: "fixture://{id}" }],
      };
      break;
    case "resources/read":
      message.result = {
        contents: [{ uri: "fixture://file", text: "fixture text" }],
      };
      break;
    case "prompts/get":
      message.result = {
        messages: [
          { role: "user", content: { type: "text", text: "fixture prompt" } },
        ],
      };
      break;
    case "tools/call":
      if (mode === "jira-fixture" && params.name === "searchJiraIssuesUsingJql") {
        const args = params.arguments;
        const ok = args.jql.includes("currentUser()") && args.fields.includes("summary") && args.view === "full";
        const data = {
          issues: [{ id: "11", key: "APP-11", fields: {
            summary: "Revisar perfil", description: "a".repeat(100000),
            status: { name: "Aberta" }, updated: "2026-12-29"
          }}],
          isLast: true,
        };
        message.result = { isError: !ok, content: [{ type: "text", text: JSON.stringify({ data }) }] };
        break;
      }
      message.result = {
        isError: mode === "error",
        content: [{ type: "text", text: "tool response" }],
      };
      break;
    case "resources/list":
      message.result = { resources: [{ name: "File", uri: "fixture://file" }] };
      break;
    case "prompts/list":
      message.result = { prompts: [{ name: "hello" }] };
      if (mode === "notify" && revision === 1)
        setTimeout(
          () =>
            console.log(
              JSON.stringify({
                jsonrpc: "2.0",
                method: "notifications/tools/list_changed",
              }),
            ),
          180,
        );
      if (mode === "exit") setTimeout(() => process.exit(), 150);
      break;
    default:
      process.exit(2);
  }
  console.log(JSON.stringify(message));
}
