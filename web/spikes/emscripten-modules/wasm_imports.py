import sys
# Print the imports ("module name") and exports ("export name") of wasm files.
def leb(b, i):
    r = s = 0
    while True:
        x = b[i]; i += 1
        r |= (x & 0x7f) << s; s += 7
        if x < 0x80: return r, i
def name(b, i):
    n, i = leb(b, i); return b[i:i+n].decode(), i + n
for path in sys.argv[1:]:
    b = open(path, 'rb').read(); i = 8
    while i < len(b):
        sid = b[i]; i += 1
        size, i = leb(b, i); end = i + size
        if sid == 2:
            cnt, j = leb(b, i)
            for _ in range(cnt):
                mod, j = name(b, j); nm, j = name(b, j)
                kind = b[j]; j += 1
                if kind == 0: _, j = leb(b, j)
                elif kind == 1: j += 1; fl, j = leb(b, j); _, j = leb(b, j); j = leb(b, j)[1] if fl & 1 else j
                elif kind == 2: fl, j = leb(b, j); _, j = leb(b, j); j = leb(b, j)[1] if fl & 1 else j
                elif kind == 3: j += 2
                elif kind == 4: j += 1; _, j = leb(b, j)
                print(mod, nm)
        elif sid == 7:
            cnt, j = leb(b, i)
            for _ in range(cnt):
                nm, j = name(b, j); j += 1; _, j = leb(b, j)
                print('export', nm)
        i = end
