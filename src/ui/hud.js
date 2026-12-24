// In-game HUD (DOM): money/level, compass, contracts, crosshair, prompts, feed,
// banners, world-projected labels, scope overlay, hints.
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, SPECIES, QUALITY_NAME } from '../game/data.js';
import { fmtMoney, clamp, wrapAngle } from '../core/util.js';
import { regionName, CAMP } from '../world/terrain.js';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const _v = new THREE.Vector3();

export class HUD {
  constructor(game) {
    this.game = game;
    const root = (this.root = el('div'));
    root.id = 'hud';
    root.innerHTML = `
      <div id="labels"></div>
      <div id="topleft">
        <div id="money" class="chip"><span class="ic">💰</span><span class="v">$0</span></div>
        <div id="level" class="chip"><div class="badge"><span>1</span></div><div><div class="rank">Greenhorn</div><div class="xp">0 / 90 XP</div></div></div>
      </div>
      <div id="compass"><div class="strip"></div><div class="center"></div></div>
      <div id="region" class="outlined"><span class="r">Dewey's Camp</span><span class="clock">7:00 AM</span></div>
      <div id="contracts"><div class="head outlined">📜 Bounties</div></div>
      <div id="feed"></div>
      <div id="keys" class="hidden"></div>
      <div id="crosshair"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="d"></i></div>
      <div id="hitmarker"><i></i><i></i><i></i><i></i></div>
      <div id="aiminfo" class="hidden"></div>
      <div id="prompt" class="hidden"></div>
      <div id="dmgdir"></div>
      <div id="stats">
        <div id="modes"><span class="sense">👁 V Sense</span><span class="focus">⏳ Q Focus</span><span class="boosts hidden"></span></div>
        <div class="bar hp"><i></i><label>HEALTH</label></div>
        <div class="bar st"><i></i><label>STAMINA</label></div>
        <div class="bar fo"><i></i><label>FOCUS</label></div>
      </div>
      <div id="weapon"><div class="slots"></div><div class="nm"></div><div class="ammo"></div></div>
      <div id="banner" class="hidden"></div>
      <div id="toast"></div>
      <div id="hint" class="hidden"></div>`;
    document.body.appendChild(root);
    this.scope = el('div', 'hidden', '<div class="dot"></div>');
    this.scope.id = 'scope';
    document.body.appendChild(this.scope);
    // blocks all input while a video ad is requested or playing
    this.adwait = el('div', 'hidden', '<div class="chip">📺 Ad break · the hunt continues right after</div>');
    this.adwait.id = 'adwait';
    document.body.appendChild(this.adwait);
    this.cta = el('div', 'hidden', 'Click to start hunting!');
    this.cta.id = 'clicktoplay';
    document.body.appendChild(this.cta);

    this.$money = $('#money .v', root);
    this.$moneyBox = $('#money', root);
    this.$badge = $('#level .badge', root);
    this.$lvl = $('#level .badge span', root);
    this.$rank = $('#level .rank', root);
    this.$xp = $('#level .xp', root);
    this.$strip = $('#compass .strip', root);
    this.$region = $('#region .r', root);
    this.$clock = $('#region .clock', root);
    this.$contracts = $('#contracts', root);
    this.$feed = $('#feed', root);
    this.$cross = $('#crosshair', root);
    this.$crossParts = ['t', 'b', 'l', 'r'].map((k) => $('#crosshair .' + k, root));
    this.$hit = $('#hitmarker', root);
    this.$aim = $('#aiminfo', root);
    this.$prompt = $('#prompt', root);
    this.$dmg = $('#dmgdir', root);
    this.$hp = $('.bar.hp', root); this.$st = $('.bar.st', root); this.$fo = $('.bar.fo', root);
    this.$modeSense = $('#modes .sense', root); this.$modeFocus = $('#modes .focus', root); this.$modeBoosts = $('#modes .boosts', root);
    this.$toast = $('#toast', root);
    this.$wslots = $('#weapon .slots', root);
    this.$wname = $('#weapon .nm', root);
    this.$ammo = $('#weapon .ammo', root);
    this.$banner = $('#banner', root);
    this.$hint = $('#hint', root);
    this.$labels = $('#labels', root);
    this.$topleft = $('#topleft', root);
    this.$stats = $('#stats', root);
    this.$weapon = $('#weapon', root);
    this.$compass = $('#compass', root);
    this.$regionBox = $('#region', root);
    this.$keys = $('#keys', root);
    this.touch = !!game.input.isTouch;
    if (!this.touch) this._buildKeys();
    this.labelPool = [];
    this.layT = 0;
    this.bannerQ = [];
    this.bannerT = 0;
    this.hintT = 0;
    this.lastAmmoKey = '';
    this.compassBuilt = false;
    this.regionT = 0;
    this._buildCompass();
    this.contractsChanged();
    this.moneyChanged(0);
    this.xpChanged(0);
  }

  set visible(v) { this.root.style.display = v ? '' : 'none'; }

  // -------------------------------------------------------------- compass
  _buildCompass() {
    const s = this.$strip;
    s.innerHTML = '';
    const pxPerRad = 150;
    this.pxPerRad = pxPerRad;
    const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let rep = -1; rep <= 1; rep++) {
      for (let deg = 0; deg < 360; deg += 15) {
        const x = ((deg + rep * 360) * Math.PI / 180) * pxPerRad;
        if (labels[deg] !== undefined) {
          const l = el('div', 'lab' + (deg === 0 ? ' n' : ''), labels[deg]);
          l.style.left = x + 'px';
          if (labels[deg].length > 1) l.style.fontSize = '13px';
          s.appendChild(l);
        } else {
          const t = el('div', 'tick');
          t.style.left = x + 'px';
          s.appendChild(t);
        }
      }
    }
    this.compassMarks = [];
  }

  _compassMarkers(bearing) {
    const g = this.game;
    const marks = [];
    const P = g.player.pos;
    const add = (x, z, icon) => {
      const b = Math.atan2(x - P.x, -(z - P.z)); // bearing: 0 = north (-z), clockwise
      let d = wrapAngle(b - bearing);
      if (Math.abs(d) > 1.6) return;
      marks.push([d * this.pxPerRad, icon]);
    };
    if (Math.hypot(P.x - CAMP.x, P.z - CAMP.z) > 30) add(CAMP.x - 8, CAMP.z - 4, '⛺');
    const L = g.animals.legendary;
    if (L && !L.dead) add(L.home.x, L.home.z, '⭐');
    for (const a of g.animals.list) {
      if (a.dead && !a.harvested && a.dist < 120) add(a.pos.x, a.pos.z, '🔪');
      else if (g.senseOn && !a.dead && a.dist < g.senseRange) add(a.pos.x, a.pos.z, '🐾');
    }
    if (!this.$marks) { this.$marks = el('div'); this.$marks.style.cssText = 'position:absolute;left:50%;top:0;height:100%'; $('#compass', this.root).appendChild(this.$marks); }
    const key = marks.map((m) => m[1] + Math.round(m[0])).join();
    if (key === this._mkKey) return;
    this._mkKey = key;
    this.$marks.innerHTML = marks.map(([x, ic]) => `<div class="mk" style="left:${x.toFixed(0)}px">${ic}</div>`).join('');
  }

  // -------------------------------------------------------------- events from game
  moneyChanged(delta) {
    const p = this.game.progress;
    this.$money.textContent = fmtMoney(p.money);
    if (delta) {
      this.$moneyBox.classList.remove('bump');
      void this.$moneyBox.offsetWidth;
      this.$moneyBox.classList.add('bump');
    }
  }

  xpChanged() {
    const p = this.game.progress;
    this.$lvl.textContent = p.level;
    this.$rank.textContent = p.rank;
    this.$xp.textContent = `${p.xp} / ${p.xpNeed} XP`;
    this.$badge.style.setProperty('--p', `${(p.xp / p.xpNeed) * 100}%`);
  }

  contractsChanged() {
    const p = this.game.progress;
    const box = this.$contracts;
    const prev = this._contractKey;
    box.querySelectorAll('.contract').forEach((e) => e.remove());
    for (const c of p.d.contracts) {
      const e = el('div', 'contract' + (c.done ? ' done' : ''));
      e.innerHTML = `<span class="ic">${p.contractIcon(c)}</span><span class="rw">$${c.reward}</span>${p.contractText(c)}
        <div class="pb"><i style="width:${(c.count / c.need) * 100}%"></i></div>`;
      if (prev && prev[c.id] !== undefined && prev[c.id] !== c.count) e.classList.add('flash');
      box.appendChild(e);
    }
    this._contractKey = Object.fromEntries(p.d.contracts.map((c) => [c.id, c.count]));
  }

  weaponChanged(ws) {
    this.lastAmmoKey = '';
    const owned = WEAPON_ORDER.filter((w) => ws.owned.includes(w));
    this.$wslots.innerHTML = owned.map((w) => `<b class="${w === ws.current ? 'cur' : ''}">${WEAPON_ORDER.indexOf(w) + 1}</b>`).join('');
    const W = ws.W;
    this.$wname.innerHTML = `${W.name}${W.tier ? ` <span class="tier">${'★'.repeat(W.tier)}</span>` : ''}`;
    this.$wname.classList.add('outlined');
  }

  hitmarker(head, kill) {
    const h = this.$hit;
    h.className = '';
    void h.offsetWidth;
    h.className = 'show' + (kill ? ' kill' : '') + (head ? ' head' : '');
  }

  feed(html, time = 4) {
    const e = el('div', 'feed', html);
    this.$feed.prepend(e);
    while (this.$feed.children.length > 6) this.$feed.lastChild.remove();
    setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 500); }, time * 1000);
    this.layT = 0;
  }

  banner(title, sub = '', kind = '', time = 2.6) {
    this.bannerQ.push({ title, sub, kind, time });
    if (this.bannerT <= 0) this._nextBanner();
  }

  _nextBanner() {
    const b = this.bannerQ.shift();
    // empty: the element is removed from the screen entirely, so nothing can linger after a pop-up
    if (!b) { this.$banner.innerHTML = ''; this.$banner.className = 'hidden'; this.bannerT = 0; return; }
    this.$banner.className = b.kind ? 'k-' + b.kind : '';
    this.$banner.innerHTML = `<div class="b outlined">${b.title}</div>${b.sub ? `<div class="s">${b.sub}</div>` : ''}`;
    this.bannerT = b.time;
    this.layT = 0;
  }

  hint(html, time = 5) {
    this.$hint.innerHTML = html;
    this.$hint.classList.remove('hidden');
    this.$hint.style.opacity = 1;
    this.hintT = time;
  }

  damageFrom(angle) {
    this.$dmg.style.transform = `rotate(${(-angle * 180) / Math.PI}deg)`;
    this.$dmg.style.opacity = 1;
    this.dmgT = 1.2;
  }

  setCTA(on, text) {
    this.cta.classList.toggle('hidden', !on);
    if (text) this.cta.textContent = text;
    // touch: the first tap anywhere starts the hunt, so the buttons wait until then (nothing under the prompt)
    document.body.classList.toggle('ctaon', !!on);
    this.layT = 0;
  }

  /**
   * Blocks all input from the ad request until adFinished/adError. The dim + notice only fade in
   * after a moment, so a request CrazyGames answers at once (e.g. cooldown) causes no flash.
   */
  setAdWait(on, text) {
    clearTimeout(this._adwT);
    this.adwait.classList.toggle('hidden', !on);
    this.adwait.firstChild.innerHTML = text || '📺 Ad break · the hunt continues right after';
    if (on) { this.adwait.classList.add('pending'); this._adwT = setTimeout(() => this.adwait.classList.remove('pending'), 300); }
  }

  /** short non-blocking notice (works over menus too) */
  toast(html, time = 3.2) {
    const t = el('div', 'tst', html);
    document.body.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, time * 1000);
  }

  // -------------------------------------------------------------- controls panel (desktop)
  _buildKeys() {
    const k = (t, w) => `<kbd${w ? ' class="w"' : ''}>${t}</kbd>`;
    const mouse = (side) => `<svg class="ms" viewBox="0 0 20 28" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="25" rx="8.5" fill="#fffaf0"/><path d="${side === 'l' ? 'M10 1.5A8.5 8.5 0 0 0 1.5 10V12H10Z' : 'M10 1.5A8.5 8.5 0 0 1 18.5 10V12H10Z'}" fill="#c8322a"/><rect x="1.5" y="1.5" width="17" height="25" rx="8.5" fill="none" stroke="#2a1a0e" stroke-width="2"/><path d="M10 1.5V12M1.5 12H18.5" stroke="#2a1a0e" stroke-width="1.6" fill="none"/></svg>`;
    // [label, keys, priority]: when the window is short the least important rows step aside first
    const rows = [
      ['Move', k('W') + k('A') + k('S') + k('D'), 1],
      ['Shoot', mouse('l'), 1],
      ['Aim', mouse('r'), 2],
      ['Harvest · Talk', k('E'), 2],
      ['Reload', k('R'), 3],
      ['Sprint', k('Shift', 1), 4],
      ['Crouch', k('C'), 4],
      ['Jump', k('Space', 1), 6],
      ['Hunter Sense', k('V'), 5],
      ['Slow-mo Focus', k('Q'), 6],
      ['Weapons', k('1') + '<i>–</i>' + k('7'), 7],
      ['Map', k('M'), 6],
      ['Pause', k('P'), 3],
      ['Hide controls', k('H'), 8],
    ];
    this.$keys.innerHTML = rows.map(([l, h, p]) => `<div class="kr" data-p="${p}"><span class="outlined">${l}</span>${h}</div>`).join('');
  }

  /** desktop controls panel on/off (H key and Settings) */
  get keysOn() { return !this.touch && this.game.progress.d.settings.keysPanel !== false; }

  // -------------------------------------------------------------- layout
  /**
   * Puts every HUD block in its own space for the current window (desktop and touch, landscape and
   * portrait, notches included), so nothing ever overlaps. Static blocks are placed from measured
   * sizes; short-lived pop-ups (banner, aim info, prompts, hints) win over the feed and the controls
   * panel, which step aside while they are up.
   */
  layout() {
    if (!this.root.getClientRects().length || getComputedStyle(this.root).display === 'none') return;
    if (this.touch) this._touchLayout(); else this._deskLayout();
    this._resolve();
  }

  _fitList(items, limit) {
    let cut = false;
    for (const it of items) {
      if (cut) { it.classList.add('cut'); continue; }
      it.classList.remove('cut');
      if (it.getBoundingClientRect().bottom > limit) { it.classList.add('cut'); cut = true; }
    }
  }

  _deskLayout() {
    const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
    const R = (e) => e.getBoundingClientRect();
    const W = innerWidth;
    // the top-centre compass never runs into the money/level block or the bounties
    const tl = R(this.$topleft), ct = R(this.$contracts);
    const half = Math.min(W / 2 - tl.right, ct.left - W / 2) - 12 * ui;
    this.$compass.style.width = Math.max(120, Math.min(520 * ui, half * 2)) / ui + 'px';
    // feed: in its own column right under the money/level block, above the health bars
    this.$feed.style.top = Math.round(tl.bottom + 8 * ui) + 'px';
    this._fitList([...this.$feed.children], R(this.$stats).top - 8 * ui);
    // controls panel: right side, between the bounties and the weapon
    const K = this.$keys;
    const want = this.keysOn && this.game.state === 'play';
    K.classList.toggle('hidden', !want);
    if (!want) return;
    const top = ct.bottom + 12 * ui, lim = R(this.$weapon).top - 12 * ui;
    const key = `${W}x${innerHeight}|${top | 0}|${lim | 0}`;
    if (key === this._keysKey) return;
    this._keysKey = key;
    K.style.top = Math.round(top) + 'px';
    const rows = [...K.children];
    rows.forEach((r) => r.classList.remove('cut'));
    K.classList.remove('none');
    if (R(K).bottom > lim) {
      const order = rows.slice().sort((a, b) => b.dataset.p - a.dataset.p);
      for (const r of order) { r.classList.add('cut'); if (R(K).bottom <= lim) break; }
    }
    const shown = rows.filter((r) => !r.classList.contains('cut')).length;
    K.classList.toggle('none', R(K).bottom > lim || shown < 2);
  }

  /** touch: thumb clusters at the bottom corners, info along the top edge, all inside the safe area */
  _touchLayout() {
    const T = this.game.input.touch;
    if (!T) return;
    const W = innerWidth, H = innerHeight;
    const sa = this._safeArea();
    const vmin = Math.min(W, H), port = H > W;
    const cl = (v, a, b) => Math.max(a, Math.min(b, v));
    const tb = Math.round(cl(vmin * 0.125, 44, 66)), tf = Math.round(cl(vmin * 0.19, 62, 96)), tj = Math.round(cl(vmin * 0.29, 96, 150));
    const g = Math.round(cl(vmin * 0.016, 6, 12)), m = 10;
    const L = m + sa.l, Rr = m + sa.r, B = m + sa.b, Tt = m + sa.t;
    const ts = cl(vmin / 560, 0.58, 1);
    const key = [W, H, sa.l, sa.r, sa.t, sa.b].join();
    const bs = document.body.style;
    if (key !== this._touchKey) {
      this._touchKey = key;
      bs.setProperty('--tb', tb + 'px'); bs.setProperty('--tf', tf + 'px'); bs.setProperty('--tj', tj + 'px'); bs.setProperty('--ts', ts.toFixed(3));
      const put = (cls, x, y, size, fromRight = true, fromTop = false) => {
        const e = T.querySelector('.' + cls);
        if (!e) return;
        Object.assign(e.style, { width: size + 'px', height: size + 'px', left: fromRight ? '' : x + 'px', right: fromRight ? x + 'px' : '', bottom: fromTop ? '' : y + 'px', top: fromTop ? y + 'px' : '' });
      };
      const c2 = Rr + tf + g, c3 = c2 + tb + g, mid = Rr + (tf - tb) / 2, rowF = B + tb + g, rowA = rowF + (tf - tb) / 2, rowS = rowF + tf + g;
      put('t-jump', mid, B, tb); put('t-reload', c2, B, tb);
      put('t-fire', Rr, rowF, tf); put('t-aim', c2, rowA, tb);
      put('t-sense', mid, rowS, tb); put('t-focus', c2, rowS, tb);
      if (port) { put('t-use', mid, rowS + tb + g, tb); put('t-swap', c2, rowS + tb + g, tb); }
      else { put('t-use', c3, rowA, tb); put('t-swap', c3, B, tb); }
      put('t-joy', L, B, tj, false);
      if (port) { put('t-run', L, B + tj + g, tb, false); put('t-crouch', L + tb + g, B + tj + g, tb, false); }
      else { put('t-crouch', L + tj + g, B, tb, false); put('t-run', L + tj + g, B + tb + g, tb, false); }
      put('t-pause', Rr, Tt, tb, true, true);
      const knob = T.querySelector('.t-knob');
      if (knob) { const k = Math.round(tj * 0.42); Object.assign(knob.style, { width: k + 'px', height: k + 'px', margin: -k / 2 + 'px' }); }
      this.joyR = tj * 0.42;
    }
    // ---- information blocks
    const R = (e) => e.getBoundingClientRect();
    const btns = [...T.querySelectorAll('.t-btn, .t-joy')].filter((b) => !b.classList.contains('t-pause')).map(R);
    const pause = R(T.querySelector('.t-pause'));
    const leftBtns = btns.filter((r) => r.left < W / 2), rightBtns = btns.filter((r) => r.left >= W / 2);
    const leftTop = Math.min(...leftBtns.map((r) => r.top)), rightTop = Math.min(...rightBtns.map((r) => r.top));
    const leftEdge = Math.max(...leftBtns.map((r) => r.right)), rightEdge = Math.min(...rightBtns.map((r) => r.left));
    // top right: pause in the corner, the weapon just left of it
    const wp = this.$weapon;
    Object.assign(wp.style, { right: (W - pause.left + g) + 'px', top: Tt + 'px' });
    const wr = R(wp);
    // top left: money & level, then the health bars, then the feed
    Object.assign(this.$topleft.style, { left: L + 'px', top: Tt + 'px' });
    const tl = R(this.$topleft);
    const sw = Math.round(cl(vmin * 0.3, 112, 190));
    let colTop = tl.bottom + g;
    const centreW = (leftR, rightL) => 2 * Math.min(W / 2 - leftR - g, rightL - g - W / 2);
    let cw = centreW(Math.max(tl.right, L + sw), Math.min(wr.left, pause.left));
    const C = this.$compass, Rg = this.$regionBox, Ct = this.$contracts;
    let y;
    const narrow = cw < 220;
    if (!narrow) {
      // wide enough: compass, place & bounty in the top centre; bars under money & level
      y = Tt;
      Object.assign(this.$stats.style, { left: L + 'px', right: '', top: colTop + 'px', width: sw + 'px' });
    } else {
      // narrow (portrait phones): bars under the weapon on the right, then a full-width compass row
      Object.assign(this.$stats.style, { left: 'auto', right: Rr + 'px', top: (Math.max(wr.bottom, pause.bottom) + g) + 'px', width: sw + 'px' });
      y = Math.max(tl.bottom, R(this.$stats).bottom) + g;
      cw = W - L - Rr;
    }
    C.style.top = y + 'px'; C.style.width = Math.min(cw, 440) + 'px';
    y = R(C).bottom + 2; Rg.style.top = y + 'px'; Rg.style.maxWidth = cw + 'px';
    y = R(Rg).bottom + 4; Ct.style.top = y + 'px'; Ct.style.width = Math.min(cw, 300) + 'px';
    const ctr = R(Ct);
    const st = R(this.$stats);
    const feedTop = narrow ? ctr.bottom + g : st.bottom + g;
    Object.assign(this.$feed.style, { left: L + 'px', top: feedTop + 'px', maxWidth: (narrow ? W - L - Rr : W / 2 - L) + 'px' });
    const clusterTop = Math.min(leftTop, rightTop);
    this._fitList([...this.$feed.children], (narrow ? clusterTop : leftTop) - g);
    // pop-ups and prompts live in the free middle band, never over a button
    const midW = Math.max(160, centreW(leftEdge, rightEdge));
    this.root.style.setProperty('--midw', midW + 'px');
    this.root.style.setProperty('--topw', Math.max(160, Math.min(cw, narrow ? W - L - Rr : midW)) + 'px');
    this.$banner.style.top = (ctr.bottom + g) + 'px';
    const h = this.$hint, pr = this.$prompt;
    if (midW >= 180) {
      // landscape: hint at the bottom between the thumbs, action prompt under the crosshair
      Object.assign(h.style, { bottom: B + 'px', top: '', maxWidth: midW + 'px' });
      Object.assign(pr.style, { top: '', bottom: '', maxWidth: midW + 'px' });
    } else {
      // portrait: prompt just above the thumb clusters, hint above the prompt
      const above = H - clusterTop + g;
      Object.assign(pr.style, { top: 'auto', bottom: above + 'px', maxWidth: (W - L - Rr) + 'px' });
      Object.assign(h.style, { bottom: (above + 52) + 'px', top: '', maxWidth: (W - L - Rr) + 'px' });
    }
    this.$aim.style.maxWidth = Math.max(90, rightEdge - g - (W / 2 + 26)) + 'px';
  }

  _safeArea() {
    if (!this._saProbe) {
      const p = document.createElement('div');
      p.style.cssText = 'position:fixed;left:var(--sa-l);top:var(--sa-t);right:var(--sa-r);bottom:var(--sa-b);visibility:hidden;pointer-events:none;z-index:-1';
      document.body.appendChild(p);
      this._saProbe = p;
    }
    const r = this._saProbe.getBoundingClientRect();
    return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(innerWidth - r.right), b: Math.round(innerHeight - r.bottom) };
  }

  /**
   * Overlap guard, by priority: the start prompt, pop-up banner, action prompt, aim read-out, hint,
   * controls panel and feed lines. Anything that would sit on a more important element fades out
   * until the space is free again (the class only changes when the answer changes: no flicker).
   */
  _resolve() {
    const order = [this.cta, this.$banner, this.$prompt, this.$aim, this.$hint, this.touch ? null : this.$keys, ...this.$feed.children];
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const placed = [];
    for (const e of order) {
      if (!e || e.classList.contains('hidden') || e.classList.contains('cut') || !e.getClientRects().length || e.style.opacity === '0') continue;
      const r = e.getBoundingClientRect();
      const y = placed.some((o) => hit(r, o));
      if (e.classList.contains('yield') !== y) e.classList.toggle('yield', y);
      if (!y) placed.push(r);
    }
  }

  // -------------------------------------------------------------- per frame
  update(dt) {
    const g = this.game, P = g.player, ws = g.weapons;
    // banner timing
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0.5 && !this.$banner.classList.contains('out')) this.$banner.classList.add('out');
      if (this.bannerT <= 0) { this.$banner.classList.remove('out'); this._nextBanner(); }
    }
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) { this.$hint.style.opacity = 0; setTimeout(() => { if (this.hintT <= 0) this.$hint.classList.add('hidden'); }, 450); } }
    if (this.dmgT > 0) { this.dmgT -= dt; this.$dmg.style.opacity = Math.max(0, this.dmgT / 1.2); }

    // compass
    const bearing = wrapAngle(-P.yaw);
    this.$strip.style.transform = `translateX(${(-bearing * this.pxPerRad).toFixed(1)}px)`;
    this._compassMarkers(bearing);
    this.regionT -= dt;
    if (this.regionT <= 0) {
      this.regionT = 0.5;
      this.$region.textContent = regionName(P.pos.x, P.pos.z);
      this.$clock.textContent = g.sky.clockString();
    }

    // bars
    this.$hp.firstChild.style.width = `${(P.health / P.maxHealth) * 100}%`;
    this.$hp.classList.toggle('low', P.health < P.maxHealth * 0.3);
    this.$st.firstChild.style.width = `${(P.stamina / P.maxStamina) * 100}%`;
    this.$fo.firstChild.style.width = `${g.focus * 100}%`;
    this.$modeSense.classList.toggle('on', g.senseActive);
    this.$modeFocus.classList.toggle('on', g.focusActive);
    // running boosts
    const bf = g.progress.buffs;
    const icons = { lucky: '🍀', xp: '📚', hound: '🐕', focus: '⏳', tea: '🧉', ammo: '🎒', coat: '🧥' };
    let bh = '';
    for (const k in icons) if (bf[k] > 0) bh += `<b>${icons[k]} ${Math.ceil(bf[k])}s</b>`;
    if (g.progress.d.polish > 0) bh += `<b>✨ ${g.progress.d.polish}</b>`;
    if (bh !== this._boostKey) { this._boostKey = bh; this.$modeBoosts.innerHTML = bh; this.$modeBoosts.classList.toggle('hidden', !bh); }

    // ammo
    const W = ws.W;
    const ammo = ws.ammo[ws.current];
    const key = ws.current + ammo + W.mag;
    if (key !== this.lastAmmoKey) {
      this.lastAmmoKey = key;
      if (W.mag > 12) this.$ammo.innerHTML = `<span class="count outlined">${ammo}<span style="font-size:16px;opacity:.7"> / ${W.mag}</span></span>`;
      else {
        const cls = W.type === 'break' ? 'sh' : W.type === 'bow' ? 'ar' : '';
        let h = '';
        for (let i = 0; i < W.mag; i++) h += `<i class="${cls} ${i < ammo ? '' : 'e'}"></i>`;
        this.$ammo.innerHTML = h;
      }
    }

    // crosshair
    const scoped = ws.scopedView;
    this.scope.classList.toggle('hidden', !scoped);
    const fovRad = (g.camera.fov * Math.PI) / 180;
    const px = Math.tan(((ws.spreadNow * Math.PI) / 180) * 0.5) / Math.tan(fovRad / 2) * (window.innerHeight / 2);
    const gap = clamp(px, 3, 120) + 4;
    const [t, b, l, r] = this.$crossParts;
    t.style.top = `${-gap - 10}px`; b.style.top = `${gap}px`; l.style.left = `${-gap - 10}px`; r.style.left = `${gap}px`;
    const hideCross = scoped || g.harvesting || (ws.ads > 0.6 && W.type !== 'bow' && W.spreadAds < 0.5) || g.bulletCam;
    this.$cross.style.opacity = hideCross ? 0 : P.sprinting ? 0.25 : 1;

    // aim info (animal under crosshair)
    this._aimInfo();
    // world labels
    this._labels();
    // keep every HUD block in its own space (and out of the way of pop-ups)
    this.layT -= dt;
    if (this.layT <= 0) { this.layT = 0.25; this.layout(); }
  }

  _aimInfo() {
    const g = this.game, ws = g.weapons;
    const a = g.aimAnimal;
    if (!a || a.dead || (ws.ads < 0.5 && a.dist > 25)) { this.$aim.classList.add('hidden'); this.$cross.classList.remove('animal'); return; }
    this.$cross.classList.add('animal');
    const W = ws.W;
    const qBody = clamp(2 + (W.quality[a.sp.size] || 0) + 1, 1, 3);
    const stars = '★'.repeat(qBody) + '☆'.repeat(3 - qBody);
    const name = a.legendary ? `<span class="leg">★ ${a.legendary.name}</span>` : a.sp.name;
    const key = a.id + '|' + Math.round(a.dist) + '|' + W.id + '|' + Math.round(a.hp);
    if (key === this._aimKey) { this.$aim.classList.remove('hidden'); return; }
    this._aimKey = key;
    this.$aim.innerHTML = `<div class="nm outlined">${name}</div>
      <div>${Math.round(a.dist)}m · Pelt with this weapon: <span class="st">${stars}</span></div>
      ${a.hits ? `<div class="hp"><i style="width:${clamp(a.hp / a.maxHp, 0, 1) * 100}%"></i></div>` : ''}`;
    this.$aim.classList.remove('hidden');
  }

  _label(i) {
    if (!this.labelPool[i]) {
      const e = el('div', 'wl');
      this.$labels.appendChild(e);
      this.labelPool[i] = { e, html: '', cls: '' };
    }
    return this.labelPool[i];
  }

  _labels() {
    const g = this.game, cam = g.camera;
    const W = window.innerWidth, H = window.innerHeight;
    let n = 0;
    const put = (x, y, z, html, cls, minScale = 0.6) => {
      _v.set(x, y, z).project(cam);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) return;
      const L = this._label(n++);
      if (L.html !== html) { L.e.innerHTML = html; L.html = html; }
      if (L.cls !== cls) { L.e.className = 'wl ' + cls; L.cls = cls; }
      const sx = (_v.x * 0.5 + 0.5) * W, sy = (-_v.y * 0.5 + 0.5) * H;
      const d = cam.position.distanceTo(_v.set(x, y, z));
      const s = clamp(14 / d, minScale, 1.15);
      L.e.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(2)})`;
      L.e.style.display = '';
    };
    if (g.state === 'play' && !g.bulletCam) {
      for (const a of g.animals.list) {
        if (a.harvested) continue;
        const top = a.pos.y + (a.model.dims.height + 0.35) * a.scale;
        if (a.dead) {
          if (a.dist < 60) put(a.pos.x, a.pos.y + a.model.dims.bodyY * a.scale + 0.6, a.pos.z, `<span class="ic">🔪</span><span class="d">${'★'.repeat(a.quality)}</span>`, 'harvest');
          continue;
        }
        if (a.legendary && a.dist < 160) { put(a.pos.x, top + 0.4, a.pos.z, `<span class="ic">👑</span>${a.legendary.name}<div class="d">${Math.round(a.dist)}m</div>`, 'legend'); continue; }
        if (g.senseOn && a.dist < g.senseRange) {
          put(a.pos.x, top, a.pos.z, `<span class="ic">${a.sp.icon}</span><span class="d">${Math.round(a.dist)}m</span>`, 'sense');
        } else if (a.alertIcon > 0.5 && a.dist < 70) {
          const hi = a.awareness > 0.75 || a.state === 'charge';
          put(a.pos.x, top, a.pos.z, `<span class="ic">${a.state === 'charge' || a.state === 'roar' ? '‼' : hi ? '!' : '?'}</span>`, 'alert' + (hi ? ' hi' : ''));
        }
      }
      // trader & stands
      const tr = g.props.trader;
      if (tr) {
        const d = cam.position.distanceTo(tr.group.position);
        if (d < 80) put(tr.x, tr.group.position.y + 2.35, tr.z, `<span class="ic">💲</span>${d < 20 ? 'Dewey' : ''}`, '');
      }
      for (const s of g.props.stands) {
        const d = Math.hypot(s.x - cam.position.x, s.z - cam.position.z);
        if (d < 45 && d > 4 && !g.player.stand) put(s.x, s.y + 2.6, s.z, '<span class="ic">🪜</span>', '', 0.5);
      }
    }
    for (let i = n; i < this.labelPool.length; i++) this.labelPool[i].e.style.display = 'none';
  }

  prompt(text, key = 'E', progress = null) {
    if (!text) { this.$prompt.classList.add('hidden'); this._promptKey = ''; return; }
    const k = text + key + (progress !== null);
    if (k !== this._promptKey) {
      this._promptKey = k;
      const keyLabel = this.game.input.isTouch ? (key === 'E' ? 'USE' : key) : key;
      this.$prompt.innerHTML = progress !== null ? `<div class="ring"></div><span class="outlined">${text}</span>` : `<span class="key">${keyLabel}</span><span class="outlined">${text}</span>`;
    }
    if (progress !== null) { const r = this.$prompt.querySelector('.ring'); if (r) r.style.setProperty('--p', `${progress * 100}%`); }
    this.$prompt.classList.remove('hidden');
  }
}
