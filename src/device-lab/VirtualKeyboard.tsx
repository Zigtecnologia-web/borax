import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { keyboardHeight, rotated, type Settings } from "./registry";

/** Camadas do teclado, nas mesmas linhas do iOS e do Gboard. */
const LAYERS = {
  letters: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
  numbers: ["1234567890", '-/:;()$&@"', ".,?!'"],
  symbols: ["[]{}#%^*+=", "_\\|~<>€£¥•", ".,?!'"],
};
type Layer = keyof typeof LAYERS;
/** Teclas à mostra: a camada e a maiúscula. */
export type Face = { layer: Layer; shift: boolean };
const INITIAL: Face = { layer: "letters", shift: false };
let shown = INITIAL;
/** Teclas à mostra agora, para a foto e a gravação desenharem as mesmas. */
export const shownFace = () => shown;

export type Key = {
  label: string;
  /** Tecla enviada à página. */
  value?: string;
  /** Troca de camada ou de maiúscula. */
  face?: Face;
  wide?: "shift" | "mode" | "space";
  pressed?: boolean;
};
/** Linhas do teclado, usadas na tela e no canvas da exportação. */
export function keyRows({ layer, shift }: Face, ios: boolean): Key[][] {
  const go = (label: string, layer: Layer, wide: Key["wide"]): Key => ({
    label,
    face: { layer, shift: false },
    wide,
  });
  const rows = LAYERS[layer].map((row) =>
    [...row].map((c): Key => {
      const value = shift ? c.toUpperCase() : c;
      return { label: value, value };
    }),
  );
  rows[2].unshift(
    layer === "letters"
      ? {
          label: "⇧",
          face: { layer, shift: !shift },
          wide: "shift",
          pressed: shift,
        }
      : layer === "numbers"
        ? go("#+=", "symbols", "shift")
        : go("123", "numbers", "shift"),
  );
  rows[2].push({ label: "⌫", value: "Backspace", wide: "shift" });
  rows.push([
    layer === "letters"
      ? go("123", "numbers", "mode")
      : go("ABC", "letters", "mode"),
    { label: ios ? tr("espaço") : " ", value: " ", wide: "space" },
    { label: ios ? tr("retorno") : "↵", value: "Enter", wide: "mode" },
  ]);
  return rows;
}

/**
 * Ações enviadas à sessão por uma tecla virtual. São teclas de verdade, e não
 * texto colado: campos com máscara, como CPF, dependem de keydown e keyup.
 */
export function press(key: string): object[] {
  const modifiers = /^[A-Z]$/.test(key) ? 8 : 0;
  return [
    { type: "key", key, down: true, modifiers },
    { type: "key", key, down: false, modifiers },
  ];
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
  const [face, setFace] = useState(INITIAL);
  useEffect(() => {
    shown = face;
    return () => {
      shown = INITIAL;
    };
  }, [face]);
  const tap = ({ value, face: next }: Key) => {
    if (next) return setFace(next);
    if (send) for (const action of press(value!)) void send(action);
    // Como no aparelho, a maiúscula vale para uma letra.
    if (face.shift && value!.length === 1) setFace({ ...face, shift: false });
  };
  return (
    <div
      className="virtualKeyboard"
      data-os={ios ? "ios" : "android"}
      data-wide={rotated(settings)}
      style={{ height: keyboardHeight(settings) }}
    >
      <div className="keySuggestions" />
      {keyRows(face, ios).map((row, i) => (
        <div key={i} className="keyRow">
          {row.map((key) => (
            <button
              key={key.label}
              type="button"
              tabIndex={-1}
              data-wide={key.wide}
              disabled={!send}
              aria-label={key.label}
              aria-pressed={key.pressed}
              // Mantém o foco na tela da aplicação.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => tap(key)}
            >
              {key.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
