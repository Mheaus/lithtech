import fs from 'node:fs';
import { serve } from '../common/server.mjs';
import { open, pipeConsole } from '../common/browsers.mjs';
import { expected, probePoints } from './page/draw.js';

const headless = !process.env.HEADED;
const engines = (process.env.ENGINES || 'chromium,firefox,webkit').split(',');
const MODES = (process.env.MODES || 'raf,timeout,blocking,bitmap').split(',');
const SECONDS = +(process.env.SECONDS_PER_MODE || 5);
const TOL = 10;
const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
const exp = expected();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const close = (a, b) => a.every((x, i) => Math.abs(x - b[i]) <= TOL);
const texOk = (probe) => probe && ['dxt1', 'dxt5'].every((k) => probe[k].every((c, i) => close(c, exp[k][i])));

// Decodes a PNG screenshot in a helper page and returns pixels at the probe points.
async function screenPixels(helper, png) {
  const pts = probePoints(256, 128);
  return helper.evaluate(async ({ b64, pts }) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    const at = ([x, y]) => [...c.getImageData(x, y, 1, 1).data.slice(0, 3)];
    return { dxt1: pts.dxt1.map(at), dxt5: pts.dxt5.map(at), strip: at(pts.strip) };
  }, { b64: png.toString('base64'), pts });
}

const results = {};
for (const engine of engines) {
  const b = await open(engine, { persistent: false, headless });
  const r = (results[engine] = { version: b.version, headless, modes: {} });
  const helper = await b.context.newPage();
  await helper.goto(origin + '/draw.js');
  for (const mode of MODES) {
    const page = await b.context.newPage();
    await page.setViewportSize({ width: 400, height: 300 });
    pipeConsole(page, engine);
    await page.goto(origin + '/');
    const m = (r.modes[mode] = {});
    const ready = await page.evaluate(`spike.start('${mode}')`);
    if (ready.error) {
      m.error = ready.error;
      await page.reload();
      const onPage = await page.evaluate('spike.startOnPage()');
      r.pageFallback = { ...onPage, texturesOk: texOk(onPage.probe) };
      await page.bringToFront();
      await page.click('#c', { position: { x: 20, y: 20 } });
      await sleep(300);
      r.pageFallback.pointerLock = await page.evaluate('spike.lock()');
      await page.close();
      break;
    }
    r.info = ready.info;
    m.texturesOkInWorker = texOk(ready.probe);
    if (!m.texturesOkInWorker) m.probe = ready.probe;

    await page.bringToFront();
    await page.mouse.move(60, 60);
    await page.evaluate('spike.resetPageInput()');

    const runP = page.evaluate(`spike.run('${mode}', ${SECONDS})`);
    await sleep(300);
    // Is the page itself responsive while the Worker loop runs? Script and rAF on the page.
    m.pageResponsive = [];
    for (let i = 0; i < 3; i++) {
      const ts = Date.now();
      const f = await page.evaluate('spike.frame()');
      const raf = await page.evaluate(() => new Promise((r) => { const t = performance.now(); requestAnimationFrame(() => r(Math.round(performance.now() - t))); }));
      m.pageResponsive.push({ evalAndRafMs: Date.now() - ts, rafMs: raf, workerFrame: f });
      await sleep(100);
    }
    // Three quick screenshots while the loop runs: does the screen follow the Worker?
    const shots = [];
    for (let i = 0; i < 3; i++) {
      const workerFrame = await page.evaluate('spike.frame()');
      const ts = Date.now();
      const png = await page.screenshot({ clip: { x: 0, y: 0, width: 256, height: 128 } });
      const shotMs = Date.now() - ts;
      const workerFrameAfter = await page.evaluate('spike.frame()');
      const px = await screenPixels(helper, png);
      shots.push({ workerFrame, workerFrameAfter, shotMs, shownFrameMod256: px.strip[0], stripBlue: px.strip[2] });
      await sleep(250);
    }
    // Many moves per frame time, a known total of (+160, +40), then two keys, all inside the run.
    const t0 = Date.now();
    await page.mouse.move(220, 100, { steps: 80 });
    const moveMs = Date.now() - t0;
    await page.keyboard.press('KeyW');
    await page.keyboard.press('KeyA');
    const pageInput = await page.evaluate('spike.pageInput()');
    const rep = await runP;
    m.forwardedDuringRun = await page.evaluate('spike.forwarded()');
    m.inputSpansRun = Date.now() - t0 < SECONDS * 1000;
    // Pointer lock after the run: click, then move while locked.
    await page.click('#c', { position: { x: 20, y: 20 } });
    await sleep(300);
    m.pointerLock = await page.evaluate('spike.lock()');
    await page.evaluate('spike.resetPageInput()');
    await page.mouse.move(120, 80, { steps: 40 });
    await sleep(100);
    m.lockedPageInput = await page.evaluate('spike.pageInput()');
    await sleep(200);
    m.moveMs = moveMs;
    const after = await screenPixels(helper, await page.screenshot({ clip: { x: 0, y: 0, width: 256, height: 128 } }));
    Object.assign(m, {
      frames: rep.frames, fps: rep.fps, error: rep.error,
      texturesOkAtEnd: texOk(rep.probe),
      screenTexturesOk: texOk(after),
      screenshots: shots,
      // The shown frame must lie between the Worker frame before and after the screenshot.
      screenFollows: shots.every((s) => s.workerFrameAfter < SECONDS * 50 && s.shotMs < 1000 &&
        ((s.shownFrameMod256 - s.workerFrame) % 256 + 256) % 256 <= s.workerFrameAfter - s.workerFrame + 3),
      stripVisible: shots.every((s) => s.stripBlue > 200),
      pageInput,
      worker: { viaMessage: { moves: rep.viaMessage?.moves, dx: rep.viaMessage?.dx, dy: rep.viaMessage?.dy, keys: rep.viaMessage?.keys.length },
        viaRing: { moves: rep.viaRing?.moves, dx: rep.viaRing?.dx, dy: rep.viaRing?.dy, keys: rep.viaRing?.keys.length },
        maxMovesPerFrame: rep.maxMovesPerFrame, framesWithSeveralMoves: rep.framesWithSeveralMoves },
    });
    if (!m.screenTexturesOk) m.screenProbe = after;
    console.log(engine, headless ? 'headless' : 'headed', mode, JSON.stringify(m));
    await page.close();
  }
  console.log(engine, 'summary', JSON.stringify({ info: r.info, pageFallback: r.pageFallback }));
  await b.close();
}
fs.writeFileSync(new URL(`results-${headless ? 'headless' : 'headed'}.json`, import.meta.url), JSON.stringify(results, null, 2));
server.close();
