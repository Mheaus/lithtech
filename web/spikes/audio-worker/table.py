# Prints the README result table from results.json (one row per scenario, one column per engine).
import json, sys
r = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'results.json'))
engines = list(r)
def cell(s):
    if 'error' in s: return 'error: ' + s['error']
    l = s['latency']
    lat = lambda x: '<2.9' if x == 0 else f'{x:g}'
    out = f"{lat(l['medianMs'])} / {lat(l['p95Ms'])}"
    if s['musicGlitches'] or s['musicDropoutMs']: out += f", **{s['musicGlitches']} glitches, {s['musicDropoutMs']:g} ms dropout**"
    else: out += ', clean'
    if s.get('stopLatencyMs') is not None: out += f", stop {lat(s['stopLatencyMs'])}"
    if s.get('sourceStateBlockStartEnd'): out += f", state {s['sourceStateBlockStartEnd']}"
    return out
print('| Scenario | ' + ' | '.join(f"{e} {r[e]['version']}" for e in engines) + ' |')
print('|---' * (len(engines) + 1) + '|')
for name in r[engines[0]]['scenarios']:
    print(f'| {name} | ' + ' | '.join(cell(r[e]['scenarios'][name]) for e in engines) + ' |')
