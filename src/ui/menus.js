// Overlay menus: pause, shop (Dewey's Jerky Wagon), bounty board, death, map, log, settings, controls.
import { GAME_TITLE, WEAPONS, WEAPON_ORDER, UPGRADES, SCOPE_PRICE, SCOPE_LEVEL, SPECIES, LEGENDARIES, TRADER_LINES, WEAPON_TIER_NAMES } from '../game/data.js';
import { fmtMoney, pick, clamp } from '../core/util.js';
import { WORLD, LAKE, PONDS, PATHS, CAMP, pineMask, oakMask, meadowMask } from '../world/terrain.js';
import { STANDS, CABIN, DOCK } from '../world/props.js';
import { audio } from '../audio/audio.js';
import { SDK } from '../core/sdk.js';
import { BOOSTS, BOOST_ORDER, VIDEO_ICON, fmtCd, tipAmount, TRIAL_TIME } from '../game/boosts.js';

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
    // live cooldown / boost timers on reward buttons (updated in place so scroll positions stay put)
    setInterval(() => this._tick(), 1000);
  }

  _tick() {
    if (!this.open) return;
    const R = this.game.rewards;
    let rerender = false;
    this.root.querySelectorAll('[data-cd]').forEach((b) => {
      const cd = R.cooldown(b.dataset.cd);
      if (cd <= 0) rerender = true; else b.innerHTML = `${VIDEO_ICON} ${fmtCd(cd)}`;
    });
    this.root.querySelectorAll('[data-live]').forEach((m) => {
      if (!R.active(m.dataset.live)) rerender = true; else m.textContent = R.activeText(m.dataset.live);
    });
    if (rerender) this.render();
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
    this.game.syncBanner && this.game.syncBanner();
  }

  render() {
    const fn = this['_' + this.open];
    const prev = this.root.querySelector('.panel');
    const keep = prev && prev.dataset.screen === this.open ? { top: prev.scrollTop, left: [...prev.querySelectorAll('.cards')].map((c) => c.scrollLeft) } : null;
    this.root.innerHTML = '';
    if (!fn) return;
    const p = fn.call(this, this.arg);
    p.dataset.screen = this.open;
    p.classList.add('scr-' + this.open);
    this.root.appendChild(p);
    if (keep) {
      p.scrollTop = keep.top;
      p.querySelectorAll('.cards').forEach((c, i) => { if (keep.left[i]) c.scrollLeft = keep.left[i]; });
    }
    this.game.syncBanner && this.game.syncBanner();
    this.fit();
  }

  /**
   * One screen, no scrolling: if a panel is still taller than the space beside the banner slots,
   * it is scaled down just enough to fit (the layouts are compact first, so this stays small).
   */
  fit() {
    const p = this.root.querySelector('.panel');
    if (!p) return;
    p.style.setProperty('--fit', 1);
    let f = 1;
    for (let i = 0; i < 4; i++) {
      const need = p.scrollHeight, have = p.clientHeight;
      if (need <= have + 1) break;
      f = Math.max(0.6, f * (have / need) * 0.995);
      p.style.setProperty('--fit', f.toFixed(3));
    }
  }

  /** a rewarded-ad button: clear video icon, cooldown timer after claiming, notice with ad blockers */
  _rw(id, label, arg = '', big = false) {
    const cls = `btn ${big ? '' : 'small '}ad`;
    if (SDK.videosOff) return `<button class="${cls}" disabled title="Video rewards are unavailable right now">${VIDEO_ICON} ${SDK.adblock ? 'Ad blocked' : 'No video'}</button>`;
    const cd = this.game.rewards.cooldown(id);
    if (cd > 0) return `<button class="${cls}" disabled data-cd="${id}" title="Available again soon">${VIDEO_ICON} ${fmtCd(cd)}</button>`;
    return `<button class="${cls}" data-act="rw" data-arg="${id}${arg !== '' ? ':' + arg : ''}" title="Watch a short video ad for this reward">${VIDEO_ICON} ${label}</button>`;
  }

  _rewarded(id, sub) {
    const g = this.game, P = g.progress, R = g.rewards;
    const after = () => { if (this.open) this.render(); };
    if (BOOSTS[id]) { R.watchBoost(id, after); return; }
    switch (id) {
      case 'trial': R.watch('trial', () => g.startTrial(sub), after); break;
      case 'reroll': R.watch('reroll', () => { P.d.contracts[+sub] = P.makeContract(); P.save(true); g.hud.contractsChanged(); g.hud.toast('🔄 Fresh bounty posted!'); audio.kaching(); }, after); break;
      case 'bounty2': R.watch('bounty2', () => { const c = P.d.contracts[+sub]; if (c && !c.done && !c.doubled) { c.reward *= 2; c.doubled = true; } P.save(true); g.hud.contractsChanged(); g.hud.toast('💵 Bounty reward doubled!'); audio.kaching(); }, after); break;
      case 'revive': R.watch('revive', () => g.respawn(true), after); break;
      case 'daily2': R.watch('daily2', () => { const n = P.claimDaily(2); g.hud.banner('DOUBLE GIFT!', `+${fmtMoney(n)} from Dewey`, 'level', 2.2); audio.fanfare(); }, after); break;
      case 'trophy2': R.watch('trophy2', () => { const a = this.arg; if (a && !a.doubled) { a.doubled = true; P.addMoney(a.reward); g.hud.toast(`👑 Trophy reward doubled: +${fmtMoney(a.reward)}`); audio.fanfare(true); } }, after); break;
      default: break;
    }
  }

  _act(act, arg) {
    const g = this.game, P = g.progress;
    switch (act) {
      case 'resume': g.resume(); break;
      case 'close': g.closeMenu(); break;
      case 'pause': this.show('pause'); break;
      case 'title': this.show('title'); break;
      case 'mainmenu': g.toTitle(); break;
      case 'play': g.playFromTitle(); break;
      case 'boosts': this.show('boosts'); break;
      case 'login': SDK.showAuthPrompt(); break;
      case 'daily': { const n = P.claimDaily(1); if (n) { g.hud.banner('DAILY GIFT!', `+${fmtMoney(n)} from Dewey`, 'level', 2); audio.kaching(); } this.render(); break; }
      case 'rw': { const [id, sub] = arg.split(':'); this._rewarded(id, sub); break; }
      case 'rwbuy': if (g.rewards.buy(arg)) { audio.kaching(); this.render(); } else this._poor(); break;
      case 'trophyok': g.closeTrophy(); break;
      case 'map': this.show('map'); break;
      case 'log': this.show('log'); break;
      case 'settings': this.show('settings'); break;
      case 'controls': this.show('controls'); break;
      case 'tab': this.shopTab = arg; this.render(); break;
      case 'buyw': if (P.buyWeapon(arg)) { this._bought(); g.syncOwned(); g.weapons.equip(arg); g.hud.weaponChanged(g.weapons); this.render(); } else this._poor(); break;
      case 'equip': g.weapons.equip(arg); this.render(); break;
      case 'tier': if (P.buyTier(arg)) { this._bought(); g.weapons.tiers = { ...P.d.tiers }; g.hud.weaponChanged(g.weapons); } else this._poor(); break;
      case 'upg': if (P.buyUpgrade(arg)) { this._bought(); g.applyUpgrades(); } else this._poor(); break;
      case 'scope': if (P.buyScope()) { this._bought(); g.weapons.scopeOwned = true; g.weapons.rebuildModel('rifle'); } else this._poor(); break;
      case 'reroll': {
        const i = +arg;
        if (P.spend(15)) { P.d.contracts[i] = P.makeContract(); P.save(true); g.hud.contractsChanged(); this.render(); } else this._poor();
        break;
      }
      case 'respawn': g.respawn(false); break;
      case 'set': break;
      default: break;
    }
  }

  _bought() { audio.kaching(); this._say(pick(TRADER_LINES.buy)); this.game.traderTalk = 1.6; this.render(); }
  _poor() { audio.ui('error'); this._say(pick(TRADER_LINES.poor)); this.render(); }
  _say(line) { this.deweyLine = line; }

  // ------------------------------------------------------------ main menu (returning players)
  _userChip() {
    const u = SDK.user;
    if (u && u.username) {
      const img = u.profilePictureUrl ? `<img src="${String(u.profilePictureUrl).replace(/"/g, '')}" alt="" referrerpolicy="no-referrer">` : '<span class="av">🤠</span>';
      return `<div class="who">${img}<span>${String(u.username).replace(/[<>&"]/g, '')}</span></div>`;
    }
    if (SDK.accountsAvailable) return '<div class="who"><span class="av">🤠</span><span>Guest</span><button class="btn small" data-act="login">Log in</button></div>';
    return '';
  }

  _title() {
    const g = this.game, P = g.progress;
    const p = el('div', 'panel titlep');
    const daily = P.dailyAvailable
      ? `<div class="daily"><span class="gi">🎁</span><div class="dt"><b>Daily gift</b><span>${fmtMoney(P.dailyAmount)}${P.d.daily.streak > 0 ? ` · ${P.d.daily.streak + 1}-day streak!` : ''}</span></div>
          <div class="db"><button class="btn small" data-act="daily">Claim ${fmtMoney(P.dailyAmount)}</button>${this._rw('daily2', `Claim ${fmtMoney(P.dailyAmount * 2)}`)}</div></div>`
      : '';
    p.innerHTML = `
      <div class="tp-head"><div class="logo outlined">${GAME_TITLE.replace(' ', '<br>')}</div>${this._userChip()}</div>
      <div class="sub">Level ${P.level} · ${P.rank} · ${fmtMoney(P.money)} · ${P.d.legends.length}/${LEGENDARIES.length} legends bagged</div>
      <div class="tp-main">
        <button class="btn green play" data-act="play">▶ Play</button>
        ${daily}
      </div>
      <div class="tp-row">
        <button class="btn" data-act="boosts">🚀 Boosts</button>
        <button class="btn" data-act="log">📖 Hunting Log</button>
        <button class="btn" data-act="settings">⚙️ Settings</button>
        <button class="btn" data-act="controls">🎮 Controls</button>
      </div>`;
    return p;
  }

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
          <button class="btn" data-act="boosts">🚀 Boosts</button>
          <button class="btn" data-act="map">🗺️ Map</button>
          <button class="btn" data-act="log">📖 Hunting Log</button>
          <button class="btn" data-act="settings">⚙️ Settings</button>
          <button class="btn" data-act="controls">🎮 Controls</button>
          <button class="btn" data-act="mainmenu">🏠 Main Menu</button>
        </div>
      </div>`;
    return p;
  }

  _back(title, sub = '') {
    const p = el('div', 'panel');
    const st = this.game.state;
    const to = st === 'paused' ? 'pause' : st === 'title' ? 'title' : 'close';
    p.innerHTML = `<button class="close" data-act="${to}" aria-label="Back">✕</button><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}`;
    return p;
  }

  // ------------------------------------------------------------ boosts (rewarded)
  _boostCards() {
    const g = this.game, P = g.progress, R = g.rewards;
    const cards = el('div', 'cards boosts');
    for (const id of BOOST_ORDER) {
      const B = BOOSTS[id];
      const c = el('div', 'card boost' + (R.active(id) ? ' owned' : ''));
      const desc = id === 'cash' ? `Dewey slips you ${fmtMoney(tipAmount(P.level))} of walking-around money.` : B.desc;
      const price = B.price;
      c.innerHTML = `<div class="ic">${B.icon}</div><div class="nm">${B.name}</div><div class="ds">${desc}</div>
        <div class="bb">${R.active(id)
          ? `<div class="meta" data-live="${id}">${R.activeText(id)}</div>`
          : `${this._rw(id, 'Free')}${price !== null ? `<button class="btn small" data-act="rwbuy" data-arg="${id}" ${P.money < price ? 'disabled' : ''}>Buy $${price}</button>` : ''}`}</div>`;
      cards.appendChild(c);
    }
    return cards;
  }

  _adNote() {
    if (!SDK.videosOff) return '';
    return SDK.adblock
      ? '<div class="note">🚫 Video rewards are unavailable because an ad blocker was detected. You can still buy boosts with cash!</div>'
      : '<div class="note">📺 Video rewards are unavailable right now. You can still buy boosts with cash!</div>';
  }

  _boosts() {
    const p = this._back('Boosts', `Watch a short video ${VIDEO_ICON} for a free boost, or pay with cash. Boosts don't stack and recharge after use.`);
    p.insertAdjacentHTML('beforeend', this._adNote());
    p.appendChild(this._boostCards());
    return p;
  }

  // ------------------------------------------------------------ shop
  _shop() {
    const g = this.game, P = g.progress;
    const p = el('div', 'panel');
    const line = this.deweyLine || pick(TRADER_LINES.greet);
    this.deweyLine = null;
    const tabs = [['weapons', '🔫 Guns'], ['upgrades', '🛠️ Upgrades'], ['boosts', '🚀 Boosts'], ['gear', '🎒 Gear']];
    const price = (n) => P.d.haggle ? `<s>$${n}</s> $${P.priceOf(n)}` : `$${n}`;
    p.innerHTML = `<button class="close" data-act="close" aria-label="Close">✕</button>
      <h1>Dewey's Jerky Wagon</h1>
      <div class="dewey shopd"><div class="face">🧔</div><div class="say">"${P.d.haggle ? 'Alright, alright... half price on your next one. Don\'t tell nobody!' : line}"</div><div class="cash">${fmtMoney(P.money)}</div></div>
      <div class="tabs">${tabs.map(([k, n]) => `<button data-act="tab" data-arg="${k}" class="${this.shopTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    if (this.shopTab === 'boosts') {
      p.insertAdjacentHTML('beforeend', this._adNote());
      p.appendChild(this._boostCards());
      return p;
    }
    const cards = el('div', 'cards');
    if (this.shopTab === 'weapons') {
      const trial = g.trial;
      for (const id of WEAPON_ORDER) {
        const W = WEAPONS[id];
        const owned = P.d.owned.includes(id);
        const locked = P.level < W.level;
        const tier = P.d.tiers[id] || 0;
        const tp = P.tierPrice(id);
        const c = el('div', 'card' + (owned ? ' owned' : '') + (locked ? ' locked' : ''));
        const bar = (v, max) => `<span><i style="width:${clamp(v / max, 0.05, 1) * 100}%"></i></span>`;
        const trialing = trial && trial.id === id;
        const tryBtn = !owned && !trialing && !trial ? this._rw('trial', `Try ${TRIAL_TIME / 60} min`, id) : '';
        c.innerHTML = `<div class="ic">${['🎯', '🤠', '💥', '🏹', '✨', '🔭', '🔥'][WEAPON_ORDER.indexOf(id)]}</div>
          <div class="nm">${W.name}</div>
          <div class="ds">${W.desc}</div>
          <div class="statl"><b>Damage</b>${bar(W.dmg * (W.pellets || 1) * (1 + tier * 0.15), 200)}<b>Fire rate</b>${bar(1 / (W.interval + (W.cycle || 0)), 13)}<b>Range</b>${bar(W.range, 650)}<b>Stealth</b>${bar(180 - W.noise, 175)}</div>
          ${owned ? `<div class="meta">Tier: ${WEAPON_TIER_NAMES[tier]}</div><div class="pips">${[1, 2, 3].map((i) => `<i class="${i <= tier ? 'on' : ''}"></i>`).join('')}</div>` : ''}
          ${trialing ? `<div class="meta trialm">🔫 On loan from Dewey · ${fmtCd(trial.t)} left</div>` : ''}
          <div class="bb">
          ${owned
            ? `<button class="btn small blue" data-act="equip" data-arg="${id}" ${g.weapons.current === id ? 'disabled' : ''}>${g.weapons.current === id ? 'Equipped' : 'Equip'}</button>${tp !== null ? `<button class="btn small" data-act="tier" data-arg="${id}" ${P.money < P.priceOf(tp) ? 'disabled' : ''}>Upgrade ${price(tp)}</button>` : '<span class="meta">Fully upgraded!</span>'}`
            : locked ? `<button class="btn small gray" disabled>🔒 Level ${W.level}</button>${tryBtn}` : `<button class="btn small green" data-act="buyw" data-arg="${id}" ${P.money < P.priceOf(W.price) ? 'disabled' : ''}>Buy ${price(W.price)}</button>${tryBtn}`}
          </div>`;
        cards.appendChild(c);
      }
    } else if (this.shopTab === 'upgrades') {
      for (const [k, U] of Object.entries(UPGRADES)) {
        const cur = P.d.upgrades[k] || 0;
        const max = cur >= U.values.length - 1;
        const needLv = max ? 0 : U.level[cur + 1];
        const cost = max ? 0 : U.prices[cur + 1];
        const c = el('div', 'card' + (max ? ' owned' : ''));
        c.innerHTML = `<div class="ic">${U.icon}</div><div class="nm">${U.name}</div><div class="ds">${U.desc}</div>
          <div class="pips">${[1, 2, 3].map((i) => `<i class="${i <= cur ? 'on' : ''}"></i>`).join('')}</div>
          ${max ? '<div class="meta">Maxed out!</div>' : P.level < needLv ? `<button class="btn small gray" disabled>🔒 Level ${needLv}</button>` : `<button class="btn small green" data-act="upg" data-arg="${k}" ${P.money < P.priceOf(cost) ? 'disabled' : ''}>Buy ${price(cost)}</button>`}`;
        cards.appendChild(c);
      }
    } else {
      const scope = el('div', 'card' + (P.d.scope ? ' owned' : ''));
      scope.innerHTML = `<div class="ic">🔭</div><div class="nm">Rifle Scope</div><div class="ds">Mounts a 4x scope on Ol' Reliable. Long shots made easy.</div>
        ${P.d.scope ? '<div class="meta">Installed!</div>' : P.level < SCOPE_LEVEL ? `<button class="btn small gray" disabled>🔒 Level ${SCOPE_LEVEL}</button>` : `<button class="btn small green" data-act="scope" ${P.money < P.priceOf(SCOPE_PRICE) ? 'disabled' : ''}>Buy ${price(SCOPE_PRICE)}</button>`}`;
      cards.appendChild(scope);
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
    const p = this._back('Bounty Board', 'Complete bounties for big payouts. Don\'t like one? Swap it.');
    p.classList.add('board');
    const list = el('div', 'blist');
    P.d.contracts.forEach((c, i) => {
      const e = el('div', 'contract' + (c.done ? ' done' : ''));
      e.innerHTML = `<span class="ic">${P.contractIcon(c)}</span><span class="rw">$${c.reward}${c.doubled ? ' ×2' : ''} · ${c.xp} XP</span><b>${P.contractText(c)}</b> — ${c.count}/${c.need}
        <div class="pb"><i style="width:${(c.count / c.need) * 100}%"></i></div>
        ${c.done ? '' : `<div class="acts"><button class="btn small" data-act="reroll" data-arg="${i}" ${P.money < 15 ? 'disabled' : ''}>Swap $15</button>${this._rw('reroll', 'Swap', i)}${c.doubled ? '' : this._rw('bounty2', 'Double reward', i)}</div>`}`;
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

  // ------------------------------------------------------------ legendary trophy (mission complete)
  _trophy(arg) {
    const P = this.game.progress;
    const p = el('div', 'panel death trophy');
    p.innerHTML = `<div class="big outlined" style="color:var(--gold)">Legend Bagged!</div>
      <div class="tname">👑 ${arg.name}</div>
      <div class="sub" style="margin-top:4px;font-size:18px">${arg.title}</div>
      <div class="treward">Trophy reward: <b>${fmtMoney(arg.reward)}</b>${arg.doubled ? ' <b>×2!</b>' : ''}</div>
      <div class="sub">${P.d.legends.length} of ${LEGENDARIES.length} legends bagged${P.nextLockedLegendary() ? ` · next legend at Level ${P.nextLockedLegendary().level}` : ''}</div>
      <div class="row">
        <button class="btn" data-act="trophyok">Continue hunting</button>
        ${arg.doubled ? '' : this._rw('trophy2', `Double it (+${fmtMoney(arg.reward)})`, '', true)}
      </div>`;
    return p;
  }

  // ------------------------------------------------------------ death
  _death(arg) {
    const g = this.game;
    const pen = g.progress.deathPenalty();
    // the keep-your-cash video is a special offer: not on every knock-out (cooldown hides it)
    const offer = pen > 0 && !SDK.videosOff && g.rewards.cooldown('revive') <= 0;
    const p = el('div', 'panel death');
    p.innerHTML = `<div class="big outlined">${arg && arg.title ? arg.title : 'Knocked Out!'}</div>
      <div class="sub" style="margin-top:10px;font-size:18px">${arg && arg.by ? `A ${arg.by} got the better of you.` : 'The wilderness won this round.'} Dewey dragged you back to camp.</div>
      ${pen > 0 ? `<div style="font-weight:900;font-size:18px;margin-top:6px">Doc's bill: <span style="color:var(--red)">-${fmtMoney(pen)}</span></div>` : ''}
      <div class="row">
        <button class="btn" data-act="respawn">Back to camp${pen > 0 ? ` (-${fmtMoney(pen)})` : ''}</button>
        ${offer ? this._rw('revive', 'Keep your cash', '', true) : ''}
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
    const box = el('div', 'mapbox');
    box.appendChild(wrap);
    box.appendChild(el('div', 'legend', `<h2>Legend</h2><span><i style="color:#ff3a2a">▲</i> You</span><span><i>⛺</i> Camp & Dewey</span><span><i>🪜</i> Hunting stand</span><span><i>⭐</i> Legendary${L && !L.dead ? `: ${L.legendary.name}` : ''}</span><span><i>🔪</i> Unharvested</span><span><i>🛖</i> Old cabin</span><span><i>🛶</i> Dock</span>`));
    p.appendChild(box);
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
      ${g.input.isTouch ? '' : `<label>Controls panel (H)</label><select data-k="keysPanel"><option value="true" ${S.keysPanel !== false ? 'selected' : ''}>On</option><option value="false" ${S.keysPanel === false ? 'selected' : ''}>Off</option></select>`}
      <label>Tutorial hints</label><select data-k="showHints"><option value="true" ${S.showHints ? 'selected' : ''}>On</option><option value="false" ${!S.showHints ? 'selected' : ''}>Off</option></select>`;
    s.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      let v = e.target.value;
      if (k === 'invertY' || k === 'showHints' || k === 'keysPanel') v = v === 'true';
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
      ? [['Left stick', 'Move'], ['Drag the screen', 'Look'], ['FIRE', 'Shoot (hold to draw bow)'], ['AIM', 'Toggle aim'], ['USE', 'Talk / climb · hold to harvest'], ['RELOAD', 'Reload'], ['SWAP', 'Switch weapon'], ['SENSE', 'Hunter Sense'], ['FOCUS', 'Focus slow-motion'], ['RUN · CROUCH', 'Sprint / crouch'], ['PAUSE', 'Pause menu']]
      : [['W A S D', 'Move'], ['Mouse', 'Look'], ['Left click', 'Shoot (hold to draw bow)'], ['Right click', 'Aim down sights'], ['Shift', 'Sprint'], ['C', 'Crouch (sneak!)'], ['Space', 'Jump'], ['R', 'Reload'], ['E', 'Interact · hold to harvest'], ['1 – 7 / wheel', 'Switch weapon'], ['V', 'Hunter Sense'], ['Q', 'Focus (slow-motion)'], ['M', 'Map'], ['H', 'Show / hide the controls panel'], ['P / Tab', 'Pause menu']];
    const c = el('div', 'controls');
    c.innerHTML = rows.map(([k, v]) => `<div class="cr"><kbd>${k}</kbd><span>${v}</span></div>`).join('');
    p.appendChild(c);
    p.appendChild(el('div', 'tips', '<b>Hunting tips</b><span>🐾 Crouch and move slowly — animals notice running hunters.</span><span>⭐ Clean one-shot kills and headshots give Perfect pelts.</span><span>🎯 Shotgun for birds, rifle for deer, big guns for bears.</span><span>🪜 Stands hide your scent · 🔥 rest at the campfire to pass the night.</span>'));
    return p;
  }
}
