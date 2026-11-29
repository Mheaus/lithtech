#!/usr/bin/env bash
# WebGL 2 in a Worker: headless, then headed under xvfb, on each engine.
set -euo pipefail
cd "$(dirname "$0")/.."
common/run.sh webgl-worker sh -c 'node run.mjs; HEADED=1 xvfb-run -a -s "-screen 0 1280x800x24" node run.mjs; xvfb-run -a -s "-screen 0 2000x1200x24" node bench.mjs' 2>&1 | grep -v '^\['
