// Particles (single Points draw call with a sprite atlas), tracers, KO star rings,
// ambient life: fireflies, butterflies, pollen, bees.
import * as THREE from 'three';
import { globalUniforms } from '../gfx/materials.js';
import { canvasTex } from '../gfx/geo.js';
import { clamp, lerp, rand } from '../core/util.js';

const MAX = 2200;
const CELL = { puff: 0, star: 1, spark: 2, leaf: 3 };

function atlas() {
  return canvasTex(256, 256, (g) => {
    // puff
    let gr = g.createRadialGradient(64, 64, 4, 64, 64, 60);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
    // star
    g.save(); g.translate(192, 64);
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; const r = i % 2 ? 22 : 54; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = 'rgba(60,40,10,1)'; g.stroke();
    g.fillStyle = '#fff'; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(-12, -14, 8, 0, 7); g.fill();
    g.restore();
    // spark / glow dot
    gr = g.createRadialGradient(64, 192, 1, 64, 192, 50);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(64, 192, 60, 0, 7); g.fill();
    // leaf / feather
    g.save(); g.translate(192, 192); g.rotate(0.6);
    g.beginPath(); g.ellipse(0, 0, 18, 50, 0, 0, 7); g.fillStyle = '#fff'; g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, -46); g.lineTo(0, 50); g.stroke();
    g.restore();
  });
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 4);
    this.size = new Float32Array(MAX);
    this.cell = new Float32Array(MAX);
    this.rot = new Float32Array(MAX);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCell', new THREE.BufferAttribute(this.cell, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.uniforms = {
      uTex: { value: atlas() },
      uScale: { value: 600 },
      uFogColor: { value: new THREE.Color() },
      uFogNear: { value: 90 },
      uFogFar: { value: 700 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 aColor; attribute float aSize; attribute float aCell; attribute float aRot;
        varying vec4 vColor; varying float vCell; varying float vRot; varying float vFog;
        uniform float uScale; uniform float uFogNear; uniform float uFogFar;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uScale / max(0.1, -mv.z);
          vColor = aColor; vCell = aCell; vRot = aRot;
          vFog = smoothstep(uFogNear, uFogFar, -mv.z);
        }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform vec3 uFogColor;
        varying vec4 vColor; varying float vCell; varying float vRot; varying float vFog;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vRot), s = sin(vRot);
          p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
          if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) discard;
          vec2 cellUv = vec2(mod(vCell, 2.0), 1.0 - floor(vCell / 2.0)) * 0.5;
          vec4 t = texture2D(uTex, cellUv + vec2(p.x, 1.0 - p.y) * 0.5);
          vec4 col = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
          if (col.a < 0.01) discard;
          col.rgb = mix(col.rgb, uFogColor, vFog * 0.8);
          gl_FragColor = col;
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
    this.geo = geo;
    this.p = [];
    for (let i = 0; i < MAX; i++) this.p.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1, s1: 1, r: 1, g: 1, b: 1, a: 1, grav: 0, drag: 0, cell: 0, rot: 0, vr: 0, fade: 1, ground: -1e9, glow: 0 });
    this.next = 0;
    this._c = new THREE.Color();

    // tracers
    this.tracers = [];
    const tg = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true);
    tg.rotateX(Math.PI / 2); tg.translate(0, 0, 0.5);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ m, t: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), len: 0 });
    }
    this.ti = 0;

    // KO star rings
    this.rings = [];
    this._starMat = new THREE.SpriteMaterial({ map: this.uniforms.uTex.value, color: 0xffd84a, depthWrite: false, transparent: true });
    this._starMat.map = this._starTex();

    this._initAmbient();
  }

  _starTex() {
    return canvasTex(64, 64, (g) => {
      g.translate(32, 32);
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; const r = i % 2 ? 11 : 27; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath(); g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = '#5a3a0a'; g.stroke(); g.fillStyle = '#fff'; g.fill();
    });
  }

  emit(o) {
    const p = this.p[this.next];
    this.next = (this.next + 1) % MAX;
    p.alive = true;
    p.x = o.x; p.y = o.y; p.z = o.z;
    p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    p.life = 0; p.max = o.life || 1;
    p.s0 = o.s0 ?? 0.3; p.s1 = o.s1 ?? p.s0;
    const c = o.color instanceof THREE.Color ? o.color : this._c.set(o.color ?? 0xffffff);
    p.r = c.r; p.g = c.g; p.b = c.b; p.a = o.a ?? 1;
    p.grav = o.grav ?? 0; p.drag = o.drag ?? 0;
    p.cell = o.cell ?? 0; p.rot = o.rot ?? Math.random() * 6.28; p.vr = o.vr ?? 0;
    p.fade = o.fade ?? 1; p.ground = o.ground ?? -1e9; p.glow = o.glow || 0;
    p.flutter = o.flutter || 0;
    return p;
  }

  // -------------------------------------------------------------- presets
  puff(pos, color, n = 8, o = {}) {
    for (let i = 0; i < n; i++) {
      const sp = o.speed ?? 1.5;
      this.emit({
        x: pos.x + rand(-0.1, 0.1), y: pos.y + rand(-0.1, 0.1), z: pos.z + rand(-0.1, 0.1),
        vx: rand(-sp, sp) + (o.dir ? o.dir.x * sp * 1.5 : 0), vy: rand(0, sp) + (o.up ?? 0.5) + (o.dir ? o.dir.y * sp : 0), vz: rand(-sp, sp) + (o.dir ? o.dir.z * sp * 1.5 : 0),
        life: rand(0.6, 1.2) * (o.life ?? 1), s0: (o.size ?? 0.35) * rand(0.6, 1.1), s1: (o.size ?? 0.35) * rand(1.6, 2.6),
        color, a: o.alpha ?? 0.75, drag: 2.5, grav: o.grav ?? -0.3, cell: CELL.puff, vr: rand(-1, 1),
      });
    }
  }

  dirt(pos, normal) {
    this.puff(pos, 0x9a7a52, 7, { speed: 1.2, size: 0.3, up: 1.2, alpha: 0.7 });
    for (let i = 0; i < 8; i++) this.emit({ x: pos.x, y: pos.y + 0.05, z: pos.z, vx: rand(-2, 2) + normal.x * 2, vy: rand(2, 5), vz: rand(-2, 2) + normal.z * 2, life: 0.9, s0: 0.06, s1: 0.05, color: 0x5a4028, grav: 14, cell: CELL.spark, ground: pos.y - 0.05 });
  }

  wood(pos, normal) {
    this.puff(pos, 0xc8a878, 5, { speed: 1, size: 0.22, up: 0.4, alpha: 0.6, dir: normal });
    for (let i = 0; i < 9; i++) this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: normal.x * 4 + rand(-2, 2), vy: rand(1, 4), vz: normal.z * 4 + rand(-2, 2), life: 1.1, s0: 0.09, s1: 0.08, color: 0xb88a52, grav: 12, cell: CELL.leaf, vr: rand(-12, 12), ground: pos.y - 3 });
  }

  rock(pos, normal) {
    this.puff(pos, 0xb8b8b0, 6, { speed: 1, size: 0.25, up: 0.6, alpha: 0.6, dir: normal });
    for (let i = 0; i < 6; i++) this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: normal.x * 5 + rand(-2, 2), vy: rand(1, 4), vz: normal.z * 5 + rand(-2, 2), life: 0.35, s0: 0.12, s1: 0.02, color: 0xffd080, grav: 10, cell: CELL.spark, glow: 1 });
  }

  splash(pos) {
    for (let i = 0; i < 16; i++) this.emit({ x: pos.x, y: pos.y + 0.05, z: pos.z, vx: rand(-1.5, 1.5), vy: rand(2.5, 5), vz: rand(-1.5, 1.5), life: 0.8, s0: 0.12, s1: 0.06, color: 0xdff2ff, a: 0.9, grav: 12, cell: CELL.spark, ground: pos.y });
    this.puff(pos, 0xffffff, 4, { speed: 0.6, size: 0.4, up: 0.3, alpha: 0.5 });
  }

  /** cartoon hit on an animal: fur tufts + a few stars (no gore) */
  furHit(pos, color, dir, big = false) {
    const n = big ? 14 : 8;
    for (let i = 0; i < n; i++) {
      this.emit({
        x: pos.x, y: pos.y, z: pos.z,
        vx: dir.x * 2.5 + rand(-1.6, 1.6), vy: rand(0.8, 3), vz: dir.z * 2.5 + rand(-1.6, 1.6),
        life: rand(1.2, 2.2), s0: rand(0.07, 0.13), s1: 0.06, color, grav: 1.2, drag: 2.2, cell: CELL.leaf, vr: rand(-6, 6), flutter: 1,
      });
    }
    this.puff(pos, color, big ? 6 : 3, { speed: 0.8, size: 0.25, up: 0.3, alpha: 0.6 });
    this.stars(pos, big ? 5 : 3, 0.8);
  }

  stars(pos, n = 4, spd = 1, colors = [0xffd84a, 0xfff1a8, 0xff9a3a]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random();
      this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * 2.2 * spd, vy: rand(1.5, 3) * spd, vz: Math.sin(a) * 2.2 * spd, life: rand(0.6, 0.9), s0: 0.26, s1: 0.05, color: colors[i % colors.length], grav: 4, drag: 1.5, cell: CELL.star, vr: rand(-6, 6), glow: 0.4 });
    }
  }

  feathers(pos, color, n = 10) {
    for (let i = 0; i < n; i++) this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: rand(-2, 2), vy: rand(0.5, 3), vz: rand(-2, 2), life: rand(2, 3.5), s0: 0.15, s1: 0.13, color, grav: 0.8, drag: 2.8, cell: CELL.leaf, vr: rand(-4, 4), flutter: 1 });
  }

  confetti(pos, n = 60) {
    const cols = [0xff4a4a, 0xffd84a, 0x4ad0ff, 0x7aff6a, 0xff8ad8, 0xffffff];
    for (let i = 0; i < n; i++) this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: rand(-4, 4), vy: rand(4, 9), vz: rand(-4, 4), life: rand(2, 3.5), s0: 0.12, s1: 0.1, color: cols[i % cols.length], grav: 4, drag: 1.6, cell: i % 3 === 0 ? CELL.star : CELL.leaf, vr: rand(-10, 10), flutter: 1, glow: 0.3 });
  }

  coins(pos, n = 8) {
    for (let i = 0; i < n; i++) this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: rand(-1.5, 1.5), vy: rand(3, 5.5), vz: rand(-1.5, 1.5), life: 1.1, s0: 0.16, s1: 0.1, color: 0xffd040, grav: 9, cell: CELL.star, vr: rand(-8, 8), glow: 0.6 });
  }

  smoke(pos, dir, n = 3) {
    for (let i = 0; i < n; i++) this.emit({ x: pos.x, y: pos.y, z: pos.z, vx: dir.x * 1.5 + rand(-0.2, 0.2), vy: 0.4 + rand(0, 0.3), vz: dir.z * 1.5 + rand(-0.2, 0.2), life: rand(0.8, 1.5), s0: 0.15, s1: 0.7, color: 0xe0dcd4, a: 0.35, drag: 1.6, grav: -0.4, cell: CELL.puff });
  }

  sparkle(pos, color = 0xffe680) {
    this.emit({ x: pos.x + rand(-0.6, 0.6), y: pos.y + rand(0, 1), z: pos.z + rand(-0.6, 0.6), vy: 0.4, life: 1, s0: 0.15, s1: 0, color, cell: CELL.star, glow: 1, vr: 2 });
  }

  tracer(from, to, color = 0xffe2a0) {
    const tr = this.tracers[this.ti];
    this.ti = (this.ti + 1) % this.tracers.length;
    tr.from.copy(from); tr.to.copy(to);
    tr.len = from.distanceTo(to);
    tr.t = 0;
    tr.m.material.color.set(color);
    tr.m.visible = true;
    tr.m.position.copy(from);
    tr.m.lookAt(to);
  }

  /** orbiting KO stars above a dead animal's head */
  starRing(bone, radius = 0.25, time = 6) {
    const g = new THREE.Group();
    const sprites = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(this._starMat);
      s.scale.setScalar(radius * 0.55);
      g.add(s);
      sprites.push(s);
    }
    this.scene.add(g);
    this.rings.push({ g, bone, r: radius, t: 0, time, sprites });
  }

  // -------------------------------------------------------------- ambient life
  _initAmbient() {
    // fireflies & pollen handled as persistent particles re-seeded around the player
    this.fireflies = [];
    this.pollen = [];
    // butterflies: instanced two-wing quads flapping in the vertex shader
    const N = 26;
    const wing = new THREE.BufferGeometry();
    const v = [];
    // two wings (upper+lower lobes), x<0 left, x>0 right
    const lobe = (sx) => {
      const pts = [[0, 0.0], [0.07, 0.05], [0.09, 0.0], [0.06, -0.04], [0, -0.01]];
      for (let i = 1; i < pts.length - 1; i++) v.push(0, 0, 0, sx * pts[i][0], 0, pts[i][1], sx * pts[i + 1][0], 0, pts[i + 1][1]);
    };
    lobe(1); lobe(-1);
    wing.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    wing.computeVertexNormals();
    const phase = new Float32Array(N);
    for (let i = 0; i < N; i++) phase[i] = Math.random() * 10;
    wing.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: false });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = globalUniforms.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPhase; uniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float fl = sin(uTime * 22.0 + aPhase * 6.0) * 1.1 + 0.2;
          float sx = sign(transformed.x);
          float ax = abs(transformed.x);
          transformed.y += ax * sin(fl) ;
          transformed.x = sx * ax * cos(fl);`);
    };
    this.butterflies = new THREE.InstancedMesh(wing, mat, N);
    this.butterflies.frustumCulled = false;
    const colors = [0xffd23a, 0xff8a2a, 0x8ad0ff, 0xffffff, 0xff7ab8];
    const cc = new THREE.Color();
    for (let i = 0; i < N; i++) this.butterflies.setColorAt(i, cc.set(colors[i % colors.length]));
    this.scene.add(this.butterflies);
    this.bfly = [];
    for (let i = 0; i < N; i++) this.bfly.push({ x: 0, y: -100, z: 0, tx: 0, ty: 0, tz: 0, home: null, t: Math.random() * 10, s: rand(0.8, 1.3) });
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  update(dt, ctx) {
    const { camPos, night, terrain, fog, meadowAt } = ctx;
    if (fog) { this.uniforms.uFogColor.value.copy(fog.color); this.uniforms.uFogNear.value = fog.near; this.uniforms.uFogFar.value = fog.far; }
    this.uniforms.uScale.value = ctx.pxScale || 600;
    const P = this.p, pos = this.pos, col = this.col, size = this.size, cell = this.cell, rot = this.rot;
    const T = globalUniforms.uTime.value;
    for (let i = 0; i < MAX; i++) {
      const p = P[i];
      if (!p.alive) { size[i] = 0; continue; }
      p.life += dt;
      if (p.life >= p.max) { p.alive = false; size[i] = 0; continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      if (p.flutter) { p.vx += Math.sin(T * 5 + i) * dt * 1.5; p.vz += Math.cos(T * 4.3 + i) * dt * 1.5; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.ground) { p.y = p.ground; p.vy *= -0.3; p.vx *= 0.5; p.vz *= 0.5; }
      p.rot += p.vr * dt;
      const f = p.life / p.max;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      const fade = p.fade ? (f < 0.1 ? f / 0.1 : 1 - Math.max(0, (f - 0.6) / 0.4)) : 1;
      const gl = 1 + p.glow * 2.5;
      col[i * 4] = p.r * gl; col[i * 4 + 1] = p.g * gl; col[i * 4 + 2] = p.b * gl; col[i * 4 + 3] = p.a * fade;
      size[i] = lerp(p.s0, p.s1, f);
      cell[i] = p.cell;
      rot[i] = p.rot;
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aCell.needsUpdate = a.aRot.needsUpdate = true;

    // tracers
    for (const tr of this.tracers) {
      if (!tr.m.visible) continue;
      tr.t += dt;
      const f = tr.t / 0.12;
      if (f >= 1) { tr.m.visible = false; continue; }
      // a short streak that travels along the path
      const head = Math.min(1, f * 2.2), tail = Math.max(0, head - 0.35);
      this._v.copy(tr.from).lerp(tr.to, tail);
      tr.m.position.copy(this._v);
      tr.m.scale.set(1, 1, Math.max(0.01, (head - tail) * tr.len));
      tr.m.material.opacity = 1 - f * 0.6;
    }

    // KO rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      if (r.t > r.time || !r.bone.parent) { this.scene.remove(r.g); this.rings.splice(i, 1); continue; }
      r.bone.getWorldPosition(this._v);
      r.g.position.copy(this._v);
      r.g.position.y += r.r * 1.6;
      const fade = Math.min(1, (r.time - r.t) / 0.6) * Math.min(1, r.t * 3);
      r.sprites.forEach((s, k) => {
        const a2 = r.t * 4 + (k / r.sprites.length) * Math.PI * 2;
        s.position.set(Math.cos(a2) * r.r * 1.6, Math.sin(a2 * 2) * r.r * 0.15, Math.sin(a2) * r.r * 1.6);
        s.scale.setScalar(r.r * 0.6 * fade);
      });
    }

    // ambient: fireflies at night, pollen motes in daylight
    const wantFF = night > 0.4 ? 60 : 0;
    if (this.fireflies.length < wantFF && Math.random() < 0.6) {
      const ang = Math.random() * 6.28, d = rand(4, 30);
      const x = camPos.x + Math.cos(ang) * d, z = camPos.z + Math.sin(ang) * d;
      const y = terrain.heightAt(x, z) + rand(0.4, 2.5);
      const p = this.emit({ x, y, z, life: rand(4, 9), s0: 0.11, s1: 0.11, color: 0xc8ff5a, glow: 2.2, cell: CELL.spark, flutter: 1, drag: 1 });
      this.fireflies.push(p);
    }
    for (let i = this.fireflies.length - 1; i >= 0; i--) {
      const p = this.fireflies[i];
      if (!p.alive) { this.fireflies.splice(i, 1); continue; }
      p.a = (0.5 + 0.5 * Math.sin(T * 3 + i * 1.7)) * night;
      p.vy += Math.sin(T * 2 + i) * dt * 0.6;
    }
    if (night < 0.5 && Math.random() < dt * 8) {
      const ang = Math.random() * 6.28, d = rand(2, 22);
      const x = camPos.x + Math.cos(ang) * d, z = camPos.z + Math.sin(ang) * d;
      const y = terrain.heightAt(x, z) + rand(0.3, 3);
      this.emit({ x, y, z, vx: rand(-0.3, 0.3), vy: rand(-0.05, 0.1), vz: rand(-0.3, 0.3), life: rand(3, 6), s0: 0.03, s1: 0.03, color: 0xfff6c8, a: 0.8, cell: CELL.spark, flutter: 0.3, glow: 0.5 });
    }

    // butterflies (daytime, prefer meadows)
    const day = 1 - night;
    for (let i = 0; i < this.bfly.length; i++) {
      const b = this.bfly[i];
      b.t += dt;
      const far = Math.hypot(b.x - camPos.x, b.z - camPos.z) > 40;
      if (far || b.y < -50) {
        const ang = Math.random() * 6.28, d = rand(6, 32);
        const x = camPos.x + Math.cos(ang) * d, z = camPos.z + Math.sin(ang) * d;
        b.x = x; b.z = z; b.y = terrain.heightAt(x, z) + rand(0.5, 1.6);
        b.tx = b.x; b.ty = b.y; b.tz = b.z;
        b.ok = meadowAt ? meadowAt(x, z) > 0.2 || Math.random() < 0.3 : true;
      }
      if (Math.hypot(b.tx - b.x, b.tz - b.z) < 0.3 || Math.random() < dt * 0.4) {
        b.tx = b.x + rand(-3, 3); b.tz = b.z + rand(-3, 3);
        b.ty = terrain.heightAt(b.tx, b.tz) + rand(0.3, 1.7);
      }
      const dx = b.tx - b.x, dy = b.ty - b.y, dz = b.tz - b.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      const sp = 1.4;
      b.x += (dx / l) * sp * dt + Math.sin(b.t * 7 + i) * dt * 0.6;
      b.y += (dy / l) * sp * dt + Math.sin(b.t * 9 + i * 2) * dt * 0.9;
      b.z += (dz / l) * sp * dt + Math.cos(b.t * 6 + i) * dt * 0.6;
      const vis = day > 0.3 && b.ok ? b.s : 0.0001;
      this._q.setFromEuler(this._e.set(0, Math.atan2(dx, dz), 0));
      this._m.compose(this._v.set(b.x, b.y, b.z), this._q, this._s.set(vis, vis, vis));
      this.butterflies.setMatrixAt(i, this._m);
    }
    this.butterflies.instanceMatrix.needsUpdate = true;
  }
}
