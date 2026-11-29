import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/pw/')('playwright');
import { serve } from '../common/server.mjs';
const { server, origin } = await serve(new URL('page', import.meta.url).pathname);
const base = ['--autoplay-policy=no-user-gesture-required'];
const variants = {
  pulse: { args: base },
  noSandbox: { args: [...base, '--disable-features=AudioServiceSandbox,AudioServiceOutOfProcess'] },
  noPulse: { args: base, env: { ...process.env, PULSE_SERVER: 'unix:/nonexistent' } },
};
for (const [k, o] of Object.entries(variants)) {
  const b = await chromium.launch(o);
  const p = await b.newPage(); await p.goto(origin + '/'); await p.click('body');
  const r = await p.evaluate(async () => { const ac = new AudioContext(); await ac.resume(); const t = []; for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 400)); t.push(+ac.currentTime.toFixed(3)); } return { state: ac.state, t }; });
  console.log(k, JSON.stringify(r)); await b.close();
}
server.close();
