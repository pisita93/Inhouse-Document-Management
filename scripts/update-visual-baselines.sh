#!/usr/bin/env bash
# Regenerates the screenshot baselines for e2e/visual.spec.ts inside the Playwright
# Docker image, so they match the Linux CI runner. Requires Docker.
#
# The repository is mounted at /src. It is copied into the container without
# node_modules, because native modules (better-sqlite3) built on the host won't load on
# Linux. Only the updated baseline PNGs are copied back.
set -euo pipefail

cd "$(dirname "$0")/.."
PW_VERSION=$(node -p "require('@playwright/test/package.json').version")
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"
# Git Bash on Windows: give Docker a C:/ path and stop MSYS rewriting /src.
HOST_DIR=$(pwd -W 2>/dev/null || pwd)

MSYS_NO_PATHCONV=1 docker run --rm --cpus=4 --ipc=host -v "${HOST_DIR}:/src" -w /work "$IMAGE" bash -c '
  set -euo pipefail
  tar -C /src --exclude=./node_modules --exclude=./.git --exclude=./.local-data \
      --exclude=./test-results --exclude=./playwright-report -cf - . | tar -xf -
  npm ci --no-audit --no-fund
  npm run build
  npx playwright test e2e/visual.spec.ts --project=chromium --update-snapshots
  mkdir -p /src/e2e/visual.spec.ts-snapshots
  cp e2e/visual.spec.ts-snapshots/*.png /src/e2e/visual.spec.ts-snapshots/
'
echo "Baselines updated in e2e/visual.spec.ts-snapshots/"
