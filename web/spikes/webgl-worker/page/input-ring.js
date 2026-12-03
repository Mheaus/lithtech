// Single-producer, single-consumer ring of fixed-size input events in a SharedArrayBuffer.
// Layout (Int32): [0] write count, [1] read count, then SLOTS * 4 ints (type, a, b, time).
export const SLOTS = 1024;
export const TYPES = { move: 1, down: 2, up: 3, key: 4, keyup: 5, wheel: 6 };
export const createRing = () => new Int32Array(new SharedArrayBuffer((2 + SLOTS * 4) * 4));

export function push(ring, type, a = 0, b = 0) {
  const w = Atomics.load(ring, 0);
  if (w - Atomics.load(ring, 1) >= SLOTS) return false;
  const o = 2 + (w % SLOTS) * 4;
  ring[o] = type; ring[o + 1] = a; ring[o + 2] = b; ring[o + 3] = performance.now() | 0;
  Atomics.store(ring, 0, w + 1);
  Atomics.notify(ring, 0);
  return true;
}
export function drain(ring, fn) {
  const w = Atomics.load(ring, 0);
  let r = Atomics.load(ring, 1);
  for (; r < w; r++) { const o = 2 + (r % SLOTS) * 4; fn(ring[o], ring[o + 1], ring[o + 2], ring[o + 3]); }
  Atomics.store(ring, 1, r);
}
