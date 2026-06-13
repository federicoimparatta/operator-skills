#!/usr/bin/env bash
# One-command release of the Codex variant.
# Regenerates the flat Codex layout from this repo (the source of truth),
# syncs it over a fresh checkout of the Codex repo, commits, and pushes.
#
# Usage:
#   scripts/push-codex.sh ["commit message"]
#
# Env:
#   CODEX_REPO   Codex repo slug or URL (default: federicoimparatta/operator-skills-codex)
#   DRY_RUN=1    Build and sync, show the diff, but do not commit or push.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CODEX_REPO="${CODEX_REPO:-federicoimparatta/operator-skills-codex}"
MSG="${1:-sync from operator-skills}"
DIST="$REPO_DIR/dist/codex"

cd "$REPO_DIR"

echo "==> Linting skills"
node scripts/lint.mjs

echo "==> Generating Codex variant"
node scripts/build-codex.mjs

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> Cloning $CODEX_REPO"
if command -v gh >/dev/null 2>&1; then
  gh repo clone "$CODEX_REPO" "$WORK/codex" -- -q
else
  git clone -q "https://github.com/$CODEX_REPO.git" "$WORK/codex"
fi

echo "==> Syncing generated output over the checkout"
rsync -a --delete --exclude='.git' "$DIST/" "$WORK/codex/"

echo "==> Verifying zero drift"
node scripts/build-codex.mjs --check --codex-repo="$WORK/codex"

cd "$WORK/codex"
if git diff --quiet && git diff --cached --quiet && [ -z "$(git status --porcelain)" ]; then
  echo "==> Codex repo already up to date. Nothing to push."
  exit 0
fi

echo "==> Changes to publish:"
git status --short

if [ "${DRY_RUN:-0}" = "1" ]; then
  echo "==> DRY_RUN set. Not committing or pushing."
  exit 0
fi

git add -A
git commit -q -m "$MSG"
git push -q origin HEAD
echo "==> Pushed to $CODEX_REPO"
