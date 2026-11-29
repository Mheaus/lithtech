import json, os, re, subprocess, sys, collections
from concurrent.futures import ThreadPoolExecutor
# Compiles every entry of compile_commands.json alone, so that one failed target does not hide others.
# Usage: census.py <build dir> <out dir> [extra flags...]
build, out = sys.argv[1], sys.argv[2]
extra = sys.argv[3:]
cmds = json.load(open(os.path.join(build, 'compile_commands.json')))

def run(c):
    args = c['command'].split() if 'command' in c else c['arguments']
    args = [a for a in args]
    if '-o' in args:
        i = args.index('-o'); args[i + 1] = '/dev/null'
    args = args[:1] + extra + args[1:]
    p = subprocess.run(' '.join(args), shell=True, cwd=c['directory'], capture_output=True, text=True)
    return c['file'], p.returncode, p.stderr

with ThreadPoolExecutor(os.cpu_count()) as ex:
    results = list(ex.map(run, cmds))
ok = sum(1 for _, rc, _ in results if rc == 0)
with open(os.path.join(out, 'census.log'), 'w') as f:
    for file, rc, err in sorted(results):
        f.write(f'### {file} rc={rc}\n{err}\n')
errs = []
for file, rc, err in results:
    for m in re.finditer(r'^(\S+?):(\d+):\d+: (?:fatal )?error: (.*)$', err, re.M):
        errs.append((file, m.group(1), m.group(3)))
json.dump(errs, open(os.path.join(out, 'errors.json'), 'w'), indent=0)
print(f'translation units: {len(results)}, compiled: {ok}, failed: {len(results) - ok}, errors: {len(errs)}')
