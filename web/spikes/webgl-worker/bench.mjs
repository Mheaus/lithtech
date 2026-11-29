// Presentation cost at 1280x720 and 1920x1080, run headed (xvfb) for Firefox.
import fs from 'node:fs';
import { serve } from '../common/server.mjs';
import { open } from '../common/browsers.mjs';
const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
const out = {};
for (const engine of ['chromium', 'firefox']) {
  const b = await open(engine, { persistent: false, headless: false });
  out[engine] = {};
  for (const [w, h] of [[1280, 720], [1920, 1080]]) for (const mode of ['raf', 'bitmap']) {
    const page = await b.context.newPage();
    await page.setViewportSize({ width: w, height: h });
    await page.goto(origin + '/bench.html');
    const r = await page.evaluate(([m, w, h]) => bench(m, w, h, 4), [mode, w, h]);
    out[engine][`${w}x${h} ${mode}`] = r;
    console.log(engine, `${w}x${h}`, mode, JSON.stringify(r));
    await page.close();
  }
  await b.close();
}
fs.writeFileSync(new URL('results-bench.json', import.meta.url), JSON.stringify(out, null, 2));
server.close();
