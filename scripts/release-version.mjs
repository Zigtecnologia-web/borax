// Only the runner's checkout is changed. A stable version tag drives the
// installed version, the UI and the release metadata together.
import { readFileSync, writeFileSync } from "node:fs";
const tag = process.env.TAG ?? "";
const version = /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(
  tag,
)?.[1];
if (version) {
  for (const path of ["package.json", "src-tauri/tauri.conf.json"]) {
    const file = JSON.parse(readFileSync(path, "utf8"));
    file.version = version;
    writeFileSync(path, JSON.stringify(file, null, 2));
  }
}
