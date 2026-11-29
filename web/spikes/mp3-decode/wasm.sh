#!/bin/bash
# Runs inside emscripten/emsdk. Builds mpg123 (generic C decoder) and minimp3 to wasm, decodes in Node.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf /tmp/mpg123 && mkdir -p /tmp/mpg123 && tar xjf out/src/mpg123-1.33.7.tar.bz2 -C /tmp/mpg123 --strip-components=1
(cd /tmp/mpg123 && emconfigure ./configure -q --host=wasm32-unknown-emscripten --prefix=/tmp/mpg123-wasm \
   --with-cpu=generic --disable-shared --enable-static --disable-components --enable-libmpg123 \
   CFLAGS="-O3" >/dev/null && emmake make -s -j8 >/dev/null 2>&1 && emmake make -s install >/dev/null 2>&1)
mkdir -p out/wasm out/pcm
COMMON="-O3 -sENVIRONMENT=node,web,worker -sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain -sINVOKE_RUN=0 -sMODULARIZE=1 -sEXPORT_NAME=createDecoder"
emcc $COMMON -DWITH_MPG123 -I/tmp/mpg123-wasm/include decode.c /tmp/mpg123-wasm/lib/libmpg123.a -o out/wasm/decode-mpg123.js
emcc $COMMON -DWITH_MINIMP3 -Iout/src decode.c -o out/wasm/decode-minimp3.js
# Size of each decoder alone: same harness with no decoder, as the baseline.
emcc $COMMON decode.c -o out/wasm/decode-none.js
for f in out/wasm/*.wasm; do
  printf '%-32s raw %8d  gzip %8d  brotli-ish(xz) %8d\n' "$f" "$(stat -c %s $f)" "$(gzip -9c $f | wc -c)" "$(xz -9c $f | wc -c)"
done | tee out/wasm-sizes.txt
for d in mpg123 minimp3; do
  for f in mono64 stereo128 stereo22k; do
    node run-node.js $d out/mp3/$f.mp3 out/pcm/$f.wasm-$d.pcm 5
  done
done | tee out/wasm-node-results.txt

for f in mono64:1 stereo128:2 stereo22k:2; do
  n=${f%:*}; c=${f#*:}
  for t in native-mpg123-auto wasm-mpg123 native-minimp3 wasm-minimp3; do
    echo "$n native-mpg123-generic vs $t: $(python3 compare.py out/pcm/$n.native-mpg123-generic.pcm out/pcm/$n.$t.pcm $c)"
  done
done | tee out/compare.txt
