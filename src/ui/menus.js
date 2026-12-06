// Overlay menus: pause, shop (Dewey's Jerky Wagon), bounty board, death, map, log, settings, controls.
import { GAME_TITLE, WEAPONS, WEAPON_ORDER, UPGRADES, SCOPE_PRICE, SCOPE_LEVEL, SPECIES, LEGENDARIES, TRADER_LINES, WEAPON_TIER_NAMES } from '../game/data.js';
import { fmtMoney, pick, clamp } from '../core/util.js';
import { WORLD, LAKE, PONDS, PATHS, CAMP, pineMask, oakMask, meadowMask } from '../world/terrain.js';
import { STANDS, CABIN, DOCK } from '../world/props.js';
import { audio } from '../audio/audio.js';
import { SDK } from '../core/sdk.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

export class Menus {
  constructor(game) {
    this.game = game;
    this.root = el('div', 'hidden');
    this.root.id = 'menu';
    document.body.appendChild(this.root);
    this.open = null;
    this.shopTab = 'weapons';
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      e.stopPropagation();
      audio.ui('click');
      this._act(b.dataset.act, b.dataset.arg);
    });
    this.root.addEventListener('mouseover', (e) => { if (e.target.closest('.btn')) audio.ui('hover'); });
    this.mapCanvas = null;
  }

  get isOpen() { return !!this.open; }

  show(name, arg) {
    this.open = name;
    this.arg = arg;
    this.root.classList.remove('hidden');
    this.render();
  }

  hide() {
    this.open = null;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
  }

  render() {
    const fn = this['_' + this.open];
    this.root.innerHTML = '';
    if (fn) this.root.appendChild(fn.call(this, this.arg));
  }

  _act(act, arg) {
    const g = this.game, P = g.progress;
    switch (act) {
      case 'resume': g.resume(); break;
      case 'close': g.closeMenu(); break;
      case 'pause': this.show('pause'); break;
      case 'map': this.show('map'); break;
      case 'log': this.show('log'); break;
      case 'settings': this.show('settings'); break;
      case 'controls': this.show('controls'); break;
      case 'tab': this.shopTab = arg; this.render(); break;
      case 'buyw': if (P.buyWeapon(arg)) { this._bought(); g.weapons.owned = [...P.d.owned]; g.weapons.equip(arg); g.hud.weaponChanged(g.weapons); } else this._poor(); break;
      case 'equip': g.weapons.equip(arg); this.render(); break;
      case 'tier': if (P.buyTier(arg)) { this._bought(); g.weapons.tiers = { ...P.d.tiers }; g.hud.weaponChanged(g.weapons); } else this._poor(); break;
      case 'upg': if (P.buyUpgrade(arg)) { this._bought(); g.applyUpgrades(); } else this._poor(); break;
      case 'scope': if (P.buyScope()) { this._bought(); g.weapons.scopeOwned = true; g.weapons.rebuildModel('rifle'); } else this._poor(); break;
      case 'lucky':
        g.rewardedAd('lucky', (ok) => {
          if (ok) { P.luckyT = 180; g.hud.banner('LUCKY CHARM!', 'Pelts sell for double for 3 minutes', 'level'); audio.fanfare(); }
          this.render();
        });
        break;
      case 'heal': if (P.spend(25)) { g.player.health = g.player.maxHealth; this._say('Patched ya up good as new!'); this.render(); } else this._poor(); break;
      case 'reroll': {
        const i = +arg;
        if (P.spend(15)) { P.d.contracts[i] = P.makeContract(); P.save(true); g.hud.contractsChanged(); this.render(); } else this._poor();
        break;
      }
      case 'respawn': g.respawn(false); break;
      case 'respawnad': g.rewardedAd('revive', (ok) => g.respawn(ok)); break;
      case 'set': break;
      default: break;
    }
  }

  _bought() { audio.kaching(); this._say(pick(TRADER_LINES.buy)); this.game.traderTalk = 1.6; this.render(); }
  _poor() { audio.ui('error'); this._say(pick(TRADER_LINES.poor)); this.render(); }
  _say(line) { this.deweyLine = line; }

  // ------------------------------------------------------------ pause
  _pause() {
    const g = this.game, P = g.progress, s = P.d.stats;
    const p = el('div', 'panel');
    p.innerHTML = `
      <div class="pause">
        <div>
          <div class="logo outlined">${GAME_TITLE.replace(' ', '<br>')}</div>
          <div class="sub" style="margin-top:12px">Level ${P.level} · ${P.rank} · ${fmtMoney(P.money)}</div>
          <div class="statgrid">
            <div><b>${s.kills}</b>Animals hunted</div>
            <div><b>${s.perfect}</b>Perfect pelts</div>
            <div><b>${s.headshots}</b>Headshots</div>
            <div><b>${s.longest}m</b>Longest shot</div>
            <div><b>${P.d.legends.length}/${LEGENDARIES.length}</b>Legendaries</div>
            <div><b>${s.contracts}</b>Bounties done</div>
          </div>
        </div>
        <div class="btns">
          <button class="btn green" data-act="resume">▶ Resume Hunt</button>
          <button class="btn" data-act="map">🗺️ Map</button>
          <button class="btn" data-act="log">📖 Hunting Log</button>
          <button class="btn" data-act="settings">⚙️ Settings</button>
          <button class="btn" data-act="controls">🎮 Controls</button>
        </div>
      </div>`;
    return p;
  }

  _back(title, sub = '') {
    const p = el('div', 'panel');
    p.innerHTML = `<button class="close" data-act="${this.game.state === 'paused' ? 'pause' : 'close'}">✕</button><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}`;
    return p;
  }

  // ------------------------------------------------------------ shop
  _shop() {
    const g = this.game, P = g.progress;
    const p = el('div', 'panel');
    const line = this.deweyLine || pick(TRADER_LINES.greet);
    this.deweyLine = null;
    const tabs = [['weapons', '🔫 Guns'], ['upgrades', '🛠️ Upgrades'], ['gear', '🎒 Gear & Specials']];
    p.innerHTML = `<button class="close" data-act="close">✕</button>
      <h1>Dewey's Jerky Wagon</h1>
      <div class="dewey shopd"><div class="face">🧔</div><div class="say">"${line}"</div><div style="margin-left:auto;font-family:var(--title);font-size:26px;color:var(--wood)">${fmtMoney(P.money)}</div></div>
      <div class="tabs">${tabs.map(([k, n]) => `<button data-act="tab" data-arg="${k}" class="${this.shopTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    const cards = el('div', 'cards');
    if (this.shopTab === 'weapons') {
      for (const id of WEAPON_ORDER) {
        const W = WEAPONS[id];
        const owned = P.d.owned.includes(id);
        const locked = P.level < W.level;
        const tier = P.d.tiers[id] || 0;
        const tp = P.tierPrice(id);
        const c = el('div', 'card' + (owned ? ' owned' : '') + (locked ? ' locked' : ''));
        const bar = (v, max) => `<span><i style="width:${clamp(v / max, 0.05, 1) * 100}%"></i></span>`;
        c.innerHTML = `<div class="ic">${['🎯', '🤠', '💥', '🏹', '✨', '🔭', '🔥'][WEAPON_ORDER.indexOf(id)]}</div>
          <div class="nm">${W.name}</div>
          <div class="ds">${W.desc}</div>
          <div class="statl"><b>Damage</b>${bar(W.dmg * (W.pellets || 1) * (1 + tier * 0.15), 200)}<b>Fire rate</b>${bar(1 / (W.interval + (W.cycle || 0)), 13)}<b>Range</b>${bar(W.range, 650)}<b>Stealth</b>${bar(180 - W.noise, 175)}</div>
          ${owned ? `<div class="meta">Tier: ${WEAPON_TIER_NAMES[tier]}</div><div class="pips">${[1, 2, 3].map((i) => `<i class="${i <= tier ? 'on' : ''}"></i>`).join('')}</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${owned
            ? `<button class="btn small blue" data-act="equip" data-arg="${id}" ${g.weapons.current === id ? 'disabled' : ''}>${g.weapons.current === id ? 'Equipped' : 'Equip'}</button>${tp !== null ? `<button class="btn small" data-act="tier" data-arg="${id}" ${P.money < tp ? 'disabled' : ''}>Upgrade $${tp}</button>` : '<span class="meta">Fully upgraded!</span>'}`
            : locked ? `<button class="btn small gray" disabled>🔒 Level ${W.level}</button>` : `<button class="btn small green" data-act="buyw" data-arg="${id}" ${P.money < W.price ? 'disabled' : ''}>Buy $${W.price}</button>`}
          </div>`;
        cards.appendChild(c);
      }
    } else if (this.shopTab === 'upgrades') {
      for (const [k, U] of Object.entries(UPGRADES)) {
        const cur = P.d.upgrades[k] || 0;
        const max = cur >= U.values.length - 1;
        const needLv = max ? 0 : U.level[cur + 1];
        const price = max ? 0 : U.prices[cur + 1];
        const c = el('div', 'card' + (max ? ' owned' : ''));
        c.innerHTML = `<div class="ic">${U.icon}</div><div class="nm">${U.name}</div><div class="ds">${U.desc}</div>
          <div class="pips">${[1, 2, 3].map((i) => `<i class="${i <= cur ? 'on' : ''}"></i>`).join('')}</div>
          ${max ? '<div class="meta">Maxed out!</div>' : P.level < needLv ? `<button class="btn small gray" disabled>🔒 Level ${needLv}</button>` : `<button class="btn small green" data-act="upg" data-arg="${k}" ${P.money < price ? 'disabled' : ''}>Buy $${price}</button>`}`;
        cards.appendChild(c);
      }
    } else {
      const scope = el('div', 'card' + (P.d.scope ? ' owned' : ''));
      scope.innerHTML = `<div class="ic">🔭</div><div class="nm">Rifle Scope</div><div class="ds">Mounts a 4x scope on Ol' Reliable. Long shots made easy.</div>
        ${P.d.scope ? '<div class="meta">Installed!</div>' : P.level < SCOPE_LEVEL ? `<button class="btn small gray" disabled>🔒 Level ${SCOPE_LEVEL}</button>` : `<button class="btn small green" data-act="scope" ${P.money < SCOPE_PRICE ? 'disabled' : ''}>Buy $${SCOPE_PRICE}</button>`}`;
      cards.appendChild(scope);
      const lucky = el('div', 'card');
      lucky.innerHTML = `<div class="ic">🍀</div><div class="nm">Lucky Charm</div><div class="ds">Watch a short ad and every pelt sells for DOUBLE for 3 minutes!</div>
        ${P.luckyT > 0 ? `<div class="meta">Active: ${Math.ceil(P.luckyT)}s left</div>` : '<button class="btn small blue" data-act="lucky">📺 Watch Ad</button>'}`;
      cards.appendChild(lucky);
      const heal = el('div', 'card');
      heal.innerHTML = `<div class="ic">🩹</div><div class="nm">Dewey's Liniment</div><div class="ds">Smells awful. Heals you right up.</div>
        <button class="btn small green" data-act="heal" ${g.player.health >= g.player.maxHealth ? 'disabled' : ''}>Buy $25</button>`;
      cards.appendChild(heal);
      const jerky = el('div', 'card');
      jerky.innerHTML = `<div class="ic">🥩</div><div class="nm">Famous Jerky</div><div class="ds">Not for sale. Dewey eats it all himself.</div><button class="btn small gray" disabled>Sold out</button>`;
      cards.appendChild(jerky);
    }
    p.appendChild(cards);
    return p;
  }

  // ------------------------------------------------------------ bounty board
  _board() {
    const g = this.game, P = g.progress;
    const p = this._back('Bounty Board', 'Complete bounties for big payouts. Don\'t like one? Swap it for $15.');
    p.classList.add('board');
    const list = el('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-top:8px';
    P.d.contracts.forEach((c, i) => {
      const e = el('div', 'contract' + (c.done ? ' done' : ''));
      e.innerHTML = `<span class="ic">${P.contractIcon(c)}</span><span class="rw">$${c.reward} · ${c.xp} XP</span><b>${P.contractText(c)}</b> — ${c.count}/${c.need}
        <div class="pb"><i style="width:${(c.count / c.need) * 100}%"></i></div>
        ${c.done ? '' : `<div style="margin-top:6px"><button class="btn small" data-act="reroll" data-arg="${i}" ${P.money < 15 ? 'disabled' : ''}>Swap $15</button></div>`}`;
      list.appendChild(e);
    });
    p.appendChild(list);
    const L = P.currentLegendary(), N = P.nextLockedLegendary();
    const leg = el('div', 'dewey');
    leg.style.marginTop = '14px';
    leg.innerHTML = L
      ? `<div class="face">👑</div><div><div class="title" style="font-size:20px;color:var(--red)">WANTED: ${L.name}</div><div class="say">${L.title}. Seen near the ⭐ on your map. Reward: $${L.reward}</div></div>`
      : N ? `<div class="face">🔒</div><div><div class="title" style="font-size:20px">Next legend at Level ${N.level}</div><div class="say">Rumors speak of ${N.name}...</div></div>`
        : '<div class="face">🏆</div><div class="say">You bagged every legend in these woods. Folks will sing about you!</div>';
    p.appendChild(leg);
    return p;
  }

  // ------------------------------------------------------------ death
  _death(arg) {
    const g = this.game;
    const pen = g.progress.deathPenalty();
    const p = el('div', 'panel death');
    p.innerHTML = `<div class="big outlined">${pick(['Mauled!', 'Knocked Out!', 'Down for the Count!'])}</div>
      <div class="sub" style="margin-top:10px;font-size:18px">${arg && arg.by ? `A ${arg.by} got the better of you.` : 'The wilderness won this round.'} Dewey dragged you back to camp.</div>
      ${pen > 0 ? `<div style="font-weight:900;font-size:18px;margin-top:6px">Doc's bill: <span style="color:var(--red)">-${fmtMoney(pen)}</span></div>` : ''}
      <div class="row">
        ${pen > 0 ? '<button class="btn blue" data-act="respawnad">📺 Watch ad — keep your cash</button>' : ''}
        <button class="btn green" data-act="respawn">Back to camp${pen > 0 ? ` (-${fmtMoney(pen)})` : ''}</button>
      </div>`;
    return p;
  }

  // ------------------------------------------------------------ map
  _buildMap() {
    if (this.mapCanvas) return this.mapCanvas;
    const g = this.game, T = g.terrain;
    const N = 256;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(N, N);
    const S = WORLD.size;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = (i / N - 0.5) * S, z = (j / N - 0.5) * S;
        const h = T.heightAt(x, z);
        const k = (j * N + i) * 4;
        let r, gg, b;
        if (h < WORLD.waterY) { const d = clamp(-h / 6, 0, 1); r = 70 - d * 30; gg = 160 - d * 40; b = 210 - d * 20; }
        else {
          const pine = pineMask(x, z), oak = oakMask(x, z), mead = meadowMask(x, z);
          r = 120; gg = 178; b = 70;
          r -= pine * 60; gg -= pine * 50; b -= pine * 25;
          r += mead * 40; gg += mead * 30;
          r -= oak * 20; gg -= oak * 10;
          const hi = clamp((h - 18) / 30, 0, 1);
          r = r + (175 - r) * hi; gg = gg + (170 - gg) * hi; b = b + (160 - b) * hi;
          const path = T.pathAt(x, z);
          if (path > 0.5) { r = 196; gg = 160; b = 110; }
          // hillshade
          const n = T.normalAt(x, z);
          const sh = clamp(0.75 + (n.x * -0.5 + n.z * -0.4 + n.y * 0.5) * 0.5, 0.55, 1.2);
          r *= sh; gg *= sh; b *= sh;
          const edge = Math.hypot(x, z) > WORLD.playRadius;
          if (edge) { r *= 0.55; gg *= 0.55; b *= 0.6; }
        }
        img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.mapCanvas = c;
    return c;
  }

  _map() {
    const g = this.game;
    const p = this._back('Map of the Backwoods');
    const wrap = el('div', 'mapwrap');
    const cv = document.createElement('canvas');
    const N = 720;
    cv.width = cv.height = N;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._buildMap(), 0, 0, N, N);
    const S = WORLD.size;
    const tx = (x) => (x / S + 0.5) * N, tz = (z) => (z / S + 0.5) * N;
    // parchment tint & border ring
    ctx.fillStyle = 'rgba(246,234,208,0.12)'; ctx.fillRect(0, 0, N, N);
    ctx.strokeStyle = 'rgba(80,40,10,0.6)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(N / 2, N / 2, (WORLD.playRadius / S) * N, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    const icon = (x, z, ic, size = 22) => { ctx.font = `${size}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(ic, tx(x), tz(z)); };
    const label = (x, z, t, size = 16) => { ctx.font = `${size}px "Luckiest Guy", Impact`; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#2a1a0e'; ctx.strokeText(t, tx(x), tz(z)); ctx.fillStyle = '#fff6dc'; ctx.fillText(t, tx(x), tz(z)); };
    label(-200, -150, 'Whispering Pines'); label(-170, 220, 'Old Oak Hollow'); label(225, -30, 'Buttercup Meadows');
    label(LAKE.x, LAKE.z, 'Mirror Lake'); label(60, -300, 'Granite Highlands');
    icon(CAMP.x - 8, CAMP.z - 4, '⛺', 28); label(CAMP.x, CAMP.z + 28, "Dewey's Camp", 14);
    for (const s of STANDS) icon(s.x, s.z, '🪜', 16);
    icon(CABIN.x, CABIN.z, '🛖', 22); icon(DOCK.x, DOCK.z, '🛶', 18);
    const L = g.animals.legendary;
    if (L && !L.dead) {
      ctx.fillStyle = 'rgba(255,200,40,0.3)'; ctx.strokeStyle = 'rgba(200,120,0,0.9)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(tx(L.home.x), tz(L.home.z), (45 / S) * N, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      icon(L.home.x, L.home.z, '⭐', 26);
      label(L.home.x, L.home.z + 40, L.legendary.name, 13);
    }
    for (const a of g.animals.list) if (a.dead && !a.harvested) icon(a.pos.x, a.pos.z, '🔪', 14);
    // player arrow
    const P = g.player;
    ctx.save();
    ctx.translate(tx(P.pos.x), tz(P.pos.z));
    ctx.rotate(-P.yaw);
    ctx.fillStyle = '#ff3a2a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(10, 10); ctx.lineTo(0, 5); ctx.lineTo(-10, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // compass rose
    label(N - 34, 34, 'N', 26);
    wrap.appendChild(cv);
    p.appendChild(wrap);
    p.appendChild(el('div', 'legend', '<span>⛺ Camp & Dewey</span><span>🪜 Hunting stand</span><span>⭐ Legendary</span><span>🔪 Unharvested</span><span>🛖 Old cabin</span>'));
    return p;
  }

  // ------------------------------------------------------------ log
  _log() {
    const P = this.game.progress;
    const p = this._back('Hunting Log', 'Every critter you\'ve bagged, and the legends still out there.');
    const grid = el('div', 'log');
    for (const [id, sp] of Object.entries(SPECIES)) {
      const l = P.d.log[id];
      const e = el('div', 'e' + (l ? '' : ' lock'));
      e.innerHTML = `<div class="i">${sp.icon}</div><div class="n">${l ? sp.name : '???'}</div>
        ${l ? `<div>Hunted: ${l.kills} · Harvested: ${l.harvested}</div><div style="color:#c08a10">Best: ${'★'.repeat(l.best) || '-'}</div>` : `<div>Unlocks at Lv ${sp.level}</div>`}`;
      grid.appendChild(e);
    }
    p.appendChild(grid);
    const h = el('h2', '', 'Legendary Animals');
    p.appendChild(h);
    const lg = el('div', 'log');
    for (const L of LEGENDARIES) {
      const got = P.d.legends.includes(L.id);
      const e = el('div', 'e leg' + (got ? '' : ' lock'));
      e.innerHTML = `<div class="i">${got ? '👑' : SPECIES[L.species].icon}</div><div class="n">${L.name}</div><div>${L.title}</div><div>${got ? '✅ Bagged!' : `Level ${L.level}+ · $${L.reward}`}</div>`;
      lg.appendChild(e);
    }
    p.appendChild(lg);
    return p;
  }

  // ------------------------------------------------------------ settings
  _settings() {
    const g = this.game, S = g.progress.d.settings;
    const p = this._back('Settings');
    const s = el('div', 'settings');
    s.innerHTML = `
      <label>Mouse sensitivity</label><input type="range" min="0.2" max="3" step="0.05" value="${S.sens}" data-k="sens">
      <label>Field of view</label><input type="range" min="60" max="95" step="1" value="${S.fov}" data-k="fov">
      <label>Music volume</label><input type="range" min="0" max="1" step="0.05" value="${S.music}" data-k="music">
      <label>Effects volume</label><input type="range" min="0" max="1" step="0.05" value="${S.sfx}" data-k="sfx">
      <label>Invert look</label><select data-k="invertY"><option value="false" ${!S.invertY ? 'selected' : ''}>Off</option><option value="true" ${S.invertY ? 'selected' : ''}>On</option></select>
      <label>Graphics quality</label><select data-k="quality">${['auto', 'low', 'medium', 'high'].map((q) => `<option value="${q}" ${S.quality === q ? 'selected' : ''}>${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select>
      <label>Tutorial hints</label><select data-k="showHints"><option value="true" ${S.showHints ? 'selected' : ''}>On</option><option value="false" ${!S.showHints ? 'selected' : ''}>Off</option></select>`;
    s.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      let v = e.target.value;
      if (k === 'invertY' || k === 'showHints') v = v === 'true';
      else if (k !== 'quality') v = parseFloat(v);
      S[k] = v;
      g.applySettings();
      g.progress.save();
    });
    p.appendChild(s);
    return p;
  }

  _controls() {
    const touch = this.game.input.isTouch;
    const p = this._back('Controls');
    const rows = touch
      ? [['Left stick', 'Move'], ['Drag right side', 'Look'], ['FIRE', 'Shoot (hold to draw bow)'], ['AIM', 'Toggle aim'], ['E', 'Interact / hold to harvest'], ['R', 'Reload'], ['⇄', 'Switch weapon'], ['EYE', 'Hunter Sense'], ['SLOW', 'Focus slow-motion'], ['RUN / ⇩', 'Sprint / crouch']]
      : [['W A S D', 'Move'], ['Mouse', 'Look'], ['Left click', 'Shoot (hold to draw bow)'], ['Right click', 'Aim down sights'], ['Shift', 'Sprint'], ['C / Ctrl', 'Crouch (sneak!)'], ['Space', 'Jump'], ['R', 'Reload'], ['E', 'Interact · hold to harvest'], ['1 – 7 / wheel', 'Switch weapon'], ['V', 'Hunter Sense'], ['Q', 'Focus (slow-motion)'], ['M', 'Map'], ['Esc', 'Pause']];
    const c = el('div', 'controls');
    c.innerHTML = rows.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('');
    p.appendChild(c);
    p.appendChild(el('h2', '', 'Hunting tips'));
    p.appendChild(el('div', 'sub', '🐾 Crouch and move slowly — animals notice running hunters.<br>⭐ Clean one-shot kills and headshots give Perfect pelts.<br>🎯 Match the gun to the game: shotgun for birds, rifle for deer, big guns for bears.<br>🪜 Hunting stands hide your scent. 🔥 Rest at the campfire to pass the night.'));
    return p;
  }
}
