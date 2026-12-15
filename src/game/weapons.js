// First-person weapons: viewmodel (arms + gun), poses, recoil, cycling & reload
// animations, hitscan/pellets/arrows, impacts and the bullet cam hook.
import * as THREE from 'three';
import { buildRifle, buildRevolver, buildShotgun, buildLever, buildLMG, buildBow, buildKnife } from '../models/weapons.js';
import { buildHand, buildForearm } from '../models/human.js';
import { characterMaterial } from '../models/rig.js';
import { flashTexture } from '../gfx/materials.js';
import { WEAPONS, WEAPON_ORDER } from './data.js';
import { clamp, damp, lerp, smoothstep, kf, rand } from '../core/util.js';
import { WORLD } from '../world/terrain.js';
import { audio } from '../audio/audio.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = V3(), _v2 = V3(), _v3 = V3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const DEG = Math.PI / 180;

class Spring {
  constructor(k = 160, c = 18) { this.x = 0; this.v = 0; this.k = k; this.c = c; }
  // fixed sub-steps keep the stiff spring stable through long frames (tab hitches, slow GPUs)
  update(dt) {
    const n = Math.min(24, Math.ceil(dt / (1 / 120)));
    const h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) { this.v += (-this.k * this.x - this.c * this.v) * h; this.x += this.v * h; }
    if (!Number.isFinite(this.x) || Math.abs(this.x) > 2) { this.x = 0; this.v = 0; }
    return this.x;
  }
  kick(v) { this.v += v; }
}

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.01, 30);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x666655, 1.3);
    this.dir = new THREE.DirectionalLight(0xffffff, 2.4);
    this.dir.position.set(0.4, 1, 0.3);
    this.scene.add(this.hemi, this.dir);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 3, 2);
    this.flashLight.position.set(0.1, -0.05, -0.8);
    this.scene.add(this.flashLight);
    this.mat = characterMaterial({ rim: 0.22 });
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.models = {};
    this.owned = ['rifle', 'revolver'];
    this.tiers = {};
    this.scopeOwned = false;
    this.current = null;
    this.next = null;
    this.state = 'idle';
    this.t = 0;
    this.ammo = {};
    for (const id of WEAPON_ORDER) this.ammo[id] = WEAPONS[id].mag;
    this.ads = 0;
    this.sprint = 0;
    this.lower = 1;
    this.fireCooldown = 0;
    this.cycleT = 0;
    this.cycling = false;
    this.reloadT = 0;
    this.reloadPhase = null;
    this.insertQueued = 0;
    this.drawT = 0;
    this.bowDraw = 0;
    this.bowNocked = true;
    this.recZ = new Spring(220, 20);
    this.recX = new Spring(180, 16);
    this.recY = new Spring(150, 16);
    this.sway = { x: 0, y: 0, rx: 0, ry: 0 };
    this.harvest = 0;
    this.arrows = [];
    this.stuck = [];
    this.shells = [];
    this.spreadNow = 2;
    this.lastShotT = 0;
    this.bulletCamCD = 0;
    this.moveBlend = 0;

    // arms
    this.forearmR = buildForearm(this.mat);
    this.forearmL = buildForearm(this.mat);
    for (const f of [this.forearmR, this.forearmL]) { f.frustumCulled = false; this.scene.add(f); }

    // muzzle flash sprite
    const fm = new THREE.SpriteMaterial({ map: flashTexture(), color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.flash = new THREE.Sprite(fm);
    this.flash.visible = false;
    this.flash.scale.setScalar(0.25);
    this.flashT = 0;
    this.scene.add(this.flash);

    // shell pool
    const shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.045, 8);
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xd8a640, metalness: 0.8, roughness: 0.3 });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(shellGeo, shellMat);
      m.visible = false; m.frustumCulled = false;
      this.scene.add(m);
      this.shells.push({ m, v: V3(), w: V3(), t: 0 });
    }

    // knife (harvest)
    this.knife = new THREE.Group();
    const kn = buildKnife(this.mat);
    kn.rotation.set(0.3, 0, 0);
    this.knife.add(kn);
    const kh = buildHand('grip', this.mat, 1);
    kh.position.set(0, -0.0, 0.07);
    kh.rotation.set(1.0, 0, 0);
    this.knife.add(kh);
    this.knifeHand = kh;
    this.knife.visible = false;
    this.scene.add(this.knife);

    // world-space arrows (in flight + stuck)
    this.arrowGeo = this._arrowGeo();
    this.arrowMat = characterMaterial({ rim: 0.2 });
  }

  _arrowGeo() {
    const m = buildBow(this.mat);
    const g = m.parts.arrow.children[0].geometry;
    return g;
  }

  // ---------------------------------------------------------------- inventory
  stats(id = this.current) {
    const W = WEAPONS[id];
    const tier = this.tiers[id] || 0;
    const scoped = id === 'sniper' || (id === 'rifle' && this.scopeOwned);
    return {
      ...W,
      id,
      tier,
      dmg: W.dmg * (1 + tier * 0.15),
      reload: W.reload * (1 - tier * 0.1),
      cycle: W.cycle ? W.cycle * (1 - tier * 0.08) : 0,
      spreadHip: W.spreadHip * (1 - tier * 0.14),
      spreadAds: W.spreadAds * (1 - tier * 0.14),
      recoil: W.recoil * (1 - tier * 0.1),
      scoped,
      adsFov: scoped && id === 'rifle' ? W.scopeFov : W.adsFov,
    };
  }

  _model(id) {
    const scoped = id === 'rifle' && this.scopeOwned;
    const key = id + (scoped ? '_s' : '');
    if (this.models[key]) return this.models[key];
    let m;
    switch (id) {
      case 'rifle': m = buildRifle(this.mat, { scoped }); break;
      case 'sniper': m = buildRifle(this.mat, { scoped: true, sniper: true }); break;
      case 'revolver': m = buildRevolver(this.mat); break;
      case 'shotgun': m = buildShotgun(this.mat); break;
      case 'lever': m = buildLever(this.mat); break;
      case 'lmg': m = buildLMG(this.mat); break;
      case 'bow': m = buildBow(this.mat); break;
      default: m = buildRifle(this.mat, {});
    }
    // hands
    const rh = buildHand(m.rh.kind === 'pinch' ? 'pinch' : m.rh.kind, this.mat, 1);
    rh.position.copy(m.rh.p); rh.rotation.set(...m.rh.r);
    const lh = buildHand(m.lh.kind, this.mat, -1);
    lh.position.copy(m.lh.p); lh.rotation.set(...m.lh.r);
    for (const h of [rh, lh]) h.frustumCulled = false;
    m.group.add(rh, lh);
    m.handR = rh; m.handL = lh;
    m.rest = {};
    for (const [k, v] of Object.entries(m.parts)) {
      if (v && v.isObject3D) m.rest[k] = { p: v.position.clone(), r: v.rotation.clone() };
    }
    m.group.visible = false;
    this.root.add(m.group);
    this.models[key] = m;
    return m;
  }

  rebuildModel(id) {
    // after buying a scope, drop the cached unscoped model so it is rebuilt
    const m = this.models[id];
    if (m) { this.root.remove(m.group); delete this.models[id]; }
    if (this.current === id) { this.model = this._model(id); this.model.group.visible = true; }
  }

  get W() { return this.stats(); }

  equip(id, instant = false) {
    if (!this.owned.includes(id)) return;
    if (this.current === id && !this.next) return;
    if (instant || !this.current) {
      if (this.model) this.model.group.visible = false;
      this.current = id;
      this.model = this._model(id);
      this.model.group.visible = true;
      this.state = 'draw';
      this.drawT = 0;
      this.lower = 1;
      this.bowDraw = 0;
      this.cycling = false;
      this.cycleT = 0;
      this._resetParts();
      this.game.hud && this.game.hud.weaponChanged(this);
      return;
    }
    this.next = id;
    this.state = 'holster';
    this.cancelReload();
    audio.swap();
  }

  cycleWeapon(dir) {
    const list = WEAPON_ORDER.filter((w) => this.owned.includes(w));
    if (list.length < 2) return;
    const i = list.indexOf(this.next || this.current);
    this.equip(list[(i + dir + list.length) % list.length]);
  }

  _resetParts() {
    const m = this.model;
    for (const [k, r] of Object.entries(m.rest)) { m.parts[k].position.copy(r.p); m.parts[k].rotation.copy(r.r); }
    if (m.parts.shells) m.parts.shells.visible = false;
    if (m.parts.arrow) m.parts.arrow.visible = this.ammo.bow > 0;
  }

  cancelReload() {
    if (this.state === 'reload') { this.state = 'idle'; this._resetParts(); }
  }

  // ---------------------------------------------------------------- main update
  update(dt, ctx) {
    const { input, player, canAct } = ctx;
    const g = this.game;
    if (!this.model) return;
    const W = this.W;
    this.t += dt;
    this.fireCooldown -= dt;
    this.bulletCamCD -= dt;

    // weapon switching
    if (canAct && !g.harvesting) {
      for (let i = 0; i < WEAPON_ORDER.length; i++) {
        if (input.wasPressed('Digit' + (i + 1))) { const id = WEAPON_ORDER[i]; if (this.owned.includes(id)) this.equip(id); }
      }
      if (input.mouse.wheel) this.cycleWeapon(input.mouse.wheel > 0 ? 1 : -1);
      if (input.wasPressed('Swap') || input.wasPressed('KeyX')) this.cycleWeapon(1);
    }

    // aim / sprint blends
    const aimWanted = canAct && input.aim && !player.sprinting && this.state !== 'holster' && !g.harvesting && this.state !== 'draw';
    const reloadingBlocksAds = this.state === 'reload' && W.reloadMode === 'full';
    const adsTarget = aimWanted && !reloadingBlocksAds ? 1 : 0;
    this.ads = damp(this.ads, adsTarget, W.scoped ? 11 : 13, dt);
    if (Math.abs(this.ads - adsTarget) < 0.002) this.ads = adsTarget;
    this.sprint = damp(this.sprint, player.sprinting && this.state !== 'reload' ? 1 : 0, 8, dt);
    this.harvest = damp(this.harvest, g.harvesting ? 1 : 0, 9, dt);
    this.moveBlend = damp(this.moveBlend, clamp(player.speedNow / 4.6, 0, 1.6), 6, dt);

    // state machine
    switch (this.state) {
      case 'draw':
        this.drawT += dt;
        this.lower = 1 - smoothstep(0, W.type === 'lmg' ? 0.55 : 0.4, this.drawT);
        if (this.drawT === dt) audio.swap();
        if (this.drawT > (W.type === 'lmg' ? 0.55 : 0.4)) { this.state = 'idle'; this.lower = 0; }
        break;
      case 'holster':
        this.lower = Math.min(1, this.lower + dt * 4.5);
        if (this.lower >= 1) { const n = this.next; this.next = null; this.equip(n, true); }
        break;
      case 'reload':
        this._reload(dt, W, input);
        break;
      default:
        break;
    }
    if (this.cycling) this._cycle(dt, W);

    // fire input
    const canFire = canAct && this.state === 'idle' && !this.cycling && this.sprint < 0.4 && !g.harvesting && this.fireCooldown <= 0;
    if (W.type === 'bow') this._bowInput(dt, W, input, canFire, canAct);
    else if (canFire && (W.auto ? input.fire : input.firePressed)) {
      if (this.ammo[this.current] > 0) this.fire(W, ctx);
      else { audio.dryFire(); this.fireCooldown = 0.3; this.startReload(); }
    }
    // reload input / auto reload
    if (canAct && (input.wasPressed('KeyR')) && this.state === 'idle' && !this.cycling) this.startReload();
    if (this.state === 'idle' && !this.cycling && this.ammo[this.current] === 0 && this.fireCooldown < -0.15 && W.type !== 'bow') this.startReload();
    // interrupt single-round reloads by firing
    if (this.state === 'reload' && W.reloadMode === 'round' && input.firePressed && this.ammo[this.current] > 0 && this.reloadPhase === 'insert') {
      this.reloadPhase = 'end'; this.reloadT = 0;
    }
    // sprinting cancels nothing, but if sprinting during idle we lower slightly

    this._pose(dt, W, ctx);
    this._updateFx(dt);
    this._updateArrows(dt);

    // spread for crosshair
    const moveSpread = clamp(player.speedNow / 5, 0, 1.6) * (1 - this.ads * 0.8) * 2.2;
    const air = player.onGround ? 0 : 3;
    const base = lerp(W.spreadHip, W.spreadAds, this.ads);
    const crouch = player.crouch > 0.5 ? 0.7 : 1;
    const focus = g.focusActive ? 0.25 : 1;
    this.spreadNow = (base + moveSpread + air + this.recentShot()) * crouch * focus;
  }

  recentShot() { return Math.max(0, 1 - (this.t - this.lastShotT) * 4) * 1.4; }

  get scopedView() { return this.W.scoped && this.ads > 0.86 && this.state !== 'reload' && !this.cycling; }

  // ---------------------------------------------------------------- firing
  fire(W, ctx) {
    const g = this.game, player = ctx.player;
    // Bottomless Bag boost: no ammo used (the bow still nocks each arrow by hand)
    if (!(g.progress.buffs.ammo > 0) || W.type === 'bow') this.ammo[this.current]--;
    this.fireCooldown = W.interval;
    this.lastShotT = this.t;
    const cam = g.camera;
    const origin = cam.position.clone();
    const fwd = player.forward.clone();
    const pellets = W.pellets || 1;
    let anyHit = null;
    const pelletHits = [];
    for (let i = 0; i < pellets; i++) {
      const spreadDeg = pellets > 1 ? W.spreadAds * (this.ads > 0.5 ? 1 : 1.4) + this.spreadNow * 0.3 : this.spreadNow;
      const dir = this._spreadDir(fwd, cam, spreadDeg);
      const hit = this.trace(origin, dir, W.range);
      pelletHits.push({ dir, hit });
    }
    // bullet cam: on a long-range kill shot (or any legendary kill)
    const first = pelletHits[0];
    if (W.bulletCam && pellets === 1 && first.hit && first.hit.kind === 'animal' && this.bulletCamCD <= 0) {
      const a = first.hit.animal;
      const dmg = g.animals.computeDamage(a, W, first.hit.part, first.hit.t);
      const kills = !a.dead && dmg >= a.hp;
      if (kills && ((first.hit.t > 45 && Math.random() < 0.55) || (a.legendary && first.hit.t > 12) || first.hit.t > 110)) {
        this.bulletCamCD = 12;
        g.startBulletCam(origin, first.hit, () => this._applyHit(first.hit, first.dir, W));
        this._afterShot(W, ctx, origin, fwd, null);
        return;
      }
    }
    for (const ph of pelletHits) {
      if (ph.hit) {
        const r = this._applyHit(ph.hit, ph.dir, W, pellets > 1);
        if (r && !anyHit) anyHit = r;
      }
      if (W.tracer && (Math.random() < 0.5)) this._tracer(ph.dir, ph.hit ? ph.hit.t : W.range);
    }
    this._afterShot(W, ctx, origin, fwd, anyHit);
  }

  _afterShot(W, ctx, origin, fwd, hit) {
    const g = this.game, player = ctx.player;
    audio.shot(W.model === 'sniper' ? 'sniper' : W.model);
    g.animals.noiseEvent(player.pos, W.noise, true);
    const adsMul = this.ads > 0.5 ? 0.55 : 1;
    const crouchMul = player.crouch > 0.5 ? 0.75 : 1;
    player.addRecoil(W.recoil * 0.0105 * adsMul * crouchMul, rand(-1, 1) * W.recoil * 0.0035 * adsMul);
    player.shake(W.recoil * 0.035);
    this.recZ.kick(W.kick * 9);
    this.recX.kick(W.recoil * 0.9 * (this.ads > 0.5 ? 0.6 : 1));
    this.recY.kick(rand(-1, 1) * W.recoil * 0.3);
    this._muzzleFlash(W);
    // world muzzle smoke
    _v.set(0, 0, 0);
    this.model.muzzle.getWorldPosition(_v);
    const wp = this._vmToWorld(_v, _v2);
    g.effects.smoke(wp, fwd, W.type === 'lmg' ? 1 : 3);
    if (W.type === 'lmg') this._ejectShell();
    // start action cycle
    if (W.type === 'bolt' || W.type === 'lever') {
      if (this.ammo[this.current] > 0 || true) { this.cycling = true; this.cycleT = 0; }
    } else if (W.type === 'revolver') {
      this.cycling = true; this.cycleT = 0;
    } else if (W.type === 'break') {
      const hs = this.model.parts.hammers;
      const i = this.ammo[this.current];
      if (hs && hs[i]) hs[i].rotation.x = 0;
    }
    g.onShot(W, hit);
  }

  _spreadDir(fwd, cam, deg) {
    const r = Math.sqrt(Math.random()) * deg * DEG * 0.5;
    const a = Math.random() * Math.PI * 2;
    _v.set(Math.cos(a) * Math.tan(r), Math.sin(a) * Math.tan(r), -1).normalize();
    return _v.applyQuaternion(cam.quaternion).clone();
  }

  _vmToWorld(vmPos, out) {
    // vm camera sits at the origin looking down -z; map onto the world camera
    const cam = this.game.camera;
    return out.copy(vmPos).applyQuaternion(cam.quaternion).add(cam.position);
  }

  _tracer(dir, dist) {
    _v.set(0, 0, 0);
    this.model.muzzle.getWorldPosition(_v);
    const from = this._vmToWorld(_v, V3());
    const to = this.game.camera.position.clone().addScaledVector(dir, Math.min(dist, 400));
    this.game.effects.tracer(from, to);
  }

  /** world trace against animals, hives, colliders, terrain and water */
  trace(o, d, maxT, opts = {}) {
    const g = this.game;
    let best = null;
    if (!opts.noAnimals) {
      const a = g.animals.raycast(o, d, maxT);
      if (a) { best = { kind: 'animal', ...a }; maxT = a.t; }
    }
    // hives
    for (const h of g.props.hives) {
      if (!h.alive) continue;
      _v.set(h.x - o.x, h.y - o.y, h.z - o.z);
      const b = _v.dot(d);
      if (b < 0 || b > maxT) continue;
      const c = _v.lengthSq() - b * b;
      if (c < h.r * h.r) {
        const t = b - Math.sqrt(h.r * h.r - c);
        if (t < maxT) { maxT = t; best = { kind: 'hive', hive: h, t, point: o.clone().addScaledVector(d, t), normal: d.clone().negate() }; }
      }
    }
    const ch = g.colliders.raycast(o, d, maxT, (c) => !(c.data && c.data.trader));
    if (ch && ch.t < maxT) { maxT = ch.t; best = { kind: 'collider', ...ch }; }
    const tt = this._traceTerrain(o, d, maxT);
    if (tt < maxT) {
      const p = o.clone().addScaledVector(d, tt);
      // water surface check
      best = { kind: 'terrain', t: tt, point: p, normal: g.terrain.normalAt ? g.terrain.normalAt(p.x, p.z) : V3(0, 1, 0) };
      maxT = tt;
    }
    if (d.y < -0.001) {
      const tw = (WORLD.waterY - o.y) / d.y;
      if (tw > 0 && tw < maxT) {
        const px = o.x + d.x * tw, pz = o.z + d.z * tw;
        if (g.terrain.heightAt(px, pz) < WORLD.waterY - 0.02) best = { kind: 'water', t: tw, point: V3(px, WORLD.waterY, pz), normal: V3(0, 1, 0) };
      }
    }
    return best;
  }

  _traceTerrain(o, d, maxT) {
    const T = this.game.terrain;
    let t = 0.2, prev = 0, step = 0.4;
    while (t < maxT + step) {
      const tc = Math.min(t, maxT);
      const x = o.x + d.x * tc, y = o.y + d.y * tc, z = o.z + d.z * tc;
      if (y < T.heightAt(x, z)) {
        let lo = prev, hi = tc;
        for (let i = 0; i < 8; i++) {
          const m = (lo + hi) / 2;
          if (o.y + d.y * m < T.heightAt(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
        }
        return hi;
      }
      if (tc >= maxT) break;
      prev = tc;
      t += step;
      step = Math.min(3, step * 1.1 + 0.02);
    }
    return Infinity;
  }

  _applyHit(hit, dir, W, pellet = false, arrowDmg = 1) {
    const g = this.game;
    const fx = g.effects;
    switch (hit.kind) {
      case 'animal': {
        const res = g.animals.applyHit(hit.animal, { W, part: hit.part, point: hit.point, dir, dist: hit.t, pellet, mul: arrowDmg });
        return res;
      }
      case 'hive':
        g.hitHive(hit.hive);
        return null;
      case 'collider': {
        const ty = hit.collider.type;
        if (ty === 'rock') { fx.rock(hit.point, hit.normal); if (!pellet) audio.click(4000, 0.25, 0.04, hit.point); }
        else if (ty === 'metal') { fx.rock(hit.point, hit.normal); audio.click(5200, 0.4, 0.06, hit.point); }
        else if (ty === 'cloth') fx.puff(hit.point, 0xd8d0b8, 3, { size: 0.15 });
        else if (ty === 'flesh') fx.stars(hit.point, 3);
        else fx.wood(hit.point, hit.normal);
        return null;
      }
      case 'water':
        fx.splash(hit.point);
        return null;
      case 'terrain':
      default:
        fx.dirt(hit.point, hit.normal || V3(0, 1, 0));
        return null;
    }
  }

  // ---------------------------------------------------------------- bow
  _bowInput(dt, W, input, canFire, canAct) {
    const m = this.model;
    const nocked = this.ammo.bow > 0 && this.state === 'idle';
    if (canFire && nocked && input.fire) {
      if (this.bowDraw === 0) audio.bowDraw();
      this.bowDraw = Math.min(1, this.bowDraw + dt / W.draw);
    } else if (this.bowDraw > 0 && (!input.fire || !canAct)) {
      if (this.bowDraw > 0.25 && canAct && nocked) this._releaseArrow(W);
      this.bowDraw = 0;
    }
    if (this.sprint > 0.5) this.bowDraw = damp(this.bowDraw, 0, 10, dt);
    // string + limb flex
    const p = m.parts;
    const flex = this.bowDraw;
    p.limbs[0].rotation.x = -flex * 0.22;
    p.limbs[1].rotation.x = flex * 0.22;
    const DRAW = 0.27; // draw length in viewmodel space (hand stops short of the camera)
    const nockZ = 0.0 + flex * (DRAW + 0.015);
    p.arrow.position.z = m.rest.arrow.p.z + flex * DRAW;
    const nock = V3(-0.012, 0.05, nockZ + 0.02);
    const tips = [p.tipTop.clone(), p.tipBot.clone()];
    // rotate tips with limb flex (approx around limb pivots)
    tips[0].z += flex * 0.07; tips[0].y -= flex * 0.03;
    tips[1].z += flex * 0.07; tips[1].y += flex * 0.03;
    for (let i = 0; i < 2; i++) {
      const s = p.strings[i];
      const a = tips[i], b = nock;
      s.position.copy(a).add(b).multiplyScalar(0.5);
      s.scale.set(1, a.distanceTo(b), 1);
      _v.copy(b).sub(a).normalize();
      s.quaternion.setFromUnitVectors(V3(0, 1, 0), _v);
    }
    // right hand follows the string
    m.handR.position.set(m.rh.p.x + flex * 0.006, m.rh.p.y, m.rh.p.z + flex * DRAW);
  }

  _releaseArrow(W) {
    const g = this.game;
    const power = 0.35 + this.bowDraw * 0.65;
    this.ammo.bow = 0;
    this.lastShotT = this.t;
    this.model.parts.arrow.visible = false;
    audio.bowRelease();
    g.animals.noiseEvent(g.player.pos, W.noise, false);
    const cam = g.camera;
    const dir = this._spreadDir(g.player.forward, cam, this.spreadNow * (1.2 - this.bowDraw * 0.5));
    const mesh = new THREE.Mesh(this.arrowGeo, this.arrowMat);
    mesh.position.copy(cam.position).addScaledVector(dir, 0.4);
    g.scene.add(mesh);
    this.arrows.push({ mesh, pos: mesh.position.clone(), vel: dir.multiplyScalar(W.arrowSpeed * power), power, life: 6, W });
    this.recZ.kick(-1.2);
    this.game.player.addRecoil(0.006, 0);
    this.startReload();
    g.onShot(W, null);
  }

  _updateArrows(dt) {
    const g = this.game;
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.life -= dt;
      a.vel.y -= 9.8 * 0.55 * dt;
      const step = a.vel.length() * dt;
      _v.copy(a.vel).normalize();
      const hit = this.trace(a.pos, _v.clone(), step + 0.05);
      if (hit) {
        const dir = _v.clone();
        this._applyHit(hit, dir, a.W, false, a.power);
        audio.arrowHit(hit.point, hit.kind === 'animal');
        if (hit.kind === 'terrain' || hit.kind === 'collider') {
          a.mesh.position.copy(hit.point).addScaledVector(dir, 0.15);
          a.mesh.lookAt(_v2.copy(a.mesh.position).sub(dir));
          this.stuck.push({ mesh: a.mesh, t: 25 });
        } else g.scene.remove(a.mesh);
        this.arrows.splice(i, 1);
        continue;
      }
      a.pos.addScaledVector(a.vel, dt);
      a.mesh.position.copy(a.pos);
      a.mesh.lookAt(_v2.copy(a.pos).sub(a.vel));
      if (a.life <= 0) { g.scene.remove(a.mesh); this.arrows.splice(i, 1); }
    }
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i];
      s.t -= dt;
      if (s.t <= 0) { g.scene.remove(s.mesh); this.stuck.splice(i, 1); }
    }
  }

  // ---------------------------------------------------------------- action cycling
  _cycle(dt, W) {
    const m = this.model, p = m.parts;
    const dur = W.cycle || 0.3;
    const prev = this.cycleT;
    this.cycleT += dt;
    const f = this.cycleT / dur;
    if (W.type === 'bolt' && p.bolt) {
      const up = kf(f, [[0, 0], [0.18, 1], [0.78, 1], [0.95, 0]]);
      const back = kf(f, [[0.18, 0], [0.4, 1], [0.55, 1], [0.78, 0]]);
      p.bolt.rotation.z = up * 1.15;
      p.bolt.position.z = m.rest.bolt.p.z + back * 0.075;
      if (prev / dur < 0.18 && f >= 0.18) audio.boltUp();
      if (prev / dur < 0.4 && f >= 0.4) { audio.boltBack(); if (this.ammo[this.current] >= 0) this._ejectShell(); }
      if (prev / dur < 0.7 && f >= 0.7) audio.boltFwd();
    } else if (W.type === 'lever' && p.lever) {
      const l = kf(f, [[0, 0], [0.4, 1], [0.55, 1], [0.95, 0]]);
      p.lever.rotation.x = l * 0.95;
      p.hammer.rotation.x = -Math.min(1, l * 2) * 0.6;
      if (prev / dur < 0.05 && f >= 0.05) audio.leverAction();
      if (prev / dur < 0.4 && f >= 0.4) this._ejectShell();
    } else if (W.type === 'revolver' && p.cyl) {
      const h = kf(f, [[0, 0], [0.5, 1], [1, 0]]);
      p.hammer.rotation.x = h * 0.5;
      p.cyl.rotation.z = m.rest.cyl.r.z + (Math.PI / 3) * smoothstep(0.2, 0.9, f) + (this.cylRot || 0);
      if (f >= 1) this.cylRot = (this.cylRot || 0) + Math.PI / 3;
      if (prev / dur < 0.5 && f >= 0.5) audio.hammer();
    }
    if (f >= 1) {
      this.cycling = false;
      this._resetPartsKeepCyl();
    }
  }

  _resetPartsKeepCyl() {
    const m = this.model;
    for (const [k, r] of Object.entries(m.rest)) {
      if (k === 'cyl') continue;
      m.parts[k].position.copy(r.p); m.parts[k].rotation.copy(r.r);
    }
    if (m.parts.arrow) m.parts.arrow.visible = this.ammo.bow > 0;
  }

  // ---------------------------------------------------------------- reload
  startReload() {
    const W = this.W;
    const id = this.current;
    if (this.ammo[id] >= W.mag || this.state !== 'idle' || this.cycling) return;
    this.state = 'reload';
    this.reloadT = 0;
    this.reloadPhase = W.reloadMode === 'round' ? 'start' : 'full';
    if (W.type === 'bow') this.reloadPhase = 'nock';
    this.bowDraw = 0;
  }

  _reload(dt, W, input) {
    const m = this.model, p = m.parts, id = this.current;
    const prev = this.reloadT;
    this.reloadT += dt;
    const crossed = (x) => prev < x && this.reloadT >= x;
    if (this.reloadPhase === 'nock') {
      if (this.reloadT > W.reload * 0.5) p.arrow.visible = true;
      p.arrow.position.y = m.rest.arrow.p.y - (1 - smoothstep(0.2 * W.reload, W.reload, this.reloadT)) * 0.12;
      if (this.reloadT >= W.reload) { this.ammo.bow = 1; this.state = 'idle'; p.arrow.position.copy(m.rest.arrow.p); }
      return;
    }
    if (this.reloadPhase === 'start') {
      const f = this.reloadT / (W.reloadStart || 0.3);
      if (W.type === 'bolt') {
        p.bolt.rotation.z = kf(f, [[0, 0], [0.45, 1]]) * 1.15;
        p.bolt.position.z = m.rest.bolt.p.z + kf(f, [[0.45, 0], [1, 1]]) * 0.075;
        if (crossed(0.05)) audio.boltUp();
        if (crossed((W.reloadStart || 0.3) * 0.6)) audio.boltBack();
      } else if (W.type === 'lever') {
        // loading gate on the side; no lever motion
      }
      if (f >= 1) { this.reloadPhase = 'insert'; this.reloadT = 0; }
      return;
    }
    if (this.reloadPhase === 'insert') {
      if (crossed(W.reload * 0.55)) {
        this.ammo[id] = Math.min(W.mag, this.ammo[id] + 1);
        audio.insertRound();
      }
      if (this.reloadT >= W.reload) {
        this.reloadT = 0;
        if (this.ammo[id] >= W.mag) this.reloadPhase = 'end';
      }
      return;
    }
    if (this.reloadPhase === 'end') {
      const f = this.reloadT / (W.reloadEnd || 0.3);
      if (W.type === 'bolt') {
        p.bolt.position.z = m.rest.bolt.p.z + kf(f, [[0, 1], [0.5, 0]]) * 0.075;
        p.bolt.rotation.z = kf(f, [[0.5, 1], [1, 0]]) * 1.15;
        if (crossed(0.02)) audio.boltFwd();
      } else if (W.type === 'lever' && crossed(0.02)) {
        this.cycling = true; this.cycleT = 0;
      }
      if (f >= 1) { this.state = 'idle'; this._resetPartsKeepCyl(); }
      return;
    }
    // full reloads
    const T = W.reload;
    const f = this.reloadT / T;
    if (W.type === 'revolver') {
      p.cyl.position.x = m.rest.cyl.p.x - kf(f, [[0.08, 0], [0.2, 1], [0.8, 1], [0.92, 0]]) * 0.028;
      p.cyl.rotation.z = m.rest.cyl.r.z + f * 14;
      if (crossed(T * 0.15)) audio.click(1500, 0.4, 0.05);
      if (crossed(T * 0.3)) audio.cylinderSpin();
      for (let i = 0; i < 6; i++) if (crossed(T * (0.38 + i * 0.065))) audio.insertRound();
      if (crossed(T * 0.9)) { audio.click(1800, 0.45, 0.05); }
    } else if (W.type === 'break') {
      p.barrels.rotation.x = -kf(f, [[0.05, 0], [0.18, 1], [0.8, 1], [0.92, 0]]) * 0.55;
      p.shells.visible = f > 0.35 && f < 0.82;
      if (p.shells.visible) {
        const sf = smoothstep(0.35, 0.65, f);
        p.shells.position.set(0, -0.06 * (1 - sf) + 0.012, -0.065 - 0.04 * (1 - sf));
        p.shells.rotation.x = -0.55 + (1 - sf) * 0.4;
      }
      if (crossed(T * 0.1)) { audio.breakOpen(); this._ejectShell(); this._ejectShell(); }
      if (crossed(T * 0.65)) audio.insertRound();
      if (crossed(T * 0.88)) { audio.breakOpen(); for (const h of p.hammers) h.rotation.x = 0; }
    } else if (W.type === 'lmg') {
      p.belt.visible = !(f > 0.25 && f < 0.6);
      if (crossed(T * 0.18)) audio.magOut();
      if (crossed(T * 0.62)) audio.magIn();
      if (crossed(T * 0.85)) audio.boltBack();
    }
    if (f >= 1) {
      this.ammo[id] = W.mag;
      this.state = 'idle';
      this._resetPartsKeepCyl();
      if (p.belt) p.belt.visible = true;
    }
  }

  // ---------------------------------------------------------------- pose
  _pose(dt, W, ctx) {
    const m = this.model, player = ctx.player;
    const ads = smoothstep(0, 1, this.ads);
    const sprint = smoothstep(0, 1, this.sprint) * (1 - ads);
    const look = ctx.look || { x: 0, y: 0 };
    // sway lags behind look motion
    const s = this.sway;
    const k = 1 - ads * 0.85;
    s.x = damp(s.x, clamp(-look.x * 0.00035, -0.04, 0.04) * k, 10, dt);
    s.y = damp(s.y, clamp(look.y * 0.00035, -0.04, 0.04) * k, 10, dt);
    s.rx = damp(s.rx, clamp(look.y * 0.0012, -0.1, 0.1) * k, 9, dt);
    s.ry = damp(s.ry, clamp(look.x * 0.0012, -0.12, 0.12) * k, 9, dt);
    const rz = this.recZ.update(dt), rx = this.recX.update(dt), ry = this.recY.update(dt);

    const hip = m.hip;
    const adsP = _v.set(m.adsX || 0, -m.sightY, m.adsZ);
    const pos = _v2.copy(hip).lerp(adsP, ads);
    let rotX = 0, rotY = 0.035 * (1 - ads), rotZ = 0;
    // idle breathing
    const T = this.t;
    const breathe = (1 - ads * 0.9);
    pos.y += Math.sin(T * 1.6) * 0.004 * breathe;
    pos.x += Math.sin(T * 0.8) * 0.002 * breathe;
    rotX += Math.sin(T * 1.6 + 0.6) * 0.006 * breathe;
    // walk bob: figure-of-eight that trails the head's step cycle slightly (the arms carry inertia)
    const p = player.bobPhase - 0.08;
    const bob = player.bobAmt * (1 - ads * 0.9);
    const side = Math.sin(p * Math.PI), dip = -Math.cos(p * Math.PI * 2);
    pos.x += side * 0.011 * bob;
    pos.y += dip * 0.008 * bob;
    rotZ += side * 0.016 * bob;
    rotY += side * 0.01 * bob;
    rotX += dip * 0.008 * bob;
    // movement inertia: strafing tilts the gun, starting/stopping nudges it back/forward, falling lifts it
    const lv = player.localVel || { f: 0, s: 0 };
    const k2 = 1 - ads * 0.85;
    pos.x -= clamp(lv.s * 0.0022, -0.012, 0.012) * k2;
    rotZ -= clamp(lv.s * 0.008, -0.04, 0.04) * k2;
    pos.z += clamp(lv.f * 0.0016, -0.012, 0.014) * k2 * (1 - sprint);
    if (!player.onGround) pos.y += clamp(-player.vel.y * 0.003, -0.02, 0.025) * k2;
    // sprint pose: canted and lowered, pumping with the arms on every step
    pos.x += -0.05 * sprint; pos.y += -0.05 * sprint; pos.z += 0.04 * sprint;
    rotX += -0.28 * sprint; rotY += 0.55 * sprint; rotZ += 0.35 * sprint;
    pos.y += dip * 0.016 * sprint * player.bobAmt;
    pos.x += side * 0.02 * sprint * player.bobAmt;
    rotX += dip * 0.05 * sprint * player.bobAmt;
    rotY += side * 0.07 * sprint * player.bobAmt;
    // crouch tilt
    rotZ += player.crouch * 0.04 * (1 - ads);
    // landing
    pos.y -= player.land * 0.04;
    // lower / holster / harvest
    const lower = Math.max(smoothstep(0, 1, this.lower), this.harvest);
    pos.y -= lower * 0.32; pos.z += lower * 0.05; rotX -= lower * 0.9;
    // reload gestures
    if (this.state === 'reload') {
      const f = clamp(this.reloadT / Math.max(0.1, W.reload), 0, 1);
      if (W.reloadMode === 'round') {
        const tilt = this.reloadPhase === 'insert' ? 1 : this.reloadPhase === 'start' ? clamp(this.reloadT / 0.2, 0, 1) : 1 - clamp(this.reloadT / 0.25, 0, 1);
        rotZ += 0.45 * tilt; rotX += 0.12 * tilt; pos.x -= 0.03 * tilt; pos.y += 0.02 * tilt;
        if (this.reloadPhase === 'insert') pos.y -= Math.sin(f * Math.PI) * 0.012;
      } else if (W.type === 'revolver') {
        const tl = kf(f, [[0.05, 0], [0.2, 1], [0.85, 1], [0.97, 0]]);
        rotX += 0.75 * tl; rotZ += 0.5 * tl; pos.x -= 0.06 * tl; pos.y += 0.03 * tl;
      } else if (W.type === 'break') {
        const tl = kf(f, [[0.05, 0], [0.2, 1], [0.85, 1], [0.97, 0]]);
        rotX += 0.25 * tl; rotZ += 0.3 * tl; pos.y += 0.02 * tl;
      } else if (W.type === 'lmg') {
        const tl = kf(f, [[0.05, 0], [0.2, 1], [0.85, 1], [0.97, 0]]);
        rotZ += 0.55 * tl; rotX += 0.15 * tl; pos.y += 0.02 * tl; pos.x -= 0.03 * tl;
      } else if (W.type === 'bow') {
        rotZ += Math.sin(f * Math.PI) * 0.15;
      }
    }
    if (this.cycling && (W.type === 'bolt' || W.type === 'lever')) {
      const f = this.cycleT / (W.cycle || 0.3);
      const c = Math.sin(clamp(f, 0, 1) * Math.PI);
      rotZ += c * (W.type === 'bolt' ? 0.22 : 0.08) * (1 - ads * 0.5);
      pos.y -= c * 0.012;
      rotX += c * 0.03;
    }
    // bow: canted when hip firing
    if (W.type === 'bow') {
      rotZ += -0.15 * (1 - ads);
      const bd = smoothstep(0, 1, this.bowDraw);
      pos.z -= bd * 0.09; // bow arm extends while drawing
      // drawn: arrow sits low-right, parallel to the view so it points at the crosshair without hiding it
      pos.x += bd * 0.03 * (1 - ads); pos.y -= bd * 0.045 * (1 - ads);
    }
    // recoil
    pos.z += rz * 0.04;
    pos.y += rx * 0.004;
    rotX += rx * 0.035 * (1 - ads * 0.5);
    rotY += ry * 0.02;
    // sway
    pos.x += s.x; pos.y += s.y; rotX += s.rx; rotY += s.ry;

    this.root.position.copy(pos);
    this.root.rotation.set(rotX, rotY, rotZ, 'YXZ');
    const hideForScope = this.scopedView;
    this.root.visible = !hideForScope;
    this.forearmR.visible = !hideForScope;
    const oneHand = W.type === 'revolver';
    m.handL.visible = !oneHand;
    this.forearmL.visible = !hideForScope && !oneHand;
    this.root.updateMatrixWorld(true);

    // forearms from wrists to elbows (fixed length, natural angles)
    const wr = m.handR.getWorldPosition(_v3);
    const armR = W.type === 'bow' ? V3(0.85, -0.12, 0.5) : W.type === 'revolver' ? V3(0.35, -0.45, 0.8) : V3(0.5, -0.62, 0.6);
    const armL = W.type === 'bow' ? V3(-0.22, -0.32, 0.92) : W.type === 'revolver' ? V3(-0.45, -0.55, 0.7) : V3(-0.32, -0.72, 0.6);
    this._arm(this.forearmR, wr, armR, 0.32);
    const wl = m.handL.getWorldPosition(V3());
    this._arm(this.forearmL, wl, armL, 0.32);

    // knife during harvest
    const kv = this.harvest;
    this.knife.visible = kv > 0.05;
    if (this.knife.visible) {
      const saw = Math.sin(T * 9) * 0.05;
      this.knife.position.set(0.12 - saw * 0.4, -0.22 + (1 - kv) * -0.3 + Math.abs(saw) * 0.3, -0.38 + saw);
      this.knife.rotation.set(-0.5 + saw * 2, 0.4, 0.2 + saw);
      this.knife.updateMatrixWorld(true);
      const kw = this.knifeHand.getWorldPosition(V3());
      this._arm(this.forearmR, kw, V3(0.4, -0.6, 0.7), 0.3);
      this.forearmR.visible = true;
    }
  }

  _arm(fore, wrist, dir, len) {
    dir.normalize();
    fore.position.copy(wrist);
    _v.copy(wrist).addScaledVector(dir, len);
    fore.lookAt(_v);
    fore.scale.set(1, 1, len);
  }

  // ---------------------------------------------------------------- fx
  _muzzleFlash(W) {
    if (W.type === 'bow') return;
    this.model.muzzle.getWorldPosition(_v);
    this.flash.position.copy(_v);
    this.flash.material.rotation = Math.random() * Math.PI;
    const sc = W.type === 'lmg' ? 0.2 : W.type === 'break' ? 0.34 : 0.27;
    this.flash.scale.setScalar(sc * rand(0.85, 1.15) * (this.scopedView ? 0 : 1));
    this.flash.visible = true;
    this.flashT = 0.05;
    this.flashLight.intensity = 6;
    this.game.muzzleLight(0.06);
  }

  _ejectShell() {
    const s = this.shells.find((x) => !x.m.visible) || this.shells[0];
    this.model.eject.getWorldPosition(_v);
    s.m.position.copy(_v);
    s.m.rotation.set(Math.random(), Math.random(), Math.PI / 2);
    s.v.set(rand(1.0, 1.6), rand(1.2, 1.9), rand(0.1, 0.4));
    s.w.set(rand(-20, 20), rand(-20, 20), rand(-20, 20));
    s.t = 0;
    s.m.visible = true;
    audio.shellTink(null);
  }

  _updateFx(dt) {
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    this.flashLight.intensity = damp(this.flashLight.intensity, 0, 30, dt);
    for (const s of this.shells) {
      if (!s.m.visible) continue;
      s.t += dt;
      s.v.y -= 9 * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt;
      if (s.t > 0.7) s.m.visible = false;
    }
  }

  /** light the viewmodel with the world lighting */
  syncLights(sky, camera) {
    const st = sky.state;
    this.hemi.color.copy(st.hemiSky);
    this.hemi.groundColor.copy(st.hemiGround);
    this.hemi.intensity = st.hemiI * 1.05;
    this.dir.color.copy(st.sun);
    this.dir.intensity = sky.sun.intensity * 0.85;
    // light direction into camera space
    _q.copy(camera.quaternion).invert();
    this.dir.position.copy(sky.lightDir).applyQuaternion(_q).multiplyScalar(5);
  }

  resize(aspect) { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }
}
