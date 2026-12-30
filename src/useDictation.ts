import { tr, trm } from "./i18n";
import { Channel, invoke } from "@tauri-apps/api/core";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

type Phase = "starting" | "listening" | "finishing";
let sequence = 0;

function insertSpeech(before: string, text: string, after: string) {
  const left = before && !/\s$/.test(before) ? before + " " : before;
  const right = after && !/^[\s.,!?;:]/.test(after) ? " " + after : after;
  return { value: left + text + right, caret: left.length + text.length };
}

export function useDictation(
  scope: string,
  input: RefObject<HTMLTextAreaElement | null>,
  prompt: string,
  write: (value: string) => void,
) {
  const current = useRef<number | null>(null);
  const [phase, setPhase] = useState<Phase>();
  const [preview, show] = useState("");
  const [error, fail] = useState("");
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    setPhase(undefined);
    fail("");
    show("");
    return () => {
      const id = current.current;
      current.current = null;
      caret.current = null;
      if (id !== null)
        void invoke("stop_dictation", { id, cancel: true }).catch(() => {});
    };
  }, [scope]);
  useLayoutEffect(() => {
    if (!phase && caret.current !== null) {
      input.current?.focus();
      input.current?.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  }, [phase, input]);
  async function start() {
    const field = input.current;
    if (!field || current.current !== null) return;
    const id = ++sequence;
    const before = prompt.slice(0, field.selectionStart);
    const after = prompt.slice(field.selectionEnd);
    current.current = id;
    fail("");
    show("");
    setPhase("starting");
    try {
      const updates = new Channel<string>((text) => {
        if (current.current !== id) return;
        setPhase((old) => (old === "starting" ? "listening" : old));
        show(text ? insertSpeech(before, text, after).value : "");
      });
      const result = await invoke<string>("dictate", { id, updates });
      if (current.current !== id) return;
      const next = insertSpeech(before, result, after);
      caret.current = next.caret;
      write(next.value);
    } catch (e) {
      if (current.current === id) fail(trm(String(e)));
    } finally {
      if (current.current === id) {
        current.current = null;
        setPhase(undefined);
      }
    }
  }
  async function stop(cancel: boolean) {
    const id = current.current;
    if (id === null) return;
    if (cancel) {
      current.current = null;
      setPhase(undefined);
      input.current?.focus();
    } else setPhase("finishing");
    try {
      await invoke("stop_dictation", { id, cancel });
    } catch {
      fail(tr("Falha ao parar o ditado. A captura é limitada a um minuto."));
    }
  }
  return { phase, preview, error, start, stop, dismiss: () => fail("") };
}
