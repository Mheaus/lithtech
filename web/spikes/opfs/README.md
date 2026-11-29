# Spike (b): player files in OPFS

## Question

The game needs about 2.7 GB of player files: 9 archives, the largest 1.4 GB. The engine Worker reads them lazily and synchronously, with random reads of 4 to 64 KB. This spike answers these questions:

1. Can the page copy about 3 GB from picked `File` objects into OPFS, and how long does it take?
2. How fast are random reads with `createSyncAccessHandle` from a Worker?
3. Does 3 GB fit in the quota? What do `estimate()` and `persist()` return?
4. How does this compare with WORKERFS-style reads (`FileReaderSync` on `File` slices)?

## How to run

```
web/spikes/opfs/run.sh            # all engines, 3 s per block size
ENGINES=firefox web/spikes/opfs/run.sh
```

The script does these steps:
1. It generates 9 synthetic archives (3,165,782,036 bytes) in the Docker volume (`gen.mjs`). Word `i` of file `f` holds `pattern(f, i)`, so the spike checks every read. The sizes follow the retail set (1400, 620, 520, 300, 110, 60, 8, 1 MiB and 128 KiB). The retail files measure 2.44 GB, the largest 1.37 GB (`ls -l ~/games/tron2`), so no file exceeds 2 GB.
2. It gives the directory to a `<input webkitdirectory>` with Playwright `setInputFiles`.
3. It copies the files in a Worker: `file.stream()` into `createSyncAccessHandle().write()`, with progress every 256 MiB (`page/copy-worker.js`).
4. It reads random blocks in one blocking loop in a Worker. The block offsets are 4-byte aligned, and the files are chosen weighted by size (`page/read-worker.js`).
5. It closes the browser, opens the same profile again, lists OPFS, checks one block per file and reads again.
6. It copies again on the page with `createWritable()` and `pipeTo()`, for comparison.

Versions: see `../common/README.md` (Playwright 1.65.1, 2026-11-13; Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2). WebKit is the Playwright Linux build. It stands in for Safari, but its storage policy is not Safari's (see below).

## Results (two full runs, `results-run1.json` and `results-run2.json`)

All reads were correct: 0 bad blocks in some millions of reads.

### Copy of 3.17 GB into OPFS

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| `setInputFiles` on the directory | 30 ms | 62 ms | 28–42 ms |
| Worker, `stream()` → sync handle | 8.3–21.7 s (139–362 MB/s) | 14.5–32.1 s (94–209 MB/s) | **fails at 896 MiB**: `QuotaExceededError` |
| Page, `stream().pipeTo(createWritable())` | 20.7–33.2 s (91–146 MB/s) | 14.5–18.4 s (164–208 MB/s) | `QuotaExceededError` |
| Files present after a browser restart | yes, all checked | yes, all checked | the partial file only |

### Random reads in a Worker (reads per second; MB/s)

The OPFS files are in the Linux page cache of the Docker VM, so these are warm reads. Runs differ by up to 3×.

| Block | Chromium OPFS | Firefox OPFS | WebKit OPFS (838 MB subset) | Chromium `FileReaderSync` | Firefox `FileReaderSync` | WebKit `FileReaderSync` |
|---|---|---|---|---|---|---|
| 4 KB | 140k–510k (0.6–2.0 GB/s) | 26k–64k (100–250 MB/s) | 720k–800k | 1.3k–2.2k (5–9 MB/s) | 6.7k–11k (26–44 MB/s) | 2.1k (8 MB/s) |
| 16 KB | 210k–430k | 8k–52k (124–810 MB/s) | 415k–575k | 1.1k–1.6k (17–24 MB/s) | 4k–5.7k (63–89 MB/s) | 1.7k–1.9k (27–30 MB/s) |
| 64 KB | 135k–240k (8–15 GB/s) | 6k–50k (0.4–3.2 GB/s) | 220k–280k (14–18 GB/s) | 1.0k–1.8k (64–111 MB/s) | 0.9k–4.7k (59–295 MB/s) | 1.0k–1.3k (60–81 MB/s) |
| worst single read | 3–38 ms | 5–30 ms | 3–6 ms | 16–35 ms | 9–73 ms | 8–30 ms |

Opening the 9 sync handles takes 2–85 ms.

### Quota and persistence

| | Chromium | Firefox | WebKit 27.2 (Playwright) |
|---|---|---|---|
| `estimate().quota` before | 10 GiB | 10 GiB | 1000 MiB |
| `estimate().quota` after 3 GB | 12.9 GiB (it grows with the disk share) | 10 GiB | 5 MiB after the error, 1000 MiB again after a restart |
| `persist()` | `false` at once (headless, no site engagement) | **no answer after 5 s**: Firefox shows a permission prompt | `false` |
| 3 GB fits | yes | yes | **no** |

The quota reflects the container disk, 254 GB free.

Other findings:
- **WebKit clears `webkitRelativePath` when a `File` goes to a Worker with `postMessage`.** Chromium and Firefox keep it. The page must send the paths with the files.
- WebKit has no OPFS in an ephemeral context (`UnknownError`). Firefox and Chromium have it.
- The sync handle is exclusive on all engines. A second `createSyncAccessHandle` on the same file fails (`NoModificationAllowedError`, or `InvalidStateError` on WebKit).

## What it means

- **Yes for Chromium and Firefox.** The copy takes 10–30 s for 3 GB. OPFS reads are 10–200 times faster than `FileReaderSync` and well inside a frame budget. The files survive a restart.
- **`FileReaderSync` works on all three engines, but costs about 0.1–1 ms per read** (1k–11k reads/s). It is a usable fallback for one session, but level loads with many small reads become slower. A read cache in the engine (bigger aligned reads) would help.
- **Safari is not proven.** The Playwright WebKit build has a fixed 1000 MiB quota and no quota prompt. The WebKit blog says that since Safari 17, a browser origin can use up to 60% of the disk, with no prompt. Earlier Safari versions gave 1 GiB and then prompted. Test on a real Safari 17+ before you rely on OPFS there. Until then, plan the `FileReaderSync` fallback for Safari.
- **Firefox prompts for `persist()`.** Ask only after a user action, for example the "install the game files" button, and explain why. Without persistence the browser can evict the 3 GB copy under storage pressure, so check at startup that the files are complete.
- The engine opens each archive twice. Both opens must share one sync handle per file.
- Treat the read numbers as an upper bound: the reads are warm, on a Linux VM. A cold read on a real disk is slower, but the per-call cost of OPFS stays far below `FileReaderSync`.
