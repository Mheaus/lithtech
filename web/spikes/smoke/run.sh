#!/usr/bin/env bash
# Smoke test: isolation, OPFS, WebGL 2 in a Worker and AudioContext, headless then headed (xvfb).
set -euo pipefail
cd "$(dirname "$0")/.."
common/run.sh smoke sh -c 'node run.mjs; echo "--- headless"; node probe.mjs; node probe2.mjs; echo "--- headed (xvfb)"; HEADED=1 xvfb-run -a -s "-screen 0 1280x800x24" sh -c "node probe.mjs; node probe2.mjs"' 2>&1 | grep -E '^(chromium|firefox|webkit|---) ' | grep -v console
