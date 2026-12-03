// usage: node dev/play.cjs <script.js> <outprefix>
// Loads the game with ?autoplay, runs steps from a JS file: module.exports = async (page, shot) => {...}
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [script, out, w = 1280, h = 720, q = ''] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  const logs = [];
  p.on('console', (m) => { if (!/toNonIndexed|GPU stall|vite/.test(m.text())) logs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + e.stack));
  await p.route('**/sdk.crazygames.com/**', (r) => r.abort());
  await p.goto('http://localhost:5173/?autoplay=1' + q);
  try { await p.waitForFunction(() => window.__ready === true, null, { timeout: 300000 }); } catch (e) { logs.push('TIMEOUT'); }
  let n = 0;
  const shot = async (name) => { await p.screenshot({ path: `${out}_${name || n++}.png` }); };
  try { await require(path.resolve(script))(p, shot); } catch (e) { logs.push('SCRIPT ERROR: ' + e.message); }
  console.log(logs.join('\n'));
  await b.close();
})();
