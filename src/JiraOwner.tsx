import { tr } from "./i18n";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { UserRound } from "lucide-react";
import type { Jira } from "./TaskJira";

const photos = new Map<string, Promise<string>>();
function load(url: string) {
  const cached = photos.get(url);
  if (cached) return cached;
  const pending = invoke<string>("jira_avatar", { url }).catch(() => {
    photos.delete(url);
    return "";
  });
  if (photos.size >= 128) photos.delete(photos.keys().next().value!);
  photos.set(url, pending);
  return pending;
}

export function Portrait({ name, url }: { name: string; url?: string }) {
  const [src, set] = useState("");
  // Enquanto a foto carrega o círculo fica vazio: as iniciais só aparecem sem foto.
  const [waiting, settle] = useState(!!url && !!name);
  useEffect(() => {
    if (!url || !name) {
      settle(false);
      return;
    }
    let active = true;
    settle(true);
    void load(url).then((value) => {
      if (!active) return;
      set(value);
      settle(false);
    });
    return () => {
      active = false;
    };
  }, [name, url]);
  const words = name.split(/\s+/);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ""]
    .map((w) => Array.from(w)[0])
    .join("")
    .toUpperCase();
  return (
    <span className="jiraPortrait" aria-hidden="true">
      {src ? (
        <img
          alt=""
          src={src}
          onError={() => {
            if (url) photos.set(url, Promise.resolve(""));
            set("");
          }}
        />
      ) : waiting ? null : (
        initials || <UserRound />
      )}
    </span>
  );
}

export function JiraOwner({ jira }: { jira: Jira }) {
  return (
    <span className="jiraPeople">
      {(["reporter", "assignee"] as const).map((role) => {
        const reports = role === "reporter";
        const name = jira[role]?.trim() || "";
        const avatar = reports ? jira.reporterAvatar : jira.avatar;
        const title = reports ? tr("Reportado por") : tr("Atribuído a");
        const label =
          name ||
          (jira[role] === undefined ||
          (!jira.kind && !jira.reporter && !jira.assignee)
            ? tr("Aguardando sincronização")
            : reports
              ? tr("Não informado")
              : tr("Sem responsável"));
        return (
          <span
            className="jiraPerson"
            key={role}
            data-role={role}
            title={title + " · " + label}
          >
            <Portrait
              key={JSON.stringify([name, avatar])}
              name={name}
              url={avatar}
            />
            <span className="jiraPersonText">
              <span>{title}</span>
              <span>{label}</span>
            </span>
          </span>
        );
      })}
    </span>
  );
}
