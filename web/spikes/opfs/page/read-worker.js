// Random block reads, timed inside one blocking loop as the engine would do them.
import { SIZES, check } from './pattern.js';

const BLOCKS = [4096, 16384, 65536];

function pickTarget(sizes, totalSize, n, rnd) {
  // Pick a file weighted by size, then a 4-byte aligned offset that keeps the block inside it.
  let r = rnd() * totalSize, f = 0;
  while (r >= sizes[f] && f < sizes.length - 1) r -= sizes[f++];
  if (sizes[f] < n) f = 0;
  const off = Math.floor(rnd() * ((sizes[f] - n) / 4)) * 4;
  return [f, off];
}

function bench(readAt, sizes, seconds, ids = sizes.map((_, k) => k)) {
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const total = sizes.reduce((a, b) => a + b, 0);
  const out = {};
  for (const n of BLOCKS) {
    const buf = new Uint8Array(n);
    let reads = 0, bad = 0, worst = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < seconds * 1000) {
      const [f, off] = pickTarget(sizes, total, n, rnd);
      const t = performance.now();
      const view = readAt(f, off, buf);
      worst = Math.max(worst, performance.now() - t);
      if (!check(ids[f], off, view)) bad++;
      reads++;
    }
    const s = (performance.now() - t0) / 1000;
    out[n] = { reads, readsPerSec: Math.round(reads / s), MBps: +(reads * n / s / 1048576).toFixed(1), worstMs: +worst.toFixed(2), bad };
  }
  return out;
}

// Opens every archive that exists. ids[k] is the index in SIZES that the pattern uses.
async function openAll() {
  const root = await navigator.storage.getDirectory();
  const handles = [], ids = [];
  for (const [f, [name]] of SIZES.entries()) {
    let fh;
    try { fh = await root.getFileHandle(name); } catch { continue; }
    handles.push(await fh.createSyncAccessHandle()); ids.push(f);
  }
  return { handles, ids };
}

onmessage = async ({ data }) => {
  try {
    if (data.op === 'list') {
      const root = await navigator.storage.getDirectory();
      const files = {};
      for await (const [name, h] of root.entries()) files[name] = h.kind === 'file' ? (await h.getFile()).size : 'dir';
      const { handles, ids } = await openAll();
      const buf = new Uint8Array(65536);
      const verified = handles.length > 0 && handles.every((h, k) => {
        const off = Math.max(0, ((h.getSize() - buf.byteLength) / 2) & ~3);
        return check(ids[k], off, buf.subarray(0, h.read(buf, { at: off })));
      });
      handles.forEach((h) => h.close());
      postMessage({ files, verified });
    } else if (data.op === 'opfs') {
      const t0 = performance.now();
      const { handles, ids } = await openAll();
      const openMs = performance.now() - t0;
      const sizes = handles.map((h) => h.getSize());
      const res = bench((f, off, buf) => { const n = handles[f].read(buf, { at: off }); return buf.subarray(0, n); }, sizes, data.seconds, ids);
      handles.forEach((h) => h.close());
      postMessage({ openMs, files: ids.length, bytes: sizes.reduce((a, b) => a + b, 0), res });
    } else if (data.op === 'files') {
      // WORKERFS-style: no copy, FileReaderSync over slices of the picked File objects.
      const byName = new Map(data.files.map((f) => [f.name, f]));
      const files = SIZES.map(([name]) => byName.get(name));
      const rs = new FileReaderSync();
      const res = bench((f, off, buf) => new Uint8Array(rs.readAsArrayBuffer(files[f].slice(off, off + buf.byteLength))), files.map((f) => f.size), data.seconds);
      postMessage({ res });
    }
  } catch (e) { postMessage({ error: `${e.name}: ${e.message}` }); }
};
