#!/bin/bash
# Runs inside emscripten/emsdk. Builds wasm mpg123, configures web/cmake, then builds with make -k
# so that every failing file is reported, not only the first one.
set -uo pipefail
cd "$(dirname "$0")"
HERE=$PWD
ROOT=$(cd ../../.. && pwd)
OUT=$HERE/out
mkdir -p $OUT
BUILD=/build

# pkg-config is missing from the emsdk image. pkgconf 1.8.1-2build1 is the Ubuntu 24.04 release version (2024).
if ! command -v pkg-config >/dev/null; then
  (apt-get -qq update && DEBIAN_FRONTEND=noninteractive apt-get -qq install -y pkgconf=1.8.1-2build1) >/dev/null 2>&1
fi

if [ ! -f /deps/mpg123/lib/libmpg123.a ]; then
  "$ROOT/web/spikes/mp3-decode/fetch.sh" >/dev/null
  rm -rf /tmp/mpg123 && mkdir -p /tmp/mpg123
  tar xjf "$ROOT/web/spikes/mp3-decode/out/src/mpg123-1.33.7.tar.bz2" -C /tmp/mpg123 --strip-components=1
  (cd /tmp/mpg123 && emconfigure ./configure -q --host=wasm32-unknown-emscripten --prefix=/deps/mpg123 \
     --with-cpu=generic --disable-shared --enable-static --disable-components --enable-libmpg123 CFLAGS="-O2 -fPIC" \
     && emmake make -s -j8 && emmake make -s install) >/dev/null 2>&1
fi

rm -rf $BUILD/* $BUILD/.[!.]* 2>/dev/null
cmake -S "$ROOT" -B $BUILD -DCMAKE_TOOLCHAIN_FILE="$ROOT/web/cmake/emscripten-toolchain.cmake" \
  -C "$ROOT/web/cmake/web-cache.cmake" -DMPG123_PREFIX=/deps/mpg123 \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_EXPORT_COMPILE_COMMANDS=ON -DCMAKE_CXX_FLAGS="-ferror-limit=0" -DCMAKE_C_FLAGS="-ferror-limit=0" \
  > $OUT/configure.log 2>&1
echo "configure exit=$?" | tee $OUT/status.txt
emmake make -k -j8 -C $BUILD > $OUT/build.log 2>&1
echo "build exit=$?" | tee -a $OUT/status.txt

# Per-file census: every translation unit alone (make -k skips targets whose dependencies failed).
mkdir -p $OUT/pass1 $OUT/pass2
python3 census.py $BUILD $OUT/pass1 | sed 's/^/pass1 (as is): /' | tee -a $OUT/status.txt
# Pass 2 goes past missing system headers and one glibc name, to count the errors behind them.
python3 census.py $BUILD $OUT/pass2 -I$HERE/probe -DPTHREAD_MUTEX_RECURSIVE_NP=PTHREAD_MUTEX_RECURSIVE \
  | sed 's/^/pass2 (probe headers): /' | tee -a $OUT/status.txt

python3 classify.py $OUT | tee $OUT/table.md
for f in $(find $BUILD -name 'libClientFx.fxd' -o -name 'libCRes.so' -o -name 'libSRes.so' | sort); do
  printf '%-40s raw %9d  gzip %9d\n' "${f#$BUILD/}" "$(stat -c %s $f)" "$(gzip -9c $f | wc -c)"
done | tee $OUT/module-sizes.txt
