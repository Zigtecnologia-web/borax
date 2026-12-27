#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
{
  echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="1024" height="1024">'
  echo '<rect x="4" y="4" width="56" height="56" rx="13" fill="#201F27" stroke="#363440" stroke-width=".5"/>'
  sed '1s/<svg /<svg x="12" y="10" /' src/mark.svg
  echo '</svg>'
} > "$stage/app.svg"
npx tauri icon "$stage/app.svg" -o "$stage/icons"
cp "$stage/icons/icon.icns" "$stage/icons/icon.png" src-tauri/icons/
sed -E 's/fill="#[A-Fa-f0-9]+"/fill="currentColor"/g' src/mark.svg > src/mark-mono.svg
