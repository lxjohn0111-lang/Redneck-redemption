// Records a short scripted gameplay video on a virtual clock (one exact game tick per
// captured frame), so even a slow software renderer gives smooth footage.
// usage: node dev/record-video.cjs <width> <height> <out.mp4> [seconds=12] [fps=24]
// needs `npm run preview` (or dev) on http://localhost:5173 and ffmpeg on PATH.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const [W, H, OUT, SECS = '12', FPS = '24'] = process.argv.slice(2);
const fps = +FPS, total = Math.round(+SECS * fps);

// virtual clock: rAF callbacks and timers only advance when the recorder ticks
const VIRTUAL = `(() => {
  const realNow = performance.now.bind(performance);
  const realRAF = window.requestAnimationFrame.bind(window);
  const realST = window.setTimeout.bind(window);
  let vnow = 0, q = [], timers = [], tid = 1e6;
  window.__virtual = false;
  performance.now = () => (window.__virtual ? vnow : realNow());
  window.requestAnimationFrame = (cb) => { if (!window.__virtual) return realRAF(cb); q.push(cb); return q.length; };
  window.setTimeout = (cb, ms = 0, ...a) => {
    if (!window.__virtual) return realST(cb, ms, ...a);
    const id = ++tid; timers.push({ id, at: vnow + (+ms || 0), cb, a }); return id;
  };
  const realCT = window.clearTimeout.bind(window);
  window.clearTimeout = (id) => { timers = timers.filter((t) => t.id !== id); realCT(id); };
  window.__goVirtual = () => { vnow = realNow(); window.__virtual = true; };
  window.__tick = (ms) => {
    vnow += ms;
    const due = timers.filter((t) => t.at <= vnow); timers = timers.filter((t) => t.at > vnow);
    for (const t of due) { try { t.cb(...t.a); } catch (e) { console.error(e); } }
    const cbs = q; q = [];
    for (const cb of cbs) cb(vnow);
  };
})();`;

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.addInitScript(VIRTUAL);
  await p.route('**/sdk.crazygames.com/**', (r) => r.abort());
  await p.goto('http://localhost:5173/?autoplay=1&q=' + (process.env.Q || 'medium'));
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 300000 });

  // stage: pick a deer with a clear line of sight and put the hunter 22 m away, crouched
  const ok = await p.evaluate(() => {
    const g = window.__game;
    g.hud.hint = () => {};
    g.hud.$hint && (g.hud.$hint.style.display = 'none');
    g.hud.bannerQ.length = 0; g.hud.bannerT = 0; g.hud._nextBanner();
    const cands = g.animals.list.filter((a) => !a.dead && (a.sid === 'buck' || a.sid === 'doe'));
    cands.sort((a, b) => (b.sid === 'buck') - (a.sid === 'buck') || a.dist - b.dist);
    const body = (a) => { const hb = a.model.hitboxes.find((h) => h.part === 'body'); return a.model.bones[hb.bone].localToWorld(hb.off.clone()); };
    for (const a of cands) {
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2, x = a.pos.x + Math.cos(ang) * 22, z = a.pos.z + Math.sin(ang) * 22;
        if (g.terrain.isWater(x, z, 0.4) || g.terrain.slopeAt(x, z) > 0.25) continue;
        const eye = new a.pos.constructor(x, g.terrain.heightAt(x, z) + 1.1, z);
        const c = body(a), d = c.clone().sub(eye).normalize();
        const hit = g.weapons.trace(eye, d, 40);
        if (hit && hit.kind === 'animal' && hit.animal === a) {
          g.player.pos.set(x, g.terrain.heightAt(x, z), z); g.player.vel.set(0, 0, 0); g.player.crouch = 1;
          window.__T = a; window.__body = body;
          const yaw = Math.atan2(-d.x, -d.z);
          window.__start = { x, z, yaw };
          g.player.yaw = yaw + 1.1; g.player.pitch = 0.08;
          return a.sid;
        }
      }
    }
    return null;
  });
  console.log('target', ok);
  await p.evaluate(() => window.__goVirtual());
  await p.waitForTimeout(300);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vid-'));
  const t0 = Date.now();
  for (let f = 0; f < total; f++) {
    await p.evaluate(({ f, total, fps }) => {
      const g = window.__game, I = g.input, P = g.player, a = window.__T;
      const T = f / fps; // seconds of video
      const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
      const aimAt = (pt) => { const c = g.camera.position; const dx = pt.x - c.x, dy = pt.y - c.y, dz = pt.z - c.z; return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }; };
      if (f === 2) g.hud.banner('BACKWOODS BOUNTY', 'Hunt critters, sell pelts, become a legend!', 'legend', 2.6);
      if (a && !a.dead && T < 4.2) { a.state = a.state === 'flee' ? 'graze' : a.state; a.awareness = 0; }
      if (T < 4.3 && a) {
        // sweep from the scenery onto the deer, then settle the sights
        const tgt = aimAt(window.__body(a));
        const k = ss(0.2, 3.0, T);
        P.yaw = tgt.yaw + 1.1 * (1 - k); P.pitch = 0.08 * (1 - k) + tgt.pitch * k;
        I.mouse.right = T > 2.4;
        if (Math.abs(T - 3.6) < 0.5 / fps) { I.mouse.leftPressed = true; I.mouse.left = true; }
        else I.mouse.left = false;
      } else if (T < 5.0) {
        I.mouse.right = T < 4.6;
      } else if (a && a.dead && T < 6.7) {
        // walk up to the trophy
        const s = window.__start, k = ss(5.0, 6.6, T);
        const dx = s.x - a.pos.x, dz = s.z - a.pos.z, L = Math.hypot(dx, dz);
        const ex = a.pos.x + (dx / L) * 1.7, ez = a.pos.z + (dz / L) * 1.7;
        const x = s.x + (ex - s.x) * k, z = s.z + (ez - s.z) * k;
        P.pos.set(x, g.terrain.heightAt(x, z), z); P.vel.set(0, 0, 0); P.crouch = 0;
        P.bobAmt = 0.8;
        const tgt = aimAt(a.pos);
        P.yaw = tgt.yaw; P.pitch = Math.max(-0.75, tgt.pitch);
      } else if (a && a.dead) {
        const tgt = aimAt(a.pos); P.yaw = tgt.yaw; P.pitch = Math.max(-0.75, tgt.pitch);
        if (!a.harvested) I.down.add('KeyE'); else I.down.delete('KeyE');
        if (a.harvested) P.pitch = Math.max(P.pitch, -0.3);
      }
      window.__tick(1000 / fps);
      g.input.endFrame && 0;
    }, { f, total, fps });
    await p.screenshot({ path: path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 90 });
    if (f % 48 === 0) console.log(`frame ${f}/${total} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  const st = await p.evaluate(() => ({ dead: window.__T && window.__T.dead, harvested: window.__T && window.__T.harvested, money: window.__game.progress.d.money }));
  console.log('result', JSON.stringify(st));
  await b.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'f%04d.jpg'),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('wrote', OUT, (fs.statSync(OUT).size / 1e6).toFixed(1) + ' MB', `${((Date.now() - t0) / 1000).toFixed(0)}s`);
})();
