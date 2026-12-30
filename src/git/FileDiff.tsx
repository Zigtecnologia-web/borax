import { tr, trm } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { UnifiedDiff } from "../Changes";

type Diff = {
  before: string;
  after: string;
  edits: [number, number, number, number][];
};
/** Diferença de um arquivo na pasta de trabalho ou em um commit. */
export function FileDiff({
  project,
  repo,
  path,
  commit,
  revision = 0,
}: {
  project: number;
  repo: string;
  path: string;
  commit?: string;
  revision?: number | string;
}) {
  const [diff, show] = useState<Diff>();
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    invoke<Diff>("git_file", { project, repo, path, commit: commit ?? null })
      .then((value) => {
        if (!live) return;
        fail("");
        show(value);
      })
      .catch((e) => live && fail(trm(String(e))));
    return () => {
      live = false;
    };
  }, [project, repo, path, commit, revision]);
  if (error) return <p role="status">{trm(error)}</p>;
  if (!diff) return <p role="status">{tr("Lendo o arquivo…")}</p>;
  if (!diff.edits.length)
    return <p>{tr("Sem diferença no texto deste arquivo.")}</p>;
  return (
    <div className="gitDiff">
      <UnifiedDiff
        diff={diff}
        language={path.split(".").pop()?.toLowerCase() ?? ""}
      />
    </div>
  );
}
