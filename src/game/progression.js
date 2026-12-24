// Economy, XP/levels, contracts, combos, legendaries, compendium and saving.
import { SPECIES, LEGENDARIES, WEAPONS, WEAPON_ORDER, WEAPON_TIER_PRICES, UPGRADES, SCOPE_PRICE, SCOPE_LEVEL, QUALITY_MULT, QUALITY_NAME, rankFor, xpForLevel } from './data.js';
import { SDK } from '../core/sdk.js';
import { audio } from '../audio/audio.js';
import { rand, clamp } from '../core/util.js';

const SAVE_KEY = 'backwoods_bounty_save_v1';

const DEFAULT = () => ({
  v: 1,
  money: 0,
  xp: 0,
  level: 1,
  owned: ['rifle', 'revolver'],
  equipped: 'rifle',
  tiers: {},
  scope: false,
  upgrades: { health: 0, stamina: 0, focus: 0, sense: 0, camo: 0, luck: 0 },
  legends: [],
  stats: { kills: 0, harvested: 0, perfect: 0, headshots: 0, earned: 0, longest: 0, contracts: 0, deaths: 0, playTime: 0 },
  log: {},
  contracts: [],
  contractSeq: 0,
  settings: { sens: 1, fov: 74, invertY: false, quality: 'auto', music: 0.55, sfx: 1, showHints: true, keysPanel: true },
  tutorial: 0,
  firstPlay: Date.now(),
  adcd: {}, // rewarded cooldowns: id -> timestamp when it can be claimed again
  polish: 0, // Pelt Polish: next N pelts are Perfect
  haggle: false, // Haggle: next purchase 50% off
  daily: { last: '', streak: 0 },
});

const dayKey = () => { const t = new Date(); return `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`; };

export class Progress {
  constructor(game) {
    this.game = game;
    this.d = DEFAULT();
    this.saveT = 0;
    this.dirty = false;
    this.combo = { n: 0, t: 0 };
    // running boosts, in seconds (session only; they never stack)
    this.buffs = { lucky: 0, xp: 0, hound: 0, focus: 0, tea: 0, ammo: 0, coat: 0 };
    this.returning = false;
    this._lastJson = null;
  }

  get luckyT() { return this.buffs.lucky; }
  set luckyT(v) { this.buffs.lucky = v; }

  /** getData: called at boot and again only when the CrazyGames auth state changes */
  async load() {
    let raw = null;
    try {
      raw = SDK.getItem(SAVE_KEY);
      if (raw && typeof raw.then === 'function') raw = await raw;
      if (!raw && window.__hotSave) raw = JSON.stringify(window.__hotSave);
    } catch (e) { console.warn('save load failed', e); }
    this.d = DEFAULT();
    this.returning = false;
    if (raw) {
      try {
        const d = JSON.parse(raw);
        if (d && d.v === 1) {
          const def = DEFAULT();
          this.d = { ...def, ...d, upgrades: { ...def.upgrades, ...d.upgrades }, stats: { ...def.stats, ...d.stats }, settings: { ...def.settings, ...d.settings }, daily: { ...def.daily, ...d.daily }, adcd: { ...d.adcd } };
          this.returning = true;
          this._lastJson = raw;
        }
      } catch (e) { console.warn('save parse failed', e); }
    }
    if (!this.d.contracts || this.d.contracts.length < 3) this.refillContracts();
  }

  /** mark progress as changed; it is written (setData) shortly after, or right away with now=true */
  save(now = false) {
    this.dirty = true;
    if (now) this._write();
  }

  _write() {
    this.dirty = false;
    this.saveT = 0;
    let json;
    try { json = JSON.stringify(this.d); } catch (e) { return; }
    if (json === this._lastJson) return; // nothing actually changed: don't call setData
    this._lastJson = json;
    try { SDK.setItem(SAVE_KEY, json); } catch (e) { /* ignore */ }
  }

  update(dt) {
    this.d.stats.playTime += dt;
    this.saveT += dt;
    if (this.dirty && this.saveT > 4) this._write();
    if (this.combo.t > 0) { this.combo.t -= dt; if (this.combo.t <= 0) this.combo.n = 0; }
    for (const k in this.buffs) if (this.buffs[k] > 0) this.buffs[k] = Math.max(0, this.buffs[k] - dt);
  }

  // -------------------------------------------------------------- daily gift (returning players)
  get dailyAvailable() { return this.d.daily.last !== dayKey(); }
  get dailyAmount() { return 50 + this.d.level * 25 + Math.min(6, this.d.daily.streak) * 15; }
  claimDaily(mult = 1) {
    if (!this.dailyAvailable) return 0;
    const y = new Date(Date.now() - 864e5);
    const yKey = `${y.getFullYear()}-${y.getMonth() + 1}-${y.getDate()}`;
    const amt = this.dailyAmount * mult;
    this.d.daily.streak = this.d.daily.last === yKey ? this.d.daily.streak + 1 : 0;
    this.d.daily.last = dayKey();
    this.addMoney(amt);
    this.save(true);
    return amt;
  }

  /** price after a pending Haggle discount */
  priceOf(n) { return this.d.haggle ? Math.ceil(n * 0.5) : n; }
  _purchase(n) {
    if (!this.spend(this.priceOf(n))) return false;
    if (this.d.haggle) { this.d.haggle = false; this.game.hud && this.game.hud.toast('🤝 Haggled! Paid half price'); }
    return true;
  }

  // -------------------------------------------------------------- getters
  get money() { return this.d.money; }
  get level() { return this.d.level; }
  get xp() { return this.d.xp; }
  get xpNeed() { return xpForLevel(this.d.level); }
  get rank() { return rankFor(this.d.level); }
  upgradeValue(k) { return UPGRADES[k].values[this.d.upgrades[k] || 0]; }

  currentLegendary() {
    for (const L of LEGENDARIES) {
      if (this.d.legends.includes(L.id)) continue;
      if (L.level <= this.d.level) return L;
      return null;
    }
    return null;
  }
  nextLockedLegendary() {
    return LEGENDARIES.find((L) => !this.d.legends.includes(L.id) && L.level > this.d.level) || null;
  }

  // -------------------------------------------------------------- economy
  addMoney(n) {
    n = Math.round(n);
    this.d.money += n;
    if (n > 0) this.d.stats.earned += n;
    this._contractEvent('earn', { amount: n });
    this.save();
    this.game.hud && this.game.hud.moneyChanged(n);
  }

  spend(n) {
    if (this.d.money < n) return false;
    this.d.money -= n;
    this.save(true);
    this.game.hud && this.game.hud.moneyChanged(-n);
    return true;
  }

  addXP(n) {
    if (this.buffs.xp > 0) n *= 2;
    n = Math.round(n);
    this.d.xp += n;
    let leveled = false;
    while (this.d.xp >= this.xpNeed) {
      this.d.xp -= this.xpNeed;
      this.d.level++;
      leveled = true;
      this._onLevelUp();
    }
    this.save();
    this.game.hud && this.game.hud.xpChanged(n, leveled);
  }

  _onLevelUp() {
    const lv = this.d.level;
    const unlocks = [];
    for (const [id, W] of Object.entries(WEAPONS)) if (W.level === lv) unlocks.push(`${W.name} for sale`);
    for (const [id, sp] of Object.entries(SPECIES)) if (sp.level === lv) unlocks.push(`${sp.plural} roam the woods`);
    for (const L of LEGENDARIES) if (L.level === lv) unlocks.push(`Legendary: ${L.name}`);
    if (SCOPE_LEVEL === lv) unlocks.push('Rifle scope for sale');
    for (const [k, U] of Object.entries(UPGRADES)) if (U.level.includes(lv)) { unlocks.push(`${U.name} upgrade`); break; }
    this.game.onLevelUp(lv, this.rank, unlocks);
    // top up health on level up
    const P = this.game.player;
    if (P) P.health = P.maxHealth;
  }

  // -------------------------------------------------------------- hunting events
  onKill(a, info) {
    const sp = a.sp;
    const s = this.d.stats;
    s.kills++;
    if (info.headshot) s.headshots++;
    if (info.dist > s.longest) s.longest = Math.round(info.dist);
    const log = this.d.log[a.sid] || (this.d.log[a.sid] = { kills: 0, best: 0, harvested: 0 });
    log.kills++;
    // XP for the kill itself
    let xp = sp.xp * 0.5 + (info.headshot ? 6 : 0) + (info.dist > 60 ? Math.min(30, (info.dist - 60) * 0.3) : 0);
    if (a.legendary) xp = a.legendary.xp * 0.4;
    this.addXP(xp);
    // combo
    this.combo.n++;
    this.combo.t = 4.5;
    const comboNames = ['', '', 'DOUBLE KILL!', 'TRIPLE KILL!', 'QUAD KILL!', 'RAMPAGE!'];
    if (this.combo.n >= 2) {
      const bonus = 15 * this.combo.n;
      this.game.hud.banner(comboNames[Math.min(5, this.combo.n)], `+$${bonus} combo bonus`, 'combo');
      this.addMoney(bonus);
      audio.fanfare(false);
      this._contractEvent('multi', { n: this.combo.n });
    }
    this._contractEvent('kill', { sid: a.sid, weapon: info.weapon, headshot: info.headshot, dist: info.dist, legendary: a.legendary });
    // focus refill
    this.game.addFocus(info.headshot ? 0.35 : 0.2);
    if (a.legendary) {
      this.d.legends.push(a.legendary.id);
      this.save(true);
    }
  }

  onHarvest(a) {
    const sp = a.sp;
    let q = a.quality || 2;
    if (this.d.polish > 0 && !a.legendary) { q = 3; this.d.polish--; }
    let value = sp.value * QUALITY_MULT[q] * this.upgradeValue('luck');
    if (this.luckyT > 0) value *= 2;
    if (a.legendary) value = a.legendary.reward;
    value = Math.max(1, Math.round(value));
    const xp = a.legendary ? a.legendary.xp * 0.6 : sp.xp * (0.5 + 0.25 * (q - 1));
    const s = this.d.stats;
    s.harvested++;
    if (q === 3) s.perfect++;
    const log = this.d.log[a.sid] || (this.d.log[a.sid] = { kills: 0, best: 0, harvested: 0 });
    log.harvested++;
    log.best = Math.max(log.best, q);
    if (a.legendary) {
      const lg = this.d.log['L_' + a.legendary.id] = { kills: 1, best: 3, harvested: 1 };
    }
    this.addMoney(value);
    this.addXP(xp);
    this._contractEvent('harvest', { sid: a.sid, q });
    return { value, xp: Math.round(xp), q, name: a.legendary ? a.legendary.name : sp.name, qName: QUALITY_NAME[q] };
  }

  // -------------------------------------------------------------- contracts
  _available(level) {
    return Object.entries(SPECIES).filter(([, sp]) => sp.level <= level);
  }

  makeContract() {
    const d = this.d;
    const lv = d.level;
    const seq = d.contractSeq++;
    const sp = this._available(lv);
    const have = new Set(d.contracts.map((c) => c.type + (c.sid || '')));
    // tutorial-friendly first contracts
    const intro = [
      { type: 'kill', sid: 'doe', need: 1 },
      { type: 'harvest', need: 2 },
      { type: 'kill', sid: 'rabbit', need: 2 },
      { type: 'headshot', need: 1 },
      { type: 'kill', sid: 'turkey', need: 2 },
    ];
    let c = null;
    if (seq < intro.length) c = { ...intro[seq] };
    for (let tries = 0; !c && tries < 20; tries++) {
      const r = Math.random();
      if (r < 0.38) {
        const [sid, s] = sp[Math.floor(Math.random() * sp.length)];
        if (s.water && Math.random() < 0.5) continue;
        const need = s.size === 'large' ? 1 : s.size === 'medium' ? (Math.random() < 0.5 ? 1 : 2) : Math.round(rand(2, 4));
        c = { type: 'kill', sid, need };
      } else if (r < 0.5) c = { type: 'perfect', need: Math.round(rand(2, 3)) };
      else if (r < 0.6) c = { type: 'headshot', need: Math.round(rand(2, 4)) };
      else if (r < 0.7) {
        const owned = d.owned;
        const w = owned[Math.floor(Math.random() * owned.length)];
        c = { type: 'weapon', weapon: w, need: Math.round(rand(2, 4)) };
      } else if (r < 0.78) c = { type: 'long', dist: [50, 70, 90, 120][Math.min(3, Math.floor(lv / 3))], need: 1 };
      else if (r < 0.88) c = { type: 'harvest', need: Math.round(rand(3, 6)) };
      else if (r < 0.94 && lv >= 2) c = { type: 'multi', need: 1 };
      else c = { type: 'earn', need: Math.round(rand(150, 300) * (1 + lv * 0.35) / 10) * 10 };
      if (c && have.has(c.type + (c.sid || ''))) c = null;
    }
    c.count = 0;
    c.id = seq;
    // reward
    let base = 60 + lv * 14;
    if (c.type === 'kill') base = SPECIES[c.sid].value * c.need * 1.3 + 40 + lv * 8;
    if (c.type === 'perfect') base *= 1.3 * c.need * 0.6;
    if (c.type === 'headshot') base *= 0.7 + c.need * 0.25;
    if (c.type === 'long') base *= 1.4;
    if (c.type === 'multi') base *= 1.6;
    if (c.type === 'earn') base = c.need * 0.35;
    c.reward = Math.round(base / 5) * 5;
    c.xp = Math.round(25 + lv * 8 + c.reward * 0.15);
    return c;
  }

  contractText(c) {
    switch (c.type) {
      case 'kill': { const s = SPECIES[c.sid]; return `Hunt ${c.need} ${c.need > 1 ? s.plural : s.name}`; }
      case 'perfect': return `Harvest ${c.need} Perfect ★★★ pelts`;
      case 'headshot': return `Land ${c.need} headshot kill${c.need > 1 ? 's' : ''}`;
      case 'weapon': return `Hunt ${c.need} animals with ${WEAPONS[c.weapon].name}`;
      case 'long': return `Hunt an animal from ${c.dist}m+`;
      case 'harvest': return `Harvest ${c.need} animals`;
      case 'multi': return 'Get a Double Kill';
      case 'earn': return `Earn $${c.need} from hunting`;
      default: return 'Hunt';
    }
  }

  contractIcon(c) {
    if (c.type === 'kill') return SPECIES[c.sid].icon;
    return { perfect: '⭐', headshot: '🎯', weapon: '🔫', long: '🔭', harvest: '🔪', multi: '💥', earn: '💰' }[c.type] || '📜';
  }

  refillContracts() {
    const d = this.d;
    d.contracts = d.contracts.filter((c) => !c.done);
    while (d.contracts.length < 3) d.contracts.push(this.makeContract());
    this.save();
  }

  _contractEvent(ev, p) {
    const d = this.d;
    let changed = false;
    for (const c of d.contracts) {
      if (c.done) continue;
      let inc = 0;
      if (ev === 'kill') {
        if (c.type === 'kill' && c.sid === p.sid) inc = 1;
        if (c.type === 'headshot' && p.headshot) inc = 1;
        if (c.type === 'weapon' && p.weapon === c.weapon) inc = 1;
        if (c.type === 'long' && p.dist >= c.dist) inc = 1;
      } else if (ev === 'harvest') {
        if (c.type === 'harvest') inc = 1;
        if (c.type === 'perfect' && p.q === 3) inc = 1;
      } else if (ev === 'multi' && c.type === 'multi') inc = 1;
      else if (ev === 'earn' && c.type === 'earn' && p.amount > 0) inc = p.amount;
      if (inc) {
        c.count = Math.min(c.need, c.count + inc);
        changed = true;
        if (c.count >= c.need) this._completeContract(c);
      }
    }
    if (changed) { this.save(); this.game.hud && this.game.hud.contractsChanged(); }
  }

  _completeContract(c) {
    c.done = true;
    this.d.stats.contracts++;
    this.game.onContractDone(c, this.contractText(c));
    // pay out a moment later so the banner reads well
    setTimeout(() => {
      this.addMoney(c.reward);
      this.addXP(c.xp);
      this.refillContracts();
      this.game.hud && this.game.hud.contractsChanged();
    }, 900);
  }

  // -------------------------------------------------------------- shop
  buyWeapon(id) {
    const W = WEAPONS[id];
    if (this.d.owned.includes(id) || this.d.level < W.level) return false;
    if (!this._purchase(W.price)) return false;
    this.d.owned.push(id);
    this.save(true);
    return true;
  }

  buyTier(id) {
    const t = this.d.tiers[id] || 0;
    if (t >= WEAPON_TIER_PRICES.length - 1) return false;
    const price = Math.round(WEAPON_TIER_PRICES[t + 1] * (1 + WEAPON_ORDER.indexOf(id) * 0.25));
    if (!this._purchase(price)) return false;
    this.d.tiers[id] = t + 1;
    this.save(true);
    return true;
  }

  tierPrice(id) {
    const t = this.d.tiers[id] || 0;
    if (t >= WEAPON_TIER_PRICES.length - 1) return null;
    return Math.round(WEAPON_TIER_PRICES[t + 1] * (1 + WEAPON_ORDER.indexOf(id) * 0.25));
  }

  buyUpgrade(k) {
    const U = UPGRADES[k];
    const cur = this.d.upgrades[k] || 0;
    if (cur >= U.values.length - 1) return false;
    if (this.d.level < U.level[cur + 1]) return false;
    if (!this._purchase(U.prices[cur + 1])) return false;
    this.d.upgrades[k] = cur + 1;
    this.save(true);
    return true;
  }

  buyScope() {
    if (this.d.scope || this.d.level < SCOPE_LEVEL) return false;
    if (!this._purchase(SCOPE_PRICE)) return false;
    this.d.scope = true;
    this.save(true);
    return true;
  }

  // -------------------------------------------------------------- death
  deathPenalty() {
    return Math.min(this.d.money, Math.round(this.d.money * 0.1));
  }
}
