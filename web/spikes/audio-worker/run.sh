#!/usr/bin/env bash
# Sound from a Worker: OpenAL-like commands to the page (A) versus a SAB ring and an AudioWorklet (B).
set -euo pipefail
cd "$(dirname "$0")/.."
common/run.sh audio-worker node run.mjs 2>&1 | grep -v '^\['
