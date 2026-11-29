import json, re, sys, collections
# Prints the census table by cause from out/pass1 and out/pass2.
# Basis: pass 2 errors, plus the pass 1 errors that the pass 2 probes remove (missing system headers, PTHREAD_MUTEX_RECURSIVE_NP).
GROUPS = [
    ('Linux-only headers', r"'(linux/(stddef|errno)\.h|asm/errno\.h)' file not found"),
    ('glibc-only names', r"PTHREAD_MUTEX_RECURSIVE_NP|'ulong'|undeclared identifier '(rmdir|getcwd)'|expected function body after function declarator"),
    ('Crash handler', r"'execinfo\.h' file not found"),
    ('__linux__ test (cuitypes.h)', r"CUI_(SYSTEM_OPAQUE|DEFAULT_FONT_COLOR|DEFAULT_WIDGET_COLOR)"),
    ('Renderer selection / null renderer', r"OGlRenderStruct|'SysRender \*' from 'RenderStruct \*'|rendererframestats\.h|'windows\.h' file not found"),
    ('Sockets / IPX / WON', r"'linux/limits\.h' file not found|'netipx/ipx\.h' file not found"),
    ('Clang warnings under -Werror', r"-Werror,-W"),
    ('CToken through varargs (real bug)', r"non-pod-varargs"),
    ('libc++ needs operator<', r"STIMULUS_DIST_STRUCT|std::__less"),
]
PROBED = r"file not found|PTHREAD_MUTEX_RECURSIVE_NP"
PROBE_HEADERS = r"'(linux/(stddef|errno|limits)\.h|asm/errno\.h|execinfo\.h)' file not found|PTHREAD_MUTEX_RECURSIVE_NP"
out = sys.argv[1] if len(sys.argv) > 1 else 'out'
p1 = json.load(open(f'{out}/pass1/errors.json'))
p2 = json.load(open(f'{out}/pass2/errors.json'))
basis = [e for e in p1 if re.search(PROBE_HEADERS, e[2])] + p2
rows = collections.OrderedDict((g, [set(), 0]) for g, _ in GROUPS)
other = []
for unit, loc, msg in basis:
    for g, rx in GROUPS:
        if re.search(rx, msg):
            rows[g][0].add(unit); rows[g][1] += 1
            break
    else:
        other.append(msg)
print(f'basis: {len(basis)} errors = {len(basis) - len(p2)} pass-1 errors removed by the probes + {len(p2)} pass-2 errors')
print('| Cause | Files | Errors |\n|---|---|---|')
for g, (files, n) in rows.items():
    print(f'| {g} | {len(files)} | {n} |')
print(f'| other | - | {len(other)} |')
print(f'distinct failing files, both passes: {len({e[0] for e in p1} | {e[0] for e in p2})}')
for m in sorted(set(other)): print('other:', m)
