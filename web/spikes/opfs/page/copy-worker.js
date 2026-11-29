// Copies picked File objects into OPFS with streams and sync access handles.
onmessage = async ({ data: { files, paths } }) => {
  const root = await navigator.storage.getDirectory();
  const total = files.reduce((n, f) => n + f.size, 0);
  const t0 = performance.now();
  let done = 0, nextReport = 0;
  const perFile = [];
  const relPathInWorker = files[0]?.webkitRelativePath;
  try {
    for (const [k, f] of files.entries()) {
      const parts = paths[k].toLowerCase().split('/').slice(1);
      let dir = root;
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const fh = await dir.getFileHandle(parts.at(-1), { create: true });
      const h = await fh.createSyncAccessHandle();
      const tf = performance.now();
      try {
        h.truncate(0);
        let at = 0;
        const reader = f.stream().getReader();
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          const n = h.write(value, { at });
          if (n !== value.byteLength) throw new Error(`short write ${n}/${value.byteLength}`);
          at += n; done += n;
          if (done >= nextReport) {
            postMessage({ progress: { bytes: done, total, ms: Math.round(performance.now() - t0) } });
            nextReport += 256 << 20;
          }
        }
        h.flush();
      } finally { h.close(); }
      perFile.push({ name: parts.join('/'), size: f.size, ms: Math.round(performance.now() - tf) });
    }
  } catch (e) {
    postMessage({ error: `${e.name}: ${e.message}`, bytes: done, total, ms: performance.now() - t0, perFile });
    return;
  }
  postMessage({ bytes: done, total, ms: performance.now() - t0, perFile, relPathInWorker });
};
