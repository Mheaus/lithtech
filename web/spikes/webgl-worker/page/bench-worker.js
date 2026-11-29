// Cost of presentation at game resolutions: transferred canvas with rAF versus
// a blocking loop that posts transferToImageBitmap() to the page.
import { createRenderer } from './draw.js';

onmessage = ({ data: { mode, canvas, w, h, seconds } }) => {
  const off = canvas || new OffscreenCanvas(w, h);
  const gl = off.getContext('webgl2', { alpha: false, antialias: false });
  const r = createRenderer(gl);
  const t0 = performance.now();
  let frames = 0, drawMs = 0, presentMs = 0;
  const frame = () => {
    const a = performance.now();
    r.frame(++frames);
    const b = performance.now();
    if (mode === 'bitmap') {
      const bmp = off.transferToImageBitmap();
      postMessage({ bmp }, [bmp]);
    }
    presentMs += performance.now() - b; drawMs += b - a;
  };
  const report = () => {
    const s = (performance.now() - t0) / 1000;
    postMessage({ done: true, fps: +(frames / s).toFixed(1), drawMs: +(drawMs / frames).toFixed(2), presentMs: +(presentMs / frames).toFixed(2) });
  };
  if (mode === 'raf') {
    const tick = () => { frame(); if (performance.now() - t0 < seconds * 1000) requestAnimationFrame(tick); else report(); };
    requestAnimationFrame(tick);
  } else {
    const pace = new Int32Array(new SharedArrayBuffer(4));
    while (performance.now() - t0 < seconds * 1000) {
      const f0 = performance.now();
      frame();
      const left = 16.6 - (performance.now() - f0);
      if (left > 0) Atomics.wait(pace, 0, 0, left);
    }
    report();
  }
};
