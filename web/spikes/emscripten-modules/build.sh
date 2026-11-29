#!/bin/bash
# Runs inside emscripten/emsdk. Builds side modules in three variants, MAIN_MODULE=1 and =2 hosts,
# a padded 12 MB server module for the browser sync-compile test, and a static size baseline.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf out && mkdir -p out
OPT="-O2"
names=(client server fx)
declare -A VARIANT_FLAGS=(
  [default]=""
  [hidden]="-fvisibility=hidden -fvisibility-inlines-hidden"
  [bsymbolic]="-Wl,-Bsymbolic"
)
python3 gen_pad.py 12 > out/pad.inc
for v in default hidden bsymbolic; do
  mkdir -p out/side-$v
  for i in 0 1 2; do
    em++ $OPT -sSIDE_MODULE=1 -fPIC ${VARIANT_FLAGS[$v]} -DMOD_ID=$i mod.cpp -o out/side-$v/lib${names[$i]}.so
  done
done
em++ $OPT -sSIDE_MODULE=1 -fPIC ${VARIANT_FLAGS[hidden]} -DMOD_ID=1 -DPAD_MB -Iout mod.cpp -o out/libserver-pad.so

COMMON="$OPT -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 --pre-js pre.js"
mkdir -p out/host-m1 out/host-m2
em++ $COMMON -sMAIN_MODULE=1 main.cpp -o out/host-m1/main.js

# MAIN_MODULE=2: export only what the side modules import and do not define themselves.
python3 wasm_imports.py out/side-*/*.so > out/side-symbols.txt
EXPORTS=$(python3 - <<'EOP'
lines = [l.split() for l in open('out/side-symbols.txt')]
defined = {n for m, n in lines if m == 'export'}
skip = {'memory', '__memory_base', '__table_base', '__stack_pointer', '__indirect_function_table', 'host_log'}
need = sorted({n for m, n in lines if m in ('env', 'GOT.mem', 'GOT.func')} - defined - skip)
print(','.join('_' + n for n in need))
EOP
)
echo "MAIN_MODULE=2 exports: _main,_host_log,$EXPORTS" > out/m2-exports.txt
em++ $COMMON -sMAIN_MODULE=2 -sEXPORTED_FUNCTIONS=_main,_host_log,$EXPORTS main.cpp -o out/host-m2/main.js

# Static baseline: host + one module copy linked in, no dlopen (size reference only).
mkdir -p out/static
cat > out/static_main.cpp <<'EOC'
#include <cstdio>
extern "C" void host_log(const char* m) { puts(m); }
extern "C" int ModuleId(); extern "C" int MgrId();
int main() { printf("%d %d\n", ModuleId(), MgrId()); }
EOC
em++ $OPT -DMOD_ID=0 mod.cpp out/static_main.cpp -o out/static/main.js

# One run directory per host x variant.
for h in m1 m2; do
  for v in default hidden bsymbolic; do
    d=out/run-$h-$v; mkdir -p $d
    cp out/host-$h/main.js out/host-$h/main.wasm out/side-$v/*.so $d/
  done
done
d=out/run-m2-hidden-pad; mkdir -p $d
cp out/run-m2-hidden/* $d/ && cp out/libserver-pad.so $d/libserver.so

for f in out/host-m1/main.wasm out/host-m2/main.wasm out/static/main.wasm out/side-hidden/libserver.so out/libserver-pad.so; do
  printf '%-32s raw %9d  gzip %9d\n' "$f" "$(stat -c %s $f)" "$(gzip -9c $f | wc -c)"
done | tee out/sizes.txt
for h in m1 m2; do
  printf '%-32s raw %9d  gzip %9d\n' "out/host-$h/main.js" "$(stat -c %s out/host-$h/main.js)" "$(gzip -9c out/host-$h/main.js | wc -c)"
done | tee -a out/sizes.txt
