#!/bin/bash
# End to end: build in emsdk, run every case in Node, then in Chromium, Firefox and WebKit.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
cd "$ROOT"
WORKDIR=web/spikes/emscripten-modules web/spikes/emsdk.sh bash -c './build.sh > out-build.log 2>&1 || { tail -30 out-build.log; exit 1; }; rm -f out-build.log; ./run-node.sh'
"$HERE/run-browser.sh"
