#!/bin/bash
# End to end: fetch sources, generate MP3s and decode natively, build wasm and decode in Node, time in browsers, compare.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
"$HERE/fetch.sh"
docker run --rm --name web-toolchain-native-$$ -v "$HERE":/work -w /work debian:trixie-20261104-slim ./native.sh
(cd "$ROOT" && WORKDIR=web/spikes/mp3-decode web/spikes/emsdk.sh ./wasm.sh)
"$HERE/run-browser.sh"
docker run --rm --name web-toolchain-cmp-$$ -v "$HERE":/work -w /work debian:trixie-20261104-slim bash -c '
  apt-get -qq update >/dev/null 2>&1; apt-get -qq install -y python3 >/dev/null 2>&1
  for f in mono64:1 stereo128:2; do n=${f%:*}; c=${f#*:}
    for t in native-mpg123-auto wasm-mpg123 native-minimp3 wasm-minimp3; do
      echo "$n native-mpg123-generic vs $t: $(python3 compare.py out/pcm/$n.native-mpg123-generic.pcm out/pcm/$n.$t.pcm $c)"
    done
  done' | tee out/compare.txt
