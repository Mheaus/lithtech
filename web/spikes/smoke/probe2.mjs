import { serve } from '../common/server.mjs';
import { open } from '../common/browsers.mjs';
const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
for (const engine of ['firefox', 'webkit']) {
  const b = await open(engine, { persistent: true, headless: !process.env.HEADED, profile: `/data/profiles/probe-${engine}` });
  const page = await b.context.newPage();
  await page.goto(origin + '/');
  await page.click('body');
  const a = await page.evaluate('audioCheck()');
  const w = await page.evaluate(() => new Promise(res => {
    const src = `onmessage=e=>{const r={};for(const t of ['webgl2','webgl','2d','bitmaprenderer']){try{r[t]=!!new OffscreenCanvas(4,4).getContext(t)}catch(x){r[t]=String(x)}}postMessage(r)}`;
    const w = new Worker(URL.createObjectURL(new Blob([src])));
    w.onmessage = e => res(e.data); w.onerror = e => res(e.message); w.postMessage(0);
  }));
  const m = await page.evaluate(() => { const r={}; for (const t of ['webgl2','webgl']) r[t]=!!new OffscreenCanvas(4,4).getContext(t); return r; });
  console.log(engine, JSON.stringify({ audio: a.state, adv: a.advanced, workerOffscreen: w, mainOffscreen: m }));
  await b.close();
}
server.close();
