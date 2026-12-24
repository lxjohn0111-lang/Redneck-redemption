// First-person player: movement, stamina, health, camera feel (bob, landing, shake, recoil).
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle } from '../core/util.js';
import { WORLD } from '../world/terrain.js';
import { audio } from '../audio/audio.js';

const EYE = 1.65, CROUCH_EYE = 1.08, RADIUS = 0.38;

export class Player {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = true;
    this.crouch = 0;
    this.crouched = false;
    this.sprinting = false;
    this.stamina = 100;
    this.maxStamina = 100;
    this.health = 100;
    this.maxHealth = 100;
    this.regenDelay = 0;
    this.bobPhase = 0;
    this.bobAmt = 0;
    this.land = 0;
    this.trauma = 0;
    this.recoil = { pitch: 0, yaw: 0, vp: 0, vy: 0 };
    this.noise = 0; // current noise radius for AI hearing
    this.stand = null;
    this.standT = 0;
    this.dead = false;
    this.inWater = 0;
    this.stepDist = 0;
    this.lastSurface = 'grass';
    this.hurtDir = 0;
    this.hurtT = 0;
    this.camPos = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.lookSens = 1;
    this.invertY = false;
    this.speedNow = 0;
    this.airTime = 0;
    this.exhausted = false;
    this.heartT = 0;
  }

  spawn(x, z, yaw) {
    const h = this.game.terrain.heightAt(x, z);
    this.pos.set(x, h, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.dead = false;
    this.stand = null;
    this.crouched = false;
  }

  get eyeHeight() { return lerp(EYE, CROUCH_EYE, this.crouch); }

  look(dx, dy, sensMul) {
    const s = 0.0022 * this.lookSens * sensMul;
    this.yaw = wrapAngle(this.yaw - dx * s);
    this.pitch = clamp(this.pitch - dy * s * (this.invertY ? -1 : 1), -1.45, 1.45);
  }

  addRecoil(pitch, yaw) {
    this.recoil.vp += pitch;
    this.recoil.vy += yaw;
  }

  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  damage(amount, from) {
    if (this.dead || this.game.godMode || this.game.state !== 'play') return;
    if (this.game.progress.buffs.coat > 0) amount *= 0.5; // Thick Coat boost
    this.health -= amount;
    this.regenDelay = 4;
    this.shake(Math.min(0.8, amount / 30));
    if (from) {
      const ang = Math.atan2(from.x - this.pos.x, from.z - this.pos.z);
      // relative to facing (forward = -z rotated by yaw)
      this.hurtDir = wrapAngle(ang - (this.yaw + Math.PI));
      this.hurtT = 1.2;
    }
    audio.hurt();
    this.game.renderer.params.damage = Math.min(1, this.game.renderer.params.damage + amount / 40);
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
      this.game.onPlayerDeath();
    }
  }

  enterStand(stand) {
    this.stand = stand;
    this.standT = 0;
    this.standAt = performance.now();
    this.vel.set(0, 0, 0);
    this.pos.set(stand.x, stand.y, stand.z);
    audio.footstep('wood', true);
  }

  exitStand() {
    const s = this.stand;
    this.stand = null;
    const h = this.game.terrain.heightAt(s.ladder.x, s.ladder.z);
    this.pos.set(s.ladder.x, h, s.ladder.z);
    audio.footstep('wood', true);
  }

  update(dt, input, opts) {
    const g = this.game;
    const T = g.terrain;
    // stats regen
    this.regenDelay -= dt;
    if (this.regenDelay <= 0 && this.health < this.maxHealth && !this.dead) this.health = Math.min(this.maxHealth, this.health + dt * 9);
    this.hurtT = Math.max(0, this.hurtT - dt);
    if (this.health < this.maxHealth * 0.3 && !this.dead) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this.heartT = 0.9; audio.heartbeat(); }
    }

    // recoil spring (applied to view)
    const r = this.recoil;
    r.pitch += r.vp * dt * 10; r.yaw += r.vy * dt * 10;
    r.vp = damp(r.vp, 0, 18, dt); r.vy = damp(r.vy, 0, 18, dt);
    // most of the kick recovers, a little stays (makes it feel weighty but forgiving)
    const rec = damp(r.pitch, 0, 6, dt);
    this.pitch = clamp(this.pitch + (r.pitch - rec) * 0.15, -1.45, 1.45);
    r.pitch = rec;
    r.yaw = damp(r.yaw, 0, 7, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.land = damp(this.land, 0, 7, dt);

    if (this.dead) { this.noise = 0; return; }

    if (this.stand) {
      this.standT += dt;
      this.crouch = damp(this.crouch, 0, 8, dt);
      this.noise = 2;
      this.speedNow = 0;
      this.bobAmt = damp(this.bobAmt, 0, 6, dt);
      this.stamina = Math.min(this.maxStamina, this.stamina + dt * 30);
      // E / USE / Space climbs down (a short real-time guard stops an accidental double tap)
      if ((input.wasPressed('Space') || input.wasPressed('KeyE')) && performance.now() - this.standAt > 250) {
        // the same E press must not also count as "climb the stand" once we're at the foot of the ladder
        if (input.consume) { input.consume('KeyE'); input.consume('Space'); }
        this.exitStand();
      }
      return;
    }

    // movement intent
    const ax = input.axis();
    const wantCrouch = input.isDown('KeyC'); // no Ctrl: Ctrl+W would close the browser tab
    if (input.wasPressed('KeyC') && input.isTouch) this.crouched = !this.crouched;
    const crouching = input.isTouch ? this.crouched : wantCrouch;
    const moving = Math.abs(ax.x) + Math.abs(ax.y) > 0.1;
    const wantSprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    if (this.stamina <= 1) this.exhausted = true;
    if (this.exhausted && this.stamina > 30) this.exhausted = false;
    this.sprinting = wantSprint && moving && ax.y > 0.2 && !crouching && !opts.aiming && !this.exhausted && this.inWater < 0.5;
    this.crouch = damp(this.crouch, crouching ? 1 : 0, 10, dt);

    let speed = 4.6;
    if (this.sprinting) speed = 8.2;
    else if (crouching) speed = 2.4;
    if (opts.aiming) speed *= 0.62;
    if (this.inWater > 0) speed *= lerp(1, 0.55, this.inWater);

    if (this.sprinting && !(g.progress.buffs.tea > 0)) this.stamina = Math.max(0, this.stamina - dt * 20);
    else this.stamina = Math.min(this.maxStamina, this.stamina + dt * (moving ? 14 : 24));

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward = (-sin, 0, -cos), right = (cos, 0, -sin)
    const wx = (-sy * ax.y + cy * ax.x) * speed;
    const wz = (-cy * ax.y - sy * ax.x) * speed;
    const accel = this.onGround ? 14 : 3;
    this.vel.x = damp(this.vel.x, wx, accel, dt);
    this.vel.z = damp(this.vel.z, wz, accel, dt);

    // jump
    if (input.wasPressed('Space') && this.onGround && this.inWater < 0.6) {
      this.vel.y = 5.6;
      this.onGround = false;
      if (this.crouched) this.crouched = false;
    }
    this.vel.y -= 16 * dt;

    const prevX = this.pos.x, prevZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    // keep out of deep water
    const hNew = T.heightAt(this.pos.x, this.pos.z);
    if (hNew < WORLD.waterY - 1.0) {
      // try sliding along axes
      const hx = T.heightAt(this.pos.x, prevZ), hz = T.heightAt(prevX, this.pos.z);
      if (hx >= WORLD.waterY - 1.0) this.pos.z = prevZ;
      else if (hz >= WORLD.waterY - 1.0) this.pos.x = prevX;
      else { this.pos.x = prevX; this.pos.z = prevZ; }
    }
    // world bounds (soft ring)
    const d = Math.hypot(this.pos.x, this.pos.z);
    if (d > WORLD.playRadius) {
      this.pos.x *= WORLD.playRadius / d;
      this.pos.z *= WORLD.playRadius / d;
      opts.onBounds && opts.onBounds();
    }

    // colliders
    const feet = this.pos.y;
    const groundProp = g.colliders.resolve(this.pos, RADIUS, feet + 0.35, feet + this.eyeHeight + 0.1);
    let ground = T.heightAt(this.pos.x, this.pos.z);
    let onProp = false;
    if (groundProp > ground) { ground = groundProp; onProp = true; }
    const water = WORLD.waterY - ground;
    this.inWater = clamp(water / 0.9, 0, 1) * (onProp ? 0 : 1);
    if (this.pos.y <= ground) {
      if (!this.onGround && this.vel.y < -4) {
        this.land = Math.min(1, -this.vel.y / 12);
        audio.jumpLand();
        this.noise = Math.max(this.noise, 14);
      }
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
      this.airTime = 0;
    } else if (this.pos.y - ground < 0.25 && this.vel.y <= 0 && this.onGround) {
      // stick to slopes
      this.pos.y = ground;
      this.vel.y = 0;
    } else {
      this.onGround = false;
      this.airTime += dt;
    }

    // gait: one shared step cycle drives head bob, weapon bob and footsteps, so they always agree.
    // Step length grows with speed (walk ~2 steps/s, sprint ~2.9 steps/s, crouch ~1.6 steps/s).
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.speedNow = hs;
    this.gait = damp(this.gait || 0, clamp((hs - 4.6) / 3.6, 0, 1), 5, dt);
    const stepLen = lerp(lerp(2.25, 2.85, this.gait), 1.5, this.crouch);
    this.bobAmt = damp(this.bobAmt, this.onGround ? clamp(hs / 4.6, 0, 1) : 0, this.onGround ? 6 : 10, dt);
    if (this.onGround && hs > 0.05) {
      const before = Math.floor(this.bobPhase);
      this.bobPhase += (hs * dt) / stepLen;
      if (Math.floor(this.bobPhase) !== before && hs > 0.6) {
        const surf = onProp ? 'wood' : this.inWater > 0.1 ? 'water' : T.pathAt(this.pos.x, this.pos.z) > 0.4 ? 'dirt' : 'grass';
        this.lastSurface = surf;
        if (!crouching) audio.footstep(surf, this.sprinting);
        else if (Math.random() < 0.3) audio.footstep(surf, false);
      }
    }
    // body-relative velocity (for leaning into strafes / weapon inertia)
    const fwdV = -sy * this.vel.x - cy * this.vel.z, sideV = cy * this.vel.x - sy * this.vel.z;
    this.localVel = this.localVel || { f: 0, s: 0 };
    this.localVel.f = damp(this.localVel.f, fwdV, 8, dt);
    this.localVel.s = damp(this.localVel.s, sideV, 8, dt);
    // noise radius for AI hearing
    const base = !moving ? 0 : crouching ? 3 : this.sprinting ? 30 : 12;
    this.noise = damp(this.noise, base, 4, dt);
  }

  /** writes camera transform. adsBlend reduces sway */
  applyCamera(cam, dt, adsBlend = 0) {
    const bob = this.bobAmt * (1 - adsBlend * 0.8);
    const gait = this.gait || 0;
    const p = this.bobPhase; // 1 unit per footstep; heel strike at whole numbers
    // smooth vertical dip on each heel strike, lateral weight shift once per stride (left/right foot)
    const ay = lerp(0.024, 0.042, gait) * lerp(1, 0.55, this.crouch);
    const ax = lerp(0.018, 0.026, gait);
    const by = -Math.cos(p * Math.PI * 2) * ay * bob;
    const bx = Math.sin(p * Math.PI) * ax * bob;
    const nod = -Math.cos(p * Math.PI * 2) * lerp(0.0025, 0.006, gait) * bob;
    const lv = this.localVel || { f: 0, s: 0 };
    this.lean = damp(this.lean || 0, clamp(-lv.s * 0.0022, -0.014, 0.014) * (1 - adsBlend * 0.6), 6, dt);
    const sh = this.trauma * this.trauma;
    const t = performance.now() * 0.001;
    const shx = (Math.sin(t * 37) + Math.sin(t * 23.3)) * 0.5 * sh * 0.04;
    const shy = (Math.sin(t * 31) + Math.sin(t * 19.7)) * 0.5 * sh * 0.04;
    const shr = Math.sin(t * 27) * sh * 0.05;
    const eye = this.eyeHeight - this.land * 0.18;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.camPos.set(this.pos.x + cy * bx, this.pos.y + eye + by, this.pos.z - sy * bx);
    cam.position.copy(this.camPos);
    const roll = Math.sin(p * Math.PI) * lerp(0.0035, 0.006, gait) * bob + this.lean + shr;
    cam.rotation.set(this.pitch + this.recoil.pitch + shy + nod - gait * bob * 0.012 + this.land * -0.06, this.yaw + this.recoil.yaw + shx, roll, 'YXZ');
    cam.updateMatrixWorld();
    this.forward.set(0, 0, -1).applyQuaternion(cam.quaternion);
  }
}
