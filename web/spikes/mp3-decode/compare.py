import sys, struct, math
# compare.py ref.pcm test.pcm channels: align by best offset (encoder delay), then max abs diff and PSNR.
def load(p):
    b = open(p, 'rb').read()
    return struct.unpack('<%dh' % (len(b) // 2), b)
ref, test, ch = load(sys.argv[1]), load(sys.argv[2]), int(sys.argv[3])
def score(off):
    n = min(len(ref), len(test) - off * ch) if off >= 0 else min(len(ref) + off * ch, len(test))
    a0, b0 = (0, off * ch) if off >= 0 else (-off * ch, 0)
    step = max(1, n // 20000)
    return sum(abs(ref[a0 + i] - test[b0 + i]) for i in range(0, n, step)) / (n // step)
best = min(range(-2400, 2401, 1), key=score) if ref != test else 0
a0, b0 = (0, best * ch) if best >= 0 else (-best * ch, 0)
n = min(len(ref) - a0, len(test) - b0)
diff = [ref[a0 + i] - test[b0 + i] for i in range(n)]
mx = max(abs(d) for d in diff)
mse = sum(d * d for d in diff) / n
psnr = float('inf') if mse == 0 else 10 * math.log10(32767 ** 2 / mse)
print(f"samples ref={len(ref)//ch} test={len(test)//ch} offset={best} compared={n//ch} max_abs_diff={mx} psnr_db={psnr:.1f} bit_exact={ref == test}")
