// CLIs reais, sem envio de mensagens. Somente servidores STDIO de teste.
import { spawn, execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const cwd = realpathSync(mkdtempSync(join(tmpdir(), "borax-origin-")));
const fixture = fileURLToPath(new URL("./mcp-fixture.mjs", import.meta.url));
const env = {
  PATH: process.env.PATH,
  HOME: cwd,
  CLAUDE_CONFIG_DIR: cwd,
  CODEX_HOME: cwd,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
};
const names = ["jira", "exclusive"];
const native = Object.fromEntries(
  names.map((n) => [n, { type: "stdio", command: "node", args: [fixture, n] }]),
);
const toml = names
  .map(
    (n) =>
      `[mcp_servers.${n}]\ncommand="node"\nargs=${JSON.stringify(native[n].args)}\n`,
  )
  .join("");
function claude(args) {
  return execFileSync("claude", [...args, "mcp", "list"], {
    env,
    cwd,
    encoding: "utf8",
    timeout: 20000,
  });
}
async function codex(args) {
  const proc = spawn("codex", ["app-server", "--listen", "stdio://", ...args], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const timeout = setTimeout(() => proc.kill(), 20000);
  const send = (method, params, id) =>
    proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
  const lines = createInterface({ input: proc.stdout });
  try {
    send(
      "initialize",
      {
        clientInfo: { name: "boraxFixture", title: "Fixture", version: "1.0" },
      },
      1,
    );
    for await (const line of lines) {
      const message = JSON.parse(line);
      if (message.id === 1) {
        send("initialized", {});
        send("mcpServerStatus/list", {}, 2);
      }
      if (message.id === 2)
        return Object.fromEntries(
          message.result.data.map((v) => [v.name, Object.keys(v.tools)]),
        );
    }
    throw new Error("Codex encerrou sem devolver o catálogo");
  } finally {
    clearTimeout(timeout);
    proc.stdin.end();
    lines.close();
  }
}
try {
  const config = join(cwd, ".claude.json");
  writeFileSync(
    config,
    JSON.stringify({
      projects: { [cwd]: { hasTrustDialogAccepted: true } },
      mcpServers: native,
    }),
  );
  writeFileSync(join(cwd, "config.toml"), toml);
  const before = claude([]);
  assert.match(before, /^jira: .*Connected/m);
  assert.match(before, /^exclusive: .*Connected/m);
  const after = claude([
    "--settings",
    JSON.stringify({ deniedMcpServers: [{ serverName: "jira" }] }),
  ]);
  assert.doesNotMatch(after, /^jira:/m);
  assert.match(after, /^exclusive: .*Connected/m);
  assert.deepEqual(JSON.parse(readFileSync(config, "utf8")).mcpServers, native);
  const base = await codex([]);
  assert.deepEqual(base.jira, ["test1"]);
  const current = await codex([
    "-c",
    "mcp_servers.jira.enabled=false",
    "-c",
    `mcp_servers.borax_session={command="node",args=${JSON.stringify([fixture, "bridge"])}}`,
  ]);
  assert.deepEqual(current.jira ?? [], []);
  assert.deepEqual(current.exclusive, ["test1"]);
  assert.deepEqual(current.borax_session, ["test1"]);
  assert.equal(readFileSync(join(cwd, "config.toml"), "utf8"), toml);
  console.log("Claude Code e Codex · origens isoladas OK");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
