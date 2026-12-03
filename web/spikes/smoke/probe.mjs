import { serve } from '../common/server.mjs';
import { open } from '../common/browsers.mjs';
const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
const headless = process.env.HEADED ? false : true;
for (const engine of ['chromium', 'firefox', 'webkit']) {
  const b = await open(engine, { persistent: true, headless, profile: `/data/profiles/probe-${engine}` });
  const page = await b.context.newPage();
  page.on('console', m => console.log(engine, 'console', m.text()));
  await page.goto(origin + '/');
  await page.click('body');
  const main = await page.evaluate(() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); const g1 = document.createElement('canvas').getContext('webgl'); return { webgl2: !!g, webgl1: !!g1, r: g && g.getParameter(g.RENDERER), off: typeof OffscreenCanvas }; });
  const w = await page.evaluate('workerCheck()');
  const a = await page.evaluate('audioCheck()');
  console.log(engine, headless ? 'headless' : 'headed', JSON.stringify({ main, workerGL: w.webgl2, unmasked: w.unmasked || w.renderer, s3tc: w.s3tc, audio: a }));
  await b.close();
}
server.close();
