#!/usr/bin/env python3
"""Lists the symbols that side modules import and do not define themselves.

  side_imports.py --exports OUT.json side1.so side2.so ...
      writes the MAIN_MODULE=2 export list (JSON, with the leading underscore)
  side_imports.py --unresolved MAIN.wasm side1.so ...
      prints the imports that neither the main module nor the side module itself defines
"""
import json
import sys

# Emscripten's dynamic linker gives these itself.
LINKER_SYMBOLS = {'memory', '__memory_base', '__table_base', '__stack_pointer', '__indirect_function_table',
                  '__tls_base', '__heap_base'}


def leb(b, i):
    r = s = 0
    while True:
        x = b[i]
        i += 1
        r |= (x & 0x7f) << s
        s += 7
        if x < 0x80:
            return r, i


def name(b, i):
    n, i = leb(b, i)
    return b[i:i + n].decode(), i + n


def limits(b, j):
    flags, j = leb(b, j)
    _, j = leb(b, j)
    if flags & 1:
        _, j = leb(b, j)
    return j


def imports_exports(path):
    b = open(path, 'rb').read()
    imports, exports = [], set()
    i = 8
    while i < len(b):
        sid = b[i]
        i += 1
        size, i = leb(b, i)
        end = i + size
        if sid == 2:
            cnt, j = leb(b, i)
            for _ in range(cnt):
                mod, j = name(b, j)
                nm, j = name(b, j)
                kind = b[j]
                j += 1
                if kind == 0:
                    _, j = leb(b, j)
                elif kind == 1:
                    j = limits(b, j + 1)
                elif kind == 2:
                    j = limits(b, j)
                elif kind == 3:
                    j += 2
                elif kind == 4:
                    j += 1
                    _, j = leb(b, j)
                imports.append((mod, nm))
        elif sid == 7:
            cnt, j = leb(b, i)
            for _ in range(cnt):
                nm, j = name(b, j)
                j += 1
                _, j = leb(b, j)
                exports.add(nm)
        i = end
    return imports, exports


def needed(path):
    imports, exports = imports_exports(path)
    return {n for m, n in imports if m in ('env', 'GOT.mem', 'GOT.func')} - exports - LINKER_SYMBOLS


def main():
    mode = sys.argv[1]
    if mode == '--exports':
        out, sides = sys.argv[2], sys.argv[3:]
        names = set()
        for side in sides:
            names |= needed(side)
        # main, and the CRes string lookup that CShell finds with dlsym.
        names |= {'main', 'LoadString'}
        # The side modules import __stack_pointer. Without assertions, wasm-metadce keeps only the
        # exports in this list (the side modules are not on the link line), and drops it.
        names |= {'__stack_pointer'}
        with open(out, 'w') as f:
            json.dump(sorted('_' + n for n in names), f, indent=0)
    elif mode == '--unresolved':
        main_wasm, sides = sys.argv[2], sys.argv[3:]
        _, main_exports = imports_exports(main_wasm)
        for side in sides:
            for n in sorted(needed(side) - main_exports):
                print(f'{side}: {n}')
    else:
        sys.exit(__doc__)


main()
