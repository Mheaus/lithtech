import fs from 'node:fs';
import { serve } from '../common/server.mjs';
import { open, pipeConsole } from '../common/browsers.mjs';

const SRC = '/data/opfs-src/game';
const SECONDS = +(process.env.SECONDS_PER_SIZE || 3);
const engines = (process.env.ENGINES || 'chromium,firefox,webkit').split(',');
const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
const results = {};

async function session(engine, fn) {
  const profile = `/data/profiles/opfs-${engine}`;
  const b = await open(engine, { profile });
  const page = await b.context.newPage();
  pipeConsole(page, engine);
  await page.goto(origin + '/');
  try { return await fn(page, b); } finally { await b.close(); }
}
const ev = (page, expr) => page.evaluate(expr);

for (const engine of engines) {
  fs.rmSync(`/data/profiles/opfs-${engine}`, { recursive: true, force: true });
  const r = (results[engine] = {});
  console.log(`== ${engine}`);
  await session(engine, async (page, b) => {
    r.version = b.version;
    await ev(page, 'spike.clear()');
    r.quotaBefore = await ev(page, 'spike.quota()');
    r.persist = await ev(page, 'spike.persist()');
    let t = Date.now();
    await page.setInputFiles('#dir', SRC);
    r.setInputFilesMs = Date.now() - t;
    r.picked = (await ev(page, 'spike.pickedFiles()')).length;
    const c = await ev(page, "spike.copy()");
    r.copy = { relPathInWorker: c.relPathInWorker, bytes: c.bytes, total: c.total, ms: Math.round(c.ms), MBps: +(c.bytes / 1048576 / (c.ms / 1000)).toFixed(0), error: c.error };
    r.quotaAfterCopy = await ev(page, 'spike.quota()');
    console.log(engine, 'copy', JSON.stringify(r.copy));
    if (!c.error) r.readOpfs = await ev(page, `spike.readOpfs(${SECONDS})`);
    r.readFiles = await ev(page, `spike.readFiles(${SECONDS})`);
    console.log(engine, 'reads', JSON.stringify({ opfs: r.readOpfs, files: r.readFiles }));
  });
  // A new browser process on the same profile: are the files still there?
  await session(engine, async (page) => {
    r.afterRelaunch = await ev(page, 'spike.list()');
    r.quotaAfterRelaunch = await ev(page, 'spike.quota()');
    if (!r.copy.error) r.readOpfsAfterRelaunch = await ev(page, `spike.readOpfs(${SECONDS})`);
    await ev(page, 'spike.clear()');
    await page.setInputFiles('#dir', SRC);
    r.copyWritable = await ev(page, 'spike.copyWritable()');
    if (r.copyWritable.ms) r.copyWritable.MBps = +(r.copyWritable.bytes / 1048576 / (r.copyWritable.ms / 1000)).toFixed(0);
    await ev(page, 'spike.clear()');
    r.quotaAfterClear = await ev(page, 'spike.quota()');
  });
  if (r.copy.error) {
    // The full set does not fit: copy a subset under the quota to measure reads anyway.
    const subset = ['mid1.rez', 'p4.rez', 'p5.rez', 'dll6.rez', 'p7.rez', 'eng8.rez'];
    await session(engine, async (page) => {
      await ev(page, 'spike.clear()');
      await page.setInputFiles('#dir', SRC);
      const c = await ev(page, `spike.copy(${JSON.stringify(subset)})`);
      r.subsetCopy = { bytes: c.bytes, ms: Math.round(c.ms), MBps: +(c.bytes / 1048576 / (c.ms / 1000)).toFixed(0), error: c.error };
      r.subsetQuota = await ev(page, 'spike.quota()');
      if (!c.error) r.subsetReadOpfs = await ev(page, `spike.readOpfs(${SECONDS})`);
      await ev(page, 'spike.clear()');
    });
  }
  console.log(engine, JSON.stringify(r));
  fs.rmSync(`/data/profiles/opfs-${engine}`, { recursive: true, force: true });
}
fs.writeFileSync('/data/opfs-results.json', JSON.stringify(results, null, 2));
fs.writeFileSync(new URL('results-last.json', import.meta.url), JSON.stringify(results, null, 2));
server.close();
