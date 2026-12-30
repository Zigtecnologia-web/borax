import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Tooltips } from "./Tooltips";
import { FloatingDevice, isFloatingWindow } from "./device-lab/FloatingDevice";
import "./styles.css";
import { resolveLanguage, setLanguage } from "./i18n";
import { languageKey } from "./preferences";

// O idioma salvo evita um primeiro quadro no idioma errado. As preferências confirmam depois.
function restoreLanguage() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(languageKey);
  } catch {
    /* Sem armazenamento local, segue o sistema. */
  }
  setLanguage(
    resolveLanguage(saved === "pt" || saved === "en" ? saved : undefined),
  );
}
restoreLanguage();
// A janela do aparelho acompanha a troca feita na janela principal.
window.addEventListener("storage", (event) => {
  if (event.key === languageKey) restoreLanguage();
});

// A janela "device" exibe só o aparelho do Device Lab.
const floating = isFloatingWindow();
if (floating) document.documentElement.dataset.view = "device";
createRoot(document.getElementById("root")!).render(
  <>
    {floating ? <FloatingDevice /> : <App />}
    <Tooltips />
  </>,
);
