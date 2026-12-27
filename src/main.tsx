import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Tooltips } from "./Tooltips";
import { FloatingDevice, isFloatingWindow } from "./device-lab/FloatingDevice";
import "./styles.css";

// A janela "device" exibe só o aparelho do Device Lab.
const floating = isFloatingWindow();
if (floating) document.documentElement.dataset.view = "device";
createRoot(document.getElementById("root")!).render(
  <>
    {floating ? <FloatingDevice /> : <App />}
    <Tooltips />
  </>,
);
