// Serves out/ on 127.0.0.1 inside the container and times both wasm decoders in three browsers.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const root = path.resolve(process.argv[2], 'out');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><title>mp3</title>'); }
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(8124, '127.0.0.1', r));
const lines = [];
for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
  const browser = await type.launch();
  for (const dec of ['mpg123', 'minimp3']) {
    for (const clip of ['mono64', 'stereo128', 'stereo22k']) {
      const page = await browser.newPage();
      await page.goto('http://127.0.0.1:8124/');
      const out = await page.evaluate(async ({ dec, clip }) => {
        await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = `/wasm/decode-${dec}.js`; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
        const got = [];
        const m = await createDecoder({ print: (l) => got.push(l), printErr: (l) => got.push(l), locateFile: (p) => '/wasm/' + p });
        m.FS.writeFile('/in.mp3', new Uint8Array(await (await fetch(`/mp3/${clip}.mp3`)).arrayBuffer()));
        m.callMain([dec, '/in.mp3', '/out.pcm', '5']);
        return got.join(' ');
      }, { dec, clip });
      const line = `${name.padEnd(9)} ${dec.padEnd(8)} ${clip.padEnd(10)} ${out}`;
      console.log(line);
      lines.push(line);
      await page.close();
    }
  }
  await browser.close();
}
server.close();
fs.writeFileSync(path.join(root, 'browser-results.txt'), lines.join('\n') + '\n');
