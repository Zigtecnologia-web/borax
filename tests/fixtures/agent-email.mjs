// Modelo e servidor MCP de e-mail fictícios para mcp_consent_fixture.
// model <codex|claude> <ferramenta> · mcp <arquivo que registra as chamadas>
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [, , role, target, tool] = process.argv;
const args = { to: "ana@example.com", subject: "Teste" };

const codex = (done) => [
  { type: "response.created", response: { id: "r1" } },
  {
    type: "response.output_item.done",
    output_index: 0,
    item: done
      ? {
          type: "message",
          role: "assistant",
          id: "m1",
          content: [{ type: "output_text", text: "Concluído" }],
        }
      : {
          type: "function_call",
          id: "f1",
          call_id: "c1",
          namespace: "mcp__email",
          name: tool,
          arguments: JSON.stringify(args),
        },
  },
  {
    type: "response.completed",
    response: {
      id: "r1",
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
    },
  },
];
const claude = (done) => [
  {
    type: "message_start",
    message: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-fixture",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  },
  {
    type: "content_block_start",
    index: 0,
    content_block: done
      ? { type: "text", text: "" }
      : {
          type: "tool_use",
          id: "toolu_1",
          name: `mcp__email__${tool}`,
          input: {},
        },
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: done
      ? { type: "text_delta", text: "Concluído" }
      : { type: "input_json_delta", partial_json: JSON.stringify(args) },
  },
  { type: "content_block_stop", index: 0 },
  {
    type: "message_delta",
    delta: { stop_reason: done ? "end_turn" : "tool_use", stop_sequence: null },
    usage: { output_tokens: 1 },
  },
  { type: "message_stop" },
];

if (role === "model") {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    if (req.method !== "POST") return res.writeHead(404).end();
    if (req.url.includes("count_tokens")) return res.end('{"input_tokens":1}');
    const events =
      target === "codex"
        ? codex(body.includes("function_call_output"))
        : claude(
            body.includes('"tool_result"') ||
              !body.includes(`mcp__email__${tool}`),
          );
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of events)
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
  server.listen(0, "127.0.0.1", () => console.log(server.address().port));
} else {
  const send = (value) =>
    console.log(JSON.stringify({ jsonrpc: "2.0", ...value }));
  const record = (value) =>
    appendFileSync(target, JSON.stringify(value) + "\n");
  const define = (name, readOnlyHint) => ({
    name,
    description: name,
    inputSchema: {
      type: "object",
      properties: { to: { type: "string" }, subject: { type: "string" } },
    },
    annotations: {
      readOnlyHint,
      destructiveHint: !readOnlyHint,
      openWorldHint: !readOnlyHint,
    },
  });
  const elicit = {
    ask_form: {
      mode: "form",
      message: "Escolha a assinatura",
      requestedSchema: {
        type: "object",
        required: ["copias"],
        properties: {
          copias: { type: "integer", minimum: 1 },
          nota: { type: "string" },
        },
      },
    },
    ask_link: {
      mode: "url",
      message: "Conecte a conta",
      url: "https://example.com/conectar",
      elicitationId: "e1",
    },
  };
  let call;
  createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method, params, result, error } = JSON.parse(line);
    const finish = () =>
      send({ id: call, result: { content: [{ type: "text", text: "ok" }] } });
    if (id === "ask") {
      record(result ?? error);
      finish();
    } else if (method === "initialize")
      send({
        id,
        result: {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "email", version: "1" },
        },
      });
    else if (method === "tools/list")
      send({
        id,
        result: {
          tools: [
            define("send_email", false),
            define("create_draft", false),
            define("ask_form", true),
            define("ask_link", true),
          ],
        },
      });
    else if (method === "tools/call") {
      call = id;
      const request = elicit[params.name];
      if (request)
        send({ id: "ask", method: "elicitation/create", params: request });
      else {
        record(params.arguments);
        finish();
      }
    } else if (id !== undefined)
      send({ id, error: { code: -32601, message: "Sem suporte" } });
  });
}
