// Trees, bushes, ferns, rocks, logs, mushrooms, reeds and pebbles.
// High-detail meshes near the player, cheap LOD meshes in the distance.
import * as THREE from 'three';
import { RNG, noise, hash2 } from '../core/noise.js';
import { clamp, lerp, smoothstep, col } from '../core/util.js';
import { PartBuilder, sweep, loftY, tube, ellipsoid, lumpify, paint, cyl, cone, sphere, biasNormals } from '../gfx/geo.js';
import { toon, lambert } from '../gfx/materials.js';
import { WORLD, CAMP, pineMask, oakMask, meadowMask, LAKE, PONDS } from './terrain.js';

const C = (h) => col(h);
const tmpC = new THREE.Color();

// ---------------------------------------------------------------- pine
function pineSkirt(pb, y, R, th, k, rot, rng, bright) {
  const P = k * 6;
  const rim = [], mid = [];
  for (let b = 0; b < k; b++) {
    const a0 = (b / k) * Math.PI * 2 + rot;
    const da = (Math.PI * 2) / k;
    const spec = [
      [0, 0.52 + rng.range(-0.05, 0.05), 0.4],
      [0.16, 0.72 + rng.range(-0.06, 0.04), 0.62],
      [0.3, 0.78 + rng.range(-0.08, 0.06), 0.74],
      [0.5, 1.0 + rng.range(-0.06, 0.1), 1.0],
      [0.7, 0.8 + rng.range(-0.08, 0.06), 0.74],
      [0.84, 0.7 + rng.range(-0.06, 0.04), 0.62],
    ];
    for (const [fa, fr, fd] of spec) {
      const a = a0 + fa * da + rng.range(-0.04, 0.04);
      const r = R * fr;
      rim.push([Math.cos(a) * r, y - th * fd + rng.range(-0.08, 0.08) * th, Math.sin(a) * r, fd]);
      mid.push([Math.cos(a) * r * 0.5, y - th * fd * 0.28 + th * 0.06, Math.sin(a) * r * 0.5]);
    }
  }
  const pos = [];
  const cols = [];
  const idx = [];
  const top = [0, y + th * 0.22, 0];
  const bottom = [0, y - th * 0.62, 0];
  const cTop = C(0x214519), cMid = C(0x3a7224), cTip = C(0xa2cf48), cSh = C(0x6ea735), cNotch = C(0x33681f), cUnder = C(0x16301a);
  const push = (p, c) => { pos.push(p[0], p[1], p[2]); cols.push(c.r * bright, c.g * bright, c.b * bright); return pos.length / 3 - 1; };
  const iTop = push(top, cTop);
  const iMid = mid.map((m) => push(m, cMid));
  const iRim = rim.map((r, i) => {
    const kind = i % 6;
    const cc = kind === 3 ? cTip : kind === 0 ? cNotch : (kind === 2 || kind === 4) ? cSh : cMid;
    return push(r, cc);
  });
  const iBot = push(bottom, cUnder);
  // duplicate rim for underside so the top keeps bright normals
  const iRimU = rim.map((r) => push(r, tmpC.copy(cUnder).lerp(cNotch, 0.35)));
  for (let i = 0; i < P; i++) {
    const n = (i + 1) % P;
    idx.push(iTop, iMid[n], iMid[i]);
    idx.push(iMid[i], iRim[n], iRim[i]);
    idx.push(iMid[i], iMid[n], iRim[n]);
    idx.push(iBot, iRimU[i], iRimU[n]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // soften: tilt normals up/outwards on the top surface
  const nrm = g.attributes.normal;
  for (let i = 0; i < nrm.count; i++) {
    if (i >= iBot) continue;
    const px = pos[i * 3], pz = pos[i * 3 + 2];
    const l = Math.hypot(px, pz) || 1;
    const v = new THREE.Vector3(nrm.getX(i) + (px / l) * 0.35, nrm.getY(i) + 0.55, nrm.getZ(i) + (pz / l) * 0.35).normalize();
    nrm.setXYZ(i, v.x, v.y, v.z);
  }
  pb.parts.push(g);
}

function barkColor(dark = 0x5e3420, light = 0x8f5634) {
  return (x, y, z, nx, ny, nz, out) => {
    const a = Math.atan2(z, x);
    const t = noise.noise(a * 2.2, y * 0.35) * 0.5 + 0.5;
    const s = Math.abs(Math.sin(a * 7 + noise.noise(y * 0.2, a) * 2)) > 0.85 ? 0.75 : 1;
    out.copy(C(dark)).lerp(C(light), t).multiplyScalar(s);
    return out;
  };
}

export function buildPine(seed, lod = false) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const H = rng.range(15, 20);
  const Rmax = H * rng.range(0.22, 0.26);
  if (lod) {
    pb.add(cyl(0.18, 0.4, H * 0.5, 6), C(0x6e3f25), { pos: [0, H * 0.25, 0] });
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const r = lerp(Rmax * 1.02, Rmax * 0.3, f);
      const hh = H * 0.3;
      const g = cone(r, hh, 8);
      paint(g, (x, y, z, nx, ny, nz, out) => out.copy(C(0x1f3d1c)).lerp(C(0x86bb3f), smoothstep(-hh / 2, hh / 2, y) * (0.6 + f * 0.4)));
      pb.parts.push(g.translate(0, H * 0.3 + f * H * 0.6 + hh / 2 - hh * 0.1, 0));
      { const q = pb.parts[pb.parts.length - 1]; if (q.index) pb.parts[pb.parts.length - 1] = q.toNonIndexed(); }
      pb.parts[pb.parts.length - 1].deleteAttribute('uv');
    }
    // toNonIndexed parts need an index for merge consistency
    for (const p of pb.parts) if (!p.index) { const n = p.attributes.position.count; p.setIndex([...Array(n).keys()]); }
    return pb.build();
  }
  // trunk with root flare
  const trunkSec = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    const y = t * H;
    const r = lerp(0.42, 0.07, Math.pow(t, 0.9)) + (t < 0.05 ? 0.22 * (1 - t / 0.05) : 0);
    trunkSec.push({ y, rx: r, x: noise.noise(seed, t * 3) * 0.12, z: noise.noise(t * 3, seed) * 0.12 });
  }
  const trunk = loftY(trunkSec, 9);
  pb.add(trunk, barkColor());
  // roots
  for (let r = 0; r < 4; r++) {
    const a = (r / 4) * Math.PI * 2 + rng.range(0, 1);
    const g = tube([
      new THREE.Vector3(0, 0.7, 0),
      new THREE.Vector3(Math.cos(a) * 0.6, 0.2, Math.sin(a) * 0.6),
      new THREE.Vector3(Math.cos(a) * 1.1, -0.15, Math.sin(a) * 1.1),
    ], 0.2, 0.05, 6, 4);
    pb.add(g, C(0x6a3c24));
  }
  const nT = rng.int(8, 10);
  const yb = H * rng.range(0.3, 0.38);
  for (let t = 0; t < nT; t++) {
    const f = t / (nT - 1);
    const y = lerp(yb, H * 0.95, Math.pow(f, 0.92));
    const R = lerp(Rmax, Rmax * 0.16, Math.pow(f, 0.85)) * rng.range(0.92, 1.06);
    const th = Math.max(0.7, R * 0.62);
    const k = R > 2.4 ? 10 : R > 1.4 ? 8 : 6;
    pineSkirt(pb, y, R, th, k, rng.range(0, Math.PI), rng, lerp(0.78, 1.12, f));
  }
  const spike = cone(0.25, 1.6, 6);
  pb.add(spike, (x, y, z, nx, ny, nz, out) => out.copy(C(0x4d8a2d)).lerp(C(0x9fcd4a), smoothstep(-0.8, 0.8, y)), { pos: [0, H * 0.98 + 0.5, 0] });
  return pb.build();
}

// ---------------------------------------------------------------- broadleaf
function canopyColor(y0, y1, hueShift = 0) {
  return (x, y, z, nx, ny, nz, out) => {
    const t = smoothstep(y0, y1, y) * 0.65 + clamp(ny, 0, 1) * 0.45;
    const n = noise.noise(x * 0.6 + hueShift, z * 0.6 + y * 0.4) * 0.12;
    out.copy(C(0x264f1b)).lerp(C(0x5f9e31), clamp(t + n, 0, 1)).lerp(C(0xa6cf52), smoothstep(0.8, 1.1, t + n));
    return out;
  };
}

export function buildOak(seed, lod = false) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const H = rng.range(7.5, 10.5);
  const trunkH = H * 0.45;
  if (lod) {
    pb.add(cyl(0.3, 0.45, trunkH, 6), C(0x7a4a2a), { pos: [0, trunkH / 2, 0] });
    const g = new THREE.IcosahedronGeometry(H * 0.42, 1);
    lumpify(g, 0.6, 0.5, seed);
    pb.add(g, canopyColor(-H * 0.3, H * 0.4), { pos: [0, H * 0.68, 0], scale: [1.15, 0.85, 1.15], normalBias: [0, 1, 0, 0.4] });
    return pb.build();
  }
  const lean = new THREE.Vector3(rng.range(-0.4, 0.4), 0, rng.range(-0.4, 0.4));
  const trunkPts = [
    new THREE.Vector3(0, -0.2, 0),
    new THREE.Vector3(lean.x * 0.2, trunkH * 0.4, lean.z * 0.2),
    new THREE.Vector3(lean.x * 0.6, trunkH * 0.8, lean.z * 0.6),
    new THREE.Vector3(lean.x, trunkH, lean.z),
  ];
  pb.add(tube(trunkPts, 0.55, 0.32, 9, 8), barkColor(0x6b4024, 0xa0683c));
  const top = trunkPts[3];
  const blobs = [];
  const nb = rng.int(3, 4);
  for (let b = 0; b < nb; b++) {
    const a = (b / nb) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const out = rng.range(1.4, 2.4);
    const end = new THREE.Vector3(top.x + Math.cos(a) * out, top.y + rng.range(1.6, 2.8), top.z + Math.sin(a) * out);
    const midp = top.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.3, 0));
    pb.add(tube([top.clone().add(new THREE.Vector3(0, -0.3, 0)), midp, end], 0.28, 0.1, 7, 6), barkColor(0x6b4024, 0x9c643a));
    blobs.push(end);
  }
  blobs.push(new THREE.Vector3(top.x, top.y + rng.range(3.0, 3.8), top.z));
  // canopy blobs
  const cTop = H;
  for (let i = 0; i < blobs.length; i++) {
    const p = blobs[i];
    const r = rng.range(1.9, 2.7) * (i === blobs.length - 1 ? 1.2 : 1);
    const g = new THREE.IcosahedronGeometry(r, 2);
    lumpify(g, r * 0.16, 0.9, seed + i);
    pb.add(g, canopyColor(trunkH, cTop + 1, i), { pos: [p.x, p.y + 0.8, p.z], scale: [1.1, 0.9, 1.1], normalBias: [0, 1, 0, 0.18] });
    // small satellite puffs for silhouette detail
    for (let s = 0; s < 2; s++) {
      const a = rng.range(0, Math.PI * 2);
      const sg = new THREE.IcosahedronGeometry(r * 0.55, 1);
      lumpify(sg, r * 0.08, 1.4, seed + i * 7 + s);
      pb.add(sg, canopyColor(trunkH, cTop + 1, i + s), {
        pos: [p.x + Math.cos(a) * r * 0.9, p.y + 0.6 + rng.range(-0.6, 0.8), p.z + Math.sin(a) * r * 0.9],
        normalBias: [0, 1, 0, 0.18],
      });
    }
  }
  return pb.build();
}

export function buildBirch(seed, lod = false) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const H = rng.range(9, 12);
  const birchBark = (x, y, z, nx, ny, nz, out) => {
    const m = noise.noise(y * 2.2, Math.atan2(z, x) * 1.3 + seed);
    out.copy(C(0xf1ece0));
    if (m > 0.45) out.copy(C(0x2a2622));
    else if (m > 0.3) out.copy(C(0xb9b2a3));
    return out;
  };
  if (lod) {
    pb.add(cyl(0.14, 0.22, H * 0.7, 6), C(0xe9e3d6), { pos: [0, H * 0.35, 0] });
    const g = new THREE.IcosahedronGeometry(2.4, 1);
    lumpify(g, 0.4, 0.6, seed);
    pb.add(g, (x, y, z, nx, ny, nz, out) => out.copy(C(0x6e9f2c)).lerp(C(0xc6df5a), clamp(ny * 0.5 + 0.5, 0, 1)), { pos: [0, H * 0.75, 0], scale: [0.9, 1.4, 0.9] });
    return pb.build();
  }
  pb.add(tube([new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0.2, H * 0.4, 0), new THREE.Vector3(-0.1, H * 0.8, 0.1), new THREE.Vector3(0, H, 0)], 0.26, 0.06, 8, 10), birchBark);
  for (let i = 0; i < 6; i++) {
    const y = H * rng.range(0.5, 0.95);
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(1.2, 2.0) * (1.2 - y / H);
    const g = new THREE.IcosahedronGeometry(r + 0.6, 1);
    lumpify(g, 0.25, 1.1, seed + i);
    pb.add(g, (x, yy, z, nx, ny, nz, out) => out.copy(C(0x4f8224)).lerp(C(0xb8d955), clamp(ny * 0.5 + 0.5 + noise.noise(x, z) * 0.2, 0, 1)), {
      pos: [Math.cos(a) * r * 0.6, y, Math.sin(a) * r * 0.6], scale: [1, 1.15, 1], normalBias: [0, 1, 0, 0.3],
    });
  }
  return pb.build();
}

// ---------------------------------------------------------------- understory
export function buildBush(seed, berries = false) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const n = rng.int(4, 6);
  for (let i = 0; i < n; i++) {
    const r = rng.range(0.55, 0.95);
    const g = new THREE.IcosahedronGeometry(r, 1);
    lumpify(g, r * 0.18, 2.0, seed + i);
    const a = rng.range(0, Math.PI * 2), d = rng.range(0, 0.7);
    pb.add(g, (x, y, z, nx, ny, nz, out) => out.copy(C(0x214a19)).lerp(C(0x6aa836), clamp(y * 0.5 + 0.25 + ny * 0.3, 0, 1)), {
      pos: [Math.cos(a) * d, r * 0.75 + rng.range(0, 0.3), Math.sin(a) * d], normalBias: [0, 1, 0, 0.2],
    });
  }
  if (berries) {
    for (let i = 0; i < 14; i++) {
      const a = rng.range(0, Math.PI * 2), h = rng.range(0.4, 1.3);
      pb.add(sphere(0.07, 6, 4), C(rng.chance(0.5) ? 0xd2263a : 0x3a3ab8), { pos: [Math.cos(a) * 0.95, h, Math.sin(a) * 0.95] });
    }
  }
  return pb.build();
}

export function buildFern(seed) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const fronds = rng.int(6, 9);
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const len = rng.range(0.8, 1.3);
    const pos = [], idx = [], cols = [];
    const seg = 6;
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      const r = t * len;
      const y = Math.sin(t * Math.PI * 0.75) * len * 0.55 - t * t * 0.15;
      const w = Math.sin(t * Math.PI) * 0.22 * (1 - t * 0.3);
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      pos.push(cx + px, y - w * 0.3, cz + pz, cx, y + 0.02, cz, cx - px, y - w * 0.3, cz - pz);
      const c1 = C(0x3e7a24), c2 = C(0x8cc84a);
      const cc = tmpC.copy(c1).lerp(c2, t);
      for (let k = 0; k < 3; k++) cols.push(cc.r, cc.g, cc.b);
      if (s > 0) {
        const b = (s - 1) * 3, c = s * 3;
        idx.push(b, c, b + 1, b + 1, c, c + 1, b + 1, c + 1, b + 2, b + 2, c + 1, c + 2);
        // back faces
        idx.push(b, b + 1, c, b + 1, c + 1, c, b + 1, b + 2, c + 1, b + 2, c + 2, c + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    biasNormals(g, [0, 1, 0, 1.2]);
    pb.parts.push(g);
  }
  return pb.build();
}

export function buildRock(seed, mossy = true) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const g = new THREE.IcosahedronGeometry(1, 3);
  lumpify(g, 0.22, 1.1, seed);
  lumpify(g, 0.06, 3.5, seed + 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i);
    if (y < -0.2) y = -0.2 + (y + 0.2) * 0.3;
    p.setY(i, y);
  }
  g.computeVertexNormals();
  pb.add(g, (x, y, z, nx, ny, nz, out) => {
    const n = noise.noise(x * 2.5 + seed, z * 2.5 + y * 2) * 0.5 + 0.5;
    out.copy(C(0x6f7780)).lerp(C(0xaab2b8), clamp(ny * 0.5 + 0.35 + n * 0.25, 0, 1));
    if (mossy) out.lerp(C(0x5f9a30), smoothstep(0.55, 0.85, ny + n * 0.3) * 0.85);
    return out;
  }, { scale: [rng.range(1.1, 1.5), rng.range(0.7, 0.95), rng.range(0.9, 1.2)] });
  return pb.build();
}

export function buildLog(seed) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const L = rng.range(4, 7);
  const pts = [];
  for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(noise.noise(i * 0.4, seed) * 0.15, 0, -L / 2 + (i / 6) * L));
  const r = rng.range(0.32, 0.48);
  const g = sweep(pts, pts.map(() => r), { segs: 10, capStart: true, capEnd: true, bulge: 0.02 });
  pb.add(g, (x, y, z, nx, ny, nz, out) => {
    const endT = Math.abs(nz);
    if (endT > 0.8) return out.copy(C(0xd9b47c)).lerp(C(0xa87a46), Math.abs(Math.sin(Math.hypot(x, y) * 30)) * 0.6);
    out.copy(barkColor(0x553019, 0x86512e)(x, y, z, nx, ny, nz, out));
    if (ny > 0.55) out.lerp(C(0x5c9a2c), smoothstep(0.55, 0.9, ny + noise.noise(z, x) * 0.3));
    return out;
  }, { pos: [0, r * 0.8, 0] });
  // stubs
  for (let i = 0; i < 3; i++) {
    const z = rng.range(-L / 2.5, L / 2.5);
    const a = rng.range(-1, 1);
    pb.add(cyl(0.05, 0.1, 0.7, 5), C(0x6e4024), { pos: [Math.sin(a) * r, r * 0.8 + Math.cos(a) * r + 0.25, z], rot: [0, 0, -a] });
  }
  return pb.build();
}

export function buildStump(seed) {
  const pb = new PartBuilder();
  const r = 0.45 + hash2(seed, 3) * 0.25;
  const g = loftY([{ y: 0, rx: r * 1.35 }, { y: 0.15, rx: r * 1.05 }, { y: 0.7, rx: r }, { y: 0.72, rx: r * 0.92 }], 10, { bulge: 0.0 });
  pb.add(g, (x, y, z, nx, ny, nz, out) => {
    if (ny > 0.7) return out.copy(C(0xe0be86)).lerp(C(0xa67b47), Math.abs(Math.sin(Math.hypot(x, z) * 28)) * 0.55);
    return barkColor()(x, y, z, nx, ny, nz, out);
  }, { pos: [0, -0.05, 0] });
  return pb.build();
}

export function buildMushrooms(seed) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  const n = rng.int(2, 4);
  for (let i = 0; i < n; i++) {
    const s = rng.range(0.5, 1.1);
    const x = rng.range(-0.3, 0.3), z = rng.range(-0.3, 0.3);
    pb.add(cyl(0.05 * s, 0.07 * s, 0.25 * s, 6), C(0xf3ead7), { pos: [x, 0.12 * s, z] });
    const cap = new THREE.SphereGeometry(0.17 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    pb.add(cap, (px, py, pz, nx, ny, nz, out) => {
      const dots = noise.noise(px * 40, pz * 40 + py * 30) > 0.55;
      return out.copy(dots ? C(0xfff8ea) : C(0xd4252c));
    }, { pos: [x, 0.24 * s, z], scale: [1, 0.75, 1] });
  }
  return pb.build();
}

export function buildReeds(seed) {
  const rng = new RNG(seed);
  const pb = new PartBuilder();
  for (let i = 0; i < 9; i++) {
    const x = rng.range(-0.5, 0.5), z = rng.range(-0.5, 0.5);
    const h = rng.range(1.1, 1.9);
    const lean = rng.range(-0.15, 0.15);
    pb.add(cyl(0.012, 0.025, h, 4), C(0x6c9a3a), { pos: [x, h / 2, z], rot: [lean, 0, lean * 0.5] });
    if (rng.chance(0.6)) pb.add(cyl(0.045, 0.045, 0.28, 6), C(0x6b3d1f), { pos: [x + lean * h * 0.5, h - 0.1, z - lean * h * 0.5] });
  }
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    const h = rng.range(0.7, 1.2);
    const g = cone(0.05, h, 3);
    pb.add(g, (x, y, z, nx, ny, nz, out) => out.copy(C(0x4e7f2a)).lerp(C(0xa8cf58), smoothstep(-h / 2, h / 2, y)), { pos: [Math.cos(a) * 0.3, h / 2, Math.sin(a) * 0.3], rot: [Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3] });
  }
  return pb.build();
}

export function buildPebble(seed) {
  const g = new THREE.IcosahedronGeometry(0.12, 0);
  lumpify(g, 0.03, 9, seed);
  const pb = new PartBuilder();
  pb.add(g, (x, y, z, nx, ny, nz, out) => out.copy(C(0x6a5d4c)).lerp(C(0x9c8f7c), clamp(ny * 0.5 + 0.5, 0, 1)), { scale: [1.3, 0.55, 1] });
  return pb.build();
}

// ---------------------------------------------------------------- instancing with LOD
class LODSet {
  constructor(scene, hiGeo, loGeo, mat, nearDist, farDist, { shadow = true, maxCount } = {}) {
    this.items = [];
    this.near = nearDist;
    this.far = farDist;
    this.hiGeo = hiGeo; this.loGeo = loGeo; this.mat = mat;
    this.scene = scene;
    this.shadow = shadow;
    this.maxCount = maxCount;
  }
  add(x, y, z, rotY, scale, tint = 1, tiltX = 0, tiltZ = 0) {
    const m = new THREE.Matrix4();
    m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, rotY, tiltZ)), new THREE.Vector3(scale, scale, scale));
    this.items.push({ x, z, m, tint });
  }
  finalize() {
    const n = this.items.length;
    this.hi = new THREE.InstancedMesh(this.hiGeo, this.mat, Math.max(1, n));
    this.hi.castShadow = this.shadow;
    this.hi.receiveShadow = true;
    this.hi.frustumCulled = false;
    this.hi.count = 0;
    this.scene.add(this.hi);
    if (this.loGeo) {
      this.lo = new THREE.InstancedMesh(this.loGeo, this.mat, Math.max(1, n));
      this.lo.castShadow = false;
      this.lo.receiveShadow = false;
      this.lo.frustumCulled = false;
      this.lo.count = 0;
      this.scene.add(this.lo);
    }
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.setScalar(this.items[i].tint);
      this.hi.setColorAt(i, c);
      if (this.lo) this.lo.setColorAt(i, c);
    }
  }
  update(cx, cz, camDir) {
    let h = 0, l = 0;
    const near2 = this.near * this.near, far2 = this.far * this.far;
    const c = new THREE.Color();
    for (const it of this.items) {
      const dx = it.x - cx, dz = it.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < near2) {
        this.hi.setMatrixAt(h, it.m);
        c.setScalar(it.tint); this.hi.setColorAt(h, c);
        h++;
      } else if (this.lo && d2 < far2) {
        // skip distant instances behind the camera
        if (camDir && d2 > 6400 && (dx * camDir.x + dz * camDir.z) < -0.35 * Math.sqrt(d2)) continue;
        this.lo.setMatrixAt(l, it.m);
        c.setScalar(it.tint); this.lo.setColorAt(l, c);
        l++;
      }
    }
    this.hi.count = h;
    this.hi.instanceMatrix.needsUpdate = true;
    if (this.hi.instanceColor) this.hi.instanceColor.needsUpdate = true;
    if (this.lo) {
      this.lo.count = l;
      this.lo.instanceMatrix.needsUpdate = true;
      if (this.lo.instanceColor) this.lo.instanceColor.needsUpdate = true;
    }
  }
}

export class Vegetation {
  constructor(scene, terrain, colliders, quality = 'high') {
    this.scene = scene;
    this.terrain = terrain;
    this.colliders = colliders;
    this.quality = quality;
    this.sets = [];
    this.trees = []; // for hives / lookups
    this._timer = 0;
    this.blockers = []; // {x,z,r} areas kept clear (props)
  }

  keepClear(x, z, r) { this.blockers.push({ x, z, r }); }

  _blocked(x, z, pad = 0) {
    for (const b of this.blockers) if (Math.hypot(x - b.x, z - b.z) < b.r + pad) return true;
    return false;
  }

  async build(progress = () => {}) {
    const q = this.quality;
    const near = q === 'low' ? 85 : q === 'medium' ? 110 : 140;
    const foliageMat = toon({ wind: 0.0016, windMode: 'leaf', rim: 0.18 });
    const pineMat = toon({ wind: 0.0011, rim: 0.15 });
    const barkMat = toon({ rim: 0.1 });
    const smallMat = toon({ wind: 0.035, windMode: 'leaf', rim: 0.12, side: THREE.DoubleSide });
    const rockMat = toon({ rim: 0.08 });

    const pines = [0, 1, 2, 3].map((i) => new LODSet(this.scene, buildPine(1000 + i * 17), buildPine(1000 + i * 17, true), pineMat, near, 900));
    const oaks = [0, 1, 2].map((i) => new LODSet(this.scene, buildOak(2000 + i * 31), buildOak(2000 + i * 31, true), foliageMat, near, 900));
    const birches = [0, 1].map((i) => new LODSet(this.scene, buildBirch(3000 + i * 7), buildBirch(3000 + i * 7, true), foliageMat, near, 700));
    progress(0.3);
    await new Promise((r) => setTimeout(r, 0));
    const bushes = [0, 1, 2].map((i) => new LODSet(this.scene, buildBush(400 + i, i === 2), null, foliageMat, near * 0.8, 0));
    const ferns = [0, 1].map((i) => new LODSet(this.scene, buildFern(500 + i), null, smallMat, 55, 0, { shadow: false }));
    const rocks = [0, 1, 2, 3].map((i) => new LODSet(this.scene, buildRock(600 + i, i !== 3), null, rockMat, 300, 0));
    const logs = [0, 1].map((i) => new LODSet(this.scene, buildLog(700 + i), null, barkMat, near, 0));
    const stumps = [new LODSet(this.scene, buildStump(800), null, barkMat, 90, 0)];
    const shrooms = [new LODSet(this.scene, buildMushrooms(900), null, barkMat, 45, 0, { shadow: false })];
    const reeds = [0, 1].map((i) => new LODSet(this.scene, buildReeds(950 + i), null, smallMat, 90, 0, { shadow: false }));
    const pebbles = [0, 1].map((i) => new LODSet(this.scene, buildPebble(990 + i), null, rockMat, 45, 0, { shadow: false }));
    this.sets = [...pines, ...oaks, ...birches, ...bushes, ...ferns, ...rocks, ...logs, ...stumps, ...shrooms, ...reeds, ...pebbles];
    progress(0.55);
    await new Promise((r) => setTimeout(r, 0));

    const T = this.terrain;
    const rng = new RNG(31337);
    const half = 488;
    const cell = 7.5;
    for (let gz = -half; gz < half; gz += cell) {
      for (let gx = -half; gx < half; gx += cell) {
        const x = gx + rng.range(0.5, cell - 0.5);
        const z = gz + rng.range(0.5, cell - 0.5);
        const r = Math.hypot(x, z);
        if (r > 485) continue;
        const h = T.heightAt(x, z);
        const path = T.pathAt(x, z);
        const dc = Math.hypot(x - CAMP.x, z - CAMP.z);
        const slope = T.slopeAt(x, z);
        const p = pineMask(x, z), o = oakMask(x, z), m = meadowMask(x, z);
        const rim = smoothstep(350, 410, r);
        const blocked = this._blocked(x, z, 3);
        const okTree = h > 1.6 && path < 0.38 && dc > 34 && !blocked && slope < 0.55;
        const u = rng.next();
        const pPine = p * 0.62 + rim * 0.62 + 0.03 * (1 - m);
        const pOak = o * 0.5 + m * 0.012 + 0.012;
        const pBirch = (1 - smoothstep(LAKE.r + 10, LAKE.r + 70, Math.hypot(x - LAKE.x, z - LAKE.z))) * 0.2 + o * 0.05;
        if (okTree && u < pPine) {
          const s = rng.range(0.75, 1.25) * (rim > 0.5 ? 1.15 : 1);
          const set = rng.pick(pines);
          set.add(x, h - 0.3, z, rng.range(0, 6.28), s, rng.range(0.82, 1.1), rng.range(-0.03, 0.03), rng.range(-0.03, 0.03));
          if (r < 440) this.colliders.addCircle(x, z, 0.42 * s, h - 1, h + 16 * s, 'wood', { tree: 'pine' });
          this.trees.push({ x, z, y: h, s, kind: 'pine' });
        } else if (okTree && u < pPine + pOak) {
          const s = rng.range(0.85, 1.25);
          rng.pick(oaks).add(x, h - 0.2, z, rng.range(0, 6.28), s, rng.range(0.85, 1.1));
          this.colliders.addCircle(x, z, 0.55 * s, h - 1, h + 5 * s, 'wood', { tree: 'oak' });
          this.trees.push({ x, z, y: h, s, kind: 'oak' });
        } else if (okTree && u < pPine + pOak + pBirch) {
          const s = rng.range(0.85, 1.2);
          rng.pick(birches).add(x, h - 0.2, z, rng.range(0, 6.28), s, rng.range(0.9, 1.1));
          this.colliders.addCircle(x, z, 0.3 * s, h - 1, h + 10 * s, 'wood', { tree: 'birch' });
          this.trees.push({ x, z, y: h, s, kind: 'birch' });
        }
        if (r > 440) continue;
        // understory in sub cells
        for (let k = 0; k < 3; k++) {
          const sx = gx + rng.range(0, cell), sz = gz + rng.range(0, cell);
          const sh = T.heightAt(sx, sz);
          const sp = T.pathAt(sx, sz);
          const sdc = Math.hypot(sx - CAMP.x, sz - CAMP.z);
          const roll = rng.next();
          const forest = Math.max(p, o);
          if (sh < 0.9 && sh > -0.6 && roll < 0.35) {
            rng.pick(reeds).add(sx, sh - 0.1, sz, rng.range(0, 6.28), rng.range(0.8, 1.3));
            continue;
          }
          if (sh < 1.3 || this._blocked(sx, sz, 1)) continue;
          if (sp > 0.6) {
            if (roll < 0.5) rng.pick(pebbles).add(sx, sh + 0.02, sz, rng.range(0, 6.28), rng.range(0.6, 1.6));
            continue;
          }
          if (sp > 0.45 || sdc < 22) continue;
          if (roll < 0.05 + forest * 0.12) {
            const s = rng.range(0.7, 1.3);
            rng.pick(bushes).add(sx, sh - 0.1, sz, rng.range(0, 6.28), s);
          } else if (roll < 0.05 + forest * 0.12 + p * 0.35 + o * 0.15) {
            rng.pick(ferns).add(sx, sh - 0.05, sz, rng.range(0, 6.28), rng.range(0.8, 1.5));
          } else if (roll < 0.33 + forest * 0.02 + slope * 0.4 && k === 0 && rng.chance(0.25 + slope)) {
            const s = rng.range(0.4, 1.0) * (rng.chance(0.15) ? 2.6 : 1);
            const set = rng.pick(rocks);
            set.add(sx, sh - 0.15 * s, sz, rng.range(0, 6.28), s, rng.range(0.85, 1.1));
            if (s > 0.7) this.colliders.addSphere(sx, sh + 0.1 * s, sz, 1.05 * s, 'rock');
          } else if (forest > 0.4 && roll > 0.97) {
            const s = rng.range(0.8, 1.2);
            const rot = rng.range(0, 6.28);
            rng.pick(logs).add(sx, sh - 0.05, sz, rot, s);
            this.colliders.addBox(sx, sz, 0.45 * s, 2.6 * s, -rot, sh - 0.5, sh + 0.9 * s, 'wood');
          } else if (forest > 0.3 && roll > 0.93) {
            rng.pick(shrooms).add(sx, sh - 0.02, sz, rng.range(0, 6.28), rng.range(0.8, 1.6));
          } else if (roll > 0.985) {
            stumps[0].add(sx, sh, sz, rng.range(0, 6.28), rng.range(0.8, 1.3));
            this.colliders.addCircle(sx, sz, 0.5, sh - 1, sh + 0.65, 'wood');
          }
        }
      }
    }
    // big boulder clusters for landmarks
    const brng = new RNG(99);
    for (let i = 0; i < 70; i++) {
      const a = brng.range(0, Math.PI * 2), d = brng.range(60, 360);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = T.heightAt(x, z);
      if (h < 1.5 || T.pathAt(x, z) > 0.35 || this._blocked(x, z, 5)) continue;
      const s = brng.range(1.8, 3.6);
      rocks[brng.int(0, 3)].add(x, h - 0.3 * s, z, brng.range(0, 6.28), s, brng.range(0.85, 1.05));
      this.colliders.addSphere(x, h + 0.1 * s, z, 1.05 * s, 'rock');
    }
    progress(0.85);
    for (const s of this.sets) s.finalize();
    this.update(new THREE.Vector3(0, 0, 0), 1, true);
    progress(1);
  }

  update(camPos, dt, force = false, camDir = null) {
    this._timer -= dt;
    if (!force && this._timer > 0) return;
    this._timer = 0.35;
    for (const s of this.sets) s.update(camPos.x, camPos.z, camDir);
  }

  nearestTree(x, z, kind, maxD = 1e9) {
    let best = null, bd = maxD;
    for (const t of this.trees) {
      if (kind && t.kind !== kind) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }
}
