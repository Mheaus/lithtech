import fs from 'node:fs';
import { serve } from '../common/server.mjs';
import { open, pipeConsole } from '../common/browsers.mjs';

const dir = '/data/smoke-dir/game';
fs.mkdirSync(dir + '/Profiles', { recursive: true });
fs.writeFileSync(dir + '/a.rez', Buffer.alloc(1000, 1));
fs.writeFileSync(dir + '/Profiles/p.txt', 'x');

const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
for (const engine of ['chromium', 'firefox', 'webkit']) {
  for (const persistent of [false, true]) {
    const b = await open(engine, { persistent, profile: `/data/profiles/smoke-${engine}` });
    const page = await b.context.newPage();
    pipeConsole(page, engine);
    await page.goto(origin + '/');
    await page.setInputFiles('#dir', dir);
    await page.click('body');
    const r = {
      storage: await page.evaluate("storage()"),
      worker: await page.evaluate("workerCheck()"),
      audio: await page.evaluate("audioCheck()"),
      files: await page.evaluate("dirFiles()"),
    };
    console.log(engine, persistent ? 'persistent' : 'ephemeral', b.version, JSON.stringify(r));
    await b.close();
  }
}
server.close();
