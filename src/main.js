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
import { GAME_TITLE, SPECIES, UPGRADES, TRADER_LINES } from './game/data.js';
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
    this.lastAdT = -1e9;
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
    audio.setMuted(!!SDK.settings.muteAudio);
    SDK.onSettings((s) => audio.setMuted(!!s.muteAudio));
    try { await Promise.race([document.fonts.load('40px "Luckiest Guy"'), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* ignore */ }
    await setP(0.03);

    this.progress = new Progress(this);
    await this.progress.load();
    const S = this.progress.d.settings;
    const params = new URLSearchParams(location.search);
    this.input = new Input(document.getElementById('game'));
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
    this.menus = new Menus(this);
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
    this.state = 'play';
    this._wireInput();
    const L = document.getElementById('loading');
    L.classList.add('fade');
    setTimeout(() => L.remove(), 700);
    this.hud.setCTA(true, this.input.isTouch ? 'Tap to start hunting!' : 'Click to start hunting!');
    if (params.has('autoplay')) { this.input.locked = true; this.hud.setCTA(false); this.started = true; this._firstStart(); }
    this.last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
    window.__game = this;
    window.__ready = true;
  }

  _resize() {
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
      if (this.state === 'play' && !I.locked) I.lock();
    };
    canvas.addEventListener('click', start);
    this.hud.cta.addEventListener('click', start);
    // on touch, a tap anywhere (the control overlay covers the canvas) starts the hunt
    if (I.isTouch) window.addEventListener('touchstart', () => { if (!I.locked && this.state === 'play') start(); }, { passive: true, capture: true });
    I.onLockChange = (locked) => {
      if (locked) {
        this.hud.setCTA(false);
        // a menu was opened while the lock request was still in flight: keep the menu, release the mouse
        if (this.state === 'paused' || this.state === 'menu' || this.state === 'dead') { this.expectUnlock = true; I.unlock(); return; }
        if (this.state === 'play') {
          SDK.gameplayStart();
          if (!this.started) { this.started = true; this._firstStart(); }
        }
      } else if (this.state === 'play' && !this.expectUnlock) {
        this.pause();
      }
      this.expectUnlock = false;
    };
    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'play' && !I.locked) this.hud.setCTA(true, 'Click to continue');
    });
    // flush any pending save when the tab hides or closes (mobile browsers may kill it right after)
    const flush = () => { try { if (this.progress && this.progress.dirty) this.progress._write(); } catch (e) { /* ignore */ } };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play' && this.started) { this.expectUnlock = true; I.unlock(); this.pause(); }
    });
    window.addEventListener('keydown', (e) => {
      // free-look has no browser lock to release, so Esc pauses directly
      if (e.code === 'Escape' && I.freeLook && I.locked && this.state === 'play') { this.expectUnlock = true; I.unlock(); this.pause(); return; }
      if (e.code === 'Escape' && this.menus.isOpen) {
        if (this.state === 'menu') this.closeMenu();
        else if (this.state === 'paused' && this.menus.open !== 'pause') this.menus.show('pause');
      }
      if (e.code === 'KeyM' && this.state === 'play' && I.locked) this.openMenu('map');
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

  // ---------------------------------------------------------------- state changes
  pause() {
    if (this.state !== 'play') return;
    this.state = 'paused';
    this.harvesting = false;
    if (this.progress.dirty) this.progress._write();
    SDK.gameplayStop();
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
    SDK.gameplayStop();
    this.menus.show(name, arg);
    audio.ui('open');
  }

  closeMenu() {
    const wasShop = this.menus.open === 'shop';
    this.menus.hide();
    this.state = 'play';
    this.input.lock();
    if (!this.input.isTouch && !this.input.locked) this.hud.setCTA(true, 'Click to continue');
    if (wasShop) { this.traderTalk = 1.2; this.maybeMidgameAd('shop'); }
  }

  onPlayerDeath(by) {
    this.state = 'dead';
    this.focusActive = false;
    this.harvesting = false;
    this.progress.d.stats.deaths++;
    this.expectUnlock = true;
    this.input.unlock();
    SDK.gameplayStop();
    setTimeout(() => this.menus.show('death', { by: this.lastAttacker }), 900);
  }

  respawn(keepCash) {
    if (!keepCash) {
      const pen = this.progress.deathPenalty();
      if (pen > 0) this.progress.spend(pen);
    }
    this.menus.hide();
    this.player.spawn(4, 9, 0.62);
    this.renderer.params.damage = 0;
    // calm everything down
    for (const a of this.animals.list) { if (a.state === 'charge' || a.state === 'attack' || a.state === 'roar' || a.state === 'retreat') { a.state = 'flee'; a.stateT = 4; a.provoked = false; a.threat.copy(a.pos).add(new THREE.Vector3(1, 0, 1)); } a.awareness = 0; }
    this.state = 'play';
    this.input.lock();
    if (!this.input.isTouch) this.hud.setCTA(true, 'Click to continue');
    if (!keepCash) this.maybeMidgameAd('respawn');
  }

  // ---------------------------------------------------------------- ads
  maybeMidgameAd(reason) {
    if (this.realTime - this.lastAdT < 180 || this.progress.d.stats.playTime < 150) return;
    this.lastAdT = this.realTime;
    const prev = this.state;
    SDK.requestAd('midgame', {
      onStart: () => { audio.setAdMuted(true); this.adPlaying = true; SDK.gameplayStop(); },
      onEnd: () => { audio.setAdMuted(false); this.adPlaying = false; if (this.state === 'play' && this.input.locked) SDK.gameplayStart(); },
    });
  }

  rewardedAd(kind, cb) {
    SDK.requestAd('rewarded', {
      onStart: () => { audio.setAdMuted(true); this.adPlaying = true; },
      onEnd: (ok) => { audio.setAdMuted(false); this.adPlaying = false; if (ok) this.lastAdT = this.realTime; cb(ok); },
    });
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
    } else if (info.dist > 100) this.hud.banner('LONG SHOT!', `${Math.round(info.dist)} meters`, 'combo', 1.8);
    else if (info.headshot && Math.random() < 0.35) this.hud.banner('BULLSEYE!', '', 'combo', 1.2);
    if (this.progress.d.settings.showHints && !this.hintFlags.harvest && this.progress.d.stats.harvested < 2) {
      this.hintFlags.harvest = true;
      setTimeout(() => this.hud.hint(this.input.isTouch ? 'Walk to the 🔪 and <b>hold E</b> to harvest' : 'Walk to the 🔪 and <b>hold E</b> to harvest the pelt', 7), 800);
    }
  }

  onLevelUp(lv, rank, unlocks) {
    this.hud.banner(`LEVEL ${lv}!`, `${rank}${unlocks.length ? ' · ' + unlocks[0] : ''}`, 'level', 3.2);
    for (const u of unlocks) this.hud.feed(`🔓 <span class="m">NEW</span> ${u}`, 6);
    audio.fanfare(true);
    SDK.happytime();
    this.applyUpgrades();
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
    if (avg > 1 / 42) s = Math.max(0.55, s - 0.1);
    else if (avg < 1 / 57 && s < 1) s = Math.min(1, s + 0.05);
    if (s !== r.dynScale) { r.dynScale = s; r.resize(); }
  }

  _frame(rdt, warm) {
    this.realTime += rdt;
    const I = this.input;
    const playing = this.state === 'play' && !this.adPlaying;
    const active = playing && (I.locked || warm);
    // time scale: focus / bullet cam
    if (!this.bulletCam) this.timeScale = damp(this.timeScale, this.focusActive ? 0.32 : 1, 8, rdt);
    const dt = playing ? rdt * this.timeScale : 0;
    this.time += dt;
    globalUniforms.uTime.value += dt;

    if (playing) {
      this.progress.update(rdt);
      if (this.bulletCam) this._updateBulletCam(rdt);
      else this._gameplay(rdt, dt, active);
      this.animals.update(dt, rdt);
      this.props.update(dt, this);
      this._bees(dt);
    }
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
    const showVm = !this.bulletCam && !this.player.dead && this.started;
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
      if (I.wasPressed('Escape') && I.isTouch) { this.pause(); return; }
      if (I.wasPressed('KeyM') && I.isTouch) { this.openMenu('map'); return; }
    }
    // focus drain/refill (real time)
    if (this.focusActive) {
      this.focus -= rdt / this.focusCap;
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
          if (I.wasPressed('KeyE')) this._use(best);
        }
      }
    }
    if (prompt) this.hud.prompt(prompt[0], prompt[1], prompt[2]); else this.hud.prompt(null);
  }

  _use(it) {
    switch (it.id) {
      case 'trader': this.openMenu('shop'); this.traderTalk = 2; break;
      case 'board': this.openMenu('board'); break;
      case 'stand': this.player.enterStand(it.stand); this.hud.hint(this.input.isTouch ? 'Animals rarely look up. Tap <b>E</b> to climb down.' : 'Animals rarely look up. Press <b>E</b> or <b>Space</b> to climb down.', 4); break;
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
    if (r.t >= 3) { this.resting = null; this.restFade = 0; this.maybeMidgameAd('rest'); }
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
    if (s.kills >= 1 && !this.hintFlags.crouch && this._hintT > 40) { this.hintFlags.crouch = true; this.hud.hint(this.input.isTouch ? 'Tap <b>⇩</b> to crouch and sneak' : 'Press <b>C</b> to crouch — sneaking keeps animals calm', 6); }
    else if (s.kills >= 2 && !this.hintFlags.senseH && this._hintT > 80) { this.hintFlags.senseH = true; this.hud.hint(this.input.isTouch ? 'Tap <b>EYE</b> to spot animals' : 'Press <b>V</b> for Hunter Sense to spot animals', 6); }
    else if (s.kills >= 3 && !this.hintFlags.focusH && this._hintT > 120) { this.hintFlags.focusH = true; this.hud.hint(this.input.isTouch ? 'Tap <b>SLOW</b> for slow-motion aiming' : 'Press <b>Q</b> for Focus — slow time for the perfect shot', 6); }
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
