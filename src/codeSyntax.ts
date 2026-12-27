import { common, createLowlight } from "lowlight";
export const highlighter = createLowlight(common);
highlighter.registerAlias({
  javascript: ["mjs", "cjs"],
  typescript: ["mts", "cts"],
  xml: ["vue", "svelte", "xhtml"],
  php: ["php3", "php4", "php5", "php7", "php8", "inc"],
  "php-template": ["phtml"],
  markdown: ["mdown", "mkd", "mdx"],
  bash: ["zsh", "env"],
  json: ["jsonc"],
  ini: ["toml"],
});

export function fileLanguage(path: string) {
  return path.split("/").pop()!.split(".").pop()!.toLowerCase();
}

export function codeChunks(source: string) {
  const chunks: string[] = [];
  let start = 0;
  while (start < source.length) {
    let end = Math.min(source.length, start + 48000);
    if (end < source.length) {
      const newline = source.lastIndexOf("\n", end - 1);
      if (newline >= start + 24000) end = newline + 1;
      if (/[\uD800-\uDBFF]/.test(source[end - 1])) end++;
    }
    chunks.push(source.slice(start, end));
    start = end;
  }
  return chunks;
}
