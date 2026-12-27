import { keyboardHeight, rotated, type Settings } from "./registry";

/** Teclas do teclado virtual, nas mesmas linhas do iOS e do Gboard. */
export const KEY_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** Ações enviadas à sessão por uma tecla virtual. */
export function press(key: string): object[] {
  if (key === "Backspace" || key === "Enter")
    return [
      { type: "key", key, down: true, modifiers: 0 },
      { type: "key", key, down: false, modifiers: 0 },
    ];
  return [{ type: "text", text: key }];
}

/**
 * Teclado virtual desenhado sobre a parte de baixo da tela. A página encolhe
 * pela altura dele. Com send, as teclas digitam na página.
 */
export function VirtualKeyboard({
  settings,
  send,
}: {
  settings: Settings;
  send?: (action: object) => unknown;
}) {
  const ios = settings.profile.platform === "ios";
  const type = (key: string) => {
    if (send) for (const action of press(key)) void send(action);
  };
  const key = (label: string, value: string, wide?: string) => (
    <button
      key={label}
      type="button"
      tabIndex={-1}
      data-wide={wide}
      disabled={!send}
      aria-label={label}
      // Mantém o foco na tela da aplicação.
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => value && type(value)}
    >
      {label}
    </button>
  );
  return (
    <div
      className="virtualKeyboard"
      data-os={ios ? "ios" : "android"}
      data-wide={rotated(settings)}
      style={{ height: keyboardHeight(settings) }}
    >
      <div className="keySuggestions" />
      {KEY_ROWS.map((row, i) => (
        <div key={row} className="keyRow">
          {i === 2 && key("⇧", "", "shift")}
          {[...row].map((c) => key(c, c))}
          {i === 2 && key("⌫", "Backspace", "shift")}
        </div>
      ))}
      <div className="keyRow">
        {key("123", "", "mode")}
        {key(ios ? "espaço" : " ", " ", "space")}
        {key(ios ? "retorno" : "↵", "Enter", "mode")}
      </div>
    </div>
  );
}
