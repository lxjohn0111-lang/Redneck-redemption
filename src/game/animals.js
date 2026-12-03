// Wildlife: spawning by biome, perception & herd AI, predators, birds, hits,
// cartoon deaths, harvesting and legendary animals.
import * as THREE from 'three';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildAnimalModel, Animator, MODELS, BIRDS } from '../models/animals.js';
import { characterMaterial, PatBuilder, PAT } from '../models/rig.js';
import { ellipsoid, sphere, torus } from '../gfx/geo.js';
import { SPECIES, LEGENDARIES } from './data.js';
import { clamp, damp, dampAngle, lerp, rand, wrapAngle, smoothstep, col } from '../core/util.js';
import { WORLD, LAKE, PONDS, CAMP, pineMask, oakMask, meadowMask } from '../world/terrain.js';
import { audio } from '../audio/audio.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
let NEXT_ID = 1;

const FUR = {
  rabbit: 0xa99682, turkey: 0x5a3c28, duck: 0xb9b2a6, doe: 0xa8713f, buck: 0x9b6436, fox: 0xe07a2e,
  boar: 0x5e4231, wolf: 0x8e9098, bear: 0x6e4527, moose: 0x4f3627,
};

function biomeWeights(x, z, terrain) {
  const h = terrain.heightAt(x, z);
  const p = pineMask(x, z), o = oakMask(x, z), m = meadowMask(x, z);
  const high = smoothstep(14, 30, h) + (z < -170 ? 0.6 : 0);
  return { pine: p, oak: o, meadow: m, highlands: clamp(high, 0, 1), open: clamp(1 - p - o - m, 0, 1) * 0.8, water: 0 };
}

function buildBee(mat) {
  const B = new PatBuilder(PAT.NONE);
  for (let i = 0; i < 4; i++) B.add(ellipsoid(0.05 - Math.abs(i - 1.5) * 0.006, 0.05 - Math.abs(i - 1.5) * 0.006, 0.022, 10, 8), i % 2 ? 0x1c1612 : 0xffc21a, { pos: [0, 0, -0.03 + i * 0.022] });
  B.add(sphere(0.035, 10, 8), 0x1c1612, { pos: [0, 0.005, 0.06] });
  for (const s of [-1, 1]) {
    B.add(sphere(0.018, 10, 8), 0xffffff, { pos: [s * 0.018, 0.02, 0.085] });
    B.add(sphere(0.009, 8, 6), 0x000000, { pos: [s * 0.02, 0.022, 0.1] });
    B.add(ellipsoid(0.05, 0.004, 0.028, 10, 4), 0xdff4ff, { pos: [s * 0.05, 0.05, 0.0], rot: [0, 0, s * 0.5] });
  }
  B.add(torus(0.012, 0.003, 4, 8, Math.PI), 0x1c1612, { pos: [0, 0.04, 0.07], rot: [0, Math.PI / 2, 0] });
  const m = B.mesh(mat);
  m.castShadow = false;
  return m;
}

export class AnimalManager {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.mat = characterMaterial({ rim: 0.38, sense: true });
    this.protos = {};
    this.pool = {};
    this.spawnT = 0;
    this.perceiveT = 0;
    this.max = game.quality === 'low' ? 16 : game.quality === 'medium' ? 22 : 28;
    this.legendary = null;
    this.beeMat = characterMaterial({ rim: 0.3 });
    this.frame = 0;
  }

  // -------------------------------------------------------------- models
  proto(key) {
    if (!this.protos[key]) this.protos[key] = buildAnimalModel(key, { material: this.mat });
    return this.protos[key];
  }

  async prewarm(progress) {
    const keys = Object.keys(SPECIES).map((k) => SPECIES[k].model);
    let i = 0;
    for (const k of keys) {
      this.proto(k);
      i++;
      if (progress) await progress(i / keys.length);
    }
  }

  _instance(key, legendary) {
    if (legendary) {
      // legendary: recoloured, glowing, built fresh
      const P = MODELS[key] || BIRDS[key];
      const orig = { ...P.c };
      const lc = col(legendary.color);
      for (const k of ['main', 'belly', 'back', 'legs', 'wing', 'muzzle']) {
        if (P.c[k] === undefined) continue;
        const c = col(P.c[k]).clone().lerp(lc, k === 'main' || k === 'back' || k === 'wing' ? 0.6 : 0.35);
        P.c[k] = c.getHex();
      }
      const mat = characterMaterial({ rim: 0.5, glow: true, sense: true });
      let m;
      try { m = buildAnimalModel(key, { material: mat, legendary: true }); } finally { Object.assign(P.c, orig); }
      return m;
    }
    const pool = this.pool[key];
    if (pool && pool.length) return pool.pop();
    const p = this.proto(key);
    const mesh = skClone(p.mesh);
    mesh.material = this.mat;
    const bones = {};
    mesh.traverse((o) => { if (o.isBone) { bones[o.name] = o; o.userData.rest = o.position.clone(); } });
    mesh.boundingSphere = p.mesh.boundingSphere.clone();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    return { ...p, mesh, bones };
  }

  // -------------------------------------------------------------- spawning
  spawn(speciesId, x, z, opts = {}) {
    const sp = SPECIES[speciesId];
    const leg = opts.legendary || null;
    const model = this._instance(sp.model, leg);
    const group = new THREE.Group();
    group.add(model.mesh);
    const scale = (leg ? leg.scale : rand(sp.scale[0], sp.scale[1]));
    group.scale.setScalar(scale);
    const T = this.game.terrain;
    const y = sp.water ? WORLD.waterY - 0.02 : T.heightAt(x, z);
    group.position.set(x, y, z);
    const yaw = rand(0, Math.PI * 2);
    group.rotation.y = yaw;
    this.game.scene.add(group);
    const a = {
      id: NEXT_ID++, sid: speciesId, sp, key: sp.model, legendary: leg, model, group, pos: group.position, scale,
      anim: new Animator(model), yaw, speed: 0, targetSpeed: 0, state: sp.water ? 'swim' : 'graze', stateT: rand(2, 6),
      hp: sp.hp * (leg ? leg.hpMul : 1), maxHp: sp.hp * (leg ? leg.hpMul : 1), awareness: 0, threat: new THREE.Vector3(),
      target: new THREE.Vector3(x, y, z), home: new THREE.Vector3(x, y, z), group_id: opts.groupId || 0,
      hits: 0, headshot: false, dead: false, deadT: 0, harvested: false, quality: 0, attackCD: 0, chargeT: 0, roarT: 0,
      callT: rand(4, 20), alt: 0, vy: 0, flying: false, lookYaw: 0, lookPitch: 0, alertIcon: 0, lastHitT: -10,
      biteT: -1, retreatT: 0, bee: null, sparkT: 0, visible: true, dist: 0, lod: 0, lodT: 0, panic: 0,
      fleeing: false, hurt: false, provoked: false,
    };
    if (sp.water) a.state = 'swim';
    // a few lucky animals get a buzzing bee buddy
    if (!sp.water && !leg && Math.random() < 0.14) {
      const bee = buildBee(this.beeMat);
      bee.scale.setScalar(1 / scale * 1.1);
      this.game.scene.add(bee);
      a.bee = { mesh: bee, t: rand(0, 10) };
    }
    this.list.push(a);
    return a;
  }

  despawn(a) {
    this.game.scene.remove(a.group);
    if (a.bee) this.game.scene.remove(a.bee.mesh);
    const i = this.list.indexOf(a);
    if (i >= 0) this.list.splice(i, 1);
    if (!a.legendary) {
      a.group.remove(a.model.mesh);
      // reset pose
      const b = a.model.bones;
      for (const k in b) { b[k].position.copy(b[k].userData.rest); b[k].rotation.set(0, 0, 0); b[k].scale.set(1, 1, 1); }
      (this.pool[a.key] || (this.pool[a.key] = [])).push(a.model);
    }
  }

  pickSpecies(x, z, level, night) {
    const T = this.game.terrain;
    const w = biomeWeights(x, z, T);
    const nearWater = this._nearWater(x, z);
    let total = 0;
    const opts = [];
    for (const [id, sp] of Object.entries(SPECIES)) {
      if (sp.level > level) continue;
      if (sp.water) continue;
      let bw = 0;
      for (const [b, v] of Object.entries(sp.biomes)) bw = Math.max(bw, (w[b] || 0) * v);
      if (sp.biomes.water && nearWater) bw = Math.max(bw, sp.biomes.water);
      if (bw <= 0.05) continue;
      let wt = bw * sp.weight;
      if (night && sp.night) wt *= sp.night;
      // the further from camp, the more big game
      const dc = Math.hypot(x - CAMP.x, z - CAMP.z);
      if (sp.size === 'large') wt *= smoothstep(80, 200, dc);
      if (sp.aggro === 'always') wt *= smoothstep(90, 180, dc);
      opts.push([id, wt]);
      total += wt;
    }
    if (!opts.length) return 'rabbit';
    let r = Math.random() * total;
    for (const [id, wt] of opts) { r -= wt; if (r <= 0) return id; }
    return opts[0][0];
  }

  _nearWater(x, z) {
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 25) return true;
    for (const p of PONDS) if (Math.hypot(x - p.x, z - p.z) < p.r + 15) return true;
    return false;
  }

  _validLand(x, z) {
    const T = this.game.terrain;
    if (Math.hypot(x, z) > WORLD.playRadius - 12) return false;
    if (Math.hypot(x - CAMP.x, z - CAMP.z) < 38) return false;
    if (T.heightAt(x, z) < WORLD.waterY + 0.3) return false;
    if (T.slopeAt(x, z) > 0.32) return false;
    return true;
  }

  spawnGroupNear(px, pz, minD, maxD, forceId = null) {
    const g = this.game;
    for (let tries = 0; tries < 12; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const d = rand(minD, maxD);
      const x = px + Math.cos(ang) * d, z = pz + Math.sin(ang) * d;
      // don't pop animals in right in front of the player
      if (!forceId && d < 110) {
        const f = g.player.forward;
        const dot = (Math.cos(ang) * f.x + Math.sin(ang) * f.z) / Math.hypot(f.x, f.z || 1e-6);
        if (dot > 0.55) continue;
      }
      if (!this._validLand(x, z)) continue;
      const id = forceId || this.pickSpecies(x, z, g.progress.level, g.sky.isNight);
      const sp = SPECIES[id];
      const n = Math.round(rand(sp.group[0], sp.group[1] + 0.49));
      const gid = NEXT_ID++;
      for (let i = 0; i < n; i++) {
        const ox = x + rand(-6, 6), oz = z + rand(-6, 6);
        if (!this._validLand(ox, oz)) continue;
        this.spawn(id, ox, oz, { groupId: gid });
      }
      return true;
    }
    return false;
  }

  spawnDucks(px, pz) {
    const waters = [{ x: LAKE.x, z: LAKE.z, r: LAKE.r * 0.75 }, ...PONDS.map((p) => ({ x: p.x, z: p.z, r: p.r * 0.6 }))];
    const near = waters.filter((w) => Math.hypot(w.x - px, w.z - pz) < 260);
    if (!near.length) return;
    const w = near[Math.floor(Math.random() * near.length)];
    const ducks = this.list.filter((a) => a.sp.water && !a.dead).length;
    if (ducks > 8) return;
    const ang = Math.random() * Math.PI * 2, d = Math.random() * w.r;
    const x = w.x + Math.cos(ang) * d, z = w.z + Math.sin(ang) * d;
    if (this.game.terrain.heightAt(x, z) > WORLD.waterY - 0.2) return;
    const gid = NEXT_ID++;
    const n = Math.round(rand(3, 5));
    for (let i = 0; i < n; i++) {
      const a = this.spawn('duck', x + rand(-3, 3), z + rand(-3, 3), { groupId: gid });
      a.home.set(w.x, 0, w.z); a.homeR = w.r;
    }
  }

  initialPopulation() {
    const p = this.game.player.pos;
    // a handful of easy animals within sight of camp to hook the player right away
    const easy = ['doe', 'rabbit', 'turkey', 'rabbit', 'doe', 'buck'];
    for (const id of easy) this.spawnGroupNear(p.x, p.z, 45, 95, id);
    for (let i = 0; i < 6; i++) this.spawnGroupNear(p.x, p.z, 100, 220);
    this.spawnDucks(LAKE.x, LAKE.z);
  }

  ensureLegendary() {
    const g = this.game;
    const L = g.progress.currentLegendary();
    if (this.legendary && (!L || this.legendary.legendary.id !== L.id)) {
      if (!this.legendary.dead) this.despawn(this.legendary);
      this.legendary = null;
    }
    if (!L || this.legendary) return;
    let x = L.at[0], z = L.at[1];
    for (let i = 0; i < 20 && !this._validLand(x, z); i++) { x = L.at[0] + rand(-25, 25); z = L.at[1] + rand(-25, 25); }
    const a = this.spawn(L.species, x, z, { legendary: L });
    a.home.set(L.at[0], 0, L.at[1]);
    this.legendary = a;
  }

  // -------------------------------------------------------------- events
  noiseEvent(pos, radius, gunshot) {
    for (const a of this.list) {
      if (a.dead) continue;
      const d = a.pos.distanceTo(pos);
      if (d > radius) continue;
      const k = 1 - d / radius;
      a.awareness = Math.max(a.awareness, gunshot ? (k > 0.35 ? 2 : 0.7 + k) : 0.5 + k);
      a.threat.copy(pos);
      if (a.awareness >= 1) this._startle(a);
    }
  }

  _startle(a) {
    if (a.dead) return;
    const sp = a.sp;
    const g = this.game;
    const d = a.pos.distanceTo(g.player.pos);
    const aggressive = sp.aggro === 'always' || (sp.aggro === 'territorial' && d < sp.aggroRange) || (sp.aggro === 'hurt' && a.hurt && Math.random() < 0.75) || a.provoked;
    if (aggressive && !g.player.dead) {
      if (a.state !== 'charge' && a.state !== 'roar' && a.state !== 'attack') {
        if (sp.aggro === 'territorial' || a.key === 'moose') { a.state = 'roar'; a.stateT = 1.6; audio.call(sp.sound, a.pos, { vol: 1, ref: 30, pitch: a.legendary ? 0.8 : 1 }); }
        else { a.state = 'charge'; a.chargeT = 22; if (a.key === 'wolf') audio.call('wolfGrowl', a.pos, { vol: 0.9 }); else audio.call(sp.sound, a.pos); }
        g.onAnimalAggro(a);
      }
      return;
    }
    if (a.state !== 'flee' && a.state !== 'fly') {
      if (sp.fly) { a.state = 'fly'; a.flying = true; a.vy = 4; a.stateT = rand(5, 8); audio.call('duck', a.pos, { vol: 0.8 }); }
      else {
        a.state = 'flee'; a.stateT = rand(5, 8);
        if (a.key === 'doe' || a.key === 'buck') audio.call('deerSnort', a.pos, { vol: 0.6 });
        else if (a.key === 'turkey') audio.call('turkey', a.pos, { vol: 0.6, pitch: 1.3 });
      }
      a.fleeing = true;
      // herd follows
      if (a.group_id) for (const b of this.list) if (b !== a && b.group_id === a.group_id && !b.dead && b.state !== 'flee' && b.state !== 'charge') { b.threat.copy(a.threat); b.awareness = Math.max(b.awareness, 1.2); this._startle(b); }
    }
  }

  // -------------------------------------------------------------- hit tests
  raycast(o, d, maxT) {
    let best = null;
    for (const a of this.list) {
      if (a.dead || !a.group.visible) continue;
      const dims = a.model.dims;
      const R = (dims.len * 0.75 + dims.height * 0.6 + 0.4) * a.scale;
      _v.set(a.pos.x, a.pos.y + dims.bodyY * a.scale, a.pos.z).sub(o);
      const b = _v.dot(d);
      if (b < -R || b - R > maxT) continue;
      if (_v.lengthSq() - b * b > R * R) continue;
      a.model.mesh.updateMatrixWorld(true);
      for (const hb of a.model.hitboxes) {
        const bone = a.model.bones[hb.bone];
        if (!bone) continue;
        const c = bone.localToWorld(_v2.copy(hb.off));
        const r = hb.r * a.scale * (hb.part === 'head' ? 1.12 : 1);
        _v3.copy(c).sub(o);
        const bb = _v3.dot(d);
        if (bb < 0) continue;
        const cc = _v3.lengthSq() - bb * bb;
        if (cc > r * r) continue;
        const t = bb - Math.sqrt(r * r - cc);
        if (t < maxT && (!best || t < best.t - (hb.part === 'head' ? 0.05 : 0))) {
          best = { t, animal: a, part: hb.part, point: o.clone().addScaledVector(d, t) };
        }
      }
      if (best && best.animal === a) maxT = best.t + 0.1;
    }
    return best;
  }

  computeDamage(a, W, part, dist) {
    const partMul = { head: W.head, neck: 1.6, body: 1, leg: 0.55 }[part] || 1;
    let fall = 1;
    if (W.pellets) fall = clamp(1.25 - dist / W.range, 0.25, 1);
    else fall = dist > W.range ? 0.6 : 1;
    return W.dmg * partMul * fall;
  }

  applyHit(a, { W, part, point, dir, dist, pellet, mul = 1 }) {
    const g = this.game;
    if (a.dead) { g.effects.puff(point, FUR[a.key] || 0x886644, 2, { size: 0.15 }); return null; }
    const dmg = this.computeDamage(a, W, part, dist) * mul;
    a.hp -= dmg;
    a.hits++;
    a.lastHitT = g.time;
    a.hurt = true;
    if (part === 'head') a.headshot = true;
    const fur = a.legendary ? a.legendary.color : (FUR[a.key] || 0x886644);
    g.effects.furHit(point, fur, dir, part === 'head');
    if (a.key === 'turkey' || a.key === 'duck') g.effects.feathers(point, fur, 6);
    a.anim.hit();
    // shake the googly eyes
    for (const e of a.anim.googly.eyes) e.v.set(rand(-3, 3), rand(-3, 3));
    a.threat.copy(g.player.pos);
    a.awareness = 2.5;
    const kill = a.hp <= 0;
    if (kill) this.kill(a, { W, part, dist });
    else {
      if (a.sp.aggro && (a.sp.aggro !== 'hurt' || Math.random() < 0.75)) a.provoked = true;
      if (a.state === 'charge' || a.state === 'roar') a.chargeT = Math.max(a.chargeT, 10);
      else this._startle(a);
      if (Math.random() < 0.6) audio.call(a.sp.sound === 'deer' ? 'deer' : a.sp.sound, a.pos, { vol: 0.6, pitch: 1.3 });
    }
    if (!pellet || kill) g.hud.hitmarker(part === 'head', kill);
    if (!pellet) audio.hitmarker(part === 'head');
    return { animal: a, kill, part };
  }

  kill(a, info) {
    const g = this.game;
    a.dead = true;
    a.state = 'dead';
    a.deadT = 0;
    a.speed = 0;
    const W = info.W;
    const sizeQ = W.quality ? (W.quality[a.sp.size] || 0) : 0;
    let q = 2 + sizeQ + (a.hits === 1 ? 1 : 0) + (a.headshot ? 1 : 0) - (a.hits > 3 ? 1 : 0);
    if (a.legendary) q = 3;
    a.quality = clamp(q, 1, 3);
    audio.boing(a.pos, a.sp.size === 'large' ? 0.6 : a.sp.size === 'small' ? 1.4 : 1);
    const head = a.model.bones.head;
    if (head) g.effects.starRing(head, Math.max(0.18, a.model.dims.headR * a.scale * 1.5), 7);
    _v.set(a.pos.x, a.pos.y + a.model.dims.bodyY * a.scale + 0.3, a.pos.z);
    g.effects.stars(_v, 6, 1.2);
    if (a.bee) { a.bee.flee = 1; }
    if (a.flying) { a.vy = Math.min(a.vy, 0); }
    g.onKill(a, { weapon: W.id || W.model, headshot: a.headshot, dist: info.dist, oneShot: a.hits === 1, quality: a.quality });
    // the rest of the herd bolts
    if (a.group_id) for (const b of this.list) if (b !== a && b.group_id === a.group_id && !b.dead) { b.threat.copy(g.player.pos); b.awareness = 2; this._startle(b); }
  }

  /** nearest harvestable corpse to the player */
  harvestable(pos, maxD = 2.9) {
    let best = null, bd = maxD;
    for (const a of this.list) {
      if (!a.dead || a.harvested || a.deadT < 0.6) continue;
      const c = _v.set(a.pos.x, a.pos.y, a.pos.z);
      const d = Math.hypot(c.x - pos.x, c.z - pos.z) - a.model.dims.len * a.scale * 0.35;
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  harvest(a) {
    a.harvested = true;
    a.poofT = 0;
  }

  // -------------------------------------------------------------- update
  update(dt, realDt) {
    const g = this.game;
    const P = g.player;
    const T = g.terrain;
    this.frame++;
    // population management
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 2.5;
      const alive = this.list.filter((a) => !a.dead && !a.legendary && !a.sp.water).length;
      if (alive < this.max) this.spawnGroupNear(P.pos.x, P.pos.z, 120, 230);
      if (Math.random() < 0.35) this.spawnDucks(P.pos.x, P.pos.z);
      this.ensureLegendary();
      for (const a of [...this.list]) {
        const d = Math.hypot(a.pos.x - P.pos.x, a.pos.z - P.pos.z);
        if (a.legendary && !a.dead) continue;
        if ((d > 290 && !(a.dead && !a.harvested && d < 400)) || (a.dead && !a.harvested && a.deadT > 240 && d > 60)) this.despawn(a);
        else if (a.flying && d > 260) this.despawn(a);
      }
    }
    const camPos = g.camera.position;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      a.dist = Math.hypot(a.pos.x - camPos.x, a.pos.z - camPos.z);
      // LOD: far animals update less often
      a.lod = a.dist < 70 ? 0 : a.dist < 150 ? 1 : 2;
      a.group.visible = a.dist < 330;
      if (a.harvested) { this._poof(a, dt); continue; }
      if (a.dead) {
        a.deadT += dt;
        if (a.flying || a.alt > 0.01) { a.vy -= 14 * dt; a.pos.y += a.vy * dt; const gy = a.sp.water && T.heightAt(a.pos.x, a.pos.z) < WORLD.waterY ? WORLD.waterY - 0.02 : T.heightAt(a.pos.x, a.pos.z); if (a.pos.y <= gy) { a.pos.y = gy; a.flying = false; a.alt = 0; } }
        a.anim.update(dt, { state: 'dead', speed: 0 });
        this._updateBee(a, dt);
        continue;
      }
      this._think(a, dt);
      this._move(a, dt);
      a.lodT += dt;
      const every = a.lod === 0 ? 0 : a.lod === 1 ? 1 : 3;
      if (this.frame % (every + 1) === 0 || every === 0) {
        const adt = a.lodT; a.lodT = 0;
        const st = a.state === 'flee' || a.state === 'charge' ? (a.sp.water && !a.flying ? 'swim' : 'walk') : a.state;
        a.anim.update(adt, {
          speed: a.speed / a.scale,
          state: a.flying ? 'fly' : st === 'retreat' ? 'walk' : st,
          lookYaw: a.lookYaw, lookPitch: a.lookPitch,
          angry: a.state === 'charge' || a.state === 'roar' ? 1 : 0,
          pant: a.state === 'charge' && a.key === 'wolf',
          rear: a.state === 'roar' && (a.key === 'bear'),
        });
      }
      this._updateBee(a, dt);
      if (a.legendary) {
        a.sparkT -= dt;
        if (a.sparkT <= 0 && a.dist < 120) { a.sparkT = 0.12; _v.set(a.pos.x, a.pos.y + a.model.dims.bodyY * a.scale, a.pos.z); g.effects.sparkle(_v, a.legendary.color); }
      }
    }
  }

  _poof(a, dt) {
    a.poofT += dt;
    const s = a.scale * Math.max(0.001, 1 - smoothstep(0.0, 0.35, a.poofT));
    a.group.scale.setScalar(s);
    if (a.poofT > 0.36) {
      if (a === this.legendary) this.legendary = null;
      this.despawn(a);
    }
  }

  _updateBee(a, dt) {
    if (!a.bee) return;
    const b = a.bee;
    b.t += dt;
    const head = a.model.bones.head;
    if (!head) return;
    head.getWorldPosition(_v);
    if (b.flee) {
      b.flee += dt;
      b.mesh.position.y += dt * 2;
      b.mesh.position.x += dt * 1.5;
      if (b.flee > 5) { this.game.scene.remove(b.mesh); a.bee = null; }
      return;
    }
    const r = a.model.dims.headR * a.scale * 2.4 + 0.15;
    const ang = b.t * 2.6;
    b.mesh.position.set(_v.x + Math.cos(ang) * r, _v.y + 0.18 + Math.sin(b.t * 5.3) * 0.07, _v.z + Math.sin(ang) * r);
    b.mesh.rotation.set(Math.sin(b.t * 30) * 0.08, -ang, Math.sin(b.t * 9) * 0.2);
    b.mesh.scale.setScalar(1.1);
    if (a.dist < 6 && Math.random() < dt * 0.6) audio.call('bees', a.pos, { vol: 0.35 });
  }

  _think(a, dt) {
    const g = this.game, P = g.player, sp = a.sp;
    a.stateT -= dt;
    a.attackCD -= dt;
    const dx = P.pos.x - a.pos.x, dz = P.pos.z - a.pos.z;
    const dP = Math.hypot(dx, dz);
    const toPlayer = Math.atan2(dx, dz);
    // ---------------------------------------------------------- perception
    if (!P.dead && g.state === 'play') {
      const night = g.sky.state.nightT;
      let vis = g.progress.upgradeValue('camo');
      vis *= P.crouch > 0.5 ? 0.5 : 1;
      vis *= P.speedNow < 0.3 ? 0.55 : P.sprinting ? 1.35 : 1;
      vis *= 1 - night * 0.4;
      if (P.stand) vis *= 0.4;
      if (g.inCamp) vis *= 0.0;
      const sight = sp.sight * vis;
      const rel = Math.abs(wrapAngle(toPlayer - a.yaw));
      const fovOk = rel < 2.2 || dP < 6;
      if (dP < sight && fovOk) {
        const k = 1 - dP / sight;
        a.awareness += dt * k * k * 2.2;
        a.threat.copy(P.pos);
      }
      if (dP < P.noise) { a.awareness += dt * (1 - dP / P.noise) * 1.6; a.threat.copy(P.pos); }
      if (sp.aggro === 'always' && dP < sp.aggroRange * (0.6 + vis * 0.4) && dP < sight * 1.2) { a.awareness += dt * 0.6; a.threat.copy(P.pos); }
    }
    a.awareness = Math.max(0, a.awareness - dt * (a.state === 'alert' ? 0.06 : 0.1));
    a.alertIcon = damp(a.alertIcon, a.awareness > 0.35 && a.state !== 'flee' && a.state !== 'charge' ? 1 : 0, 8, dt);
    if (a.awareness >= 1 && a.state !== 'flee' && a.state !== 'charge' && a.state !== 'roar' && a.state !== 'attack' && a.state !== 'retreat' && a.state !== 'fly') this._startle(a);

    // look target
    const wantLook = a.awareness > 0.25 && a.state !== 'flee';
    a.lookYaw = wantLook ? clamp(wrapAngle(Math.atan2(a.threat.x - a.pos.x, a.threat.z - a.pos.z) - a.yaw), -1.1, 1.1) : a.state === 'idle' ? Math.sin(g.time * 0.5 + a.id) * 0.6 : 0;
    a.lookPitch = wantLook ? clamp((P.pos.y - a.pos.y) / Math.max(4, dP), -0.4, 0.4) : 0;

    // calls
    a.callT -= dt;
    if (a.callT <= 0) {
      a.callT = rand(10, 28);
      if (a.dist < 120 && a.state !== 'flee') {
        const s = sp.sound;
        if (s === 'wolf' && g.sky.isNight && Math.random() < 0.5) audio.call('wolf', a.pos, { vol: 0.8, ref: 60 });
        else if (s === 'turkey' || s === 'duck' || s === 'boar' || (s === 'deer' && Math.random() < 0.4) || s === 'moose') audio.call(s, a.pos, { vol: 0.6, ref: 25 });
        if (s === 'turkey' && Math.random() < 0.5 && a.state !== 'alert') { a.state = 'display'; a.stateT = 3; }
      }
    }

    // ---------------------------------------------------------- behaviour
    switch (a.state) {
      case 'graze':
        a.targetSpeed = 0;
        if (a.awareness > 0.35) { a.state = 'alert'; a.stateT = rand(3, 6); }
        else if (a.stateT <= 0) this._pickWander(a);
        break;
      case 'idle':
      case 'display':
        a.targetSpeed = 0;
        if (a.awareness > 0.35) { a.state = 'alert'; a.stateT = rand(3, 6); }
        else if (a.stateT <= 0) { if (Math.random() < 0.55) { a.state = 'graze'; a.stateT = rand(4, 10); } else this._pickWander(a); }
        break;
      case 'walk': {
        a.targetSpeed = sp.walk * a.scale * (a.legendary ? 1.1 : 1);
        this._steerTo(a, Math.atan2(a.target.x - a.pos.x, a.target.z - a.pos.z), dt, 2.2);
        const dd = Math.hypot(a.target.x - a.pos.x, a.target.z - a.pos.z);
        if (a.awareness > 0.35) { a.state = 'alert'; a.stateT = rand(3, 6); }
        else if (dd < 1.2 || a.stateT <= 0) { a.state = Math.random() < 0.6 ? 'graze' : 'idle'; a.stateT = rand(3, 9); }
        break;
      }
      case 'swim': {
        a.targetSpeed = sp.walk * 0.7;
        this._steerTo(a, Math.atan2(a.target.x - a.pos.x, a.target.z - a.pos.z), dt, 1.5);
        if (Math.hypot(a.target.x - a.pos.x, a.target.z - a.pos.z) < 1 || a.stateT <= 0) {
          const h = a.home, r = a.homeR || 10;
          const ang = Math.random() * 6.28, d = Math.random() * r;
          a.target.set(h.x + Math.cos(ang) * d, 0, h.z + Math.sin(ang) * d);
          if (this.game.terrain.heightAt(a.target.x, a.target.z) > WORLD.waterY - 0.25) a.target.copy(a.pos);
          a.stateT = rand(4, 10);
        }
        if (a.awareness > 0.6) this._startle(a);
        break;
      }
      case 'alert':
        a.targetSpeed = 0;
        this._steerTo(a, Math.atan2(a.threat.x - a.pos.x, a.threat.z - a.pos.z), dt, 1.2);
        if (a.stateT <= 0 && a.awareness < 0.5) { a.state = 'idle'; a.stateT = rand(2, 4); }
        break;
      case 'flee': {
        const away = Math.atan2(a.pos.x - a.threat.x, a.pos.z - a.threat.z);
        const zig = a.key === 'rabbit' ? Math.sin(g.time * 5 + a.id) * 0.8 : Math.sin(g.time * 1.3 + a.id) * 0.25;
        let h = away + zig;
        // steer back toward the world when near the edge
        const r = Math.hypot(a.pos.x, a.pos.z);
        if (r > WORLD.playRadius - 40) h = lerp(h, Math.atan2(-a.pos.x, -a.pos.z), smoothstep(WORLD.playRadius - 40, WORLD.playRadius - 10, r));
        this._steerTo(a, h, dt, 4.5);
        a.targetSpeed = sp.run * Math.min(1.15, a.scale) * (a.hp < a.maxHp * 0.35 ? 0.7 : 1);
        const far = a.pos.distanceTo(a.threat);
        if (a.stateT <= 0 && far > 55) {
          // stop and look back (classic second chance for the hunter)
          a.state = 'alert'; a.stateT = rand(2.5, 4); a.awareness = 0.7; a.fleeing = false;
        }
        break;
      }
      case 'fly': {
        a.targetSpeed = sp.fly;
        const away = Math.atan2(a.pos.x - a.threat.x, a.pos.z - a.threat.z);
        this._steerTo(a, away, dt, 1.2);
        a.vy = damp(a.vy, a.stateT > 0 ? 2.5 : -1.5, 2, dt);
        if (a.stateT <= 0 && a.alt < 0.5) {
          // landed somewhere: go back to swimming or walking
          a.flying = false;
          a.state = a.sp.water && this.game.terrain.heightAt(a.pos.x, a.pos.z) < WORLD.waterY - 0.2 ? 'swim' : 'idle';
          a.stateT = 3; a.awareness = 0.3;
          a.home.copy(a.pos); a.homeR = 6;
        }
        break;
      }
      case 'roar':
        a.targetSpeed = 0;
        this._steerTo(a, toPlayer, dt, 3);
        if (a.stateT <= 0) { a.state = 'charge'; a.chargeT = 20; }
        break;
      case 'charge': {
        a.chargeT -= dt;
        this._steerTo(a, toPlayer, dt, 5);
        a.targetSpeed = sp.run * 0.95 * Math.min(1.2, a.scale);
        if (dP < sp.attackRange * Math.max(1, a.scale * 0.85) && a.attackCD <= 0) {
          a.state = 'attack'; a.stateT = 0.7; a.biteT = 0.28; a.attackCD = 1.5;
          a.anim.attack();
          audio.call(sp.sound === 'wolf' ? 'wolfGrowl' : sp.sound === 'boar' ? 'boarGrunt' : sp.sound, a.pos, { vol: 0.9 });
        }
        if (a.chargeT <= 0 || dP > 90 || P.dead || g.inCamp) { a.state = 'flee'; a.stateT = 5; a.provoked = false; a.threat.copy(P.pos); }
        break;
      }
      case 'attack':
        a.targetSpeed = 1;
        a.biteT -= dt;
        if (a.biteT <= 0 && a.biteT > -1) {
          a.biteT = -2;
          if (dP < sp.attackRange * Math.max(1, a.scale * 0.85) + 0.8 && !P.stand) {
            P.damage(sp.damage * (a.legendary ? 1.4 : 1), a.pos);
            g.effects.stars(_v.set(P.pos.x, P.pos.y + 1.2, P.pos.z), 4);
          }
        }
        if (a.stateT <= 0) { a.state = 'retreat'; a.stateT = rand(0.8, 1.4); }
        break;
      case 'retreat':
        this._steerTo(a, toPlayer + Math.PI + (a.id % 2 ? 0.6 : -0.6), dt, 4);
        a.targetSpeed = sp.run * 0.6;
        if (a.stateT <= 0) { a.state = 'charge'; }
        break;
      default:
        a.state = 'idle'; a.stateT = 2;
    }
  }

  _pickWander(a) {
    const g = this.game;
    const leash = a.legendary ? 35 : 60;
    for (let i = 0; i < 6; i++) {
      const ang = Math.random() * Math.PI * 2, d = rand(6, 20);
      let x = a.pos.x + Math.cos(ang) * d, z = a.pos.z + Math.sin(ang) * d;
      if (Math.hypot(x - a.home.x, z - a.home.z) > leash) { x = lerp(x, a.home.x, 0.5); z = lerp(z, a.home.z, 0.5); }
      if (this._validLand(x, z) || (a.legendary && g.terrain.heightAt(x, z) > WORLD.waterY + 0.3)) {
        a.target.set(x, 0, z);
        a.state = 'walk';
        a.stateT = 25;
        return;
      }
    }
    a.state = 'idle'; a.stateT = rand(2, 5);
  }

  _steerTo(a, heading, dt, rate) {
    a.yaw = dampAngle(a.yaw, heading, rate, dt);
  }

  _move(a, dt) {
    const g = this.game, T = g.terrain;
    a.speed = damp(a.speed, a.targetSpeed, a.targetSpeed > a.speed ? 3 : 5, dt);
    const sx = Math.sin(a.yaw), cz = Math.cos(a.yaw);
    let nx = a.pos.x + sx * a.speed * dt, nz = a.pos.z + cz * a.speed * dt;
    if (a.flying) {
      a.alt = Math.max(0, a.alt + a.vy * dt);
      if (a.alt > 18) { a.alt = 18; a.vy = Math.min(a.vy, 0); }
    } else if (a.sp.water) {
      if (T.heightAt(nx, nz) > WORLD.waterY - 0.15) {
        // ducks: stay in water, or waddle if on land
        if (a.state === 'swim') { nx = a.pos.x; nz = a.pos.z; a.target.copy(a.home); }
      }
    } else if (T.heightAt(nx, nz) < WORLD.waterY + 0.15 && !(a.key === 'moose' && T.heightAt(nx, nz) > WORLD.waterY - 0.8)) {
      // land animals turn away from water
      nx = a.pos.x; nz = a.pos.z;
      a.yaw += Math.PI * 0.5 * (a.id % 2 ? 1 : -1) * dt * 4;
      if (a.state === 'walk') this._pickWander(a);
    }
    // world edge
    const r = Math.hypot(nx, nz);
    if (r > WORLD.playRadius - 5) { nx *= (WORLD.playRadius - 5) / r; nz *= (WORLD.playRadius - 5) / r; }
    // colliders (trees/rocks/props): push out and nudge heading
    const rad = Math.max(0.25, a.model.dims.rx * a.scale * 0.9);
    if (!a.flying) {
      _v.set(nx, 0, nz);
      const gy = T.heightAt(nx, nz);
      g.colliders.resolve(_v, rad, gy + 0.3, gy + a.model.dims.height * a.scale);
      if (Math.abs(_v.x - nx) + Math.abs(_v.z - nz) > 0.001) a.yaw += (a.id % 2 ? 1 : -1) * dt * 1.5;
      nx = _v.x; nz = _v.z;
      // keep apart from the player a little
      const P = g.player.pos;
      const pdx = nx - P.x, pdz = nz - P.z, pd = Math.hypot(pdx, pdz), minD = rad + 0.5;
      if (pd < minD && pd > 1e-4) { nx = P.x + (pdx / pd) * minD; nz = P.z + (pdz / pd) * minD; }
    }
    a.pos.x = nx; a.pos.z = nz;
    if (a.sp.water && !a.flying && T.heightAt(nx, nz) < WORLD.waterY - 0.15) {
      a.pos.y = WORLD.waterY - 0.03 + Math.sin(g.time * 2 + a.id) * 0.015;
    } else {
      const gy = T.heightAt(nx, nz);
      const base = a.flying ? Math.max(gy, WORLD.waterY) : gy;
      a.pos.y = base + a.alt;
    }
    // align to slope
    const len = a.model.dims.len * a.scale * 0.5;
    let pitch = 0;
    if (!a.flying && !(a.sp.water && a.pos.y <= WORLD.waterY)) {
      const h1 = T.heightAt(a.pos.x + sx * len, a.pos.z + cz * len), h2 = T.heightAt(a.pos.x - sx * len, a.pos.z - cz * len);
      pitch = -Math.atan2(h1 - h2, len * 2) * 0.8;
    }
    if (a.flying) pitch = -clamp(a.vy * 0.08, -0.4, 0.4);
    a.group.rotation.set(pitch, a.yaw, 0, 'YXZ');
  }
}
