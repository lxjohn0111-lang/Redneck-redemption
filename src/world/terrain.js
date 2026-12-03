// Heightfield terrain with dirt trails, a lake, ponds, highlands and a mountain rim.
import * as THREE from 'three';
import { noise } from '../core/noise.js';
import { clamp, lerp, smoothstep } from '../core/util.js';

export const WORLD = {
  size: 1000,
  half: 500,
  cells: 400,
  playRadius: 372,
  waterY: 0,
};
export const CAMP = { x: 0, z: 0 };
export const LAKE = { x: 178, z: 178, r: 74 };
export const PONDS = [
  { x: -150, z: -30, r: 19 },
  { x: 236, z: -150, r: 17 },
  { x: -230, z: 160, r: 15 },
];

// Trail network (Catmull-Rom smoothed). w = half width in metres.
export const PATHS = [
  { w: 2.9, pts: [[0, 0], [3, -30], [-8, -70], [-4, -120], [22, -170], [58, -215], [88, -268], [96, -320]] },
  { w: 2.9, pts: [[0, 0], [36, 6], [92, -6], [150, -26], [214, -36], [276, -22], [330, 10]] },
  { w: 2.7, pts: [[0, 0], [24, 34], [60, 78], [92, 112], [112, 136]] },
  { w: 2.8, pts: [[0, 0], [-38, -8], [-96, -26], [-160, -56], [-228, -96], [-292, -140]] },
  { w: 2.7, pts: [[0, 0], [-18, 38], [-52, 96], [-100, 152], [-160, 214], [-214, 268]] },
  { w: 2.3, pts: [[-160, -56], [-150, -130], [-96, -196], [-26, -226], [40, -206]] },
  { w: 2.3, pts: [[150, -26], [186, 30], [198, 92]] },
  { w: 2.2, pts: [[-52, 96], [-140, 70], [-220, 40], [-286, 30]] },
];

function regionFalloff(x, z, cx, cz, r) {
  const d = Math.hypot(x - cx, z - cz);
  return 1 - smoothstep(r * 0.45, r, d);
}

export function pineMask(x, z) {
  let m = 0;
  m = Math.max(m, regionFalloff(x, z, -225, -115, 205));
  m = Math.max(m, regionFalloff(x, z, -70, -255, 160));
  m = Math.max(m, regionFalloff(x, z, 140, -268, 140) * 0.85);
  m = Math.max(m, regionFalloff(x, z, -320, 60, 120) * 0.8);
  m = Math.max(m, regionFalloff(x, z, -40, -95, 70) * 0.7);
  m = Math.max(m, regionFalloff(x, z, 300, 120, 90) * 0.6);
  const n = noise.fbm(x * 0.011 + 40, z * 0.011 - 12, 3);
  return clamp(m * smoothstep(-0.45, 0.2, n + (m - 0.5) * 0.5) * 1.1, 0, 1);
}

export function oakMask(x, z) {
  let m = 0;
  m = Math.max(m, regionFalloff(x, z, -175, 195, 175));
  m = Math.max(m, regionFalloff(x, z, 40, 262, 120));
  m = Math.max(m, regionFalloff(x, z, 95, 40, 60) * 0.5);
  const n = noise.fbm(x * 0.014 - 70, z * 0.014 + 33, 3);
  return clamp(m * smoothstep(-0.4, 0.25, n), 0, 1);
}

export function meadowMask(x, z) {
  let m = 0;
  m = Math.max(m, regionFalloff(x, z, 220, -45, 200));
  m = Math.max(m, regionFalloff(x, z, 70, -110, 90) * 0.8);
  m = Math.max(m, regionFalloff(x, z, -60, 40, 60) * 0.6);
  return m;
}

export function regionName(x, z) {
  const dc = Math.hypot(x - CAMP.x, z - CAMP.z);
  if (dc < 40) return "Dewey's Camp";
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 30) return 'Mirror Lake';
  if (z < -170) return 'Granite Highlands';
  const p = pineMask(x, z), o = oakMask(x, z), m = meadowMask(x, z);
  if (p > 0.45 && p >= o) return 'Whispering Pines';
  if (o > 0.4) return 'Old Oak Hollow';
  if (m > 0.4) return 'Buttercup Meadows';
  return 'Backwoods Valley';
}

function baseHeight(x, z) {
  let h = noise.fbm(x * 0.0042, z * 0.0042, 4) * 15;
  h += noise.fbm(x * 0.017 + 31, z * 0.017 - 17, 3) * 3.4;
  h += noise.noise(x * 0.06, z * 0.06) * 0.45;
  const north = smoothstep(-90, -290, z);
  h += north * (18 + noise.ridge(x * 0.008, z * 0.008, 3) * 30);
  const east = smoothstep(70, 190, x) * (1 - north);
  h = lerp(h, h * 0.5 + noise.fbm(x * 0.0055 + 5, z * 0.0055, 3) * 11, east);
  const r = Math.hypot(x, z) + noise.noise(x * 0.008, z * 0.008) * 28;
  const rim = smoothstep(372, 480, r);
  h += rim * rim * 110 * (0.65 + 0.35 * noise.ridge(x * 0.009, z * 0.009, 3));
  h += smoothstep(330, 380, r) * 6;
  return h + 9;
}

function catmull(points, step = 3) {
  const out = [];
  const P = points.map((p) => new THREE.Vector2(p[0], p[1]));
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const len = p1.distanceTo(p2);
    const n = Math.max(2, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push([x, y]);
    }
  }
  const last = points[points.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

export class Terrain {
  constructor() {
    const N = WORLD.cells;
    this.N = N;
    this.cell = WORLD.size / N;
    this.heights = new Float32Array((N + 1) * (N + 1));
    this.splatN = 512;
    this.pathField = new Float32Array(this.splatN * this.splatN); // 0..1 path proximity
    this.pathSegments = [];
    this.pathPolylines = [];
  }

  /** Generate everything. progress(fraction) is called between steps. */
  async generate(progress = () => {}) {
    this._buildPaths();
    progress(0.1);
    await new Promise((r) => setTimeout(r, 0));
    const N = this.N, half = WORLD.half, cell = this.cell;
    const campH = baseHeight(CAMP.x, CAMP.z);
    this.campH = campH;
    for (let j = 0; j <= N; j++) {
      const z = -half + j * cell;
      for (let i = 0; i <= N; i++) {
        const x = -half + i * cell;
        let h = baseHeight(x, z);
        // camp clearing
        const dc = Math.hypot(x - CAMP.x, z - CAMP.z);
        h = lerp(campH, h, smoothstep(26, 52, dc));
        // lake + ponds
        h = this._carveWater(x, z, h, LAKE.x, LAKE.z, LAKE.r, -4.5);
        for (const p of PONDS) h = this._carveWater(x, z, h, p.x, p.z, p.r, -2.2);
        // trails sink a touch for ruts
        const pr = this.pathAt(x, z);
        h -= smoothstep(0.45, 0.85, pr) * 0.22;
        this.heights[j * (N + 1) + i] = h;
      }
    }
    progress(0.45);
    await new Promise((r) => setTimeout(r, 0));
    this._buildSplat();
    progress(0.75);
    await new Promise((r) => setTimeout(r, 0));
    this._buildHeightTexture();
    this.mesh = this._buildMesh();
    progress(1);
  }

  _carveWater(x, z, h, cx, cz, r, depth) {
    const d = Math.hypot(x - cx, z - cz) + noise.noise(x * 0.04, z * 0.04) * r * 0.12;
    const bed = depth + (1.6 - depth) * smoothstep(0, r, d) ** 1.4;
    const m = 1 - smoothstep(r * 0.8, r * 1.08, d);
    let out = lerp(h, Math.min(h, bed), m);
    const shore = 1 - smoothstep(r * 1.0, r * 1.9, d);
    out = lerp(out, Math.min(out, 1.4 + (out - 1.4) * 0.35), shore);
    return out;
  }

  _buildPaths() {
    const S = this.splatN;
    const tex = WORLD.size / S;
    for (const p of PATHS) {
      const poly = catmull(p.pts, 3);
      this.pathPolylines.push({ w: p.w, poly });
      for (let i = 0; i < poly.length - 1; i++) {
        this.pathSegments.push({ ax: poly[i][0], az: poly[i][1], bx: poly[i + 1][0], bz: poly[i + 1][1], w: p.w });
      }
    }
    const maxD = 9;
    for (const s of this.pathSegments) {
      const minX = Math.min(s.ax, s.bx) - maxD, maxX = Math.max(s.ax, s.bx) + maxD;
      const minZ = Math.min(s.az, s.bz) - maxD, maxZ = Math.max(s.az, s.bz) + maxD;
      const i0 = Math.max(0, Math.floor((minX + WORLD.half) / tex)), i1 = Math.min(S - 1, Math.ceil((maxX + WORLD.half) / tex));
      const j0 = Math.max(0, Math.floor((minZ + WORLD.half) / tex)), j1 = Math.min(S - 1, Math.ceil((maxZ + WORLD.half) / tex));
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      for (let j = j0; j <= j1; j++) {
        const z = -WORLD.half + (j + 0.5) * tex;
        for (let i = i0; i <= i1; i++) {
          const x = -WORLD.half + (i + 0.5) * tex;
          let t = ((x - s.ax) * dx + (z - s.az) * dz) / len2;
          t = clamp(t, 0, 1);
          const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
          // normalised so value 0.6 == trail edge
          const v = clamp(1 - (d / s.w) * 0.4, 0, 1);
          const k = j * S + i;
          if (v > this.pathField[k]) this.pathField[k] = v;
        }
      }
    }
  }

  /** 0..1, >0.6 means on the trail */
  pathAt(x, z) {
    const S = this.splatN;
    const fx = ((x + WORLD.half) / WORLD.size) * S - 0.5;
    const fz = ((z + WORLD.half) / WORLD.size) * S - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= S - 1 || j >= S - 1) return 0;
    const tx = fx - i, tz = fz - j;
    const f = this.pathField;
    const a = f[j * S + i], b = f[j * S + i + 1], c = f[(j + 1) * S + i], d = f[(j + 1) * S + i + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  heightAt(x, z) {
    const N = this.N;
    const fx = (x + WORLD.half) / this.cell;
    const fz = (z + WORLD.half) / this.cell;
    let i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0) i = 0; if (j < 0) j = 0;
    if (i > N - 1) i = N - 1; if (j > N - 1) j = N - 1;
    const tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1);
    const H = this.heights, W = N + 1;
    const ha = H[j * W + i], hb = H[j * W + i + 1], hc = H[(j + 1) * W + i], hd = H[(j + 1) * W + i + 1];
    if (tx + tz <= 1) return ha + (hb - ha) * tx + (hc - ha) * tz;
    return hd + (hc - hd) * (1 - tx) + (hb - hd) * (1 - tz);
  }

  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 1.2;
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  isWater(x, z, margin = 0) { return this.heightAt(x, z) < WORLD.waterY + margin; }

  slopeAt(x, z) { return 1 - this.normalAt(x, z, _n).y; }

  /** grass density 0..1 (used for vegetation + GPU grass) */
  grassDensity(x, z, h, slope) {
    let d = 1;
    d *= 1 - smoothstep(0.5, 0.64, this.pathAt(x, z));
    d *= smoothstep(0.9, 2.0, h);
    d *= 1 - pineMask(x, z) * 0.45;
    d *= 1 - smoothstep(0.32, 0.5, slope);
    const dc = Math.hypot(x - CAMP.x, z - CAMP.z);
    d *= 0.35 + 0.65 * smoothstep(9, 22, dc);
    d *= 0.6 + 0.4 * smoothstep(-0.5, 0.3, noise.noise(x * 0.05 + 9, z * 0.05));
    return clamp(d, 0, 1);
  }

  _buildSplat() {
    const S = this.splatN;
    const data = new Uint8Array(S * S * 4);
    const tex = WORLD.size / S;
    for (let j = 0; j < S; j++) {
      const z = -WORLD.half + (j + 0.5) * tex;
      for (let i = 0; i < S; i++) {
        const x = -WORLD.half + (i + 0.5) * tex;
        const k = j * S + i;
        const h = this.heightAt(x, z);
        data[k * 4] = Math.round(this.pathField[k] * 255);
        data[k * 4 + 1] = Math.round(pineMask(x, z) * 255);
        data[k * 4 + 2] = Math.round((1 - smoothstep(0.6, 2.0, h)) * 255);
        data[k * 4 + 3] = Math.round(clamp(meadowMask(x, z) * 0.8 + oakMask(x, z) * 0.3, 0, 1) * 255);
      }
    }
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    this.splatTex = t;
  }

  _buildHeightTexture() {
    const W = this.N + 1;
    const data = new Uint16Array(W * W * 4);
    const toHalf = THREE.DataUtils.toHalfFloat;
    this.grassField = new Float32Array(W * W);
    for (let j = 0; j < W; j++) {
      const z = -WORLD.half + j * this.cell;
      for (let i = 0; i < W; i++) {
        const x = -WORLD.half + i * this.cell;
        const k = j * W + i;
        const h = this.heights[k];
        const sl = (i > 0 && j > 0 && i < W - 1 && j < W - 1) ? this.slopeAt(x, z) : 0;
        const g = this.grassDensity(x, z, h, sl);
        this.grassField[k] = g;
        const m = meadowMask(x, z);
        const fl = clamp((m * 0.85 + 0.12) * g * smoothstep(-0.2, 0.5, noise.noise(x * 0.03 - 4, z * 0.03 + 8)), 0, 1);
        data[k * 4] = toHalf(h);
        data[k * 4 + 1] = toHalf(g);
        data[k * 4 + 2] = toHalf(fl);
        data[k * 4 + 3] = toHalf(pineMask(x, z));
      }
    }
    const t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    this.heightTex = t;
  }

  grassAt(x, z) {
    const W = this.N + 1;
    const i = clamp(Math.round((x + WORLD.half) / this.cell), 0, W - 1);
    const j = clamp(Math.round((z + WORLD.half) / this.cell), 0, W - 1);
    return this.grassField[j * W + i];
  }

  _buildMesh() {
    const N = this.N, W = N + 1, half = WORLD.half, cell = this.cell;
    const pos = new Float32Array(W * W * 3);
    for (let j = 0; j < W; j++) {
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        pos[k * 3] = -half + i * cell;
        pos[k * 3 + 1] = this.heights[k];
        pos[k * 3 + 2] = -half + j * cell;
      }
    }
    const idx = new Uint32Array(N * N * 6);
    let p = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
        idx[p++] = a; idx[p++] = c; idx[p++] = b;
        idx[p++] = b; idx[p++] = c; idx[p++] = d;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mat = terrainMaterial(this.splatTex);
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }
}

const _n = new THREE.Vector3();

export const GLSL_NOISE = `
float bbHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float bbNoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(bbHash(i), bbHash(i+vec2(1.0,0.0)), u.x), mix(bbHash(i+vec2(0.0,1.0)), bbHash(i+vec2(1.0,1.0)), u.x), u.y); }
float bbFbm(vec2 p){ float s=0.0; float a=0.5; for(int i=0;i<4;i++){ s+=a*bbNoise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5;} return s; }
vec3 srgb(vec3 c){ return pow(c, vec3(2.2)); }
`;

function terrainMaterial(splat) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSplat = { value: splat };
    shader.uniforms.uWorldSize = { value: WORLD.size };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; varying vec3 vWN;
        uniform sampler2D uSplat; uniform float uWorldSize;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `
        {
          vec2 uv = vWPos.xz / uWorldSize + 0.5;
          vec4 sp = texture2D(uSplat, uv);
          float n1 = bbFbm(vWPos.xz * 0.045);
          float n2 = bbNoise(vWPos.xz * 0.6);
          float n3 = bbNoise(vWPos.xz * 2.7);
          // painted grass
          vec3 gLight = srgb(vec3(0.56, 0.77, 0.25));
          vec3 gMid = srgb(vec3(0.42, 0.66, 0.20));
          vec3 gDark = srgb(vec3(0.30, 0.52, 0.16));
          vec3 gYel = srgb(vec3(0.70, 0.78, 0.30));
          vec3 grass = mix(gDark, gMid, smoothstep(0.25, 0.55, n1));
          grass = mix(grass, gLight, smoothstep(0.5, 0.8, n1));
          grass = mix(grass, gYel, sp.a * smoothstep(0.45, 0.75, bbFbm(vWPos.xz*0.02+7.0)) * 0.7);
          grass *= 0.9 + 0.2 * n2;
          grass *= 0.94 + 0.12 * step(0.55, n3);
          // forest floor: needles & moss
          vec3 needles = srgb(vec3(0.47, 0.42, 0.24));
          vec3 moss = srgb(vec3(0.30, 0.47, 0.18));
          vec3 forest = mix(moss, needles, smoothstep(0.35, 0.7, bbFbm(vWPos.xz*0.12)));
          forest *= 0.88 + 0.24 * n2;
          vec3 col = mix(grass, forest, smoothstep(0.35, 0.85, sp.g) * 0.85);
          // shore sand / mud
          vec3 sand = srgb(vec3(0.84, 0.77, 0.58)) * (0.92 + 0.16*n2);
          vec3 mud = srgb(vec3(0.42, 0.40, 0.27));
          vec3 shore = mix(sand, mud, smoothstep(0.2, -1.2, vWPos.y));
          col = mix(col, shore, smoothstep(0.35, 0.75, sp.b));
          // rock on steep slopes
          float steep = smoothstep(0.80, 0.62, vWN.y + (n2-0.5)*0.08);
          vec3 rock = mix(srgb(vec3(0.52, 0.56, 0.62)), srgb(vec3(0.70, 0.73, 0.78)), n1) * (0.85 + 0.3*n3);
          rock = mix(rock, srgb(vec3(0.36,0.52,0.2)), smoothstep(0.75,0.86,vWN.y)*0.5);
          col = mix(col, rock, steep);
          // high snow on the mountain rim
          float snow = smoothstep(62.0, 78.0, vWPos.y + n1*14.0) * smoothstep(0.45, 0.7, vWN.y);
          col = mix(col, srgb(vec3(0.93,0.95,1.0)), snow);
          // dirt trail
          float pr = sp.r + (n2 - 0.5) * 0.09 + (n1-0.5)*0.05;
          float onPath = smoothstep(0.55, 0.63, pr);
          vec3 dirt = mix(srgb(vec3(0.66, 0.55, 0.38)), srgb(vec3(0.82, 0.72, 0.54)), smoothstep(0.62, 0.9, pr));
          dirt *= 0.9 + 0.18 * n2;
          float peb = step(0.86, bbNoise(vWPos.xz * 4.3)) * step(0.5, n2);
          dirt = mix(dirt, srgb(vec3(0.45, 0.38, 0.29)), peb * 0.8);
          col = mix(col, dirt, onPath);
          // grass edge darkening near path rim
          col *= 1.0 - (smoothstep(0.45, 0.56, pr) - onPath) * 0.18;
          diffuseColor.rgb *= col;
        }
      `);
  };
  m.customProgramCacheKey = () => 'terrain_v1';
  return m;
}
