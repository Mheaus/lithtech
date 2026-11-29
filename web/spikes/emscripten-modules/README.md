# Spike (a): Emscripten side modules, duplicate symbols and reload

## Question

The engine loads `libCShell`, `libObject.lto` and `libClientFx.fxd` with `dlopen(name, RTLD_NOW)`.
54 source files are in both CShell and Object, compiled with different defines, so the two
binaries define the same global names with different layouts. Only `RTLD_LOCAL` keeps the copies
apart today. Object is unloaded and loaded again for each session, and the code expects static
destructors at `dlclose` and fresh statics at the next `dlopen`.

Does Emscripten dynamic linking keep the copies apart, and does it support unload and reload?

## Model

- `mod.cpp` is built three times as a `SIDE_MODULE` (`client`, `server`, `fx`). Each copy defines
  the same names: an initialised global `g_counter`, `g_name`, `g_pMgr`; a class `Mgr` with inline
  virtuals and a different layout in `server` (weak vtable and typeinfo); an inline function with a
  different body; a function-local static; a static object whose constructor and destructor log to
  the host; the same exported C entry points (like `SetMasterDatabase`).
- `main.cpp` is the host. It also defines `g_counter` and `ModuleId`, because `ltmodule.cpp` is in
  all four binaries. It checks values from **inside** each module (the module returns the address
  it uses), not only with `dlsym`.
- Each process loads the three modules in one order (`forward` or `reverse`; one order per
  process, because `dlclose` does not unload). It writes to one copy, `dlclose`s them, then loads
  `server` 100 times while `client` stays loaded. Mode `same` reopens the same file name; mode
  `fresh` copies the file to a new name for each load.
- Each run prints two verdicts: `ISOLATION` (the copies stay apart) and `RELOAD` (destructors at
  `dlclose`, constructors and reset statics at the next `dlopen`). Summaries are in
  `out/node-summary.txt` and `out/browser-summary.txt`.
- Side module variants: `default`, `hidden` (`-fvisibility=hidden -fvisibility-inlines-hidden`,
  entry points marked `visibility("default")`), `bsymbolic` (`-Wl,-Bsymbolic`).
- Hosts: `MAIN_MODULE=1`, and `MAIN_MODULE=2` with an export list that `build.sh` derives from the
  side modules' imports (`wasm_imports.py`).
- `run-m2-hidden-pad` replaces `server` with an 8.8 MB module of real code (`gen_pad.py`, about the
  size of the native `libObject.lto`, 6.3 MB, and `libCShell.so`, 4.1 MB).
- Side modules are written into MEMFS before `main()`, so `dlopen` compiles synchronously like the
  engine does (no `emscripten_dlopen`, no preload plugin).

## Run

`./run.sh` (Docker only). Logs go to `out/*.log`; summaries to `out/browser-*.txt`.

Versions:
- `emscripten/emsdk:7.0.1-arm64` (published 2026-11-21), Node v24.19.0 inside it.
- `mcr.microsoft.com/playwright:v1.65.1-noble` (2026-11-13) and npm `playwright@1.65.1` (2026-11-13).

## Result

**Partly.** Isolation works with one compiler flag. Unload does not exist.

### 1. Isolation: no by default, yes with `-Bsymbolic` or hidden visibility

Emscripten keeps **one GOT for the whole process**, and the first definition of a name wins
(`updateGOT` in `src/lib/libdylink.js`, `if (replace || !existingEntry)`). `RTLD_LOCAL` only limits
what `dlsym` sees. A side module reaches its own default-visibility globals through `GOT.mem` /
`GOT.func` imports, so they bind to the copy that was registered first.

| Variant | `MAIN_MODULE=1` | `MAIN_MODULE=2` |
|---|---|---|
| `default` | `ISOLATION FAIL` (16): every module uses the **host's** `g_counter` (9999); server and fx call client's vtable; function-local static shared. | `ISOLATION FAIL` (10): every module uses the **first loaded module's** globals, vtable and statics. |
| `hidden` | `ISOLATION PASS` | `ISOLATION PASS` |
| `bsymbolic` | `ISOLATION PASS` | `ISOLATION PASS` |

"Isolated" means: each module sees its own `g_counter` (100/101/102), its own vtable (`Mgr::id`
0/1/2), its own inline function body and its own function-local static; a write in one copy does
not reach the others; the host's `g_counter` is untouched. Same result in both load orders, each
order in its own process.
With `hidden`, `dlsym(h, "g_counter")` returns null, which is expected: only entry points are
exported.

Same results in Node and in Chromium, Firefox and WebKit, on the page main thread and in a Worker
(168 runs in total).

### 2. Reload: `dlclose` is a no-op

`dlclose` only checks the handle (`system/lib/libc/musl/src/ldso/dlclose.c`).

- **Destructors never run at `dlclose`** (0 of 100). They run only when the runtime exits. This
  build uses `EXIT_RUNTIME=1`, and at exit all 104 instances ran their destructors. With
  `EXIT_RUNTIME=0`, the browser default, the runtime does not exit, so they never run [R, not
  tested].
- **Same file name:** `dlopen` returns the old instance. No constructor runs; globals keep the
  values from the previous session (100 of 100 not reset).
- **Fresh file name per load:** a new instance. Constructors run (100 of 100) and globals and
  function-local statics are back to their initial values. But nothing is freed:

| Module | Linear memory per load | Table slots per load |
|---|---|---|
| tiny (1 KB) | 1.7–2.0 KB | 14 |
| 8.8 MB of code | 8.96 MB | 21,218 |

The memory cost is the whole `.so` file: `dlopen` copies the file into linear memory with
`malloc` (`system/lib/libc/dynlink.c:189`) and never frees it in a single-threaded build. The data
segment and table slots also stay. The browser also keeps each compiled instance: **Firefox ran out
of memory at load 97** of the 8.8 MB module (`InternalError: out of memory`), with 886 MB of linear
memory used. This happened in both runs, on the main thread and in a Worker.

So every variant prints `RELOAD FAIL`: 5 checks fail in mode `same` and 2 in mode `fresh` (the
destructor checks).

### 3. Synchronous compile limit on the page main thread

**Chromium refuses to compile a module larger than 8 MB synchronously on the page main thread**:
`RangeError: WebAssembly.Compile is disallowed on the main thread, if the buffer size is larger than
8MB`. The same module loads in a Chromium Worker (4.4 s for 100 fresh loads) and on the main thread
of Firefox and WebKit. The phase 1 build makes `libClientFx.fxd` 225 KB in wasm against 342 KB
native. At that ratio, wasm Object would be about 4 MB [E]: under the limit, but not by a wide
margin, and debug builds are larger.

### 4. Code size

| File | Raw | gzip |
|---|---|---|
| host `MAIN_MODULE=1` `.wasm` | 1,202,810 | 537,381 |
| host `MAIN_MODULE=1` `.js` | 567,674 | 128,966 |
| host `MAIN_MODULE=2` `.wasm` | 33,431 | 15,597 |
| host `MAIN_MODULE=2` `.js` | 85,624 | 24,580 |
| static baseline (host + one module, no dlopen) `.wasm` | 18,260 | 9,050 |
| one side module (`hidden`) | 1,049 | 731 |

`MAIN_MODULE=1` adds all of libc and libc++ (about 1.2 MB). `MAIN_MODULE=2` adds about 15 KB here,
and it works when the export list comes from the side modules' imports (here 5 symbols; the
script finds them, so the engine build can do the same). The speed cost of indirect calls through
the GOT was not measured.

## What it means for the plan

- Dynamic linking stays viable. Build CShell, Object and ClientFx with **`-Wl,-Bsymbolic`**, or with
  `-fvisibility=hidden` plus default visibility on the exported entry points (`SetMasterDatabase`,
  `ObjectDLLSetup`, `fx*`). `-Bsymbolic` needs no source change.
- Use `MAIN_MODULE=2` with a generated export list.
- **Reload cannot rely on `dlclose`.** Choose one:
  1. Load Object once. Add an explicit `Term()`/`Init()` that runs what the static destructors do
     today (the server shell destructor, commit `ee5b3c2b`) and resets the statics that the next
     session reads (ButeMgr singletons, `__g_ClassDefinerHead`, the interface database). This is
     the "static linking" work of research section 2, but limited to Object.
  2. Load Object under a new name per session. It works now but leaks the module size (about
     6–9 MB) plus its compiled code per session. Acceptable for a prototype, not for a long game.
- **Run the engine in a Worker**, or compile the side modules asynchronously before `dlopen`
  (`emscripten_dlopen` or the preload plugin). The 8 MB limit in Chromium makes the main thread
  unsafe. This agrees with research section 4.
- Static destructors in side modules never run, so any cleanup in a destructor must move to an
  explicit call.
