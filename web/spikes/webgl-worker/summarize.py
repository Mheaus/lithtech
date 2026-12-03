import json, sys
for f in sys.argv[1:]:
    r = json.load(open(f))
    for e, v in r.items():
        print(f'## {e} {v["version"]} {"headless" if v["headless"] else "headed"} info={v.get("info")} pageFallback={v.get("pageFallback", {}).get("texturesOk")}')
        for mode, m in v['modes'].items():
            if 'error' in m and m['error'] and 'frames' not in m:
                print(' ', mode, 'ERROR', m['error']); continue
            w = m['worker']
            print(' ', mode, f"fps={m['fps']} texWorker={m['texturesOkInWorker']} texScreen={m['screenTexturesOk']} screenFollows={m['screenFollows']} shots={[(s['workerFrame'], s['shownFrameMod256']) for s in m['screenshots']]}",
                  f"page={m['pageInput']} msg={w['viaMessage']} ring={w['viaRing']} lock={m['pointerLock']['locked']} lockErr={m['pointerLock'].get('lastError')} lockedMoves={m['lockedPageInput']}")
