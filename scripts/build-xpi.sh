#!/usr/bin/env bash
# Build the extension into dist/megacorp-logout.xpi (the asset the README
# install button points at). Run from the repo root.
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist
mkdir -p dist

npx --yes web-ext@latest build \
  --source-dir . \
  --artifacts-dir dist \
  --filename megacorp-logout.xpi \
  --overwrite-dest \
  --ignore-files \
  "docs/**" \
  "tests/**" \
  "tools/**" \
  "scripts/**" \
  ".github/**" \
  "README.md" \
  "AGENTS.md" \
  "package.json" \
  "package-lock.json" \
  ".gitignore" \
  "dist/**" \
  "web-ext-artifacts/**"

ls -lh dist/megacorp-logout.xpi
