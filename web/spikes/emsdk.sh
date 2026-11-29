#!/bin/bash
# Run a command in the pinned emsdk image. The named volume keeps Emscripten's library cache.
set -euo pipefail
IMAGE=emscripten/emsdk:7.0.1-arm64
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
docker run --rm --name "web-toolchain-emsdk-$$" -v "$ROOT":/src -v web-toolchain-emcache:/emsdk/upstream/emscripten/cache \
  -w "/src/${WORKDIR:-}" "$IMAGE" "$@"
