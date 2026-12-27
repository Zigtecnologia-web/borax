#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q -b master
git config user.name Fixture
git config user.email fixture@example.invalid
git config commit.gpgsign false
git config tag.gpgsign false
git commit -qm base --allow-empty
git tag -a v1 -m v1
git switch -qc parallel
git commit -qm other --allow-empty
git tag outside
git switch -q master
git commit -qm next --allow-empty
git tag v2
git update-ref refs/remotes/origin/master HEAD
for tag in v1 v2 outside; do
  git checkout -q --detach "refs/tags/$tag"
  if git merge-base --is-ancestor HEAD refs/remotes/origin/master; then
    test "$tag" != outside
  else
    test "$tag" = outside
  fi
done
echo "OK: tag anotada anterior, tag atual e tag fora da master"
