# Spike (c): WebGL 2 in a Worker

## Question

The plan runs the engine in a dedicated Worker, so this spike checks these points:
1. Can a canvas go to a Worker with `transferControlToOffscreen()` and draw WebGL 2 there?
2. Do `WEBGL_compressed_texture_s3tc` DXT1 and DXT5 textures draw correctly?
3. Can the page forward keyboard and mouse input to the Worker, with pointer lock and summed `movementX`/`movementY`?
4. What changes when the Worker runs the engine's blocking `for(;;)` loop and never returns to its event loop?

## How to run

```
web/spikes/webgl-worker/run.sh        # headless, then headed under xvfb, on all engines
```

`page/draw.js` builds two 8×8 compressed textures in code:
- DXT1, 4 blocks. Each block tests one colour index: `c0`, `c1`, and the two interpolated colours.
- DXT5, 4 blocks. Each block tests one alpha index (255, 0, 6/7, 4/7), blended over black.

The script checks 8 pixels against the expected values (±10). It reads them two ways:
- with `readPixels` in the Worker;
- from a page screenshot, which is what the user sees.

A top strip holds the frame number in its red channel. A screenshot therefore shows which Worker frame is on the screen.

The Worker runs one of four loop modes:

| Mode | Loop | Presentation |
|---|---|---|
| `raf` | `requestAnimationFrame` in the Worker | transferred canvas |
| `timeout` | `setTimeout(16)` | transferred canvas |
| `blocking` | `while` with `Atomics.wait` pacing, never yields (the engine loop) | transferred canvas |
| `bitmap` | same blocking loop | Worker-owned `OffscreenCanvas`, `transferToImageBitmap()` posted to the page, shown with a `bitmaprenderer` context |

The page forwards input two ways:
- `postMessage`;
- a SharedArrayBuffer ring (`page/input-ring.js`), which the Worker drains once per frame.

The input test has two phases:
1. Inside the run: an 80-step mouse move with a known total of (+160, +40), then two keys.
2. After the run: a click requests pointer lock, then the mouse moves again.

Versions: Playwright 1.65.1 (2026-11-13), Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2 (the Linux build stands in for Safari). There is no GPU in Docker:
- Chromium uses SwiftShader (ANGLE on Vulkan);
- Firefox uses Mesa llvmpipe;
- WebKit uses its own software path.

## Results (`results-headless.json`, `results-headed.json`)

| | Chromium headless | Chromium headed | Firefox headless | Firefox headed | WebKit (both) |
|---|---|---|---|---|---|
| WebGL 2 in a Worker | yes | yes | **no WebGL at all** | yes | **no**: OffscreenCanvas in a Worker gives only `2d` and `bitmaprenderer` |
| S3TC extension | yes | yes | — | yes | yes, on the page |
| DXT1 + DXT5 pixels correct (Worker `readPixels`) | yes | yes | — | yes | yes, on the page |
| DXT1 + DXT5 pixels correct on screen | yes | yes | — | yes | — |
| `raf` / `timeout`: frame rate, screen follows the Worker | 58.5–60.7 fps, yes | 58.6–60.6 fps, yes | — | 59.1–60.5 fps, yes | — |
| `blocking`: screen follows | **no**: frame 0 stays on screen | **no** | — | **no**: no page frame is composited while the Worker blocks. Screenshots time out after a fixed 10 s (also with a 12 s loop) and show the page background without the canvas. Page script still runs. | — |
| `bitmap` (blocking loop + ImageBitmap): screen follows, at 256×128 | yes, 59.5 fps | yes, 59.3 fps | — | yes, 59.4 fps | — |
| Input by `postMessage`, event-loop modes | 81 moves, exact sum, 2 keys | same | — | same | — |
| Input by `postMessage`, blocking modes | **nothing arrives** during the loop | same | — | same | — |
| Input by SAB ring, all modes | 81 moves, exact sum (+160, +40), 2 keys | same | — | same, except `blocking`: the 10 s screenshot timeout pushed the test input past the end of the loop | — |
| Pointer lock on click | yes | yes | yes (on the page) | yes | headless: `WrongDocumentError: Pointer lock requires the window to have focus`. Headed: yes |
| `movementX`/`Y` while locked (synthetic moves) | always 0 | wrong (−80, −70 for +100, +60) | — | wrong (about −7000) | — |

The Worker summed 1 to 2 moves per frame. Playwright sends one move about every 16 ms, so it cannot make bursts like a real 1000 Hz mouse. Even so, the ring sums were exact.

`alpha: false` on the context is necessary. With the default alpha channel, blending writes alpha < 1, and the page shows through: DXT5 grey 219 became 224 on screen.

## Presentation cost at game resolutions (`bench.mjs`, `results-bench.json`)

The main test uses a 256×128 canvas, which shows only that the paths keep up. `bench.mjs` measures the cost per frame at game resolutions, headed under xvfb, with the same trivial scene (clear and two quads):
- `raf` mode: a transferred canvas;
- `bitmap` mode: a blocking loop, `transferToImageBitmap()` and `postMessage`.

| | Chromium 1280×720 | Chromium 1920×1080 | Firefox 1280×720 | Firefox 1920×1080 |
|---|---|---|---|---|
| `raf`: fps | 58.6 | 55.1 | 59.1 | 58.1 |
| `bitmap`: fps | 58.8 | 58.4 | **54.7** | **35.2** |
| `bitmap`: `transferToImageBitmap` + post, per frame | 0.18 ms | 0.20 ms | **15.2 ms** | **28.2 ms** |
| `bitmap`: `transferFromImageBitmap` on the page | 0.03 ms | 0.02 ms | 0.05 ms | 0.13 ms |

On Firefox, `transferToImageBitmap()` waits for the rendering to finish. With llvmpipe that wait is the software rasterization, so the numbers overstate a real GPU, but the call stays synchronous. On a real GPU the cost is unknown.

## Not proven automatically

- **Real GPUs.** All WebGL here is software. S3TC support on real hardware (most desktop GPUs have it; some mobile GPUs do not) is not tested.
- **Safari.** The Playwright WebKit build has no WebGL in Workers. Real Safari 17+ is said to support WebGL on OffscreenCanvas in Workers [unverified here]. Test on a Mac with Safari.
- **Mouse look under pointer lock.** Synthetic mouse moves do not give real `movementX`/`movementY` while the pointer is locked (0 headless, nonsense under Xvfb). The lock itself works. Test the deltas by hand with a real mouse.
- **Keyboard shortcuts.** Browser shortcuts (Ctrl+W, Esc leaving pointer lock, F11) and the Keyboard Lock API are not tested: Playwright keys do not go through the browser UI.

## What it means for the plan

- **WebGL 2 + S3TC in a Worker: yes on Chromium and Firefox, no on the WebKit build used here.** Keep a fallback in which the page owns the GL context. Use it at least until real Safari is tested.
- **The engine's blocking loop cannot present a transferred canvas.** Chromium shows stale frames, and Firefox stops painting the page. Choose one of these designs:
  1. Make the loop yield once per frame (`emscripten_set_main_loop` in the Worker, or JSPI/Asyncify around `Present`). Then the transferred canvas works directly, at no extra cost per frame. **Preferred.** A level load still blocks within one long frame, which is acceptable.
  2. Keep the blocking loop. Render into a Worker-owned `OffscreenCanvas`, and post `transferToImageBitmap()` to the page at each `Present`. This needs no change to the engine loop. It costs 0.2 ms per frame on Chromium, but 15–28 ms per frame on Firefox with software GL, which makes the call synchronous. **Use it as the fallback, or as a quick first step.** Measure it on a real GPU before you rely on it for Firefox.
- **Input must use a SharedArrayBuffer ring.** `postMessage` events never reach a blocked Worker. The ring delivered every event exactly, so COOP/COEP (cross-origin isolation) becomes a requirement.
- Sum the mouse deltas in the engine (the `xrel`/`yrel` fix from research §6). The ring gives several events per frame.
- Create the context with `alpha: false`, or the D3D blend states leak the page background through the canvas.
