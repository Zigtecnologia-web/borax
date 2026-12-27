import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  statSync,
} from "node:fs";
import { resolve } from "node:path";

const { TAG, GITHUB_REPOSITORY } = process.env;
if (!TAG || !GITHUB_REPOSITORY) throw Error("Tag ou repositório ausente.");
const { version } = JSON.parse(
  readFileSync("src-tauri/tauri.conf.json", "utf8"),
);
const cli = resolve("node_modules/.bin/tauri");
const notes = readFileSync("docs/RELEASE.md", "utf8").trim().slice(0, 3500);
const prefix = "BORAX-" + version;
const platforms = {};
process.chdir("packages");
const names = readdirSync(".");
const files = [
  [".dmg", "universal.dmg", []],
  [".app.tar.gz", "universal.app.tar.gz", ["darwin-x86_64", "darwin-aarch64"]],
  [".exe", "windows-x64.exe", ["windows-x86_64"]],
  [".deb", "linux-amd64.deb", ["linux-x86_64"]],
];
const packages = files.map(([ext, suffix, targets]) => {
  const matches = names.filter((name) => name.endsWith(ext));
  if (matches.length !== 1 || !statSync(matches[0]).size)
    throw Error("Pacote ausente ou duplicado: " + ext);
  return { source: matches[0], file: prefix + "-" + suffix, targets };
});
for (const { source, file, targets } of packages) {
  if (source !== file) renameSync(source, file);
  if (!targets.length) continue;
  execFileSync(cli, ["signer", "sign", "--app-version", version, file], {
    stdio: "ignore",
  });
  const signature = readFileSync(file + ".sig", "utf8").trim();
  if (!signature) throw Error("Assinatura ausente.");
  const url = `https://github.com/${GITHUB_REPOSITORY}/releases/download/${encodeURIComponent(TAG)}/${file}`;
  for (const target of targets) platforms[target] = { url, signature };
}
writeFileSync(
  "latest.json",
  JSON.stringify(
    { version, notes, pub_date: new Date().toISOString(), platforms },
    null,
    2,
  ),
);
const sums = [...packages.map((p) => p.file), "latest.json"].map(
  (file) =>
    createHash("sha256").update(readFileSync(file)).digest("hex") +
    "  " +
    file +
    "\n",
);
writeFileSync("SHA256SUMS", sums.join(""));
