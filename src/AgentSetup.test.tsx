// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { AgentSetup } from "./AgentSetup";
import {
  nextAction,
  resetAgents,
  stateOf,
  type Availability,
} from "./agentStatus";
configure({ asyncUtilTimeout: 4000 });
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage = (_: unknown) => {};
  },
}));
vi.mock("./SetupConsole", () => ({
  default: ({ onEnd }: { onEnd: () => void }) => (
    <button onClick={() => onEnd()}>Simular fim</button>
  ),
}));
const commands = {
  install: "curl -fsSL https://claude.ai/install.sh | bash",
  update: "claude update",
  login: "claude auth login",
};
function row(
  agent: "claude" | "codex",
  patch: Partial<Availability>,
): Availability {
  return {
    agent,
    installed: true,
    authenticated: true,
    state: "ready",
    version: "2.1.345",
    verified: "2.1.345",
    alternatives: [],
    commands,
    ...patch,
  };
}
let rows: Availability[];
beforeEach(() => {
  resetAgents();
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "agent_status" ? rows : undefined,
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("deriva estado e ação também de respostas antigas", () => {
  expect(
    stateOf({ agent: "claude", installed: false, authenticated: null }),
  ).toBe("missing");
  expect(
    nextAction({ agent: "codex", installed: true, authenticated: false }),
  ).toBe("login");
  expect(nextAction(row("claude", {}))).toBeUndefined();
  expect(nextAction(row("claude", { state: "needs_node" }))).toBe("install");
  expect(nextAction(row("claude", { state: "outdated" }))).toBe("update");
});

it("mostra a ação de cada estado e o comando antes de executar", async () => {
  rows = [
    row("claude", {
      state: "missing",
      installed: false,
      authenticated: null,
      version: null,
    }),
    row("codex", { state: "login", authenticated: false, version: "0.146.0" }),
  ];
  render(<AgentSetup compact />);
  await screen.findByText("Não instalado");
  screen.getByText("Conecte um agente para começar");
  screen.getByText(/Instalado · 0.146.0 · entre com sua conta/);
  screen.getByText(/conta Claude Pro, Max/);
  fireEvent.click(screen.getByRole("button", { name: "Instalar" }));
  screen.getByText(commands.install);
  // A outra ação fica bloqueada enquanto a primeira aguarda confirmação.
  expect(
    (screen.getByRole("button", { name: "Entrar" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.queryByText(commands.install)).toBeNull();
});

it("verifica de novo ao fim da instalação e confirma o sucesso", async () => {
  rows = [
    row("claude", { state: "missing", installed: false, authenticated: null }),
    row("codex", { state: "missing", installed: false, authenticated: null }),
  ];
  render(<AgentSetup />);
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "Instalar" }))[0],
  );
  fireEvent.click(screen.getByRole("button", { name: "Instalar agora" }));
  rows = [row("claude", { auth_source: "Conta Claude" }), rows[1]];
  fireEvent.click(await screen.findByText("Simular fim"));
  await screen.findByText(/Claude Code pronto para conversar/);
  expect(invoke).toHaveBeenCalledWith("agent_status", { refresh: true });
  screen.getByText(/Pronto · 2.1.345 · Conta Claude/);
});

it("recomenda atualizar sem bloquear e lista cópias extras", async () => {
  rows = [
    row("claude", {
      version: "2.0.1",
      update_recommended: true,
      path: "~/.local/bin/claude",
      alternatives: ["/opt/homebrew/bin/claude"],
    }),
    row("codex", { state: "unknown", authenticated: null }),
  ];
  render(<AgentSetup />);
  await screen.findByText(/Atualização recomendada/);
  screen.getByText(/Outras cópias encontradas: \/opt\/homebrew\/bin\/claude/);
  screen.getByRole("button", { name: "Tentar de novo" });
  fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
  screen.getByText("claude update");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("permite novo login no Claude pronto e exige confirmação atual do CLI", async () => {
  rows = [row("claude", {})];
  render(<AgentSetup />);
  fireEvent.click(await screen.findByText("Entrar novamente"));
  screen.getByText("claude auth login");
  fireEvent.click(screen.getByText("Entrar agora"));
  rows = [row("claude", { state: "login", authenticated: false })];
  fireEvent.click(await screen.findByText("Simular fim"));
  await screen.findByText(/Não foi possível confirmar o login/);
  expect(screen.queryByText(/pronto para conversar/)).toBeNull();
});
