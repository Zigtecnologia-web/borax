#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
npm run tauri build -- --target universal-apple-darwin --bundles app -- --locked
app="src-tauri/target/universal-apple-darwin/release/bundle/macos/BÓRAX.app"
lipo "$app/Contents/MacOS/dev-studio" -verify_arch arm64 x86_64
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
mkdir -p releases
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/BÓRAX.app"
ln -s /Applications "$stage/Applications"
dmg="releases/BORAX-$version-universal.dmg"
hdiutil create -volname "BÓRAX" -srcfolder "$stage" -format UDZO -ov "$dmg"
# O macOS pode manter a imagem ocupada por instantes após a criação.
for delay in 1 2 4 8 0; do
  if hdiutil verify "$dmg"; then
    break
  fi
  if [[ "$delay" == 0 ]]; then
    exit 1
  fi
  sleep "$delay"
done
(cd releases && shasum -a 256 "$(basename "$dmg")" > "$(basename "$dmg").sha256")
# O atualizador do Tauri recebe o .app completo já assinado, sem o DMG.
COPYFILE_DISABLE=1 tar -czf "releases/BORAX-$version-universal.app.tar.gz" -C "$(dirname "$app")" "$(basename "$app")"
