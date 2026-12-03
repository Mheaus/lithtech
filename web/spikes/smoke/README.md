# Smoke test

This test checks the harness on each engine before the real spikes run. Run it with `web/spikes/smoke/run.sh`.

| Check | Chromium 159 | Firefox 159 | WebKit 27.2 |
|---|---|---|---|
| `crossOriginIsolated`, `SharedArrayBuffer` | yes | yes | yes |
| OPFS, ephemeral context | yes | yes | **no** (`UnknownError`) |
| OPFS, persistent context | yes | yes | yes |
| `estimate().quota` | 10 GiB | 10 GiB | **1000 MiB** |
| `createSyncAccessHandle` in a Worker | yes | yes | yes (persistent context only) |
| Second sync handle on the same file | `NoModificationAllowedError` | `NoModificationAllowedError` | `InvalidStateError` |
| WebGL 2 on the page, headless | yes (SwiftShader) | **no** | yes |
| WebGL 2 on the page, headed (xvfb) | yes | yes (llvmpipe) | yes |
| WebGL 2 on an `OffscreenCanvas` in a Worker, headless | yes | **no** | **no** |
| WebGL 2 on an `OffscreenCanvas` in a Worker, headed | yes | yes | **no** (only `2d` and `bitmaprenderer`) |
| `WEBGL_compressed_texture_s3tc` | yes | yes (headed) | n/a in a Worker |
| `setInputFiles` on a `webkitdirectory` input | yes, `webkitRelativePath` set | yes | yes |
| `AudioContext` running, clock moves | yes | yes, with PulseAudio | yes |

The sync handle is exclusive on all three engines. The engine opens each archive twice (client and server file managers), so these two opens must share one handle.
