// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  stripAudioBrief,
  useVoice,
  type Voice,
  type VoiceSettings,
  type VoiceStatus,
} from "./voice";
import { VoiceControl, VoiceSettingsSection } from "./VoiceControls";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const settings: VoiceSettings = {
  enabled: false,
  muted: false,
  readSummaries: true,
  readNotifications: true,
  readQuestions: true,
  readExecutionResults: false,
  language: "pt-BR",
  voice: "system-default",
  speakingRate: 1,
  volume: 1,
  autoSpeak: true,
};
const status = (patch: Partial<VoiceStatus> = {}): VoiceStatus => ({
  state: "disabled",
  provider: "macos-say",
  problem: null,
  queued: 0,
  hasLast: false,
  ...patch,
});
function fake(patch: Partial<Voice> = {}): Voice {
  return {
    status: status(),
    settings,
    error: "",
    control: vi.fn(async () => {}),
    save: vi.fn(async () => {}),
    dismiss: vi.fn(),
    ...patch,
  };
}

beforeEach(() => {
  vi.mocked(listen).mockResolvedValue(() => {});
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "voice_voices"
      ? [
          { id: "Luciana", name: "Luciana", language: "pt-BR" },
          { id: "Alex", name: "Alex", language: "en-US" },
        ]
      : undefined,
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("oculta o AUDIO_BRIEF em bloco de código ou em negrito", () => {
  expect(
    stripAudioBrief(
      "Pronto.\n\n```text\nAUDIO_BRIEF:\nx\nEND_AUDIO_BRIEF\n```",
    ),
  ).toBe("Pronto.");
  expect(
    stripAudioBrief("Pronto.\n**AUDIO_BRIEF:**\nx\n**END_AUDIO_BRIEF**"),
  ).toBe("Pronto.");
});
it("oculta o AUDIO_BRIEF completo e o que ainda está chegando", () => {
  const full = "Pronto.\n\nAUDIO_BRIEF:\nTestes passaram.\nEND_AUDIO_BRIEF\n";
  expect(stripAudioBrief(full)).toBe("Pronto.");
  expect(stripAudioBrief("Pronto.\nAUDIO_BRIEF:\nTestes pass")).toBe("Pronto.");
  expect(stripAudioBrief("Pronto.\nAUDIO_BRIEF:")).toBe("Pronto.");
  const prose = "O formato `AUDIO_BRIEF:` fica no fim.";
  expect(stripAudioBrief(prose)).toBe(prose);
  expect(stripAudioBrief("A\nAUDIO_BRIEF:\nx\nEND_AUDIO_BRIEF\nB")).toBe(
    "A\nB",
  );
});

it("distingue desativada de silenciada e só oferece ações coerentes", () => {
  const voice = fake();
  const { rerender } = render(
    <VoiceControl voice={voice} openSettings={() => {}} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Voz desativada" }));
  expect(screen.queryByRole("menuitem", { name: "Silenciar" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Ativar voz" }));
  expect(voice.control).toHaveBeenCalledWith("enable");

  const muted = fake({ status: status({ state: "muted", hasLast: true }) });
  rerender(<VoiceControl voice={muted} openSettings={() => {}} />);
  const button = screen.getByRole("button", { name: "Voz silenciada" });
  expect(button.textContent).toContain("Voz silenciada");
  fireEvent.click(button);
  expect(
    screen.queryByRole("menuitem", { name: "Ouvir última mensagem" }),
  ).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Retomar voz" }));
  expect(muted.control).toHaveBeenCalledWith("unmute");
});

it("mostra a fala em andamento e permite parar, repetir e desativar", () => {
  const voice = fake({ status: status({ state: "speaking", hasLast: true }) });
  render(<VoiceControl voice={voice} openSettings={() => {}} />);
  const button = screen.getByRole("button", { name: "Falando…" });
  fireEvent.click(button);
  for (const name of [
    "Parar fala",
    "Ouvir última mensagem",
    "Silenciar",
    "Desativar voz",
  ])
    expect(screen.getByRole("menuitem", { name })).toBeTruthy();
  fireEvent.click(screen.getByRole("menuitem", { name: "Parar fala" }));
  expect(voice.control).toHaveBeenCalledWith("stop");
  fireEvent.click(button);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
});

it("configura a voz e filtra as vozes pelo idioma", async () => {
  const voice = fake();
  const { rerender } = render(<VoiceSettingsSection voice={voice} />);
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
  expect(screen.queryByRole("button", { name: "Testar voz" })).toBeNull();
  fireEvent.click(screen.getByRole("switch", { name: /Habilitar voz/ }));
  const enabled = { ...settings, enabled: true };
  expect(voice.save).toHaveBeenCalledWith(enabled);
  rerender(<VoiceSettingsSection voice={{ ...voice, settings: enabled }} />);
  expect(screen.getAllByRole("switch")).toHaveLength(7);
  const select = screen.getByRole("combobox", { name: "Voz" });
  await waitFor(() => expect(select.textContent).toContain("Luciana"));
  expect(select.textContent).not.toContain("Alex");
  fireEvent.change(screen.getByRole("slider", { name: /Volume/ }), {
    target: { value: "0.5" },
  });
  fireEvent.click(screen.getByRole("switch", { name: "Habilitar voz" }));
  expect(voice.save).toHaveBeenLastCalledWith({ ...settings, volume: 0.5 });
});

it("aplica o estado enviado pelo Rust e ignora respostas inválidas", async () => {
  let emit: (e: { payload: unknown }) => void = () => {};
  vi.mocked(listen).mockImplementation(async (_, handler) => {
    emit = handler as typeof emit;
    return () => {};
  });
  vi.mocked(invoke).mockImplementation(async (cmd) =>
    cmd === "voice_settings" ? settings : { theme: "dark" },
  );
  let current: Voice | undefined;
  function Probe() {
    current = useVoice(true);
    return null;
  }
  render(<Probe />);
  await waitFor(() => expect(current?.settings).toEqual(settings));
  expect(current?.status).toBeUndefined();
  act(() => emit({ payload: status({ state: "speaking" }) }));
  expect(current?.status?.state).toBe("speaking");
  act(() => emit({ payload: { state: "loud" } }));
  expect(current?.status?.state).toBe("speaking");
});
