#!/bin/bash
# Verifica o empacotamento com ferramentas isoladas e falhas controladas do hdiutil.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/scripts" "$root/bin"
cp scripts/package-macos.sh "$root/scripts"
cp package.json "$root/"
for cmd in npm lipo codesign ditto sleep; do
  printf '#!/bin/bash\nexit 0\n' > "$root/bin/$cmd"
done
cat > "$root/bin/hdiutil" <<'MOCK'
#!/bin/bash
if [[ "$1" == create ]]; then
  echo "fixture" > "${!#}"
else
  echo verify >> attempts
  [[ $(wc -l < attempts) -gt "$FAILURES" ]]
fi
MOCK
chmod +x "$root"/bin/*
cd "$root"
export PATH="$root/bin:$PATH"
mkdir -p "src-tauri/target/universal-apple-darwin/release/bundle/macos/BÓRAX.app/Contents/MacOS"
echo fixture > "src-tauri/target/universal-apple-darwin/release/bundle/macos/BÓRAX.app/Contents/MacOS/dev-studio"
FAILURES=2 bash scripts/package-macos.sh
[[ $(wc -l < attempts) -eq 3 ]]
tar -tzf releases/*.app.tar.gz | grep -q 'Contents/MacOS/dev-studio'
: > attempts
if FAILURES=10 bash scripts/package-macos.sh; then exit 1; fi
[[ $(wc -l < attempts) -eq 5 ]]
echo 'OK: imagem ocupada, falha persistente e arquivo de atualização'
