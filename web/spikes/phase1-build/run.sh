#!/bin/bash
# End to end: configure, build with make -k, and run the two census passes in the pinned emsdk image.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
git -C "$ROOT" submodule update --init json cppcodec
docker run --rm --name "web-toolchain-phase1-$$" -v "$ROOT":/src -v web-toolchain-emcache:/emsdk/upstream/emscripten/cache \
  -v web-toolchain-deps:/deps -v web-toolchain-build:/build -w /src emscripten/emsdk:7.0.1-arm64 web/spikes/phase1-build/build.sh
