import fs from 'node:fs';
import { serve } from '../common/server.mjs';
import { open, pipeConsole } from '../common/browsers.mjs';

const engines = (process.env.ENGINES || 'chromium,firefox,webkit').split(',');
const SCENARIOS = [
  { name: 'A steady', design: 'commands' },
  { name: 'A stop music at 3 s', design: 'commands', stopAt: 3000 },
  { name: 'B stop music at 3 s, ring 2048', design: 'ring', target: 2048, stopAt: 3000 },
  { name: 'B steady, ring 2048', design: 'ring', target: 2048 },
  { name: 'B steady, ring 1024', design: 'ring', target: 1024 },
  { name: 'B steady, ring 4096', design: 'ring', target: 4096 },
  { name: 'A worker blocked 2 s', design: 'commands', blockAt: 2000, blockMs: 2000 },
  { name: 'B worker blocked 2 s', design: 'ring', target: 2048, blockAt: 2000, blockMs: 2000 },
  { name: 'A page jank 100 ms / 300 ms', design: 'commands', jankMs: 100 },
  { name: 'B page jank 100 ms / 300 ms', design: 'ring', target: 2048, jankMs: 100 },
  { name: 'A busy frames (3-9 ms work)', design: 'commands', workMs: 6 },
  { name: 'B busy frames, ring 2048', design: 'ring', target: 2048, workMs: 6 },
  { name: 'A 60 ms hitch every 1 s', design: 'commands', hitchMs: 60 },
  { name: 'B 60 ms hitch every 1 s, ring 2048', design: 'ring', target: 2048, hitchMs: 60 },
  { name: 'B 60 ms hitch every 1 s, ring 4096', design: 'ring', target: 4096, hitchMs: 60 },
];

const pct = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : null;
function latency({ tap, sampleRate }) {
  const lat = [];
  for (const [seq, issued] of Object.entries(tap.issueFrames)) {
    const onset = tap.onsets.find((o) => o >= issued);
    if (onset !== undefined && onset - issued < sampleRate) lat.push(((onset - issued) / sampleRate) * 1000);
  }
  lat.sort((a, b) => a - b);
  const f = (x) => (x == null ? null : +x.toFixed(1));
  return { n: lat.length, issued: Object.keys(tap.issueFrames).length, medianMs: f(pct(lat, 0.5)), p95Ms: f(pct(lat, 0.95)), maxMs: f(lat.at(-1)) };
}

const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
const results = {};
for (const engine of engines) {
  const b = await open(engine, { persistent: false });
  const page = await b.newPage?.() ?? await b.context.newPage();
  pipeConsole(page, engine);
  await page.goto(origin + '/');
  await page.click('#go');
  const init = await page.evaluate('spike.init()');
  const r = (results[engine] = { version: b.version, init, scenarios: {} });
  console.log(engine, b.version, JSON.stringify(init));
  for (const sc of SCENARIOS) {
    const out = await page.evaluate((o) => spike.run(o), sc);
    if (out.done.error) { r.scenarios[sc.name] = { error: out.done.error }; console.log(engine, sc.name, out.done.error); continue; }
    const rate = out.sampleRate;
    const row = {
      latency: latency(out),
      musicGlitches: out.tap.glitches,
      musicDropoutMs: +((out.tap.dropoutFrames / rate) * 1000).toFixed(1),
      ringUnderrunMs: sc.design === 'ring' ? +((out.underrunFrames / rate) * 1000).toFixed(1) : null,
      effectsPlayed: out.done.fx, lateFrames: out.done.lateFrames, frames: out.done.frames,
      sourceStateBlockStartEnd: sc.blockMs ? [out.done.stateAtBlockStart, out.done.stateAtBlockEnd] : undefined,
      stopLatencyMs: sc.stopAt && out.tap.musicSilentAt != null ? +(((out.tap.musicSilentAt - out.tap.stopIssued) / rate) * 1000).toFixed(1) : undefined,
      commands: out.done.commands,
    };
    r.scenarios[sc.name] = row;
    console.log(engine, sc.name.padEnd(40), JSON.stringify(row));
  }
  await b.close();
}
fs.writeFileSync(new URL('results.json', import.meta.url), JSON.stringify(results, null, 2));
server.close();
