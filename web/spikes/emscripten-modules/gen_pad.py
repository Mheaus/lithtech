import sys
# Generate about N MB of distinct wasm code for the padded module.
mb = float(sys.argv[1])
n = int(mb * 1024 * 1024 / 600)
out = []
for i in range(n):
    body = " ".join(f"x = x * {i*31+k+3} + {(i*7+k)%97} ^ (x >> {k%13+1});" for k in range(24))
    out.append(f"__attribute__((noinline)) int pad_{i}(int x) {{ {body} return x; }}")
out.append("typedef int (*pad_fn)(int);")
out.append("static pad_fn pad_table[] = {" + ",".join(f"pad_{i}" for i in range(n)) + "};")
out.append("static int pad_entry() { int s = 0; for (unsigned i = 0; i < sizeof pad_table / sizeof *pad_table; i++) s += pad_table[i](i); return s; }")
print("\n".join(out))
