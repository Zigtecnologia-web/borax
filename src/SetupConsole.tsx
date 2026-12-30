import { tr, trm } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Channel, invoke } from "@tauri-apps/api/core";
import type { AgentId, SetupAction } from "./agentStatus";

/** Saída do instalador ou do login oficial, com entrada para os prompts do CLI. */
export default function SetupConsole({
  agent,
  action,
  onEnd,
}: {
  agent: AgentId;
  action: SetupAction;
  onEnd: (error?: string) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const [error, fail] = useState("");
  const done = useRef(onEnd);
  done.current = onEnd;
  useEffect(() => {
    const box = mount.current!;
    let alive = true,
      ended = false,
      id: number | undefined;
    const styles = getComputedStyle(box);
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const term = new Terminal({
      fontFamily: token("--mono") || "monospace",
      fontSize: 12,
      scrollback: 3000,
      convertEol: false,
      theme: {
        background: token("--terminal-bg"),
        foreground: token("--terminal-fg"),
        cursor: token("--terminal-cursor"),
        selectionBackground: token("--terminal-selection"),
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    const adjust = () => {
      if (alive && box.clientWidth && box.clientHeight) fit.fit();
    };
    adjust();
    const observer = new ResizeObserver(adjust);
    observer.observe(box);
    const output = new Channel<[number[], boolean | null]>();
    output.onmessage = ([bytes, ok]) => {
      if (!alive) return;
      if (bytes.length) {
        term.write(new Uint8Array(bytes));
        return;
      }
      ended = true;
      if (!ok) {
        term.options.disableStdin = true;
        done.current(tr("O comando não foi concluído. Tente novamente."));
        return;
      }
      term.options.disableStdin = true;
      term.writeln(
        tr("\r\n\u001b[90mConcluído. Verificando o agente…\u001b[0m"),
      );
      done.current();
    };
    term.onResize(({ cols, rows }) => {
      if (id && !ended)
        void invoke("resize_terminal", { id, cols, rows }).catch(() => {});
    });
    term.onData((data) => {
      if (id && !ended)
        void invoke("terminal_input", { id, data: data.slice(0, 16000) }).catch(
          () => {},
        );
    });
    invoke<number>("start_setup", {
      agent,
      action,
      cols: Math.max(term.cols, 20),
      rows: Math.max(term.rows, 5),
      output,
    })
      .then((value) => {
        if (!alive) {
          void invoke("close_terminal", { id: value }).catch(() => {});
          return;
        }
        id = value;
        term.focus();
      })
      .catch((e) => {
        if (!alive) return;
        fail(trm(String(e)));
        done.current(trm(String(e)));
      });
    return () => {
      alive = false;
      observer.disconnect();
      if (id && !ended) void invoke("close_terminal", { id }).catch(() => {});
      term.dispose();
    };
  }, [agent, action]);
  return (
    <div className="setupConsole">
      {error && <div role="alert">{trm(error)}</div>}
      <div className="terminalFrame" ref={mount} />
    </div>
  );
}
