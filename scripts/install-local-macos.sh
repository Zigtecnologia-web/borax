#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
name="BÓRAX Local.app"
dest="$HOME/Applications/$name"
if [[ -e "$dest" || -L "$dest" ]]; then
  echo "A instalação local já existe. Use outro identificador para testes." >&2
  exit 1
fi
if [[ "${1:-}" != "--built" ]]; then
  npm run tauri build -- --debug --bundles app --config src-tauri/tauri.local.conf.json
fi
mkdir -p "$HOME/Applications"
stage=$(mktemp -d "$HOME/Applications/.borax.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/$name"
ditto "src-tauri/target/debug/bundle/macos/$name" "$app"
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" == "app.borax.workspace" ]]
codesign --force --sign "${BORAX_SIGN_IDENTITY:--}" "$app"
codesign --verify --strict --deep "$app"
mv -n "$app" "$dest"
codesign --verify --strict --deep "$dest"
