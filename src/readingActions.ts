import { createContext, useContext } from "react";

/**
 * What a rendered reply can ask of the screen around it. Each action is optional: the file viewer has no composer,
 * and a page outside a project can't open files.
 */
export type ReadingActions = {
  /** Opens a project file (relative path, optionally with :line) in the reading area. */
  openFile?: (path: string) => void;
  /** Puts text in the composer for the user to review and send. */
  ask?: (text: string) => void;
};

export const ReadingActionsContext = createContext<ReadingActions>({});

export const useReadingActions = () => useContext(ReadingActionsContext);

/** A label that names a project file: relative, with an extension, optionally :line. Never absolute or with "..". */
export function filePath(label: string): string | null {
  const text = label.trim().replace(/^`|`$/g, "");
  if (text.length > 200 || /\s/.test(text)) return null;
  const match = /^((?:[\w@.-]+\/)*[\w@.-]+\.[A-Za-z0-9]{1,8})(?::(\d+))?$/.exec(
    text,
  );
  if (!match) return null;
  const path = match[1];
  if (path.split("/").some((part) => part === ".." || part === "."))
    return null;
  // A bare name ("chat.rs") could be anywhere in the project: only a path with its folder opens.
  if (!path.includes("/")) return null;
  return path;
}
