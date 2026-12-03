// Serves the spike on 127.0.0.1 inside the container and runs every case in three browsers.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const root = path.resolve(process.argv[2] || '.');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = u.pathname === '/' ? '/browser/page.html' : u.pathname;
  if (p === '/page.html' || p === '/worker.js') p = '/browser' + p;
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(8123, '127.0.0.1', r));

const dirs = fs.readdirSync(path.join(root, 'out')).filter((d) => d.startsWith('run-') && fs.statSync(path.join(root, 'out', d)).isDirectory()).sort();
const only = process.env.DIRS ? process.env.DIRS.split(',') : null;
const results = [];
for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
  const browser = await type.launch();
  for (const dir of dirs) {
    if (only && !only.includes(dir)) continue;
    for (const where of ['main', 'worker']) {
      for (const [mode, order] of [['same', 'forward'], ['fresh', 'forward'], ['fresh', 'reverse']]) {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        const t0 = Date.now();
        await page.goto(`http://127.0.0.1:8123/page.html?dir=${dir}&mode=${mode}&order=${order}&where=${where}`);
        await page.waitForFunction(() => window.__done, null, { timeout: 120000 }).catch(() => errors.push('timeout'));
        const lines = await page.evaluate(() => window.__lines);
        const log = lines.concat(errors).join('\n');
        fs.writeFileSync(path.join(root, 'out', `${dir}.${mode}.${order}.${name}-${where}.log`), log + '\n');
        const iso = lines.find((l) => l.startsWith('ISOLATION'));
        const rel = lines.find((l) => l.startsWith('RELOAD'));
        const result = (iso && rel ? `${iso.padEnd(26)} ${rel}` : errors[0] || lines.at(-1) || 'no output').slice(0, 200);
        const line = `${name.padEnd(9)} ${where.padEnd(6)} ${dir.padEnd(20)} ${mode.padEnd(5)} ${order.padEnd(7)} ${String(Date.now() - t0).padStart(6)} ms  ${result}`;
        console.log(line);
        results.push(line);
        await page.close();
      }
    }
  }
  await browser.close();
}
server.close();
fs.writeFileSync(path.join(root, 'out', 'browser-summary.txt'), results.join('\n') + '\n');
