// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { Chat, approvedPlanPrompt, planText } from "./Chat";
import { Tooltips } from "./Tooltips";
import { resetAgents } from "./agentStatus";
configure({ asyncUtilTimeout: 4000 });
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    constructor(public onmessage: (text: string) => void) {}
  },
}));
vi.mock("./SetupConsole", () => ({
  default: ({ onEnd }: { onEnd: (error?: string) => void }) => (
    <>
      <button onClick={() => onEnd()}>Concluir login</button>
      <button onClick={() => onEnd("Cancelado pelo CLI")}>Falhar login</button>
    </>
  ),
}));
let revoked = false;
let change: (event: { payload: [number, number] }) => void;
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, callback: typeof change) => {
    if (name === "chat-change") change = callback;
    return () => {};
  },
}));
const project = {
  id: 5,
  name: "Exemplo",
  path: "/qa",
  favorite: false,
  createdAt: "",
  updatedAt: "",
  lastAccessedAt: "",
};
let voiceUpdate: (text: string) => void;
let voiceFinish: (text: string) => void;
let voiceFail: (message: string) => void;
let status: string;
let content: string;
let agentRows: unknown;
beforeEach(() => {
  resetAgents();
  revoked = false;
  agentRows = undefined;
  status = "";
  content = "Início";
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case "dictate":
        voiceUpdate = (
          args as { updates: { onmessage: (text: string) => void } }
        ).updates.onmessage;
        return new Promise<string>((resolve, reject) => {
          voiceFinish = resolve;
          voiceFail = reject;
        });
      case "agent_commands":
        return (args as { agent: string }).agent === "claude"
          ? ["/plugin:review", "/verify"]
          : ["$review", "$test"];
      case "agent_models":
        return (args as { agent: string }).agent === "claude"
          ? [{ id: "sonnet", label: "Sonnet", default: true }]
          : [
              { id: "gpt-example", label: "GPT exemplo", default: true },
              {
                id: "gpt-extra",
                label: "GPT extra",
                default: false,
                unverified: true,
              },
            ];
      case "choose_attachments":
        return [
          {
            external: true,
            path: "tela.png",
            text: null,
            image: { mime: "image/png", data: "AAAA" },
          },
        ];
      case "agent_status":
        return (
          agentRows ?? [
            { agent: "claude", installed: true, authenticated: true },
            { agent: "codex", installed: true, authenticated: true },
          ]
        );
      case "list_sessions":
        return status
          ? [
              {
                id: 42,
                title: "Conversa",
                status,
                agent: "codex",
                archived: false,
              },
            ]
          : [];
      case "send_message":
        status = "running";
        return 42;
      case "get_turns":
        return [
          {
            id: 98,
            prompt: "Olá",
            ...(revoked
              ? { recovery: "revoked", error: "OAuth token revoked" }
              : {}),
            blocks: [{ kind: "assistant", text: content }],
            status,
            permission:
              status === "permission"
                ? { key: "req", detail: "Comando de teste" }
                : null,
          },
        ];
    }
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("envia para o projeto e agente ativos e substitui o texto parcial", async () => {
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "codex" },
  });
  const field = screen.getByLabelText("Mensagem");
  fireEvent.change(field, { target: { value: "Olá" } });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
  fireEvent.keyDown(field, { key: "Enter" });
  await screen.findByText("Início");
  expect(invoke).toHaveBeenCalledWith("send_message", {
    agent: "codex",
    project: 5,
    session: null,
    prompt: "Olá",
  });
  content = "**Final**";
  status = "done";
  await act(async () => change({ payload: [5, 42] }));
  expect((await screen.findByText("Final")).tagName).toBe("STRONG");
  expect(screen.queryByText("Início")).toBeNull();
  expect(screen.getAllByText("Olá")).toHaveLength(1);
});
it("só responde à autorização depois de uma decisão explícita", async () => {
  status = "permission";
  render(<Chat project={project} />);
  await screen.findByText("Comando de teste");
  expect(invoke).not.toHaveBeenCalledWith("decide_turn", expect.anything());
  fireEvent.click(screen.getByText("Recusar"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("decide_turn", {
      id: 98,
      key: "req",
      allow: false,
    }),
  );
});
it("acolhe com o Bori na conversa vazia", async () => {
  const { container } = render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  expect(
    container.querySelector(".welcome .bori")?.getAttribute("data-pose"),
  ).toBe("ready");
});
it("mostra o Bori durante o processamento e preserva o texto ao ocultá-lo", async () => {
  status = "running";
  const { container, rerender } = render(<Chat project={project} />);
  const label = (await screen.findByText("Pensando")).closest(".runState")!;
  expect(label.querySelector('[aria-hidden="true"].runDots')?.textContent).toBe(
    "...",
  );
  expect(label.querySelector(".bori")?.getAttribute("data-pose")).toBe(
    "thinking",
  );
  expect(label.querySelector(".bori")?.getAttribute("alt")).toBe("");
  const panel = { visible: true, width: 220 };
  rerender(
    <Chat
      project={project}
      prefs={{
        theme: "system",
        density: "balanced",
        left: panel,
        right: panel,
        hideBori: true,
      }}
    />,
  );
  expect(
    screen.getByText("Pensando").closest(".runState")?.querySelector(".bori"),
  ).toBeNull();
  rerender(<Chat project={project} />);
  status = "permission";
  await act(async () => change({ payload: [5, 42] }));
  await screen.findByText("Comando de teste");
  expect(container.querySelector(".runDots")).toBeNull();
  expect(container.querySelector(".bori")?.getAttribute("data-pose")).toBe(
    "attention",
  );
});
it.each([
  ["done", null],
  ["stopped", null],
  ["failed", "error"],
])("restaura %s sem repetir a comemoração", async (state, pose) => {
  status = state;
  const { container } = render(<Chat project={project} />);
  await screen.findByText("Início");
  expect(
    container.querySelector(".bori")?.getAttribute("data-pose") ?? null,
  ).toBe(pose);
});
it("cancela apenas a execução selecionada", async () => {
  status = "running";
  render(<Chat project={project} />);
  const stop = await screen.findByText("Parar");
  await waitFor(() => expect(stop.hasAttribute("disabled")).toBe(false));
  fireEvent.click(stop);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("cancel_turn", { id: 98 }),
  );
});
it("isola o modo automático por agente e exige seleção antes do envio", async () => {
  render(<Chat project={{ ...project, id: 7 }} />);
  await screen.findByText("Converse sobre Exemplo");
  const modes = screen.getByLabelText("Permissões") as HTMLSelectElement;
  expect(modes.value).toBe("manual");
  fireEvent.change(modes, { target: { value: "auto" } });
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "codex" },
  });
  expect(modes.value).toBe("manual");
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "claude" },
  });
  expect(modes.value).toBe("auto");
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "Olá" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({ agent: "claude", mode: "auto", project: 7 }),
    ),
  );
});
it("alterna agente em conversa existente sem compartilhar o histórico nem apagar o rascunho", async () => {
  status = "done";
  render(<Chat project={{ ...project, id: 20 }} />);
  await screen.findByText("Início");
  const field = screen.getByLabelText("Mensagem") as HTMLTextAreaElement;
  const selector = screen.getByLabelText("Agente") as HTMLSelectElement;
  expect(selector.disabled).toBe(false);
  fireEvent.change(field, { target: { value: "Teste" } });
  fireEvent.change(selector, { target: { value: "claude" } });
  await screen.findByRole("option", { name: "Sonnet" });
  expect(field.value).toBe("Teste");
  expect(screen.queryByRole("option", { name: "GPT exemplo" })).toBeNull();
  expect(screen.getByText(/Ao enviar, você inicia/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Modelo"), {
    target: { value: "sonnet" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("send_message", {
      agent: "claude",
      session: null,
      project: 20,
      model: "sonnet",
      prompt: "Teste",
    }),
  );
});
it("avisa sobre acesso incerto apenas no Codex e preserva a escolha por agente", async () => {
  status = "done";
  render(<Chat project={{ ...project, id: 322 }} />);
  await screen.findByText("Início");
  const name = "GPT extra · Acesso não confirmado";
  await screen.findByRole("option", { name });
  fireEvent.change(screen.getByLabelText("Modelo"), {
    target: { value: "gpt-extra" },
  });
  expect(screen.getByText(/O agente pode recusar/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "claude" },
  });
  await screen.findByRole("option", { name: "Sonnet" });
  expect(screen.queryByRole("option", { name })).toBeNull();
  expect(screen.queryByText(/O agente pode recusar/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "codex" },
  });
  await screen.findByText(/O agente pode recusar/);
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "Teste" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({ agent: "codex", model: "gpt-extra" }),
    ),
  );
});
it("permite trocar só o modelo e continuar a conversa", async () => {
  status = "done";
  render(<Chat project={{ ...project, id: 21 }} />);
  await screen.findByText("Início");
  await screen.findByRole("option", { name: "GPT exemplo" });
  fireEvent.change(screen.getByLabelText("Modelo"), {
    target: { value: "gpt-example" },
  });
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "Mais" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("send_message", {
      agent: "codex",
      session: 42,
      project: 21,
      model: "gpt-example",
      prompt: "Mais",
    }),
  );
});
it("mostra a prévia externa e só envia a imagem quando solicitado", async () => {
  render(<Chat project={{ ...project, id: 66 }} />);
  await screen.findByText("Converse sobre Exemplo");
  fireEvent.click(screen.getByLabelText("Anexar arquivos"));
  await screen.findByText(/Fora do projeto/);
  expect(screen.getByAltText("tela.png").getAttribute("src")).toBe(
    "data:image/png;base64,AAAA",
  );
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
  fireEvent.click(screen.getByText("Remover"));
  expect(screen.queryByAltText("tela.png")).toBeNull();
  fireEvent.click(screen.getByLabelText("Anexar arquivos"));
  await screen.findByText(/Fora do projeto/);
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({
        images: [{ mime: "image/png", data: "AAAA" }],
        prompt: expect.stringContaining("tela.png"),
      }),
    ),
  );
});

it("reúne arquivos em uma mensagem e preserva a seleção ao cancelar ou repetir nomes", async () => {
  render(<Chat project={{ ...project, id: 67 }} />);
  await screen.findByText("Converse sobre Exemplo");
  const picker = screen.getByLabelText("Anexar arquivos");
  const text = {
    external: false,
    path: "guia.md",
    text: "Conteúdo do guia",
    image: null,
  };
  const image = { mime: "image/png", data: "AAAA" };
  vi.mocked(invoke).mockResolvedValueOnce([
    text,
    { external: true, path: "figura.png", image, text: null },
    { ...text, path: "remover.txt", text: "Não incluir" },
  ]);
  fireEvent.click(picker);
  await screen.findByText(/guia.md/);
  expect(screen.getByAltText("figura.png")).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith("choose_attachments", { project: 67 });
  const removed = screen.getByText(/remover.txt/).closest("details")!;
  fireEvent.click(removed.querySelector("button")!);
  vi.mocked(invoke).mockResolvedValueOnce([]);
  fireEvent.click(picker);
  await waitFor(() => expect(picker.hasAttribute("disabled")).toBe(false));
  expect(screen.getByText(/guia.md/)).toBeTruthy();
  vi.mocked(invoke).mockResolvedValueOnce([
    { ...text, text: "Substituição" },
    { ...text, path: "notas.md", text: "Notas extras" },
  ]);
  fireEvent.click(picker);
  await screen.findByText(/Nomes repetidos/);
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({
        images: [image],
        prompt: expect.stringMatching(
          /guia.md[\s\S]*Conteúdo do guia[\s\S]*figura.png[\s\S]*notas.md[\s\S]*Notas extras/,
        ),
      }),
    ),
  );
  const sends = vi
    .mocked(invoke)
    .mock.calls.filter(([cmd]) => cmd === "send_message");
  expect(sends).toHaveLength(1);
  expect(JSON.stringify(sends)).not.toMatch(/Não incluir|Substituição/);
});
it("anexa vídeo como arquivo de trabalho e envia só o caminho na pasta da conversa", async () => {
  const base = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "choose_attachments")
      return {
        files: [
          {
            external: true,
            path: "baixando.mov",
            text: null,
            image: null,
            video: { token: 7, size: 48_000_000 },
          },
        ],
        warnings: [],
      };
    if (cmd === "stage_videos") return ["anexos/baixando.mov"];
    return base(cmd, args);
  });
  render(<Chat project={{ ...project, id: 68 }} />);
  await screen.findByText("Converse sobre Exemplo");
  fireEvent.click(screen.getByLabelText("Anexar arquivos"));
  await screen.findByText(/baixando.mov · Vídeo · 48 MB · Fora do projeto/);
  expect(invoke).not.toHaveBeenCalledWith("stage_videos", expect.anything());
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({
        prompt:
          'Pergunte o que fazer com o vídeo anexado.\n\n[Vídeo anexado: "anexos/baixando.mov"]',
      }),
    ),
  );
  expect(invoke).toHaveBeenCalledWith("stage_videos", {
    project: 68,
    tokens: [7],
  });
  const send = vi
    .mocked(invoke)
    .mock.calls.find(([cmd]) => cmd === "send_message")!;
  expect(send[1]).not.toHaveProperty("images");
});
it("mostra o vídeo enviado como cartão no histórico", async () => {
  status = "done";
  const base = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (cmd, args) =>
    cmd === "get_turns"
      ? [
          {
            id: 99,
            prompt: "Acelere 2x",
            attachments: [
              { name: "anexos/baixando.mov", image: false, video: true },
            ],
            blocks: [{ kind: "assistant", text: "Pronto" }],
            status: "done",
          },
        ]
      : base(cmd, args),
  );
  render(<Chat project={project} />);
  const card = await screen.findByTitle("anexos/baixando.mov");
  expect(card.textContent).toBe("baixando.mov");
});
it("limpa o contexto local, preserva o histórico e mantém as permissões", async () => {
  status = "done";
  render(<Chat project={project} />);
  await screen.findByText("Olá");
  fireEvent.change(screen.getByLabelText("Permissões"), {
    target: { value: "workspaceWrite" },
  });
  const field = screen.getByLabelText("Mensagem");
  fireEvent.change(field, { target: { value: "/clear" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await screen.findByText("Converse sobre Exemplo");
  expect(screen.queryByText("Olá")).toBeNull();
  fireEvent.click(screen.getByLabelText("Histórico de conversas"));
  const saved = within(
    screen.getByRole("listbox", { name: "Conversas" }),
  ).getByText("Conversa", { selector: "strong" });
  expect(saved.nextElementSibling?.textContent).toMatch(/^OpenAI Codex/);
  fireEvent.keyDown(screen.getByLabelText("Pesquisar conversas"), {
    key: "Escape",
  });
  expect(screen.getByLabelText("Permissões")).toHaveProperty(
    "value",
    "workspaceWrite",
  );
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
  fireEvent.change(field, { target: { value: "novo" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({
        agent: "codex",
        session: null,
        prompt: "novo",
      }),
    ),
  );
});

it("completa comandos do Claude e envia argumentos sem alterações", async () => {
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  const field = screen.getByLabelText("Mensagem");
  fireEvent.change(field, { target: { value: "/pl" } });
  await screen.findByText("/plugin:review");
  fireEvent.keyDown(field, { key: "Tab" });
  expect(field).toHaveProperty("value", "/plugin:review ");
  const prompt = "/plugin:review src/a.ts\nmais detalhes";
  fireEvent.change(field, { target: { value: prompt } });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({ agent: "claude", prompt }),
    ),
  );
});

it("troca o catálogo e completa a skill do Codex no fim do texto", async () => {
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  const field = screen.getByLabelText("Mensagem");
  fireEvent.change(field, { target: { value: "/" } });
  await screen.findByText("/verify");
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "codex" },
  });
  expect(screen.queryByText("/verify")).toBeNull();
  fireEvent.change(field, { target: { value: "Use $" } });
  await screen.findByText("$test");
  fireEvent.keyDown(field, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.change(field, { target: { value: "Agora $" } });
  fireEvent.keyDown(field, { key: "ArrowDown" });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(field).toHaveProperty("value", "Agora $test ");
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
});

it("dita na seleção, bloqueia envio e aguarda revisão", async () => {
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  const field = screen.getByLabelText<HTMLTextAreaElement>("Mensagem");
  fireEvent.change(field, { target: { value: "Revise isto agora" } });
  field.setSelectionRange(7, 11);
  fireEvent.click(screen.getByLabelText("Ditar mensagem"));
  act(() => voiceUpdate("o código"));
  expect(field.value).toBe("Revise o código agora");
  expect(screen.getByLabelText("Enviar mensagem")).toHaveProperty(
    "disabled",
    true,
  );
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.click(screen.getByLabelText("Parar ditado"));
  expect(invoke).toHaveBeenCalledWith(
    "stop_dictation",
    expect.objectContaining({ cancel: false }),
  );
  await act(async () => voiceFinish("o arquivo"));
  expect(field.value).toBe("Revise o arquivo agora");
  expect(field.readOnly).toBe(false);
  expect(field.selectionStart).toBe(16);
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
});
it("descarta o ditado cancelado e mantém o rascunho em caso de recusa", async () => {
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  const field = screen.getByLabelText<HTMLTextAreaElement>("Mensagem");
  fireEvent.change(field, { target: { value: "original" } });
  fireEvent.click(screen.getByLabelText("Ditar mensagem"));
  act(() => voiceUpdate("prévia"));
  fireEvent.click(screen.getByText("Cancelar ditado"));
  expect(invoke).toHaveBeenCalledWith(
    "stop_dictation",
    expect.objectContaining({ cancel: true }),
  );
  await act(async () => voiceFinish("atrasado"));
  expect(field.value).toBe("original");
  fireEvent.click(screen.getByLabelText("Ditar mensagem"));
  await act(async () => voiceFail("Microfone não autorizado"));
  expect(screen.getByText("Microfone não autorizado")).toBeTruthy();
  expect(field.value).toBe("original");
});
it("encerra a captura ao mudar de conversa do Codex", async () => {
  status = "done";
  render(<Chat project={project} />);
  await screen.findByText("Olá");
  fireEvent.click(screen.getByLabelText("Ditar mensagem"));
  act(() => voiceUpdate("prévia"));
  fireEvent.click(screen.getByLabelText("Histórico de conversas"));
  fireEvent.click(
    within(screen.getByRole("listbox", { name: "Conversas" })).getByText(
      "Nova conversa",
    ),
  );
  await screen.findByText("Converse sobre Exemplo");
  expect(invoke).toHaveBeenCalledWith(
    "stop_dictation",
    expect.objectContaining({ cancel: true }),
  );
  await act(async () => voiceFinish("atrasado"));
  expect(screen.getByLabelText("Mensagem")).toHaveProperty("value", "");
});

it("consulta prompts e recursos MCP do agente sem enviar a mensagem", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "mcp_chat")
      return [
        {
          id: 4,
          kind: "prompts",
          server: "Local",
          name: "review",
          key: "review",
          schema: [{ name: "lang", required: true }],
        },
        {
          id: 4,
          kind: "resources",
          server: "Local",
          name: "guide",
          key: "docs://guide",
        },
      ];
    if (cmd === "mcp_execute")
      return {
        messages: [{ role: "user", content: { text: "Revisar em português" } }],
        contents: [{ text: "documento local" }],
      };
    return fallback(cmd, args);
  });
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "codex" },
  });
  const field = screen.getByLabelText("Mensagem");
  fireEvent.change(field, { target: { value: "/rev" } });
  fireEvent.click(await screen.findByText("/review · Local"));
  fireEvent.change(screen.getByLabelText(/lang/), { target: { value: "pt" } });
  expect(field).toHaveProperty("value", "");
  fireEvent.click(screen.getByText("Revisar instruções"));
  await screen.findByText("Revisar em português");
  fireEvent.click(screen.getByText("Remover prompt"));
  expect(invoke).toHaveBeenCalledWith("mcp_execute", {
    op: {
      id: 4,
      kind: "prompts",
      agent: "codex",
      project: 5,
      key: "review",
      args: { lang: "pt" },
    },
  });
  fireEvent.change(field, { target: { value: "Veja @guide" } });
  fireEvent.click(await screen.findByText("@docs://guide · Local"));
  fireEvent.click(screen.getByText("Consultar servidor"));
  fireEvent.click(await screen.findByText(/Inserir no rascunho/));
  expect(field).toHaveProperty(
    "value",
    "Veja [MCP · Local · docs://guide]\ndocumento local",
  );
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
});

it("não transforma texto em perguntas", async () => {
  status = "done";
  content = "Qual o nome do projeto?\nQual banco?\n1. A\n2. B";
  render(<Chat project={project} />);
  await screen.findByText("Olá");
  expect(screen.queryByRole("form", { name: "Resposta guiada" })).toBeNull();
});
it.each([true, false])(
  "separa respostas e permissões (responder %s)",
  async (answer) => {
    status = "permission";
    const mock = vi.mocked(invoke);
    const original = mock.getMockImplementation()!;
    mock.mockImplementation(async (cmd, args) =>
      cmd === "get_turns"
        ? [
            {
              id: 98,
              status,
              blocks: [],
              prompt: "Teste",
              permission: {
                key: "req",
                detail: "",
                fields: [
                  {
                    id: "abc",
                    label: "Ω",
                    options: [],
                    multiple: false,
                    custom: true,
                  },
                ],
              },
            },
          ]
        : original(cmd, args),
    );
    render(<Chat project={project} />);
    const field = await screen.findByLabelText("Ω");
    expect(screen.queryByText("Permitir uma vez")).toBeNull();
    fireEvent.change(field, { target: { value: "Resposta" } });
    fireEvent.click(
      screen.getByText(answer ? "Enviar respostas" : "Recusar perguntas"),
    );
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("reply_turn", {
        id: 98,
        key: "req",
        answers: answer ? [["Resposta"]] : null,
      }),
    );
    expect(invoke).not.toHaveBeenCalledWith("decide_turn", expect.anything());
  },
);

it("agrupa notificações durante uma leitura sem perder o último trecho", async () => {
  status = "running";
  render(<Chat project={project} />);
  await screen.findByText("Início");
  const api = vi.mocked(invoke);
  api.mockClear();
  content = "Parcial";
  await act(async () => {
    for (let i = 0; i < 25; i++) change({ payload: [5, 42] });
  });
  await screen.findByText("Parcial");
  expect(api.mock.calls.filter(([cmd]) => cmd === "get_turns")).toHaveLength(2);
});

it("restaura a escolha por agente em outro projeto", async () => {
  const update = vi.fn();
  const view = render(<Chat project={project} update={update} />);
  await screen.findByText("Converse sobre Exemplo");
  fireEvent.change(screen.getByLabelText("Permissões"), {
    target: { value: "acceptEdits" },
  });
  expect(update).toHaveBeenCalledWith({ claude: "acceptEdits" });
  view.unmount();
  render(
    <Chat
      project={{ ...project, id: 8 }}
      prefs={{
        theme: "system",
        density: "balanced",
        left: { visible: true, width: 200 },
        right: { visible: true, width: 200 },
        ...update.mock.calls[0][0],
      }}
    />,
  );
  await screen.findByText("Converse sobre Exemplo");
  expect(screen.getByLabelText("Permissões")).toHaveProperty(
    "value",
    "acceptEdits",
  );
  fireEvent.change(screen.getByLabelText("Agente"), {
    target: { value: "codex" },
  });
  expect(screen.getByLabelText("Permissões")).toHaveProperty("value", "manual");
});

it.each(["normal", "mudou", "recusado", "troca"])(
  "envia prompt MCP pelo nome · %s",
  async (mode) => {
    const fallback = vi.mocked(invoke).getMockImplementation()!;
    let sent = "";
    let body = "Instruções completas do servidor";
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "mcp_chat")
        return [
          {
            id: 4,
            server: "Local",
            name: "auditar",
            key: "auditar",
            kind: "prompts",
          },
        ];
      if (cmd === "mcp_execute") {
        if (mode === "recusado") throw Error("Operação recusada.");
        return { messages: [{ role: "user", content: { text: body } }] };
      }
      if (cmd === "send_message") sent = (args as { prompt: string }).prompt;
      if (cmd === "get_turns")
        return [{ id: 98, prompt: sent, status, blocks: [] }];
      return fallback(cmd, args);
    });
    render(<Chat project={project} />);
    await screen.findByText("Converse sobre Exemplo");
    const field = screen.getByLabelText("Mensagem");
    fireEvent.change(field, { target: { value: "/audit" } });
    fireEvent.click(await screen.findByText("/auditar · Local"));
    expect(field).toHaveProperty("value", "");
    expect(screen.queryByText(body)).toBeNull();
    expect(sent).toBe("");
    if (mode === "troca") {
      fireEvent.change(screen.getByLabelText("Agente"), {
        target: { value: "codex" },
      });
      expect(screen.queryByText("Remover prompt")).toBeNull();
      expect(
        screen.getByLabelText("Enviar mensagem").hasAttribute("disabled"),
      ).toBe(true);
      return;
    }
    if (mode === "mudou") {
      fireEvent.click(screen.getByText("Revisar instruções"));
      await screen.findByText(body);
      body = "Novas instruções";
    }
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));
    if (mode === "mudou" || mode === "recusado") {
      await screen.findByText(
        mode === "mudou" ? /alterou as instruções/ : /Operação recusada/,
      );
      expect(sent).toBe("");
      return;
    }
    await screen.findByText("Pensando · /auditar");
    expect(sent).toContain("Execute /auditar (MCP · Local)");
    expect(sent).toContain(body);
    expect(screen.getByText(body).closest("details")?.open).toBe(false);
    status = "done";
    await act(async () => change({ payload: [5, 42] }));
    await waitFor(() =>
      expect(screen.queryByText("Pensando · /auditar")).toBeNull(),
    );
  },
);

it.each(["permission", "running"])(
  "envia em %s por Enter e botão sem interromper ou aprovar",
  async (state) => {
    status = state;
    render(<Chat project={project} />);
    await screen.findByText("Início");
    const input = screen.getByLabelText("Mensagem");
    for (const text of ["segunda", "terceira"]) {
      fireEvent.change(input, { target: { value: text } });
      if (text === "segunda") fireEvent.keyDown(input, { key: "Enter" });
      else fireEvent.click(screen.getByLabelText("Enviar mensagem"));
      await waitFor(() => expect(input).toHaveProperty("value", ""));
      expect(invoke).toHaveBeenCalledWith("send_message", {
        agent: "codex",
        session: 42,
        project: 5,
        prompt: text,
      });
    }
    expect(
      vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "send_message"),
    ).toHaveLength(2);
    expect(invoke).not.toHaveBeenCalledWith("cancel_turn", expect.anything());
    expect(invoke).not.toHaveBeenCalledWith("decide_turn", expect.anything());
  },
);

it("mostra a fila pausada e controla pendências pelo ID sem apagar o rascunho", async () => {
  const api = vi.mocked(invoke);
  const previous = api.getMockImplementation()!;
  status = "stopped";
  api.mockImplementation(async (cmd, args) => {
    if (cmd === "list_sessions")
      return [
        {
          id: 42,
          agent: "codex",
          status,
          title: "Conversa",
          paused: "Fila pausada",
          queued: [
            { id: 27, text: "pendente" },
            { id: 33, text: "depois" },
          ],
        },
      ];
    return previous(cmd, args);
  });
  render(<Chat project={project} />);
  await screen.findByText("pendente");
  const input = screen.getByLabelText("Mensagem");
  fireEvent.change(input, { target: { value: "rascunho" } });
  await act(async () =>
    fireEvent.click(screen.getByLabelText("Remover mensagem 2 da fila")),
  );
  expect(api).toHaveBeenCalledWith("manage_queue", {
    project: 5,
    session: 42,
    action: { kind: "remove", id: 33 },
  });
  await act(async () => fireEvent.click(screen.getByText("Retomar fila")));
  expect(api).toHaveBeenCalledWith("manage_queue", {
    project: 5,
    session: 42,
    action: { kind: "resume" },
  });
  expect(input).toHaveProperty("value", "rascunho");
});

it("substitui o trecho parcial pelo final quando o turno seguinte já começou", async () => {
  status = "running";
  render(<Chat project={project} />);
  await screen.findByText("Início");
  const api = vi.mocked(invoke);
  const previous = api.getMockImplementation()!;
  api.mockImplementation(async (cmd, args) => {
    if (cmd === "get_turns") {
      const turns = [
        {
          id: 98,
          status: "done",
          prompt: "Olá",
          blocks: [{ kind: "assistant", text: "Resposta concluída" }],
        },
        { id: 99, status: "running", prompt: "Próxima tarefa", blocks: [] },
      ];
      return (args as { latest: boolean }).latest ? turns.slice(-1) : turns;
    }
    return previous(cmd, args);
  });
  await act(async () => change({ payload: [5, 42] }));
  await screen.findByText("Próxima tarefa");
  await screen.findByText("Resposta concluída");
  expect(screen.queryByText("Início")).toBeNull();
});

it("preserva o texto quando a fila recusa o envio", async () => {
  status = "running";
  render(<Chat project={project} />);
  await screen.findByText("Início");
  const api = vi.mocked(invoke);
  const previous = api.getMockImplementation()!;
  api.mockImplementation(async (cmd, args) => {
    if (cmd === "send_message") throw "Fila cheia";
    return previous(cmd, args);
  });
  const input = screen.getByLabelText("Mensagem");
  fireEvent.change(input, { target: { value: "guardar isto" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByText("Fila cheia");
  expect(input).toHaveProperty("value", "guardar isto");
});

it("muda o modelo e as permissões do próximo envio Codex sem interromper", async () => {
  status = "running";
  render(<Chat project={{ ...project, id: 101 }} />);
  await screen.findByText("Início");
  await screen.findByRole("option", { name: "GPT exemplo" });
  const picker = screen.getByLabelText("Permissões");
  expect(picker).toHaveProperty("disabled", false);
  fireEvent.change(picker, { target: { value: "workspaceWrite" } });
  fireEvent.change(screen.getByLabelText("Modelo"), {
    target: { value: "gpt-example" },
  });
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "agora edite" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("send_message", {
      project: 101,
      session: 42,
      agent: "codex",
      model: "gpt-example",
      mode: "workspaceWrite",
      prompt: "agora edite",
    }),
  );
  expect(invoke).not.toHaveBeenCalledWith("set_turn_mode", expect.anything());
  expect(invoke).not.toHaveBeenCalledWith("cancel_turn", expect.anything());
});

it("troca o agente durante a execução e inicia uma conversa separada", async () => {
  status = "running";
  render(<Chat project={{ ...project, id: 102 }} />);
  await screen.findByText("Início");
  const picker = screen.getByLabelText("Agente");
  expect(picker).toHaveProperty("disabled", false);
  fireEvent.change(picker, { target: { value: "claude" } });
  await screen.findByText(/OpenAI Codex continua/);
  fireEvent.change(screen.getByLabelText("Permissões"), {
    target: { value: "auto" },
  });
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "revisar" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("send_message", {
      project: 102,
      session: null,
      agent: "claude",
      mode: "auto",
      prompt: "revisar",
    }),
  );
  expect(invoke).not.toHaveBeenCalledWith("set_turn_mode", expect.anything());
  expect(invoke).not.toHaveBeenCalledWith("cancel_turn", expect.anything());
});

it("altera o turno Claude sem aprovar pedidos e indica recusa", async () => {
  status = "permission";
  const api = vi.mocked(invoke);
  const original = api.getMockImplementation()!;
  api.mockImplementation(async (cmd, args) => {
    if (cmd === "list_sessions")
      return [
        {
          id: 42,
          agent: "claude",
          title: "Conversa",
          status,
          turn_id: 98,
          live_mode: "manual",
        },
      ];
    if (cmd === "set_turn_mode") throw "Modo recusado";
    return original(cmd, args);
  });
  render(<Chat project={project} />);
  await screen.findByText("Comando de teste");
  fireEvent.change(screen.getByLabelText("Permissões"), {
    target: { value: "acceptEdits" },
  });
  await screen.findByText(/Modo recusado/);
  expect(invoke).toHaveBeenCalledWith("set_turn_mode", {
    project: 5,
    session: 42,
    id: 98,
    mode: "acceptEdits",
  });
  expect(invoke).not.toHaveBeenCalledWith("decide_turn", expect.anything());
  expect(screen.getByText("Permitir uma vez")).toBeTruthy();
  expect(screen.getByText(/Neste turno · Pedir aprovação/)).toBeTruthy();
});

it("usa conversa no histórico, no título e nas ações de gerenciamento", async () => {
  status = "done";
  render(<Chat project={project} />);
  await screen.findByText("Início");
  const history = screen.getByLabelText("Histórico de conversas");
  within(history.closest(".sessionBar") as HTMLElement).getByRole("button", {
    name: "Nova conversa",
  });
  fireEvent.click(screen.getByLabelText("Gerenciar conversa"));
  screen.getByLabelText("Título da conversa");
  screen.getByRole("button", { name: "Encerrar conversa" });
});

it("separa imagens da fila e do histórico sem recarregar a cada trecho", async () => {
  status = "running";
  const api = vi.mocked(invoke);
  const original = api.getMockImplementation()!;
  api.mockImplementation(async (cmd, args) => {
    if (cmd === "list_sessions")
      return [
        {
          id: 42,
          title: "Conversa",
          status,
          agent: "codex",
          queued: [{ id: 98, text: "depois", image_count: 1 }],
        },
      ];
    if (cmd === "get_turns")
      return [
        {
          id: 98,
          prompt: "foto",
          status,
          blocks: [],
          image_count: 2,
          reply_image_count: 1,
        },
      ];
    if (cmd === "get_chat_image") {
      const { source, index } = args as {
        source: { kind: string };
        index: number;
      };
      return { mime: "image/png", data: source.kind + index };
    }
    return original(cmd, args);
  });
  const { container } = render(<Chat project={project} />);
  const images = () =>
    [...container.querySelectorAll(".imageThumb img")].map((img) =>
      img.getAttribute("src"),
    );
  await waitFor(() =>
    expect(images()).toEqual([
      "data:image/png;base64,turn0",
      "data:image/png;base64,turn1",
      "data:image/png;base64,reply0",
      "data:image/png;base64,queue0",
    ]),
  );
  await act(async () => change({ payload: [project.id, 42] }));
  expect(
    api.mock.calls.filter(([cmd]) => cmd === "get_chat_image"),
  ).toHaveLength(4);
  expect(
    screen
      .getByLabelText("Visualizar imagem da resposta 1")
      .closest(".question"),
  ).toBeNull();
  expect(api).toHaveBeenCalledWith("get_chat_image", {
    project: project.id,
    session: 42,
    source: { kind: "queue", id: 98 },
    index: 0,
  });
});

it("começa pelo agente pronto e indica a ação que falta", async () => {
  agentRows = [
    {
      agent: "claude",
      state: "missing",
      installed: false,
      authenticated: null,
    },
    { agent: "codex", state: "ready", installed: true, authenticated: true },
  ];
  const opened = vi.fn();
  window.addEventListener("borax:open-agents", opened);
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  const selector = screen.getByLabelText("Agente") as HTMLSelectElement;
  await waitFor(() => expect(selector.value).toBe("codex"));
  fireEvent.change(selector, { target: { value: "claude" } });
  await screen.findByText(/Claude Code: Não instalado/);
  fireEvent.click(
    screen.getAllByRole("button", { name: "Instalar em Agentes" })[0],
  );
  expect(opened).toHaveBeenCalled();
  // A escolha explícita do usuário não é desfeita.
  expect(selector.value).toBe("claude");
  window.removeEventListener("borax:open-agents", opened);
});

it("usa a escolha salva ao abrir outra conversa e só envia o modelo escolhido", async () => {
  const panel = { visible: true, width: 220 };
  render(
    <Chat
      project={project}
      prefs={{
        theme: "system",
        density: "balanced",
        left: panel,
        right: panel,
        models: { agent: "codex", codex: "gpt-extra", claude: "sonnet" },
      }}
    />,
  );
  await screen.findByText("Converse sobre Exemplo");
  await screen.findByText(/O agente pode recusar/);
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "Teste" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({
        agent: "codex",
        session: null,
        model: "gpt-extra",
      }),
    ),
  );
});

it("mantém um modelo ausente do catálogo sem enviar pelo padrão", async () => {
  const panel = { visible: true, width: 220 };
  const update = vi.fn();
  render(
    <Chat
      project={project}
      update={update}
      prefs={{
        theme: "system",
        density: "balanced",
        left: panel,
        right: panel,
        models: { agent: "claude", claude: "antigo", codex: "gpt-extra" },
      }}
    />,
  );
  await screen.findByText(/Não foi possível confirmar o modelo/);
  const picker = screen.getByLabelText("Modelo") as HTMLSelectElement;
  expect(picker.value).toBe("antigo");
  const input = screen.getByLabelText("Mensagem");
  fireEvent.change(input, { target: { value: "Teste" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(picker, { target: { value: "sonnet" } });
  expect(update).toHaveBeenCalledWith({
    models: { agent: "claude", claude: "sonnet", codex: "gpt-extra" },
  });
});

it("mostra só ícones nos seletores e o nome no tooltip", async () => {
  render(
    <>
      <Chat project={{ ...project, id: 32 }} />
      <Tooltips />
    </>,
  );
  await screen.findByText("Converse sobre Exemplo");
  const agent = screen.getByLabelText("Agente");
  const label = agent.closest("label")!;
  const visible = [...label.childNodes]
    .filter((n) => n.nodeName !== "SELECT")
    .map((n) => n.textContent)
    .join("");
  expect(visible).toBe("");
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.mouseOver(agent);
  expect(screen.getByRole("tooltip").textContent).toMatch(/^Agente · /);
  fireEvent.mouseDown(agent);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.mouseOver(screen.getByLabelText("Planejar antes de executar"));
  expect(screen.getByRole("tooltip").textContent).toMatch(/^Planejar · /);
  fireEvent.mouseOut(screen.getByLabelText("Planejar antes de executar"));
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("planeja só quando a pessoa liga a opção na conversa", async () => {
  render(<Chat project={{ ...project, id: 31 }} />);
  await screen.findByText("Converse sobre Exemplo");
  const toggle = screen.getByLabelText("Planejar antes de executar");
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByText(/Planejar está ligado/)).toBeNull();
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText(/Planejar está ligado/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Mensagem"), {
    target: { value: "Troque o botão" },
  });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("send_message", {
      agent: "claude",
      project: 31,
      session: null,
      mode: "plan",
      prompt: "Troque o botão",
    }),
  );
});
it("executa a versão aprovada do plano como nova mensagem", async () => {
  status = "done";
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (cmd, args) =>
    cmd === "get_turns"
      ? [
          {
            id: 98,
            prompt: "Troque o botão",
            plan: true,
            blocks: [
              { kind: "assistant", text: "Vou apresentar o plano." },
              { kind: "plan", text: "1. Editar a.ts\n2. Testar" },
            ],
            status: "done",
            permission: null,
          },
        ]
      : fallback(cmd, args),
  );
  render(<Chat project={{ ...project, id: 32 }} />);
  const card = await screen.findByRole("region", { name: "Plano proposto" });
  const steps = within(card).getByLabelText(
    "Etapas do plano",
  ) as HTMLTextAreaElement;
  expect(steps.value).toBe("1. Editar a.ts\n2. Testar");
  expect(within(card).queryByRole("alert")).toBeNull();
  fireEvent.change(steps, { target: { value: "1. Editar a.ts" } });
  fireEvent.click(within(card).getByText("Aprovar e executar"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("send_message", {
      agent: "codex",
      project: 32,
      session: 42,
      prompt: approvedPlanPrompt("1. Editar a.ts"),
    }),
  );
  expect(approvedPlanPrompt("1. Editar a.ts")).toMatch(
    /^Execute o plano aprovado abaixo[\s\S]*Plano aprovado:\n1\. Editar a\.ts$/,
  );
});
it("usa o texto da resposta quando o agente escreve o plano sem entregá-lo", () => {
  expect(
    planText([
      { kind: "activity", text: "Read" },
      { kind: "assistant", text: "1. Ler\n2. Propor" },
    ]),
  ).toBe("1. Ler\n2. Propor");
  expect(
    planText([
      { kind: "assistant", text: "Antes" },
      { kind: "plan", text: "Entregue" },
    ]),
  ).toBe("Entregue");
});

it("recupera o login do Codex sem repetir a pergunta ou apagar o rascunho", async () => {
  revoked = true;
  status = "failed";
  agentRows = [
    {
      agent: "codex",
      installed: true,
      authenticated: true,
      commands: { login: "codex login" },
    },
  ];
  render(<Chat project={project} />);
  fireEvent.click(await screen.findByText("Entrar novamente"));
  screen.getByText("codex login");
  fireEvent.click(screen.getByText("Cancelar"));
  fireEvent.click(screen.getByText("Entrar novamente"));
  fireEvent.click(screen.getByText("Entrar agora"));
  fireEvent.click(await screen.findByText("Falhar login"));
  await screen.findByText("Cancelado pelo CLI");
  expect(screen.queryByText("Reenviar mensagem")).toBeNull();
  fireEvent.click(screen.getByLabelText("Fechar"));
  const field = screen.getByLabelText("Mensagem") as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: "Depois" } });
  fireEvent.click(screen.getByText("Entrar novamente"));
  fireEvent.click(screen.getByText("Entrar agora"));
  fireEvent.click(await screen.findByText("Concluir login"));
  await screen.findByText("Reenviar mensagem");
  fireEvent.click(screen.getByText("Agora não"));
  expect(invoke).not.toHaveBeenCalledWith("manage_queue", expect.anything());
  fireEvent.click(screen.getByText("Rever opções de reenvio"));
  fireEvent.click(screen.getByText("Reenviar mensagem"));
  expect(invoke).toHaveBeenCalledWith("manage_queue", {
    project: 5,
    session: 42,
    action: { kind: "retry", id: 98, mode: "manual" },
  });
  expect(field.value).toBe("Depois");
});

it("mantém planilhas e PDFs válidos em uma seleção mista e envia somente o texto revisado", async () => {
  render(<Chat project={project} />);
  await screen.findByText("Converse sobre Exemplo");
  vi.mocked(invoke).mockResolvedValueOnce({
    files: [
      {
        path: "Hierarquia.xlsx",
        external: true,
        text: "Aba: Séries\nLinha\tA\n1\tAno",
        image: null,
      },
      { path: "Guia.pdf", external: false, text: "Turma A", image: null },
    ],
    warnings: ["Ruim.docx — Documento inválido."],
  });
  fireEvent.click(screen.getByLabelText("Anexar arquivos"));
  await screen.findByText(/Não anexado: Ruim.docx/);
  fireEvent.click(screen.getByText(/Hierarquia.xlsx · Planilha/));
  screen.getByText(/Aba: Séries/);
  screen.getByText(/Guia.pdf · Texto do PDF/);
  expect(invoke).not.toHaveBeenCalledWith("send_message", expect.anything());
  fireEvent.click(screen.getByLabelText("Fechar aviso de anexos"));
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "send_message",
      expect.objectContaining({
        prompt: expect.stringMatching(
          /Hierarquia.xlsx[\s\S]*Aba: Séries[\s\S]*Guia.pdf[\s\S]*Turma A/,
        ),
      }),
    ),
  );
  expect(
    JSON.stringify(
      vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === "send_message"),
    ),
  ).not.toContain("Ruim.docx");
});

it("mostra a pergunta e os arquivos no histórico sem expor o conteúdo do anexo", async () => {
  status = "done";
  const original = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (cmd, args) =>
    cmd === "get_turns"
      ? [
          {
            id: 95,
            prompt: "Confira os dados",
            attachments: [
              { name: "pasta/Séries.xlsx", image: false },
              { name: "Guia.pdf", image: false },
            ],
            blocks: [],
            status,
          },
          {
            id: 96,
            prompt: "",
            attachments: [{ name: "Notas.docx", image: false }],
            blocks: [],
            status,
          },
        ]
      : original(cmd, args),
  );
  const { container } = render(<Chat project={project} />);
  await screen.findByText("Confira os dados");
  const questions = container.querySelectorAll(".question");
  expect(questions[0].querySelectorAll("li")).toHaveLength(2);
  expect(screen.getByText("Séries.xlsx").closest("li")?.title).toBe(
    "pasta/Séries.xlsx",
  );
  expect(questions[1].textContent).toBe("Notas.docx");
});
