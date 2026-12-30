import { tr, trm } from "./i18n";
import { CloseButton } from "./CloseButton";
import { useState, useRef, useEffect } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Channel, invoke } from "@tauri-apps/api/core";
import { Plus, FolderOpen, SquareTerminal } from "lucide-react";
import type { Project } from "./workspace";

type Tab = {
  key: number;
  project: number;
  label: string;
  path: string;
};
let sequence = 0;
function Shell({
  tab,
  visible,
  endedTabs,
}: {
  tab: Tab;
  visible: boolean;
  endedTabs: Set<number>;
}) {
  const [starting, startingState] = useState(true);
  const mount = useRef<HTMLDivElement>(null);
  const [error, fail] = useState("");
  useEffect(() => {
    const box = mount.current!;
    let alive = true,
      ended = false,
      id: number | undefined;
    const styles = getComputedStyle(box);
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const term = new Terminal({
      fontFamily: token("--mono"),
      fontSize: 13,
      scrollback: 5000,
      allowProposedApi: false,
      theme: {
        background: token("--terminal-bg"),
        foreground: token("--terminal-fg"),
        cursor: token("--terminal-cursor"),
        selectionBackground: token("--terminal-selection"),
      },
      cursorBlink: true,
      disableStdin: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    function adjust() {
      if (!alive || !box.clientWidth || !box.clientHeight) return;
      fit.fit();
      if (!ended) term.focus();
    }
    adjust();
    void document.fonts.ready.then(adjust);
    const observer = new ResizeObserver(adjust);
    observer.observe(box);
    const output = new Channel<number[]>();
    output.onmessage = (bytes) => {
      if (!alive) return;
      if (bytes.length) {
        term.write(new Uint8Array(bytes));
        return;
      }
      ended = true;
      endedTabs.add(tab.key);
      term.options.disableStdin = true;
      term.writeln(tr("\r\n\u001b[90mSessão encerrada.\u001b[0m"));
    };
    const report = (e: unknown) => {
      if (alive && !ended) fail(trm(String(e)));
    };
    term.onResize(({ cols, rows }) => {
      if (id && !ended)
        void invoke("resize_terminal", { id, cols, rows }).catch(report);
    });
    let pending = Promise.resolve();
    term.onData((data) => {
      if (!id || ended) return;
      const target = id;
      pending = pending
        .then(async () => {
          for (let i = 0; i < data.length;) {
            let end = Math.min(data.length, i + 16000);
            if (end < data.length && /[\uD800-\uDBFF]/.test(data[end - 1]))
              end++;
            if (!alive || ended) return;
            await invoke("terminal_input", {
              id: target,
              data: data.slice(i, end),
            });
            i = end;
          }
        })
        .catch(report);
    });
    const close = (id: number) =>
      invoke("close_terminal", { id }).catch(() => {});
    invoke<number>("start_terminal", {
      project: tab.project,
      path: tab.path,
      cols: term.cols,
      rows: term.rows,
      output,
    })
      .then((value) => {
        if (!alive) {
          void close(value);
          return;
        }
        id = value;
        startingState(false);
        if (!ended) {
          term.options.disableStdin = false;
          adjust();
          void invoke("resize_terminal", {
            id,
            cols: term.cols,
            rows: term.rows,
          }).catch(report);
        }
      })
      .catch((e) => {
        endedTabs.add(tab.key);
        report(e);
      });
    return () => {
      alive = false;
      observer.disconnect();
      if (id && !ended) void close(id);
      term.dispose();
    };
  }, [tab]);
  return (
    <div className="shell" hidden={!visible}>
      {starting && !error && <div role="status">{tr("Iniciando shell…")}</div>}
      {error && <div role="alert">{trm(error)}</div>}
      <div className="terminalFrame" ref={mount} />
    </div>
  );
}
export default function TerminalPanel({
  current,
  showProjects,
  visible,
}: {
  current?: Project;
  showProjects: () => void;
  visible: boolean;
}) {
  const [tabs, update] = useState<Tab[]>([]);
  const [active, select] = useState<number>();
  const [closing, ask] = useState<number>();
  const [error, fail] = useState("");
  const [previous, remember] = useState(current?.id);
  if (previous !== current?.id) {
    remember(current?.id);
    select(tabs.find((tab) => tab.project === current?.id)?.key);
    ask(undefined);
  }
  function add(path = "") {
    if (!current) return;
    fail("");
    ask(undefined);
    const key = ++sequence;
    update((prev) => [
      ...prev,
      {
        key,
        project: current.id,
        path,
        label: current.name + (path ? "/" + path : "") + " · " + key,
      },
    ]);
    select(key);
  }
  const endedTabs = useRef(new Set<number>());
  const entered = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!visible || !current) {
      entered.current = undefined;
      return;
    }
    if (entered.current === current.id) return;
    entered.current = current.id;
    const root = tabs.find(
      (t) =>
        t.project === current.id && !t.path && !endedTabs.current.has(t.key),
    );
    if (root) select(root.key);
    else add();
  }, [visible, current?.id]);
  function close(key: number) {
    endedTabs.current.delete(key);
    const rest = tabs.filter((tab) => tab.key !== key);
    update(rest);
    ask(undefined);
    if (key === active)
      select(rest.filter((tab) => tab.project === current?.id).at(-1)?.key);
  }
  return (
    <section className="terminalPanel" hidden={!visible}>
      <div className="terminalBar">
        <span className="truncate" title={current?.path}>
          {current?.name || tr("Terminal local")}
        </span>
        {current && (
          <>
            <button
              className="action"
              title={tr("Criar na raiz do projeto")}
              onClick={() => add()}
            >
              <Plus />
              {tr("Novo terminal")}
            </button>
            <button
              className="icon"
              aria-label={tr("Abrir terminal em subpasta")}
              title={tr("Abrir terminal em subpasta")}
              onClick={async () => {
                try {
                  const path = await invoke<string | null>("choose_directory", {
                    project: current.id,
                  });
                  if (path !== null) add(path);
                } catch (e) {
                  fail(trm(String(e)));
                }
              }}
            >
              <FolderOpen />
            </button>
          </>
        )}
      </div>
      {tabs.length > 0 && (
        <div className="terminalTabs">
          {tabs.map((tab) => (
            <div key={tab.key} className={active === tab.key ? "chosen" : ""}>
              <button
                aria-pressed={active === tab.key}
                onClick={() => {
                  select(tab.key);
                  ask(undefined);
                }}
              >
                <span className="truncate">{tab.label}</span>
              </button>
              <CloseButton
                className=""
                label={tr("Fechar {0}", tab.label)}
                hint={tr("Fechar terminal")}
                onClick={() => ask(tab.key)}
              />
            </div>
          ))}
        </div>
      )}
      {closing && (
        <div className="terminalBar">
          {tr("Encerrar a aba e seus processos?")}
          <button className="action" onClick={() => ask(undefined)}>
            {tr("Cancelar")}
          </button>
          <button className="action primary" onClick={() => close(closing)}>
            {tr("Encerrar")}
          </button>
        </div>
      )}
      {error && <div role="alert">{trm(error)}</div>}
      {!active && (
        <div className="empty">
          <SquareTerminal />
          <strong>
            {current ? tr("Terminal do projeto") : tr("Selecione um projeto")}
          </strong>
          <p>
            {current
              ? tr(
                  "Abra um shell interativo com as permissões da sua conta no Mac.",
                )
              : tr("O terminal será iniciado na pasta escolhida.")}
          </p>
          {!current && (
            <button className="action" onClick={showProjects}>
              {tr("Projetos")}
            </button>
          )}
        </div>
      )}
      {tabs.map((tab) => (
        <Shell
          endedTabs={endedTabs.current}
          key={tab.key}
          tab={tab}
          visible={visible && tab.key === active}
        />
      ))}
    </section>
  );
}
