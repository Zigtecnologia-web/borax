import { tr } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

/** Aviso discreto quando o Node não está no PATH do usuário. */
export function NodeNotice({ purpose }: { purpose: string }) {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    invoke<{ node: boolean; npm: boolean; npx: boolean }>("node_runtime")
      .then((r) => live && setMissing(r?.node === false))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!missing) return null;
  return (
    <p className="agentNotice" role="status">
      {tr(
        "Node.js não encontrado neste Mac. Ele é necessário para {0}.",
        purpose,
      )}{" "}
      <button
        className="link"
        onClick={() =>
          void invoke("open_link", { href: "https://nodejs.org/" }).catch(
            () => {},
          )
        }
      >
        {tr("Baixar Node.js")}
      </button>
    </p>
  );
}
