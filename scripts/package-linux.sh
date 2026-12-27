#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run tauri build -- --ci --bundles deb -- --locked

# Tauri usa o nome de exibição também em Package. O Debian exige ASCII
# nesse campo. Preserve o nome do aplicativo e os caminhos do .desktop.
packages=(src-tauri/target/release/bundle/deb/*.deb)
[[ ${#packages[@]} == 1 && -s "${packages[0]}" ]]
deb=${packages[0]}
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
dpkg-deb --raw-extract "$deb" "$stage/root"
sed -i 's/^Package: .*/Package: borax/' "$stage/root/DEBIAN/control"
dpkg-deb --root-owner-group --build "$stage/root" "$stage/borax.deb"
name=$(dpkg-deb -f "$stage/borax.deb" Package)
dpkg --validate-pkgname "$name"
[[ "$name" == borax && $(dpkg-deb -f "$stage/borax.deb" Architecture) == amd64 ]]
test -x "$stage/root/usr/bin/dev-studio"
mv "$stage/borax.deb" "$deb"
