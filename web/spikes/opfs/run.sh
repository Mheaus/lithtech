#!/usr/bin/env bash
# Generates about 3 GB of synthetic archives in the Docker volume, then runs the OPFS spike on each engine.
set -euo pipefail
cd "$(dirname "$0")/.."
common/run.sh opfs sh -c 'node gen.mjs /data/opfs-src/game && node run.mjs'
