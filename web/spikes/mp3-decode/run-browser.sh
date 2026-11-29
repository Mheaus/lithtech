#!/bin/bash
# Times the wasm decoders with Playwright in the pinned image. No host port is opened.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
docker run --rm --name "web-toolchain-playwright-$$" --ipc=host -v "$HERE":/spike -v web-toolchain-npm:/npm -w /npm \
  mcr.microsoft.com/playwright:v1.65.1-noble \
  bash -c 'test -d node_modules/playwright || npm install --no-save --no-audit --no-fund playwright@1.65.1 >/dev/null; \
           cp /spike/browser/bench.mjs /npm/bench.mjs && node /npm/bench.mjs /spike'
