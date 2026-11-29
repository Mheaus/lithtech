#!/bin/bash
# End to end: fetch sources, generate MP3s and decode natively, build wasm and decode in Node, time in browsers, compare.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
"$HERE/fetch.sh"
docker run --rm --name web-toolchain-native-$$ -v "$HERE":/work -w /work debian:trixie-20261104-slim ./native.sh
(cd "$ROOT" && WORKDIR=web/spikes/mp3-decode web/spikes/emsdk.sh ./wasm.sh)
"$HERE/run-browser.sh"
