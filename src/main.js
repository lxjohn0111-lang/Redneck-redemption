// Backwoods Bounty — bootstrap + main game loop.
import './styles.css';
import * as THREE from 'three';
import { Renderer } from './gfx/renderer.js';
import { globalUniforms } from './gfx/materials.js';
import { Terrain, WORLD, CAMP, LAKE, PONDS, pineMask, oakMask, meadowMask } from './world/terrain.js';
import { Sky } from './world/sky.js';
import { Colliders } from './world/colliders.js';
import { Vegetation } from './world/vegetation.js';
import { GrassField } from './world/grass.js';
import { Water } from './world/water.js';
import { Props, propBlockers, FIRE, VAN } from './world/props.js';
import { Input } from './core/input.js';
import { SDK } from './core/sdk.js';
import { audio } from './audio/audio.js';
import { Effects } from './game/effects.js';
import { Player } from './game/player.js';
import { WeaponSystem } from './game/weapons.js';
import { AnimalManager } from './game/animals.js';
import { Progress } from './game/progression.js';
import { HUD } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { GAME_TITLE, SPECIES, UPGRADES, TRADER_LINES, WEAPONS, LEGENDARIES } from './game/data.js';
import { Rewards, TRIAL_TIME } from './game/boosts.js';
import { clamp, damp, lerp, smoothstep, pick, nextFrame, fmtMoney, wrapAngle, rand } from './core/util.js';

const TIPS = [
  'Crouch (C) to sneak up on skittish deer.',
  'One clean shot = a Perfect pelt. Aim for the head!',
  'Hunter Sense (V) reveals animals nearby.',
  'Focus (Q) slows time for that perfect shot.',
  'Dewey pays top dollar for legendary pelts.',
  'Shotguns for birds, rifles for deer, big iron for bears.',
  'Climb a hunting stand — animals rarely look up!',
];

class Game {
  constructor() {
    this.state = 'loading';
    this.time = 0;
    this.timeScale = 1;
    this.focus = 1;
    this.focusActive = false;
    this.senseActive = false;
    this.senseBlend = 0;
    this.harvesting = false;
    this.harvestT = 0;
    this.harvestTarget = null;
    this.bulletCam = null;
    this.traderTalk = 0;
    this.traderWave = 0;
    this.inCamp = true;
    this.aimAnimal = null;
    this.started = false;
    this.adBusy = false; // a video ad is being requested or is playing: everything waits
    this.trial = null; // { id, t } weapon on loan (rewarded)
    this.titleT = 0;
    this.realTime = 0;
    this.beeSwarm = 0;
    this.restFade = 0;
    this.frameTimes = [];
    this.perfT = 0;
    this.hintFlags = {};
    this.godMode = false;
  }

  // ---------------------------------------------------------------- boot
  async boot() {
    const $fill = document.querySelector('#loading .fill');
    const $tip = document.querySelector('#loading .tip');
    let tipI = Math.floor(Math.random() * TIPS.length);
    $tip.textContent = TIPS[tipI];
    const tipTimer = setInterval(() => { tipI = (tipI + 1) % TIPS.length; $tip.textContent = TIPS[tipI]; }, 3200);
    let shown = 0;
    const setP = async (p) => { shown = Math.max(shown, p); $fill.style.width = `${Math.round(shown * 100)}%`; await nextFrame(); };

    await SDK.init();
    SDK.loadingStart();
    // the CrazyGames mute setting always wins over in-game volume
    audio.setMuted(!!SDK.settings.muteAudio);
    SDK.onSettings((s) => audio.setMuted(!!s.muteAudio));
    try { await Promise.race([document.fonts.load('40px "Luckiest Guy"'), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* ignore */ }
    await setP(0.03);

    this.progress = new Progress(this);
    await this.progress.load();
    const S = this.progress.d.settings;
    const params = new URLSearchParams(location.search);
    this.params = params;
    // CrazyGames device detection decides touch controls when available (touchscreen laptops stay on mouse)
    const dev = SDK.deviceType;
    this.input = new Input(document.getElementById('game'), dev ? dev !== 'desktop' : undefined);
    if (this.input.isTouch) document.body.classList.add('touch');
    let q = params.get('q') || S.quality;
    if (q === 'auto') q = this.input.isTouch ? 'low' : 'medium';
    this.quality = q;

    this.renderer = new Renderer(document.getElementById('game'), q);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(S.fov, innerWidth / innerHeight, 0.1, 2600);
    this.camera.rotation.order = 'YXZ';
    this.renderer.resize();

    this.terrain = new Terrain();
    await this.terrain.generate((p) => setP(0.05 + p * 0.25));
    this.scene.add(this.terrain.mesh);
    this.sky = new Sky(this.scene);
    this.scene.fog = this.sky.fog;
    if (params.get('t')) this.sky.time = parseFloat(params.get('t'));
    this.colliders = new Colliders();
    this.vegetation = new Vegetation(this.scene, this.terrain, this.colliders, q);
    for (const b of propBlockers()) this.vegetation.keepClear(b.x, b.z, b.r);
    await this.vegetation.build((p) => setP(0.3 + p * 0.3));
    this.props = new Props(this.scene, this.terrain, this.colliders);
    this.props.build(this.vegetation);
    await setP(0.64);
    this.grass = new GrassField(this.scene, this.terrain, q);
    this.water = new Water(this.scene, this.terrain, this.sky);
    this.effects = new Effects(this.scene);
    this.muzzle = new THREE.PointLight(0xffb060, 0, 18, 2);
    this.scene.add(this.muzzle);
    this.muzzleT = 0;
    await setP(0.68);

    this.player = new Player(this);
    this.animals = new AnimalManager(this);
    await this.animals.prewarm((p) => setP(0.68 + p * 0.22));
    this.weapons = new WeaponSystem(this);
    this.weapons.owned = [...this.progress.d.owned];
    this.weapons.tiers = { ...this.progress.d.tiers };
    this.weapons.scopeOwned = this.progress.d.scope;
    this.hud = new HUD(this);
    this.rewards = new Rewards(this);
    this.menus = new Menus(this);
    // two in-game banner slots (CrazyGames allows at most 2 per screen): a strip under the menu and,
    // on wide screens, a rectangle beside it. Menus shrink to leave room, so nothing is ever covered.
    this.bannerEls = {};
    for (const id of ['cg-banner', 'cg-banner-side']) {
      const e = document.createElement('div');
      e.id = id;
      e.className = 'cg-ad hidden';
      document.body.appendChild(e);
      this.bannerEls[id] = e;
    }
    SDK.onBannersOff(() => this.syncBanner());
    SDK.onAuth((user) => this._onAuth(user));
    this.weapons.equip(this.weapons.owned.includes(this.progress.d.equipped) ? this.progress.d.equipped : 'rifle', true);
    this.applyUpgrades();
    this.applySettings();

    // spawn at camp, looking over the meadow toward Dewey's wagon
    this.player.spawn(4, 9, 0.62);
    this.animals.initialPopulation();
    this.animals.ensureLegendary();
    await setP(0.93);

    // warm up shaders & first frames
    this._resize();
    window.addEventListener('resize', () => this._resize());
    for (let i = 0; i < 3; i++) { this._frame(1 / 60, true); await nextFrame(); }
    try { this.renderer.gl.compile(this.scene, this.camera); } catch (e) { /* ignore */ }
    await setP(1);
    clearInterval(tipTimer);

    SDK.loadingStop();
    this._wireInput();
    const L = document.getElementById('loading');
    L.classList.add('fade');
    setTimeout(() => L.remove(), 700);
    SDK.reportCompletion((this.progress.d.legends.length / LEGENDARIES.length) * 100);
    this._context();
    if ((this.progress.returning || params.has('title') || window.__showTitle) && !params.has('autoplay')) {
      // returning players land on the main menu
      this.toTitle();
    } else {
      // first-time players land straight in the hunt (one click/tap to grab the mouse)
      this.state = 'play';
      this.hud.setCTA(true, this.input.isTouch ? 'Tap to start hunting!' : 'Click to start hunting!');
    }
    if (params.has('autoplay')) { this.input.locked = true; this.hud.setCTA(false); this.started = true; this._firstStart(); }
    this.last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
    window.__game = this;
    window.__audio = audio;
    window.__ready = true;
  }

  _resize() {
    // UI scales with the window so it stays proportional windowed and fullscreen (1280x720 = 1)
    const ui = this.input.isTouch ? 1 : clamp(Math.min(innerWidth / 1280, innerHeight / 720), 0.86, 2.2);
    document.documentElement.style.setProperty('--ui', ui.toFixed(3));
    if (this.hud) this.hud.layT = 0;
    this.syncBanner();
    this.renderer.resize();
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.weapons.resize(innerWidth / innerHeight);
  }

  _wireInput() {
    const I = this.input;
    const canvas = document.getElementById('game');
    const start = () => {
      audio.init();
      if (this.state === 'play' && !I.locked && !this.adBusy) I.lock();
    };
    canvas.addEventListener('click', start);
    this.hud.cta.addEventListener('click', start);
    // on touch, a tap anywhere (the control overlay covers the canvas) starts the hunt
    if (I.isTouch) window.addEventListener('touchstart', () => { if (!I.locked && this.state === 'play') start(); }, { passive: true, capture: true });
    // iOS can suspend audio when the app is backgrounded: resume it on the next tap
    window.addEventListener('touchend', () => audio.init(), { passive: true });
    I.onLockChange = (locked) => {
      if (locked && this.adBusy) {
        // the lock request (made inside the click) was granted after the ad began: give the mouse back to the ad
        this.expectUnlock = true; I.unlock(); return;
      }
      if (locked) {
        this.hud.setCTA(false);
        // a menu was opened while the lock request was still in flight: keep the menu, release the mouse
        if (this.state !== 'play') { this.expectUnlock = true; I.unlock(); return; }
        if (!this.started) { this.started = true; this._firstStart(); }
      } else if (this.state === 'play' && !this.expectUnlock && !this.adBusy) {
        this.pause();
      }
      this.expectUnlock = false;
    };
    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'play' && !I.locked && !this.adBusy) this.hud.setCTA(true, this.started ? 'Click to continue' : 'Click to start hunting!');
    });
    // flush a pending save when the tab hides or closes (mobile browsers may kill it right after)
    const flush = () => { try { if (this.progress && this.progress.dirty) this.progress._write(); } catch (e) { /* ignore */ } };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play' && this.started && !this.adBusy) { this.expectUnlock = true; I.unlock(); this.pause(); }
    });
    document.addEventListener('fullscreenchange', () => this.syncBanner());
    // Esc is left to the browser (it exits fullscreen / releases the mouse). The pause key is P or Tab.
    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.adBusy) return;
      const k = e.code;
      if (k === 'KeyP' || k === 'Tab') {
        if (this.state === 'play' && this.started && I.locked) { this.expectUnlock = true; I.unlock(); this.pause(); }
        else if (this.state === 'paused') { if (this.menus.open === 'pause') this.resume(); else this.menus.show('pause'); }
        else if (this.state === 'menu' && this.menus.open !== 'trophy') this.closeMenu();
      } else if (k === 'KeyM') {
        if (this.state === 'play' && I.locked && !this.bulletCam) this.openMenu('map');
        else if (this.state === 'menu' && this.menus.open === 'map') this.closeMenu();
      }
    });
  }

  _firstStart() {
    if (this.progress.d.settings.showHints && this.progress.d.stats.kills === 0) {
      this.hud.hint(this.input.isTouch ? '<b>Left stick</b> moves · <b>drag</b> to look' : '<b>WASD</b> to move · <b>Mouse</b> to look · <b>Shift</b> to sprint', 6);
      setTimeout(() => this.hud.banner(GAME_TITLE.toUpperCase(), 'Hunt critters, sell pelts to Dewey, become a legend!', 'legend', 3.6), 300);
    } else {
      this.hud.banner('WELCOME BACK!', `${this.progress.rank} · ${fmtMoney(this.progress.money)}`, 'level', 2.4);
    }
    audio.playTune(0.8);
    audio.musicTimer = 90;
  }

  get senseOn() { return this.senseActive || this.progress.buffs.hound > 0; }
  get senseRange() { return this.progress.buffs.hound > 0 ? Math.max(300, this.senseRadius) : this.senseRadius; }

  // ---------------------------------------------------------------- state changes
  // gameplayStart/Stop are driven by one per-frame check (_syncGameplay), never ad hoc
  pause() {
    if (this.state !== 'play') return;
    this.state = 'paused';
    this.harvesting = false;
    if (this.progress.dirty) this.progress._write();
    this.menus.show('pause');
    this.hud.setCTA(false);
  }

  resume() {
    this.menus.hide();
    this.state = 'play';
    this.input.lock();
    if (!this.input.isTouch && !this.input.locked) this.hud.setCTA(true, 'Click to continue');
  }

  openMenu(name, arg) {
    if (this.state !== 'play') return;
    this.state = 'menu';
    this.harvesting = false;
    this.expectUnlock = true;
    this.input.unlock();
    this.menus.show(name, arg);
    audio.ui('open');
  }

  closeMenu() {
    const wasShop = this.menus.open === 'shop';
    this.menus.hide();
    this.state = 'play';
    this.input.lock();
    if (!this.input.isTouch && !this.input.locked) this.hud.setCTA(true, 'Click to continue');
    if (wasShop) this.traderTalk = 1.2;
  }

  /** main menu (returning players land here; also reachable from the pause menu) */
  toTitle() {
    this.state = 'title';
    this.harvesting = false;
    this.hud.setCTA(false);
    if (this.input.locked) { this.expectUnlock = true; this.input.unlock(); }
    if (this.progress.dirty) this.progress._write();
    this.titleT = 0;
    this.titleYaw0 = this.player.yaw;
    this.menus.show('title');
  }

  playFromTitle() {
    this.menus.hide();
    this.state = 'play';
    audio.init();
    this.input.lock(); // inside the click, so the browser grants the mouse
    if (!this.input.isTouch && !this.input.locked) this.hud.setCTA(true, this.started ? 'Click to continue' : 'Click to start hunting!');
    this.adBreak('start');
  }

  onPlayerDeath(by) {
    this.state = 'dead';
    this.focusActive = false;
    this.harvesting = false;
    this.progress.d.stats.deaths++;
    this.progress.save();
    this.expectUnlock = true;
    this.input.unlock();
    setTimeout(() => this.menus.show('death', { by: this.lastAttacker, title: pick(['Mauled!', 'Knocked Out!', 'Down for the Count!']) }), 900);
  }

  respawn(keepCash) {
    if (this.state !== 'dead') return;
    if (!keepCash) {
      const pen = this.progress.deathPenalty();
      if (pen > 0) this.progress.spend(pen);
    } else this.hud.toast('🚑 Dewey covered the doc\'s bill. Your cash is safe!');
    this.menus.hide();
    this.player.spawn(4, 9, 0.62);
    this.renderer.params.damage = 0;
    // calm everything down
    for (const a of this.animals.list) { if (a.state === 'charge' || a.state === 'attack' || a.state === 'roar' || a.state === 'retreat') { a.state = 'flee'; a.stateT = 4; a.provoked = false; a.threat.copy(a.pos).add(new THREE.Vector3(1, 0, 1)); } a.awareness = 0; }
    this.state = 'play';
    this.input.lock();
    if (!this.input.isTouch && !this.input.locked) this.hud.setCTA(true, 'Click to continue');
    // restarting is a natural break, unless the player just watched a video to keep their cash
    if (!keepCash) this.adBreak('respawn');
  }

  closeTrophy() {
    const doubled = this.menus.arg && this.menus.arg.doubled;
    this.closeMenu();
    if (!doubled) this.adBreak('legend'); // mission complete = natural break (never chained after a rewarded)
  }

  // ---------------------------------------------------------------- ads
  /**
   * Runs one video ad. The game is frozen and the UI blocked from the request until adFinished/adError;
   * audio is muted only once the ad actually starts and restored on adFinished/adError.
   */
  runAd(type, done) {
    if (this.adBusy) { done && done(false); return; }
    this.adBusy = true;
    this.harvesting = false;
    this.focusActive = false;
    this.hud.setAdWait(true, SDK.adPreview
      ? `📺 AD PREVIEW · ${type === 'rewarded' ? 'rewarded video' : 'midgame video'} plays here on CrazyGames`
      : null);
    this.syncBanner();
    SDK.requestAd(type, {
      onStart: () => {
        audio.setAdMuted(true);
        this.hud.adwait.classList.remove('pending');
        if (!this.input.isTouch && (this.input.locked || document.pointerLockElement)) { this.expectUnlock = true; this.input.unlock(); }
      },
      onEnd: (ok) => {
        audio.setAdMuted(false);
        this.adBusy = false;
        if (!document.pointerLockElement && !this.input.isTouch) { this.input.locked = false; this.expectUnlock = false; }
        this.hud.setAdWait(false);
        this.syncBanner();
        if (this.state === 'play' && !this.input.locked && !this.input.isTouch) this.hud.setCTA(true, 'Click to continue');
        try { done && done(ok); } catch (e) { console.error(e); }
      },
    });
  }

  /**
   * Midgame ads only at natural breaks: every finished harvest, starting from the main menu,
   * restarting after a knock-out, waking up after resting, and closing a legendary trophy. Never on
   * navigation buttons and never during the first-hunt tutorial. CrazyGames paces them (adCooldown),
   * so there is no own timer.
   */
  adBreak(reason, then) {
    const s = this.progress.d.stats;
    const tutorial = s.harvested < 2 && s.playTime < 300;
    if (tutorial || this.params.has('autoplay')) { then && then(); return; }
    this.runAd('midgame', () => then && then());
  }

  // ---------------------------------------------------------------- rewarded helpers
  onBoost(B, sub, bought) {
    this.hud.toast(`${B.icon} <b>${B.name}</b> · ${sub}`, 3.4);
    this.hud.banner(`${B.name.toUpperCase()}!`, sub, 'level', 2.2);
    audio.fanfare();
    if (B.buff === 'focus') this.focus = 1;
    if (B.buff === 'tea') this.player.stamina = this.player.maxStamina;
  }

  syncOwned() {
    const own = [...this.progress.d.owned];
    if (this.trial && !own.includes(this.trial.id)) own.push(this.trial.id);
    this.weapons.owned = own;
  }

  startTrial(id) {
    if (!WEAPONS[id] || this.progress.d.owned.includes(id)) return;
    this.trial = { id, t: TRIAL_TIME };
    this.syncOwned();
    this.weapons.ammo[id] = WEAPONS[id].mag;
    this.weapons.equip(id, true);
    this.hud.weaponChanged(this.weapons);
    this.hud.toast(`🔫 <b>${WEAPONS[id].name}</b> on loan from Dewey for 3 minutes!`);
  }

  _tickTrial(rdt) {
    const tr = this.trial;
    if (!tr) return;
    tr.t -= rdt;
    const bought = this.progress.d.owned.includes(tr.id);
    if (tr.t > 0 && !bought) return;
    this.trial = null;
    this.syncOwned();
    if (!bought) {
      if (this.weapons.current === tr.id || this.weapons.next === tr.id) this.weapons.equip(this.weapons.owned.includes('rifle') ? 'rifle' : this.weapons.owned[0], true);
      this.hud.weaponChanged(this.weapons);
      this.hud.hint(`Dewey took his ${WEAPONS[tr.id].name} back. Buy one at the wagon!`, 4);
    }
  }

  critterCall() {
    const P = this.player.pos;
    for (let i = 0; i < 3; i++) this.animals.spawnGroupNear(P.x, P.z, 36, 70);
    audio.call('turkey', P, { vol: 0.4 });
  }

  async _onAuth(user) {
    // signed in on CrazyGames: reload that account's progress (getData only on auth changes)
    await this.progress.load();
    this.applyProgress();
    if (this.menus.open) this.menus.render();
    if (user && user.username) this.hud.toast(`👋 Signed in as <b>${String(user.username).replace(/[<>&"]/g, '')}</b>`);
  }

  applyProgress() {
    const P = this.progress;
    this.syncOwned();
    this.weapons.tiers = { ...P.d.tiers };
    if (this.weapons.scopeOwned !== P.d.scope) { this.weapons.scopeOwned = P.d.scope; this.weapons.rebuildModel('rifle'); }
    if (!this.weapons.owned.includes(this.weapons.current)) this.weapons.equip('rifle', true);
    this.applyUpgrades();
    this.applySettings();
    this.hud.moneyChanged(0);
    this.hud.xpChanged();
    this.hud.contractsChanged();
    this.hud.weaponChanged(this.weapons);
  }

  _context() {
    const P = this.progress;
    SDK.setContext({ level: String(P.level), money: String(P.money), weapon: this.weapons.current || '', legends: String(P.d.legends.length) });
  }

  // ---------------------------------------------------------------- banners (menu screens only)
  /**
   * Banner slots for the current screen: { bottom: {w,h}|null, side: {w,h}|null }. Fixed, standard
   * sizes (so small window changes never throw a loaded banner away), on screens players stay on;
   * never during gameplay, an ad, or the short trophy / knocked-out screens.
   */
  _bannerLayout() {
    const screens = ['title', 'pause', 'shop', 'board', 'boosts', 'log', 'map', 'settings', 'controls'];
    const can = (SDK.available || SDK.adPreview) && !SDK.bannersOff && !this.adBusy
      && !!this.menus.open && screens.includes(this.menus.open);
    if (!can) return { bottom: null, side: null };
    const W = innerWidth, H = innerHeight;
    const fits = (s) => W >= s.w + 24;
    const pickOne = (list) => list.find(fits) || null;
    let bottom = null, side = null;
    // bottom strip (CrazyGames fills it with the best banner that fits)
    if (H >= 560) bottom = pickOne([{ w: 970, h: 90 }, { w: 728, h: 90 }, { w: 468, h: 60 }, { w: 320, h: 50 }]);
    else if (H >= 480) bottom = pickOne([{ w: 728, h: 90 }, { w: 468, h: 60 }, { w: 320, h: 50 }]);
    else if (H >= 380) bottom = pickOne([{ w: 468, h: 60 }, { w: 320, h: 50 }]);
    else if (H >= 260) bottom = pickOne([{ w: 320, h: 50 }]);
    // side rectangle on wide desktop windows (300x600, 160x600, 336x280, 300x250...)
    const sideH = H - (bottom ? bottom.h + 20 : 0) - 32;
    if (!this.input.isTouch && W >= 1120) side = sideH >= 600 ? { w: 336, h: 600 } : sideH >= 280 ? { w: 336, h: 280 } : null;
    return { bottom, side };
  }

  syncBanner() {
    if (!this.bannerEls || !this.menus) return;
    const L = this._bannerLayout();
    const key = JSON.stringify(L) + innerWidth + 'x' + innerHeight;
    if (key === this._bannerKey) return;
    this._bannerKey = key;
    const W = innerWidth, H = innerHeight, root = document.documentElement.style;
    const resB = L.bottom ? L.bottom.h + 20 : 0, resR = L.side ? L.side.w + 32 : 0;
    root.setProperty('--ad-b', resB + 'px');
    root.setProperty('--ad-r', resR + 'px');
    document.body.classList.toggle('ad-bottom', !!L.bottom);
    document.body.classList.toggle('ad-side', !!L.side);
    const place = (id, slot, pos) => {
      const e = this.bannerEls[id];
      if (!slot) { e.classList.add('hidden'); SDK.hideBanner(id); return; }
      const size = slot.w + 'x' + slot.h;
      if (e.dataset.size && e.dataset.size !== size) SDK.clearBanner(id); // a different slot size needs a new banner
      e.dataset.size = size;
      Object.assign(e.style, { width: slot.w + 'px', height: slot.h + 'px' }, pos(slot));
      e.classList.remove('hidden');
      SDK.showBanner(id, { responsive: true, size });
    };
    place('cg-banner', L.bottom, (s) => ({ left: Math.round((W - s.w) / 2) + 'px', top: '', right: '' }));
    place('cg-banner-side', L.side, (s) => ({ right: '16px', left: '', top: Math.max(16, Math.round((H - resB - s.h) / 2)) + 'px' }));
    if (this.menus.open) this.menus.fit();
  }


  // ---------------------------------------------------------------- settings / upgrades
  applySettings() {
    const S = this.progress.d.settings;
    this.player.lookSens = S.sens;
    this.player.invertY = S.invertY;
    this.baseFov = S.fov;
    audio.setVolumes({ music: S.music, sfx: S.sfx });
    const want = S.quality === 'auto' ? (this.input.isTouch ? 'low' : 'medium') : S.quality;
    if (want !== this.quality && this.renderer) {
      this.quality = want;
      this.renderer.setQuality(want);
    }
  }

  applyUpgrades() {
    const P = this.progress;
    const p = this.player;
    const hpFrac = p.health / p.maxHealth;
    p.maxHealth = P.upgradeValue('health');
    p.health = Math.min(p.maxHealth, Math.max(p.health, p.maxHealth * hpFrac));
    p.maxStamina = P.upgradeValue('stamina');
    this.focusCap = P.upgradeValue('focus');
    this.senseRadius = P.upgradeValue('sense');
  }

  addFocus(f) { this.focus = clamp(this.focus + f, 0, 1); }

  // ---------------------------------------------------------------- game events
  onShot(W, hit) {
    if (!this.hintFlags.shot) this.hintFlags.shot = true;
  }

  onKill(a, info) {
    this.progress.onKill(a, info);
    const sp = a.sp;
    const stars = '★'.repeat(a.quality) + '☆'.repeat(3 - a.quality);
    const name = a.legendary ? a.legendary.name : sp.name;
    this.hud.feed(`${sp.icon} ${name} <span class="s">${stars}</span>${info.headshot ? ' · <span class="x">HEADSHOT</span>' : ''} · ${Math.round(info.dist)}m`);
    if (a.legendary) {
      this.hud.banner('LEGENDARY HUNT!', `${a.legendary.name} — ${a.legendary.title}`, 'legend', 4);
      _v.set(a.pos.x, a.pos.y + 1.5, a.pos.z);
      this.effects.confetti(_v, 90);
      audio.fanfare(true);
      audio.stinger('legendary');
      SDK.happytime();
      SDK.reportCompletion((this.progress.d.legends.length / LEGENDARIES.length) * 100);
    } else if (info.dist > 100) this.hud.banner('LONG SHOT!', `${Math.round(info.dist)} meters`, 'combo', 1.8);
    else if (info.headshot && Math.random() < 0.35) this.hud.banner('BULLSEYE!', '', 'combo', 1.2);
    if (this.progress.d.settings.showHints && !this.hintFlags.harvest && this.progress.d.stats.harvested < 2) {
      this.hintFlags.harvest = true;
      setTimeout(() => this.hud.hint(this.input.isTouch ? 'Walk to the 🔪 and <b>hold USE</b> to harvest' : 'Walk to the 🔪 and <b>hold E</b> to harvest the pelt', 7), 800);
    }
  }

  onLevelUp(lv, rank, unlocks) {
    this.hud.banner(`LEVEL ${lv}!`, `${rank}${unlocks.length ? ' · ' + unlocks[0] : ''}`, 'level', 3.2);
    for (const u of unlocks) this.hud.feed(`🔓 <span class="m">NEW</span> ${u}`, 6);
    audio.fanfare(true);
    SDK.happytime();
    this.applyUpgrades();
    this._context();
  }

  onContractDone(c, text) {
    this.hud.banner('BOUNTY COMPLETE!', `${text} · +$${c.reward}`, 'contract', 2.6);
    audio.kaching();
  }

  onAnimalAggro(a) {
    if (a.sp.size === 'large' || a.legendary) {
      this.hud.banner(`${a.legendary ? a.legendary.name.toUpperCase() : a.sp.name.split(' ').pop().toUpperCase()} IS CHARGING!`, 'Stand your ground... or run!', 'danger', 1.6);
      audio.stinger('danger');
    }
    this.lastAttacker = a.legendary ? a.legendary.name : a.sp.name.toLowerCase();
  }

  hitHive(h) {
    h.alive = false;
    h.respawn = 150;
    const m = h.mesh;
    this.effects.puff(m.position, 0xe0a83a, 8, { size: 0.3 });
    this.effects.stars(m.position, 5);
    this.fallingHive = { m, vy: 0, t: 0 };
    this.beeSwarm = 7;
    this.hud.banner('BEES!!!', 'Run! (or jump in the lake)', 'danger', 1.6);
    audio.call('bees', m.position, { vol: 1 });
    this.progress.addMoney(20);
    this.hud.feed('🍯 Wild Honey <span class="m">+$20</span>');
  }

  _syncGameplay() {
    if (document.hidden) return; // tab switches are handled by CrazyGames itself
    const on = this.state === 'play' && this.started && this.input.locked && !this.adBusy && !this.bulletCam && !this.resting && !this.player.dead;
    if (on) SDK.gameplayStart(); else SDK.gameplayStop();
  }

  _titleCam(rdt) {
    const P = this.player;
    this.titleT += rdt;
    P.yaw = this.titleYaw0 + Math.sin(this.titleT * 0.06) * 0.5;
    P.pitch = damp(P.pitch, -0.03 + Math.sin(this.titleT * 0.05) * 0.03, 2, rdt);
    P.bobAmt = 0;
    P.applyCamera(this.camera, rdt, 0);
  }

  startBulletCam(origin, hit, onArrive) {
    const dir = hit.point.clone().sub(origin);
    const dist = dir.length();
    dir.normalize();
    const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.09, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8a640, metalness: 0.8, roughness: 0.25, emissive: 0x332200 }));
    this.scene.add(bullet);
    this.bulletCam = { from: origin.clone(), to: hit.point.clone(), dir, dist, t: 0, dur: clamp(dist / 85, 0.9, 2.1), onArrive, arrived: false, after: 0, bullet, animal: hit.animal, side: Math.random() < 0.5 ? 1 : -1 };
    audio.focusOn();
  }

  _updateBulletCam(rdt) {
    const bc = this.bulletCam;
    const cam = this.camera;
    if (!bc.arrived) {
      bc.t += rdt;
      const f = clamp(bc.t / bc.dur, 0, 1);
      const e = f * f * (3 - 2 * f) * 0.85 + f * 0.15;
      const p = _v.copy(bc.from).lerp(bc.to, e);
      bc.bullet.position.copy(p);
      bc.bullet.lookAt(_v2.copy(p).add(bc.dir));
      bc.bullet.rotateZ(bc.t * 30);
      if (Math.random() < 0.7) this.effects.emit({ x: p.x, y: p.y, z: p.z, life: 0.5, s0: 0.05, s1: 0.2, color: 0xe8e4dc, a: 0.4, cell: 0 });
      const side = _v3.crossVectors(bc.dir, THREE.Object3D.DEFAULT_UP).normalize();
      const orbit = bc.t * 0.6 * bc.side;
      cam.position.copy(p).addScaledVector(bc.dir, -0.7).addScaledVector(side, Math.sin(orbit) * 0.35 + 0.12 * bc.side).add(_v2.set(0, 0.14, 0));
      cam.lookAt(p);
      this.timeScale = 0.02;
      if (f >= 1) {
        bc.arrived = true;
        this.scene.remove(bc.bullet);
        bc.onArrive();
        this.player.shake(0.4);
        bc.camPos = cam.position.clone();
      }
    } else {
      bc.after += rdt;
      this.timeScale = 0.35;
      // hold near the animal as it tumbles
      const a = bc.animal;
      const tgt = _v.set(a.pos.x, a.pos.y + a.model.dims.bodyY * a.scale, a.pos.z);
      cam.position.lerp(_v2.copy(tgt).addScaledVector(bc.dir, -3.2 * Math.max(1, a.scale)).add(_v3.set(0, 1.2, 0)), 1 - Math.exp(-rdt * 2));
      cam.lookAt(tgt);
      if (bc.after > 1.4) {
        this.bulletCam = null;
        this.timeScale = 1;
      }
    }
    cam.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- loop
  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const rdt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this._frame(rdt, false);
    this._perf(rdt);
  }

  _perf(rdt) {
    if (this.state !== 'play') return;
    this.frameTimes.push(rdt);
    this.perfT += rdt;
    if (this.perfT < 2) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    this.perfT = 0;
    const r = this.renderer;
    let s = r.dynScale;
    const floor = r.minDyn;
    if (avg > 1 / 42) {
      // too slow: first trim resolution a little (never below the page's own pixels), then effects
      if (s > floor + 0.001) s = Math.max(floor, s - 0.08);
      else if (this.progress.d.settings.quality === 'auto' && avg > 1 / 36 && this.quality !== 'low') {
        this.quality = this.quality === 'high' ? 'medium' : 'low';
        r.setQuality(this.quality);
        return;
      }
    } else if (avg < 1 / 57 && s < 1) s = Math.min(1, s + 0.05);
    if (s !== r.dynScale) { r.dynScale = s; r.resize(); }
  }

  _frame(rdt, warm) {
    this.realTime += rdt;
    const I = this.input;
    const playing = this.state === 'play' && !this.adBusy;
    const active = playing && (I.locked || warm);
    const title = this.state === 'title' && !this.adBusy;
    // time scale: focus / bullet cam
    if (!this.bulletCam) this.timeScale = damp(this.timeScale, this.focusActive ? 0.32 : 1, 8, rdt);
    // the main menu keeps the world alive behind it (wind, critters, time of day)
    const dt = playing ? rdt * this.timeScale : title ? rdt : 0;
    this.time += dt;
    globalUniforms.uTime.value += dt;

    if (playing) {
      this.progress.update(rdt);
      this._tickTrial(rdt);
      if (this.bulletCam) this._updateBulletCam(rdt);
      else this._gameplay(rdt, dt, active);
      this.animals.update(dt, rdt);
      this.props.update(dt, this);
      this._bees(dt);
    } else if (title) {
      this._titleCam(rdt);
      this.animals.update(dt, rdt);
      this.props.update(dt, this);
    }
    this._syncGameplay();
    // cinematic shots (bullet cam) hide every bit of UI
    const cine = !!this.bulletCam;
    if (cine !== this._cine) { this._cine = cine; document.body.classList.toggle('cine', cine); }
    document.body.classList.toggle('intitle', this.state === 'title');
    this._bannerT = (this._bannerT || 0) - rdt;
    if (this._bannerT <= 0) { this._bannerT = 0.5; this.syncBanner(); }
    // world systems
    const cam = this.camera;
    this.sky.update(dt, cam.position);
    this.vegetation.update(cam.position, rdt, false, this.player.forward);
    this.grass.update(cam.position, this.player.pos);
    this.water.update(dt);
    this.inCamp = Math.hypot(this.player.pos.x - CAMP.x, this.player.pos.z - CAMP.z) < 30;
    this.effects.update(dt, {
      camPos: cam.position, night: this.sky.state.nightT, terrain: this.terrain, fog: this.scene.fog,
      meadowAt: meadowMask, pxScale: (this.renderer.height || innerHeight) * 0.5 / Math.tan((cam.fov * Math.PI) / 360) * Math.min(window.devicePixelRatio, 1.5) * this.renderer.q.scale * this.renderer.dynScale,
    });
    // muzzle light
    if (this.muzzleT > 0) { this.muzzleT -= rdt; this.muzzle.position.copy(cam.position); this.muzzle.intensity = this.muzzleT > 0 ? 30 : 0; }
    // post params
    const rp = this.renderer.params;
    rp.focus = damp(rp.focus, this.focusActive || (this.bulletCam && !this.bulletCam.arrived) ? 1 : 0, 6, rdt);
    this.senseBlend = damp(this.senseBlend, this.senseActive ? 1 : 0, 6, rdt);
    rp.sense = this.senseBlend;
    globalUniforms.uSense.value = this.senseBlend;
    rp.damage = damp(rp.damage, this.player.dead ? 0.9 : this.player.health < this.player.maxHealth * 0.3 ? 0.35 : 0, 2, rdt);
    rp.warm = this.sky.state.goldenT * (1 - this.sky.state.nightT);
    rp.exposure = 1 - this.restFade;
    // sun for god rays
    cam.updateMatrixWorld();
    _v.copy(this.sky.sunDir).multiplyScalar(1000).add(cam.position).project(cam);
    rp.sunUv.set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5);
    const inFront = _v.z < 1 && Math.abs(_v.x) < 1.4 && Math.abs(_v.y) < 1.4;
    rp.sunVis = inFront ? this.sky.daylight * smoothstep(-0.05, 0.1, this.sky.sunDir.y) : 0;
    rp.sunColor.copy(this.sky.state.sun);
    // audio
    audio.setListener(cam.position.x, cam.position.y, cam.position.z, this.player.yaw);
    if (playing) audio.update(rdt, this._audioEnv());
    if (this.hud && !warm) this.hud.update(rdt);
    // render
    this.weapons.syncLights(this.sky, cam);
    const showVm = !this.bulletCam && !this.player.dead && this.started && this.state !== 'title';
    this.renderer.render(this.scene, cam, showVm ? this.weapons.scene : null, this.weapons.cam, this.realTime);
    I.endFrame();
  }

  _audioEnv() {
    const p = this.player.pos;
    const dl = Math.hypot(p.x - LAKE.x, p.z - LAKE.z) - LAKE.r;
    let water = clamp(1 - dl / 50, 0, 1);
    for (const pd of PONDS) water = Math.max(water, clamp(1 - (Math.hypot(p.x - pd.x, p.z - pd.z) - pd.r) / 25, 0, 1));
    const fire = clamp(1 - Math.hypot(p.x - FIRE.x, p.z - FIRE.z) / 22, 0, 1);
    const forest = clamp(pineMask(p.x, p.z) + oakMask(p.x, p.z), 0, 1);
    const combat = this.animals.list.some((a) => a.state === 'charge');
    return { night: this.sky.state.nightT, wind: 0.4 + Math.sin(this.time * 0.07) * 0.3 + clamp((p.y - 15) / 30, 0, 0.4), water, fire, forest, combat };
  }

  _gameplay(rdt, dt, active) {
    const I = this.input, P = this.player, cam = this.camera, ws = this.weapons;
    // look
    if (active && !P.dead) {
      const d = I.lookDelta();
      const fovMul = cam.fov / this.baseFov;
      P.look(d.x, d.y, fovMul * (ws.scopedView ? 0.85 : 1));
      this._lookDelta = d;
    } else this._lookDelta = { x: 0, y: 0 };

    // toggles
    if (active && !P.dead) {
      if (I.wasPressed('KeyV')) {
        this.senseActive = !this.senseActive;
        audio.whoosh(this.senseActive);
        if (this.senseActive && !this.hintFlags.sense) { this.hintFlags.sense = true; }
      }
      if (I.wasPressed('KeyQ') || I.wasPressed('KeyF')) {
        if (this.focusActive) this.focusActive = false;
        else if (this.focus > 0.08) { this.focusActive = true; audio.focusOn(); }
      }
      if (I.wasPressed('KeyP') && I.isTouch) { this.pause(); return; }
      if (I.wasPressed('KeyM') && I.isTouch) { this.openMenu('map'); return; }
      if (I.wasPressed('KeyH') && !I.isTouch) {
        const S = this.progress.d.settings;
        S.keysPanel = S.keysPanel === false;
        this.progress.save();
        this.hud.layT = 0;
        this.hud.toast(S.keysPanel ? '🎮 Controls panel on · <b>H</b> hides it' : '🎮 Controls panel hidden · <b>H</b> shows it', 2.2);
      }
    }
    // focus drain/refill (real time)
    if (this.focusActive) {
      if (!(this.progress.buffs.focus > 0)) this.focus -= rdt / this.focusCap;
      if (this.focus <= 0) { this.focus = 0; this.focusActive = false; audio.whoosh(true); }
    } else this.focus = Math.min(1, this.focus + rdt * 0.012);

    // player
    P.update(rdt * (this.focusActive ? 0.75 : 1), active ? I : NULL_INPUT, { aiming: ws.ads > 0.5, onBounds: () => { if (!this._boundsHint) { this._boundsHint = 3; this.hud.hint('The wilderness ends here, partner. Turn back!', 3); } } });
    if (this._boundsHint > 0) this._boundsHint -= rdt;
    if (P.hurtT > 1.15) this.hud.damageFrom(P.hurtDir);
    // fov
    const W = ws.W;
    const targetFov = lerp(this.baseFov + (P.sprinting ? 6 : 0), W.adsFov * (this.baseFov / 74), ws.ads);
    cam.fov = damp(cam.fov, targetFov, 14, rdt);
    cam.updateProjectionMatrix();
    P.applyCamera(cam, rdt, ws.ads);

    // interactions
    this._interact(rdt, active);

    // weapons
    ws.update(rdt, { input: active ? I : NULL_INPUT, player: P, canAct: active && !P.dead && !this.restFade, look: this._lookDelta });
    // animal under the crosshair (for HUD info)
    this.aimAnimalT = (this.aimAnimalT || 0) - rdt;
    if (this.aimAnimalT <= 0) {
      this.aimAnimalT = 0.1;
      const hit = this.animals.raycast(cam.position, P.forward, 320);
      this.aimAnimal = hit ? hit.animal : null;
      if (hit && !this.hintFlags.aim && this.progress.d.settings.showHints && this.progress.d.stats.kills === 0) {
        this.hintFlags.aim = true;
        this.hud.hint(I.isTouch ? 'Tap <b>AIM</b>, then <b>FIRE</b>!' : '<b>Right-click</b> to aim · <b>Left-click</b> to shoot', 6);
      }
    }
    this.traderTalk = Math.max(0, this.traderTalk - rdt);
    const tr = this.props.trader;
    if (tr) {
      const d = Math.hypot(P.pos.x - tr.x, P.pos.z - tr.z);
      if (d < 9 && !this._greeted) { this._greeted = true; this.traderWave = 2.5; this.traderTalk = 1.5; }
      if (d > 16) this._greeted = false;
      this.traderWave = Math.max(0, this.traderWave - rdt);
    }
    // tutorial pacing
    this._hints(rdt);
    // rest fade
    if (this.resting) this._rest(rdt);
  }

  _interact(rdt, active) {
    const I = this.input, P = this.player;
    let prompt = null;
    // harvesting has priority
    const corpse = !P.stand && !P.dead ? this.animals.harvestable(P.pos) : null;
    if (corpse && active) {
      const big = corpse.sp.size === 'large' ? 2.2 : corpse.sp.size === 'medium' ? 1.5 : 1.0;
      if (I.isDown('KeyE')) {
        this.harvesting = true;
        if (this.harvestTarget !== corpse) { this.harvestTarget = corpse; this.harvestT = 0; audio.whoosh(false); }
        this.harvestT += rdt / (big * (corpse.legendary ? 1.4 : 1));
        if (Math.random() < rdt * 6) this.effects.puff(_v.set(corpse.pos.x, corpse.pos.y + 0.3, corpse.pos.z), 0xd8c8a8, 1, { size: 0.15 });
        prompt = ['Harvesting...', 'E', clamp(this.harvestT, 0, 1)];
        if (this.harvestT >= 1) this._finishHarvest(corpse);
      } else {
        this.harvesting = false;
        this.harvestT = 0;
        this.harvestTarget = null;
        const name = corpse.legendary ? corpse.legendary.name : corpse.sp.name;
        prompt = [`Hold to harvest ${name} ${'★'.repeat(corpse.quality)}`, 'E', null];
      }
    } else {
      this.harvesting = false;
      this.harvestT = 0;
      if (P.stand) prompt = [`Climb down`, 'E', null];
      else if (active) {
        let best = null, bd = 1e9;
        for (const it of this.props.interactables) {
          const d = Math.hypot(P.pos.x - it.x, P.pos.z - it.z);
          if (d < it.r && d < bd) { bd = d; best = it; }
        }
        if (best) {
          prompt = [best.label, 'E', null];
          if (I.wasPressed('KeyE')) { I.consume('KeyE'); this._use(best); }
        }
      }
    }
    if (prompt) this.hud.prompt(prompt[0], prompt[1], prompt[2]); else this.hud.prompt(null);
  }

  _use(it) {
    switch (it.id) {
      case 'trader': this.openMenu('shop'); this.traderTalk = 2; break;
      case 'board': this.openMenu('board'); break;
      case 'stand': this.player.enterStand(it.stand); this.hud.hint(this.input.isTouch ? 'Animals rarely look up. Tap <b>USE</b> to climb down.' : 'Animals rarely look up. Press <b>E</b> or <b>Space</b> to climb down.', 4); break;
      case 'fire': this._startRest(); break;
      default: break;
    }
  }

  _finishHarvest(a) {
    this.harvesting = false;
    this.harvestT = 0;
    this.harvestTarget = null;
    const r = this.progress.onHarvest(a);
    _v.set(a.pos.x, a.pos.y + 0.6, a.pos.z);
    this.effects.coins(_v, 10);
    this.effects.puff(_v, 0xe8dcc0, 10, { size: 0.4 });
    this.effects.stars(_v, 4);
    audio.coins(r.value / 20);
    this.animals.harvest(a);
    this.hud.feed(`🔪 ${r.qName} ${r.name} pelt <span class="m">+${fmtMoney(r.value)}</span> <span class="x">+${r.xp} XP</span>`);
    if (this.progress.d.settings.showHints && this.progress.d.stats.harvested === 1) {
      setTimeout(() => this.hud.hint(this.input.isTouch ? 'Sell at <b>Dewey\'s Wagon</b> 💲 in camp' : 'Spend your cash at <b>Dewey\'s Jerky Wagon</b> 💲 back at camp', 7), 1200);
    }
    // a finished harvest is a natural break: a legendary opens its trophy screen right away (the
    // midgame follows on "Continue"), every other prey goes straight to a midgame break
    if (a.legendary) {
      const L = a.legendary;
      if (this.state === 'play' && !this.player.dead) this.openMenu('trophy', { name: L.name, title: L.title, reward: r.value, doubled: false });
    } else this.adBreak('harvest');
  }

  _startRest() {
    if (this.resting) return;
    const near = this.animals.list.some((a) => a.state === 'charge');
    if (near) { this.hud.hint('Can\'t rest with critters chasing you!', 2.5); return; }
    this.resting = { t: 0, done: false };
    audio.whoosh(false);
  }

  _rest(rdt) {
    const r = this.resting;
    r.t += rdt;
    this.restFade = clamp(r.t < 1 ? r.t : r.t < 2 ? 1 : 3 - r.t, 0, 1);
    if (r.t >= 1 && !r.done) {
      r.done = true;
      // sleep through to morning, or nap until dusk during the day
      const t = this.sky.time;
      const target = this.sky.isNight || t > 0.7 || t < 0.24 ? 0.29 : 0.74;
      this.sky.time = target;
      this.player.health = this.player.maxHealth;
      this.player.stamina = this.player.maxStamina;
      this.focus = 1;
      this.progress.save(true);
      this.hud.banner(target < 0.5 ? 'RISE & SHINE!' : 'EVENING FALLS', 'Rested, healed, and game saved', 'level', 2.2);
    }
    if (r.t >= 3) { this.resting = null; this.restFade = 0; this.adBreak('rest'); }
  }

  _bees(dt) {
    if (this.fallingHive) {
      const f = this.fallingHive;
      f.vy -= 14 * dt; f.m.position.y += f.vy * dt; f.m.rotation.z += dt * 3;
      const gy = this.terrain.heightAt(f.m.position.x, f.m.position.z) + 0.3;
      if (f.m.position.y < gy) { f.m.position.y = gy; this.effects.puff(f.m.position, 0xe0a83a, 6); f.m.visible = false; this.fallingHive = null; }
    }
    if (this.beeSwarm > 0) {
      this.beeSwarm -= dt;
      const P = this.player;
      if (P.inWater > 0.5) this.beeSwarm = Math.min(this.beeSwarm, 0.5);
      for (let i = 0; i < 3; i++) this.effects.emit({ x: P.pos.x + rand(-1.5, 1.5), y: P.pos.y + rand(0.5, 2), z: P.pos.z + rand(-1.5, 1.5), vx: rand(-3, 3), vy: rand(-1, 1), vz: rand(-3, 3), life: 0.4, s0: 0.06, s1: 0.06, color: 0x2a2010, cell: 2 });
      if (Math.random() < dt * 4) audio.call('bees', P.pos, { vol: 0.6 });
      if (Math.random() < dt * 1.2) P.damage(3);
    }
  }

  _hints(rdt) {
    const P = this.progress;
    if (!P.d.settings.showHints) return;
    const s = P.d.stats;
    this._hintT = (this._hintT || 0) + rdt;
    if (s.kills >= 1 && !this.hintFlags.crouch && this._hintT > 40) { this.hintFlags.crouch = true; this.hud.hint(this.input.isTouch ? 'Tap <b>CROUCH</b> to sneak up on animals' : 'Press <b>C</b> to crouch — sneaking keeps animals calm', 6); }
    else if (s.kills >= 2 && !this.hintFlags.senseH && this._hintT > 80) { this.hintFlags.senseH = true; this.hud.hint(this.input.isTouch ? 'Tap <b>SENSE</b> to spot animals' : 'Press <b>V</b> for Hunter Sense to spot animals', 6); }
    else if (s.kills >= 3 && !this.hintFlags.focusH && this._hintT > 120) { this.hintFlags.focusH = true; this.hud.hint(this.input.isTouch ? 'Tap <b>FOCUS</b> for slow-motion aiming' : 'Press <b>Q</b> for Focus — slow time for the perfect shot', 6); }
    else if (s.kills >= 4 && !this.hintFlags.board && this._hintT > 160) { this.hintFlags.board = true; this.hud.hint(this.input.isTouch ? 'Check the <b>Bounty Board</b> at camp' : 'Check the <b>Bounty Board</b> at camp for bonus bounties', 6); }
  }

  muzzleLight(t) { this.muzzleT = t; }
}

const NULL_INPUT = {
  axis: () => ({ x: 0, y: 0 }), isDown: () => false, wasPressed: () => false, fire: false, firePressed: false, aim: false,
  mouse: { wheel: 0 }, isTouch: false, lookDelta: () => ({ x: 0, y: 0 }),
};

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

// When hosted as a hot-reloadable page, carry the save across republishes.
const hot = window.claude && window.claude.hot;
const start = (data) => {
  if (data && data.save) window.__hotSave = data.save;
  const game = new Game();
  try { if (hot && hot.snapshot) hot.snapshot(() => ({ save: game.progress ? game.progress.d : null })); } catch (e) { /* ignore */ }
  game.boot().catch((e) => {
    console.error(e);
    const t = document.querySelector('#loading .tip');
    if (t) t.textContent = 'Oops! Something went wrong loading the woods: ' + (e && e.message);
  });
};
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
