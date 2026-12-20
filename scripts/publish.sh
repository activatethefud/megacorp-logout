#!/usr/bin/env bash
# Publish MegaCorp Logout to GitHub under activatethefud:
#   - runs tests + static gates + lint
#   - builds dist/megacorp-logout.xpi
#   - creates the repo if it does not exist, pushes main
#   - creates/updates the v<version> release with the .xpi asset
# Requires: gh authenticated (gh auth status) and git identity configured.
set -euo pipefail
cd "$(dirname "$0")/.."

OWNER="activatethefud"
REPO="megacorp-logout"
VERSION="$(node -p "JSON.parse(require('fs').readFileSync('manifest.json','utf8')).version")"
TAG="v${VERSION}"

command -v gh >/dev/null || { echo "gh CLI not found"; exit 1; }
gh auth status >/dev/null

echo "== tests / gates / lint =="
npm test
npm run gate:network
npx --yes web-ext@latest lint --source-dir . --output text

echo "== build xpi =="
./scripts/build-xpi.sh

echo "== git =="
if [ ! -d .git ]; then
  git init -b main
fi
git add -A
if ! git diff --cached --quiet; then
  git commit -m "Release ${TAG}"
fi

if ! gh repo view "${OWNER}/${REPO}" >/dev/null 2>&1; then
  echo "== creating ${OWNER}/${REPO} =="
  gh repo create "${OWNER}/${REPO}" --public --description "Firefox extension that keeps you signed out of Google, Microsoft, Meta and strips their tracking cookies" --source=. --remote=origin --push
else
  if ! git remote get-url origin >/dev/null 2>&1; then
    git remote add origin "https://github.com/${OWNER}/${REPO}.git"
  fi
  git push -u origin main
fi

echo "== release ${TAG} =="
if gh release view "${TAG}" --repo "${OWNER}/${REPO}" >/dev/null 2>&1; then
  gh release upload "${TAG}" dist/megacorp-logout.xpi --repo "${OWNER}/${REPO}" --clobber
else
  gh release create "${TAG}" dist/megacorp-logout.xpi \
    --repo "${OWNER}/${REPO}" \
    --target main \
    --title "MegaCorp Logout ${VERSION}" \
    --notes "First M1 build. Install via the button in the README. Unsigned until AMO review; see README for temporary load instructions."
fi

echo "Done: https://github.com/${OWNER}/${REPO}/releases/latest/download/megacorp-logout.xpi"
