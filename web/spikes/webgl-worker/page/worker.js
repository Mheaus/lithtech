import { createRenderer } from './draw.js';
import { drain, TYPES } from './input-ring.js';

let ctx, renderer, ring, status;
const viaMessage = { moves: 0, dx: 0, dy: 0, keys: [], down: 0 };
const viaRing = { moves: 0, dx: 0, dy: 0, keys: [], down: 0 };
let maxMovesPerFrame = 0, framesWithSeveralMoves = 0;

function pollRing() {
  let movesThisFrame = 0;
  drain(ring, (type, a, b) => {
    if (type === TYPES.move) { viaRing.moves++; viaRing.dx += a; viaRing.dy += b; movesThisFrame++; }
    else if (type === TYPES.key) viaRing.keys.push(a);
    else if (type === TYPES.down) viaRing.down++;
  });
  maxMovesPerFrame = Math.max(maxMovesPerFrame, movesThisFrame);
  if (movesThisFrame > 1) framesWithSeveralMoves++;
}

function report(extra) {
  postMessage({ type: 'report', info: renderer.info, viaMessage, viaRing, maxMovesPerFrame, framesWithSeveralMoves, ...extra });
}

onmessage = ({ data }) => {
  if (data.type === 'init') {
    ring = data.ring; status = data.status;
    // Without a transferred canvas, render into a Worker-owned canvas and post ImageBitmaps.
    ctx = (data.canvas || new OffscreenCanvas(256, 128)).getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!ctx) { postMessage({ type: 'report', error: 'no webgl2 in worker' }); return; }
    renderer = createRenderer(ctx);
    renderer.frame(0);
    postMessage({ type: 'ready', info: renderer.info, probe: renderer.probe() });
  } else if (data.type === 'input') {
    const m = viaMessage;
    if (data.kind === 'move') { m.moves++; m.dx += data.dx; m.dy += data.dy; }
    else if (data.kind === 'key') m.keys.push(data.code);
    else if (data.kind === 'down') m.down++;
  } else if (data.type === 'run') run(data.mode, data.seconds);
};

function run(mode, seconds) {
  const t0 = performance.now();
  let frames = 0;
  const step = () => {
    pollRing();
    renderer.frame(++frames);
    Atomics.store(status, 0, frames);
  };
  const done = () => report({ mode, frames, fps: +(frames / ((performance.now() - t0) / 1000)).toFixed(1), probe: renderer.probe() });
  if (mode === 'raf') {
    if (typeof requestAnimationFrame !== 'function') { report({ mode, error: 'no requestAnimationFrame in worker' }); return; }
    const tick = () => { step(); if (performance.now() - t0 < seconds * 1000) requestAnimationFrame(tick); else done(); };
    requestAnimationFrame(tick);
  } else if (mode === 'timeout') {
    const tick = () => { step(); if (performance.now() - t0 < seconds * 1000) setTimeout(tick, 16); else done(); };
    setTimeout(tick, 16);
  } else if (mode === 'blocking' || mode === 'bitmap') {
    // The engine's for(;;) loop: never returns to the event loop, paces itself with Atomics.wait.
    const pace = new Int32Array(new SharedArrayBuffer(4));
    while (performance.now() - t0 < seconds * 1000) {
      const f0 = performance.now();
      step();
      if (mode === 'bitmap') {
        const bmp = ctx.canvas.transferToImageBitmap();
        postMessage({ type: 'frame', bmp, n: frames }, [bmp]);
      } else ctx.flush();
      const left = 16.6 - (performance.now() - f0);
      if (left > 0) Atomics.wait(pace, 0, 0, left);
    }
    done();
  }
}
