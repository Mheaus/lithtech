# Phase 1 preparation: first Emscripten build of the engine and the Tron game code

## Question

With an Emscripten toolchain setup and the null renderer, how far does the engine and Tron game
code build, and what work does each group of errors need? The engine was not fixed for this run.

## Toolchain setup (`web/cmake/`)

The engine's CMake files are unchanged. Configure from the repository root with plain `cmake` (not `emcmake`): the toolchain file chains
Emscripten's own toolchain file.

```sh
cmake -S . -B build-web \
  -DCMAKE_TOOLCHAIN_FILE=web/cmake/emscripten-toolchain.cmake \
  -C web/cmake/web-cache.cmake \
  -DMPG123_PREFIX=<wasm build of mpg123>
make -C build-web
```

- `emscripten-toolchain.cmake` includes Emscripten's own toolchain file and hooks two project
  includes. A wrapper `CMakeLists.txt` does not work: the engine uses `CMAKE_SOURCE_DIR` for its own
  paths (for example `libs/DynRes/rc.parser.py`).
- `lithtech-project.cmake` runs after `project(Lithtech)`:
  - It allows shared libraries again. The Emscripten toolchain makes them static, but the game
    modules must stay side modules.
  - Shared libraries link with `-sSIDE_MODULE=1 -Wl,-Bsymbolic`, because of the result of
    `web/spikes/emscripten-modules`.
  - The executable links with `-sMAIN_MODULE=1 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB`.
  - It writes pkg-config files: `openal` maps to Emscripten's `-lopenal`, and `libmpg123` maps to the
    wasm build from `web/spikes/mp3-decode`.
- `exe-project.cmake` adds `runtime/render_a/src/sys/nulldib/nullrender.cpp` to `EXE_Lithtech`.
  No CMake option selects the null renderer today.
- `sdl2/SDL2Config.cmake` maps `find_package(SDL2)` onto the `-sUSE_SDL=2` port.
- `web-cache.cmake`: `BUILD_TRON=ON`, `BUILD_NOLF2=OFF`, no OpenGL, no DXVK, no Vulkan, OpenAL on.

## Run

`./run.sh` (Docker only). The script does these steps:
1. It builds mpg123 for wasm once, into the volume `web-toolchain-deps`.
2. It configures and runs `make -k`.
3. It compiles **every entry of `compile_commands.json` on its own** (`census.py`), because
   `make -k` skips every target whose dependency failed. Without this, the game modules are never
   compiled.
4. Pass 1 compiles each file as it is.
5. Pass 2 adds `probe/` stub headers and `-DPTHREAD_MUTEX_RECURSIVE_NP=PTHREAD_MUTEX_RECURSIVE`.
   A missing header stops the compiler early in that file, so pass 2 counts the errors behind it.
   The stubs are not a fix.

Outputs: `out/configure.log`, `out/build.log`, `out/pass{1,2}/census.log` and `errors.json`.

Versions:
- `emscripten/emsdk:7.0.1-arm64` (2026-11-21), with CMake 3.28.3.
- `pkgconf` 1.8.1-2build1, the Ubuntu 24.04 release version (2024). The emsdk image has no
  pkg-config.
- mpg123 1.33.7 (2026-08-02).
- Submodules `json` and `cppcodec` at the commits the repository pins. They had to be
  initialised in this worktree.

## Result

- **Configure passes.**
- **Compile: 1,049 translation units, 969 compile, 80 fail** (pass 1). Some sources compile twice
  (client and server), so the 80 failing units are **68 distinct source files**. The 1,049 include
  the tests and the WON/ServerDir libraries.
- **Link: not reached** for the engine, `DLL_Server`, CShell and Object, because of the failed
  files. The ClientFx side module (`libClientFx.fxd`), CRes, SRes and all static libraries compile
  and link: zlib, StdLith, LTMem, RezMgr, Lith, Info, ILTSound, ButeMgr, CryptMgr, RegMgr, LTGUIMgr,
  MFCStub and DynRes.

| Pass | Units that fail | Errors |
|---|---|---|
| 1, as is | 80 | 106 |
| 2, past missing system headers | 51 | 141 |

Failing source files by area: runtime 27, ClientShellDLL 23, libs (WON, ServerDir) 12,
ObjectDLL 4, Shared 2. **The counts are a lower bound.** Each fix can expose more errors in the
same file, and the link stage will add undefined symbols. The only link error seen is in a test
(`testRegMgr`, undefined `split<char>`).

**Side module sizes** (`-O3`, `out/module-sizes.txt`): `libClientFx.fxd` 225,389 bytes (63,297 gzip),
against 342,328 native. `libCRes.so` 63,978, against 106,480 native. With the same ratio (about
0.63), wasm Object would be about 4 MB and CShell about 2.6 MB [E]. That is under Chromium's 8 MB
limit for a synchronous compile on the main thread (see `web/spikes/emscripten-modules`), but
the estimate is rough.

### Errors by cause

`classify.py` prints the counts below (`out/table.md`). Basis: the 141 pass-2 errors, plus the 70
pass-1 errors that the pass-2 probes remove, 211 in total. A file can be in more than one row (the
files that include `WinUtil.h` are in rows 1 and 2).

| # | Cause | Where | Files / errors | Fix | Effort [E] |
|---|---|---|---|---|---|
| 1 | **Linux-only headers** `linux/stddef.h`, `linux/errno.h`, `asm/errno.h` | `ltlibraryloader.cpp`, `ltthread.cpp`, `linux_ltthreadevent.h`, and `NOLF2/Shared/WinUtil.h` (22 game files through it) | 25 / 31 | Use the standard headers (`<stddef.h>`, `<errno.h>`). | 0.5 day |
| 2 | **glibc-only names**: `PTHREAD_MUTEX_RECURSIVE_NP`, hand-written glibc prototypes with `__THROW`/`__nonnull` for `rmdir`/`getcwd` in `WinUtil.h:44-45`, `ulong` | `kernel/src/sys/linux/ltthread.h` (16 files), `WinUtil.h` (21 files), `ServerDir/LinSync.h` | 38 / 117 | Use `PTHREAD_MUTEX_RECURSIVE`; replace the prototypes with `#include <unistd.h>`. | 0.5 day |
| 3 | **Crash handler** (`execinfo.h`, `backtrace`, `ucontext`) | `client.cpp`, `linuxdsys.cpp` | 2 / 3 | Compile it out with `#ifndef __EMSCRIPTEN__`. `REG_RIP` is already behind `__x86_64__`. | 0.5 day |
| 4 | **`__linux__` platform test**: Emscripten defines `__unix__` and `__EMSCRIPTEN__`, not `__linux__` | `sdk/inc/cuitypes.h:17` hides `CUI_SYSTEM_OPAQUE` and the default colours | 5 / 19 | Test `__LINUX` (the CMake define) or add `__EMSCRIPTEN__`. One other `__linux__` test exists, in WONAPI. | 1 hour |
| 5 | **Renderer selection assumes OpenGL** when DXVK is off | `shared/src/sys/linux/renderstruct.cpp` (`OGlRenderStruct`), `client/src/sys/linux/linuxclientde_impl.cpp` (`rendererframestats.h` from the `ogl` folder), `nulldib/nullrender.cpp` (`windows.h`) | 3 / 4 | Add a null renderer choice: a `SysRender` for it, the header guards, and port `nullrender.cpp` off `windows.h`. The null renderer is old Win32 code, so expect more errors after `windows.h`. | 2–4 days |
| 6 | **Sockets / IPX / WON** | `libs/WONAPI` (11 files), `libs/ServerDir` (`linux/limits.h`, then `netipx/ipx.h`) | 12 / 24 | Leave WONAPI and ServerDir out of the web build (multiplayer only). Stub `CreateServerDir()` (`ClientMultiplayerMgr.cpp:474`). `udpdriver.cpp` compiles after pass 2: Emscripten's POSIX socket layer covers it at compile time. | 1 day |
| 7 | **Clang diagnostics under the game's `-Werror`**: `-Wswitch`, `-Wparentheses-equality`, `-Wtautological-pointer-compare`, `-Wpointer-bool-conversion` | Tron CShell (`TRONScreenMgr`, `ScreenRatings`, `ArcCtrl`, `TronPlayerMgr`, `ClientWeaponDisc`, `ScreenConfigure`, `ScreenSubroutines`) | 7 / 8 | Add `-Wno-error=<flag>` in the web toolchain. The Linux build uses gcc, which does not raise these. | 1 hour |
| 8 | **Real bug found by clang**: a non-trivial `CToken` is passed through `...`, and clang says "call will abort at runtime" | `ObjectDLL/TRON/TronPlayerObj.cpp` | 1 / 2 | Pass `.c_str()` or the right field. Check the native build too. | 1 hour |
| 9 | **libc++ strictness**: `std::list::sort`/`merge` needs `operator<` on `STIMULUS_DIST_STRUCT` | `ObjectDLL/ObjectShared/AIStimulusMgr.cpp` | 1 / 3 | Add the operator or pass a comparator. | 1 hour |
| — | **x86-64 code** | none at compile time | 0 | — | — |
| — | **dxvk** | none (off in this configuration) | 0 | — | — |
| — | **Threads** | none at compile time: the pthread API compiles without `-pthread` | 0 | At run time `pthread_create` fails without `-pthread`. Only the UDP and ServerDir threads use it, and single player starts neither (research §4). | — |

**Estimate to a clean compile: about 1–1.5 weeks [E].** Most of it is the null renderer (group 5),
which is also the first step of phase 1. Then the link census can start. Expect these at link time:
- undefined symbols from the Linux-only code paths;
- the `MAIN_MODULE=2` export list;
- the `dlopen` names of the side modules.

## What it means for the plan

- The toolchain approach works without changes to the engine's CMake files.
- Most errors are portability fixes in a few shared headers, not deep problems. Most of the 27
  failing runtime files and all 22 failing game files that include `WinUtil.h` come down to four
  headers: `ltthread.h`, `linux_ltthreadevent.h`, `cuitypes.h` and `WinUtil.h`.
- The only group with real unknowns is the null renderer, as phase 1 of research §10 expects.
- Sockets compile, so multiplayer is a run-time problem (WebSocket driver), not a build blocker.
