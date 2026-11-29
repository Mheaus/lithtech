// The "engine": a blocking loop at 60 Hz that plays a music loop and a short effect every 300 ms.
// Design 'commands': OpenAL-like calls become messages to the page.
// Design 'ring': the Worker mixes and writes PCM into a SharedArrayBuffer ring.
const CAPACITY = 16384;
let P;

const sine = (rate, hz, seconds, amp) => {
  const out = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
};
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const busyMs = (ms) => { const t = performance.now(); while (performance.now() - t < ms); };

onmessage = ({ data }) => { P = data; run(); };

function run() {
  const { design, rate, issue, srcState, hdr, ring, seconds, blockAt, blockMs, target, workMs, hitchMs } = P;
  const issueA = new Int32Array(issue), state = new Int32Array(srcState);
  const musicPcm = sine(rate, P.musicHz, 1, 0.3);  // exactly musicHz cycles: the loop has no seam
  const fxPcm = sine(rate, 1000, 0.05, 0.5);
  let seq = 0, stateSeenWhileBlocked = null;

  // OpenAL-like API for both designs.
  const voices = [];
  const al = design === 'commands' ? {
    bufferData: (id, pcm) => postMessage({ op: 'buffer', id, pcm: pcm.slice(), rate }),
    play: (src, buf, opts) => postMessage({ op: 'play', src, buf, ...opts }),
    sourceState: (src) => Atomics.load(state, src),
    tick() {},
  } : {
    buffers: {},
    bufferData(id, pcm) { this.buffers[id] = pcm; },
    play(src, buf, { loop = false, gain = 1, bus }) { voices.push({ src, pcm: this.buffers[buf], pos: 0, loop, gain, bus }); Atomics.store(state, src, 1); },
    sourceState: (src) => Atomics.load(state, src),
    tick() {
      // Top the ring up to `target` frames ahead of the reader.
      const h = new Int32Array(hdr), d = new Float32Array(ring);
      let w = Atomics.load(h, 0);
      const r = Atomics.load(h, 1);
      if (w < r) w = r; // after an underrun, restart at the read position
      const n = Math.max(0, target - (w - r));
      for (let i = 0; i < n; i++) {
        let L = 0, R = 0;
        for (const v of voices) {
          if (v.done) continue;
          const s = v.pcm[v.pos++] * v.gain;
          if (v.bus === 0) L += s; else R += s;
          if (v.pos >= v.pcm.length) { if (v.loop) v.pos = 0; else { v.done = true; Atomics.store(state, v.src, 2); } }
        }
        const o = ((w + i) % CAPACITY) * 2;
        d[o] = L; d[o + 1] = R;
      }
      Atomics.store(h, 0, w + n);
      for (let i = voices.length - 1; i >= 0; i--) if (voices[i].done) voices.splice(i, 1);
    },
  };

  al.bufferData(1, musicPcm);
  al.bufferData(2, fxPcm);
  al.play(1, 1, { loop: true, gain: 1, bus: 0 });
  const t0 = performance.now();
  let nextFx = 300, blocked = false, frames = 0, lateFrames = 0, nextHitch = 1000;
  while (performance.now() - t0 < seconds * 1000) {
    const f0 = performance.now(), t = f0 - t0;
    if (!blocked && blockMs && t >= blockAt) {
      blocked = true;
      // A level load: the Worker does nothing else for blockMs.
      const fxSrc = 100 + seq;
      busyMs(blockMs);
      stateSeenWhileBlocked = al.sourceState(fxSrc);
      nextFx = performance.now() - t0 + 300;
    }
    if (t >= nextFx) {
      seq++;
      const src = 100 + seq;
      Atomics.store(issueA, 0, seq);
      al.play(src, 2, { gain: 1, bus: 1, position: [Math.sin(seq), 0, -1] });
      nextFx += 300;
    }
    al.tick();
    if (workMs) busyMs(workMs * (0.5 + Math.random()));
    // A long frame once per second (texture upload, level streaming).
    if (hitchMs && t >= nextHitch) { busyMs(hitchMs); nextHitch += 1000; }
    frames++;
    const left = 16.67 - (performance.now() - f0);
    if (left > 0) sleepMs(left); else lateFrames++;
  }
  Atomics.store(issueA, 1, 1);
  Atomics.store(new Int32Array(hdr), 3, 1);
  postMessage({ op: 'done', fx: seq, frames, lateFrames, stateSeenWhileBlocked, finalState101: al.sourceState(101) });
}
