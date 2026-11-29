// Writes 9 synthetic archives shaped like the retail set (largest about 1.4 GB, about 3 GB in all).
// Word i of file f holds pattern(f, i), so any block read can be checked.
import fs from 'node:fs';
import { SIZES, pattern } from './page/pattern.js';

const dir = process.argv[2] || '/data/opfs-src/game';
fs.mkdirSync(dir + '/Profiles', { recursive: true });
fs.writeFileSync(dir + '/autoexec.cfg', 'synthetic\n');
fs.writeFileSync(dir + '/Profiles/player.txt', 'synthetic\n');
const CHUNK = 16 << 20;
for (const [f, [name, size]] of SIZES.entries()) {
  const path = `${dir}/${name}`;
  if (fs.existsSync(path) && fs.statSync(path).size === size) continue;
  const fd = fs.openSync(path, 'w');
  const buf = new Uint32Array(CHUNK / 4);
  for (let off = 0; off < size; off += CHUNK) {
    const n = Math.min(CHUNK, size - off);
    const w0 = off / 4;
    for (let i = 0; i < n / 4; i++) buf[i] = pattern(f, w0 + i);
    fs.writeSync(fd, new Uint8Array(buf.buffer, 0, n));
  }
  fs.closeSync(fd);
  console.log('wrote', name, size);
}
