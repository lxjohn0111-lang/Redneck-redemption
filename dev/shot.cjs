// usage: node dev/shot.cjs <url> <out.png> [w] [h]
const { chromium } = require('playwright');
(async () => {
  const [url, out, w = 1280, h = 720] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  const logs = [];
  p.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
  p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await p.goto(url);
  try { await p.waitForFunction(() => window.__ready === true, null, { timeout: 240000 }); } catch (e) { logs.push('TIMEOUT'); }
  await p.waitForTimeout(500);
  await p.screenshot({ path: out });
  console.log(logs.join('\n'));
  await b.close();
})();
