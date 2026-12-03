#!/bin/bash
# Runs the browser cases with Playwright in the pinned image. No host port is opened.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
IMAGE=mcr.microsoft.com/playwright:v1.65.1-noble
docker run --rm --name "web-toolchain-playwright-$$" --ipc=host -e DIRS="${DIRS:-}" -v "$HERE":/spike -v web-toolchain-npm:/npm -w /npm "$IMAGE" \
  bash -c 'test -d node_modules/playwright || npm install --no-save --no-audit --no-fund playwright@1.65.1 >/dev/null; \
           cp /spike/browser/run.mjs /npm/run.mjs && node /npm/run.mjs /spike'
