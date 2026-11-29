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

All ranges below come from these two files. Earlier exploratory runs (not kept) gave numbers inside or near these ranges; one gave a faster Chromium copy (8.3 s). Every read was checked against the pattern: 0 bad blocks in about 12 million reads.

### Copy of 3.17 GB into OPFS

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| `setInputFiles` on the directory | 28–36 ms | 47–66 ms | 30–44 ms |
| Worker, `stream()` → sync handle | 21.4–21.7 s (139–141 MB/s) | 14.5–21.9 s (138–209 MB/s) | **fails at 896 MiB** (939,524,116 bytes): `QuotaExceededError` |
| Page, `stream().pipeTo(createWritable())` | 30.5–33.2 s (91–99 MB/s) | 14.5–16.6 s (182–208 MB/s) | `QuotaExceededError` |
| Files present after a browser restart | yes, one block per file verified | yes, verified | the partial file only |
| WebKit subset (6 files, 838 MB) | — | — | copied in 0.9 s |

### Random reads in a Worker (thousands of reads per second; MB/s)

The OPFS files are in the Linux page cache of the Docker VM, so these are warm reads. Runs differ by up to 3×.

| Block | Chromium OPFS (first session / after restart) | Firefox OPFS (first / after restart) | WebKit OPFS (838 MB subset) | Chromium `FileReaderSync` | Firefox `FileReaderSync` | WebKit `FileReaderSync` |
|---|---|---|---|---|---|---|
| 4 KB | 180–270 / 143–512 (0.6–2.0 GB/s) | 29–64 / 27–29 (104–249 MB/s) | 722–804 | 1.3–1.9 (5–7 MB/s) | 6.7–11.2 (26–44 MB/s) | 2.1 (8 MB/s) |
| 16 KB | 211–397 / 331–393 | 47–52 / 8–22 (124–806 MB/s) | 415–575 | 1.2–1.3 (19–20 MB/s) | 4.0–5.2 (63–81 MB/s) | 1.7–1.9 (27–30 MB/s) |
| 64 KB | 191–227 / 204–241 (12–15 GB/s) | 24–49 / 14–51 (0.9–3.2 GB/s) | 220–282 (14–18 GB/s) | 1.0–1.8 (64–111 MB/s) | 3.7–4.7 (232–295 MB/s) | 1.0–1.3 (60–81 MB/s) |
| worst single read | 3–8 ms | 5–23 ms | 3–6 ms | 16–35 ms | 9–10 ms | 8–30 ms |

How much faster OPFS is than `FileReaderSync` depends on the engine:
- Chromium: about 75–390× at 4 KB, and 100–240× at 64 KB;
- Firefox: about 2.5–10× at 4 KB, and 3–14× at 64 KB;
- WebKit (subset): about 340–380× at 4 KB.

Opening the 9 sync handles takes 1–89 ms.

### Quota and persistence

| | Chromium | Firefox | WebKit 27.2 (Playwright) |
|---|---|---|---|
| `estimate().quota` before | 10 GiB | 10 GiB | 1000 MiB |
| `estimate().quota` after 3 GB | 13,903,202,220 = exactly 10 GiB + usage | 10 GiB | 5 MiB right after the error; 1000 MiB again after a restart |
| `persist()` | `false` at once (headless, no site engagement) | no answer within 5 s. Inferred: Firefox shows a permission prompt, which headless cannot answer | `false` |
| 3 GB fits | yes | yes | **no** |

`estimate()` did not predict the outcome: Chromium's quota moved with usage, and WebKit reported 5 MiB after the error. Do not pre-check the quota; catch `QuotaExceededError` during the copy instead.

Other findings:
- **WebKit clears `webkitRelativePath` when a `File` goes to a Worker with `postMessage`.** Chromium and Firefox keep it. The page must send the paths with the files.
- WebKit has no OPFS in an ephemeral context (`UnknownError`). Firefox and Chromium have it.
- The sync handle is exclusive on all engines. A second `createSyncAccessHandle` on the same file fails (`NoModificationAllowedError`, or `InvalidStateError` on WebKit).

## Not proven headless

- **Safari:** its quota, its prompt behaviour and `persist()`. The Playwright WebKit build has a fixed 1000 MiB quota and no prompt.
- **Firefox's `persist()` prompt:** inferred from the hang; not seen.
- **Cold reads from a real disk,** for example an HDD or a slow SSD. All reads here were warm.
- **Eviction** under storage pressure, when `persist()` is not granted.
- **Real-world copy speed** from a slow source (a USB disk, or a network share for the game folder).

## What it means

- **Yes for Chromium and Firefox.** The copy takes 15–33 s for 3 GB. OPFS reads are well inside a frame budget. They are 75–390× faster than `FileReaderSync` on Chromium, but only 2.5–14× faster on Firefox, whose `FileReaderSync` is the fastest of the three. The files survive a restart.
- **`FileReaderSync` works on all three engines, but costs about 0.1–1 ms per read** (1.0k–11.2k reads/s). It is a usable fallback for one session, but level loads with many small reads become slower. A read cache in the engine (bigger aligned reads) would help.
- **Safari is not proven.** The Playwright WebKit build has a fixed 1000 MiB quota and no quota prompt. The WebKit blog says that since Safari 17, a browser origin can use up to 60% of the disk, with no prompt. Earlier Safari versions gave 1 GiB and then prompted. Test on a real Safari 17+ before you rely on OPFS there. Until then, plan the `FileReaderSync` fallback for Safari.
- **Firefox prompts for `persist()`.** Ask only after a user action, for example the "install the game files" button, and explain why. Without persistence the browser can evict the 3 GB copy under storage pressure, so check at startup that the files are complete.
- The engine opens each archive twice. Both opens must share one sync handle per file.
- Catch `QuotaExceededError` during the copy and report it clearly. A pre-check with `estimate()` is not reliable.
- Treat the read numbers as an upper bound: the reads are warm, on a Linux VM. A cold read on a real disk is slower, but the per-call cost of OPFS stays far below `FileReaderSync`.
