// Procedural animal models + procedural animation (walk/trot/gallop/graze/alert/attack/death).
// Every creature: one SkinnedMesh, ball-jointed limbs, big googly eyes with rattling pupils.
import * as THREE from 'three';
import { RigBuilder, PAT, GooglySim, characterMaterial } from './rig.js';
import { loftZ, loftY, sweep, tube, ellipsoid, sphere, cone, cyl, lumpify, box } from '../gfx/geo.js';
import { col, clamp, lerp, smoothstep, damp } from '../core/util.js';
import { noise } from '../core/noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const tmp = new THREE.Color();

function fur(main, belly, back, bellyStart = -0.3) {
  const cm = col(main), cb = col(belly), ck = col(back);
  return (x, y, z, nx, ny, nz, out) => {
    out.copy(cm);
    if (ny > 0.45) out.lerp(ck, Math.min(1, (ny - 0.45) / 0.5) * 0.85);
    out.lerp(cb, smoothstep(bellyStart, bellyStart - 0.35, ny));
    return out;
  };
}
function grad(a, b, y0, y1) {
  const ca = col(a), cb = col(b);
  return (x, y, z, nx, ny, nz, out) => out.copy(ca).lerp(cb, smoothstep(y0, y1, y));
}

// ------------------------------------------------------------------ species model params
export const MODELS = {
  doe: {
    body: { len: 1.22, rx: 0.25, ry: 0.31, y: 1.02 },
    neck: { len: 0.56, r: 0.105, angle: 1.0, ry: 1.25 },
    head: { r: 0.135, snout: 0.25, snoutR: 0.07, drop: 0.06 },
    legs: { r: 0.058, spread: 0.14, fz: 0.31, bz: 0.33, foot: 'hoof', upperFrac: 0.47, thigh: 2.0 },
    ears: { type: 'leaf', size: 0.2 }, tail: { type: 'flag', len: 0.17 }, eye: 0.078,
    c: { main: 0xa8713f, belly: 0xf3e8d4, back: 0x80532f, nose: 0x231a17, hoof: 0x2b2420, inner: 0xf0cfc0, muzzle: 0xf4ecdf, legs: 0x9a693b },
    stride: 1.25, runStride: 3.0,
  },
  buck: {
    body: { len: 1.36, rx: 0.28, ry: 0.34, y: 1.1 },
    neck: { len: 0.58, r: 0.13, angle: 0.95, ry: 1.3 },
    head: { r: 0.145, snout: 0.27, snoutR: 0.075, drop: 0.06 },
    legs: { r: 0.064, spread: 0.155, fz: 0.31, bz: 0.33, foot: 'hoof', upperFrac: 0.47, thigh: 2.0 },
    ears: { type: 'leaf', size: 0.2 }, tail: { type: 'flag', len: 0.18 }, eye: 0.08, antlers: 'deer',
    c: { main: 0x9b6436, belly: 0xf3e8d4, back: 0x6f4526, nose: 0x231a17, hoof: 0x2b2420, inner: 0xf0cfc0, muzzle: 0xf4ecdf, legs: 0x8c5c33, antler: 0xd9c49a },
    stride: 1.3, runStride: 3.2,
  },
  rabbit: {
    body: { len: 0.38, rx: 0.13, ry: 0.14, y: 0.23 },
    neck: { len: 0.07, r: 0.07, angle: 0.9, ry: 1.0 },
    head: { r: 0.085, snout: 0.06, snoutR: 0.045, drop: 0.0 },
    legs: { r: 0.024, spread: 0.07, fz: 0.32, bz: 0.3, foot: 'rabbit', upperFrac: 0.5, thigh: 3.2 },
    ears: { type: 'long', size: 0.2 }, tail: { type: 'puff', len: 0.06 }, eye: 0.048,
    c: { main: 0xa99682, belly: 0xf7f1e8, back: 0x8a7663, nose: 0xe58fa2, hoof: 0xe9e0d6, inner: 0xf4b9c6, muzzle: 0xf7f1e8, legs: 0xa38f7a },
    stride: 0.5, runStride: 1.4, hop: true,
  },
  fox: {
    body: { len: 0.7, rx: 0.13, ry: 0.15, y: 0.42 },
    neck: { len: 0.2, r: 0.07, angle: 0.75, ry: 1.2 },
    head: { r: 0.1, snout: 0.17, snoutR: 0.038, drop: 0.02 },
    legs: { r: 0.032, spread: 0.075, fz: 0.32, bz: 0.32, foot: 'paw', upperFrac: 0.5, thigh: 2.2 },
    ears: { type: 'pointy', size: 0.13 }, tail: { type: 'bushy', len: 0.5, tip: 0xfaf6ee }, eye: 0.056,
    c: { main: 0xe07a2e, belly: 0xfbf3e6, back: 0xc8611f, nose: 0x1d1715, hoof: 0x2a1d18, inner: 0x3a2a22, muzzle: 0xfbf3e6, legs: 0x3a2a22 },
    stride: 0.8, runStride: 2.0, cheeks: 0xfbf3e6,
  },
  wolf: {
    body: { len: 1.02, rx: 0.19, ry: 0.24, y: 0.72 },
    neck: { len: 0.3, r: 0.12, angle: 0.6, ry: 1.25 },
    head: { r: 0.135, snout: 0.22, snoutR: 0.06, drop: 0.02 },
    legs: { r: 0.05, spread: 0.11, fz: 0.32, bz: 0.32, foot: 'paw', upperFrac: 0.5, thigh: 2.1 },
    ears: { type: 'pointy', size: 0.14 }, tail: { type: 'bushy', len: 0.52 }, eye: 0.07, fangs: true,
    c: { main: 0x8e9098, belly: 0xe6e2d9, back: 0x55585f, nose: 0x18181a, hoof: 0x2a2a2c, inner: 0x3d3b3e, muzzle: 0xe6e2d9, legs: 0x8a8c93 },
    stride: 1.1, runStride: 2.8, cheeks: 0xd6d3cc, chestFluff: 0xe6e2d9,
  },
  boar: {
    body: { len: 1.05, rx: 0.27, ry: 0.31, y: 0.6 },
    shape: [[-0.5, 0.3, 0.4, 0.0], [-0.42, 0.72, 0.76, 0.0], [-0.25, 0.88, 0.88, 0.0], [0.0, 0.95, 0.98, 0.03], [0.22, 1.05, 1.1, 0.06], [0.38, 1.0, 1.08, 0.06], [0.48, 0.75, 0.85, 0.02], [0.53, 0.4, 0.5, 0.0]],
    neck: { len: 0.16, r: 0.2, angle: 0.15, ry: 1.1 },
    head: { r: 0.17, snout: 0.3, snoutR: 0.085, drop: 0.1 },
    legs: { r: 0.055, spread: 0.15, fz: 0.32, bz: 0.32, foot: 'hoof', upperFrac: 0.5, thigh: 2.2 },
    ears: { type: 'boar', size: 0.12 }, tail: { type: 'thin', len: 0.2 }, eye: 0.068, tusks: true, mane: true, discNose: true,
    c: { main: 0x5e4231, belly: 0x7d5c45, back: 0x3a2a1f, nose: 0xc9928a, hoof: 0x1e1815, inner: 0xc9928a, muzzle: 0x6e5040, legs: 0x4a3426 },
    stride: 0.85, runStride: 2.2,
  },
  bear: {
    body: { len: 1.5, rx: 0.44, ry: 0.5, y: 0.98 },
    shape: [[-0.5, 0.45, 0.5, -0.02], [-0.42, 0.82, 0.86, 0.0], [-0.25, 0.95, 0.96, 0.02], [0.0, 0.98, 1.0, 0.04], [0.2, 1.0, 1.05, 0.08], [0.36, 0.92, 1.02, 0.08], [0.47, 0.72, 0.8, 0.04], [0.52, 0.42, 0.5, 0.02]],
    neck: { len: 0.3, r: 0.26, angle: 0.3, ry: 1.05 },
    head: { r: 0.25, snout: 0.25, snoutR: 0.115, drop: 0.04 },
    legs: { r: 0.12, spread: 0.24, fz: 0.32, bz: 0.32, foot: 'bearpaw', upperFrac: 0.52, thigh: 1.7 },
    ears: { type: 'round', size: 0.1 }, tail: { type: 'stub', len: 0.08 }, eye: 0.1, fangs: true, hump: true,
    c: { main: 0x6e4527, belly: 0x5b3920, back: 0x4f311c, nose: 0x1a1412, hoof: 0x2a1c14, inner: 0x3a2618, muzzle: 0xc29a6b, legs: 0x4f321e, claw: 0xf2ead8 },
    stride: 1.3, runStride: 2.8,
  },
  moose: {
    body: { len: 1.9, rx: 0.42, ry: 0.5, y: 1.55 },
    shape: [[-0.5, 0.4, 0.45, 0.0], [-0.42, 0.8, 0.84, 0.0], [-0.25, 0.94, 0.94, 0.02], [0.0, 0.94, 0.96, 0.04], [0.22, 1.0, 1.06, 0.08], [0.38, 0.95, 1.06, 0.1], [0.47, 0.72, 0.84, 0.06], [0.52, 0.4, 0.5, 0.04]],
    neck: { len: 0.55, r: 0.2, angle: 0.7, ry: 1.3 },
    head: { r: 0.2, snout: 0.45, snoutR: 0.12, drop: 0.12 },
    legs: { r: 0.085, spread: 0.24, fz: 0.32, bz: 0.33, foot: 'hoof', upperFrac: 0.46, thigh: 2.0 },
    ears: { type: 'leaf', size: 0.24 }, tail: { type: 'stub', len: 0.1 }, eye: 0.1, antlers: 'moose', bell: true, hump: true,
    c: { main: 0x4f3627, belly: 0x3f2b1f, back: 0x34241a, nose: 0x241a15, hoof: 0x1e1814, inner: 0x6f5444, muzzle: 0x6a5242, legs: 0xa48b72, antler: 0xdccaa2 },
    stride: 1.8, runStride: 3.6,
  },
};

const DEFAULT_SHAPE = [[-0.5, 0.35, 0.45, 0.08], [-0.43, 0.8, 0.86, 0.04], [-0.28, 0.98, 1.0, 0.02], [-0.08, 0.92, 0.94, 0.05], [0.12, 0.95, 0.98, 0.0], [0.3, 1.0, 1.02, -0.02], [0.44, 0.8, 0.85, 0.05], [0.51, 0.38, 0.48, 0.1]];

// ------------------------------------------------------------------ builders
function buildLeg(R, P, name, joint, front, side) {
  const L = P.legs;
  const r = L.r;
  const c = P.c;
  const [jx, jy, jz] = joint;
  const footH = L.foot === 'hoof' ? r * 1.1 : L.foot === 'bearpaw' ? r * 0.75 : L.foot === 'rabbit' ? r * 1.2 : r * 0.9;
  const usable = jy - footH;
  const upper = usable * L.upperFrac;
  const lower = usable - upper;
  const kneeY = jy - upper;
  R.bone(name + 'U', 'body', joint);
  R.bone(name + 'L', name + 'U', [jx, kneeY, jz]);
  const legPaint = (x, y, z, nx, ny, nz, out) => out.copy(col(c.main)).lerp(col(c.legs), smoothstep(jy - upper * 0.3, kneeY - lower * 0.3, y));
  const top = front ? 1.6 : L.thigh;
  // upper: thick shoulder / ham tapering to knee
  const zoff = front ? 0.0 : r * 0.6;
  const upperG = loftY([
    { x: jx, y: jy + r * 1.4, rx: r * top * 0.75, rz: r * top * 0.9, z: jz },
    { x: jx, y: jy, rx: r * top, rz: r * top * 1.25, z: jz + (front ? 0 : -r * 0.2) },
    { x: jx, y: jy - upper * 0.45, rx: r * (front ? 1.25 : top * 0.75), rz: r * (front ? 1.45 : top * 0.95), z: jz - zoff * 0.5 },
    { x: jx, y: kneeY + r * 0.2, rx: r * 0.95, rz: r * 1.05, z: jz - zoff },
    { x: jx, y: kneeY - r * 0.4, rx: r * 0.82, rz: r * 0.9, z: jz - zoff },
  ], 12);
  R.add(name + 'U', upperG, legPaint);
  // knee ball
  R.add(name + 'L', sphere(r * 0.95, 10, 8), legPaint, { pos: [jx, kneeY, jz - zoff] });
  // lower (cannon / forearm), hind leg kicks back at the hock
  const hock = front ? 0 : r * 1.3;
  const lowerG = loftY([
    { x: jx, y: kneeY, rx: r * 0.88, rz: r * 0.95, z: jz - zoff },
    { x: jx, y: kneeY - lower * 0.35, rx: r * 0.7, rz: r * 0.8, z: jz - zoff - hock },
    { x: jx, y: kneeY - lower * 0.75, rx: r * 0.62, rz: r * 0.66, z: jz - zoff * 0.3 - hock * 0.4 },
    { x: jx, y: footH + r * 0.2, rx: r * 0.66, rz: r * 0.7, z: jz },
  ], 10);
  R.add(name + 'L', lowerG, legPaint);
  R.add(name + 'L', sphere(r * 0.72, 8, 6), col(c.legs), { pos: [jx, footH + r * 0.15, jz] });
  // feet
  if (L.foot === 'hoof') {
    const hoof = loftY([{ y: footH + r * 0.1, rx: r * 0.72 }, { y: footH * 0.5, rx: r * 0.8, rz: r * 0.9 }, { y: 0.0, rx: r * 0.88, rz: r * 1.05 }], 10, { bulge: 0.05 });
    R.add(name + 'L', hoof, col(c.hoof), { pos: [jx, 0, jz + r * 0.1] });
    R.add(name + 'L', box(r * 0.08, footH * 0.9, r * 0.6), 0x0e0b0a, { pos: [jx, footH * 0.45, jz + r * 0.62] });
    // dew claws
    R.add(name + 'L', sphere(r * 0.22, 6, 4), col(c.hoof), { pos: [jx + side * r * 0.4, footH + r * 0.5, jz - r * 0.7] });
  } else if (L.foot === 'paw' || L.foot === 'bearpaw') {
    const big = L.foot === 'bearpaw';
    const pr = r * (big ? 1.25 : 1.15);
    R.add(name + 'L', ellipsoid(pr, footH * 0.75, pr * 1.35, 12, 8), col(c.legs), { pos: [jx, footH * 0.6, jz + pr * 0.35] });
    for (let t = 0; t < 4; t++) {
      const ox = (t - 1.5) * pr * 0.48;
      R.add(name + 'L', sphere(pr * 0.3, 8, 6), col(c.legs), { pos: [jx + ox, footH * 0.35, jz + pr * 1.25], scale: [1, 0.8, 1.1] });
      const claw = cone(pr * 0.09, pr * (big ? 0.55 : 0.3), 5);
      R.add(name + 'L', claw, col(c.claw || 0xece3d2), { pos: [jx + ox, footH * 0.22, jz + pr * (big ? 1.7 : 1.5)], rot: [Math.PI / 2 + 0.35, 0, 0] });
    }
  } else if (L.foot === 'rabbit') {
    const fl = front ? r * 2.2 : r * 5.2;
    R.add(name + 'L', ellipsoid(r * 1.15, footH * 0.6, fl, 10, 6), col(c.hoof), { pos: [jx, footH * 0.6, jz + fl * 0.55] });
  }
  return { upper, lower, footH };
}

function buildHead(R, P, hp) {
  const H = P.head, c = P.c;
  const r = H.r;
  const sc = V(hp[0], hp[1] + r * 0.3, hp[2] + r * 0.45);
  const tipZ = sc.z + r * 0.55 + H.snout;
  const tipY = sc.y - H.drop - r * 0.18;
  const furHead = fur(c.main, c.muzzle, c.back, -0.45);
  // skull
  R.add('head', ellipsoid(r * 0.95, r * 0.98, r * 1.02, 18, 14), furHead, { pos: [sc.x, sc.y, sc.z] });
  // cheeks
  R.add('head', ellipsoid(r * 0.55, r * 0.5, r * 0.6, 10, 8), furHead, { pos: [sc.x + r * 0.45, sc.y - r * 0.28, sc.z + r * 0.25] });
  R.add('head', ellipsoid(r * 0.55, r * 0.5, r * 0.6, 10, 8), furHead, { pos: [sc.x - r * 0.45, sc.y - r * 0.28, sc.z + r * 0.25] });
  // snout
  const sR = H.snoutR;
  const snout = loftZ([
    { z: sc.z - r * 0.1, rx: r * 0.72, ry: r * 0.7, y: sc.y - r * 0.02 },
    { z: sc.z + r * 0.45, rx: sR * 1.45, ry: sR * 1.35, y: sc.y - H.drop * 0.35 - r * 0.08 },
    { z: tipZ - sR * 0.6, rx: sR * 1.1, ry: sR * 1.05, y: tipY },
    { z: tipZ, rx: sR * 0.85, ry: sR * 0.8, y: tipY + sR * 0.05 },
  ], 14, { bulge: 0.5 });
  const muzzleT = (x, y, z, nx, ny, nz, out) => {
    out.copy(col(c.main)).lerp(col(c.muzzle), smoothstep(sc.z + r * 0.2, tipZ - sR, z) * 0.9);
    if (ny > 0.6) out.lerp(col(c.back), 0.35);
    return out;
  };
  R.add('head', snout, muzzleT);
  // nose
  if (P.discNose) {
    R.add('head', cyl(sR * 0.95, sR * 0.95, sR * 0.5, 14), col(c.nose), { pos: [0, tipY + sR * 0.05, tipZ + sR * 0.05], rot: [Math.PI / 2, 0, 0] });
    R.add('head', sphere(sR * 0.18, 6, 4), 0x2a1a18, { pos: [sR * 0.35, tipY + sR * 0.05, tipZ + sR * 0.3] });
    R.add('head', sphere(sR * 0.18, 6, 4), 0x2a1a18, { pos: [-sR * 0.35, tipY + sR * 0.05, tipZ + sR * 0.3] });
  } else {
    R.add('head', ellipsoid(sR * 0.75, sR * 0.55, sR * 0.55, 12, 8), col(c.nose), { pos: [0, tipY + sR * 0.35, tipZ - sR * 0.05] });
    R.add('head', sphere(sR * 0.14, 6, 4), 0x050505, { pos: [sR * 0.3, tipY + sR * 0.25, tipZ + sR * 0.4] });
    R.add('head', sphere(sR * 0.14, 6, 4), 0x050505, { pos: [-sR * 0.3, tipY + sR * 0.25, tipZ + sR * 0.4] });
  }
  // mouth interior
  R.add('head', ellipsoid(sR * 0.85, sR * 0.35, H.snout * 0.38, 10, 6), 0x7a2630, { pos: [0, tipY - sR * 0.55, tipZ - H.snout * 0.42] });
  // jaw
  const jp = [0, sc.y - r * 0.5, sc.z + r * 0.25];
  R.bone('jaw', 'head', jp);
  const jaw = loftZ([
    { z: jp[2] - r * 0.1, rx: r * 0.5, ry: r * 0.25, y: jp[1] },
    { z: tipZ - sR * 1.6, rx: sR * 1.0, ry: sR * 0.42, y: tipY - sR * 0.75 },
    { z: tipZ - sR * 0.35, rx: sR * 0.65, ry: sR * 0.32, y: tipY - sR * 0.72 },
  ], 10, { bulge: 0.6 });
  R.add('jaw', jaw, col(c.muzzle));
  // tongue (hidden until needed)
  const tp = [0, tipY - sR * 0.6, tipZ - H.snout * 0.5];
  R.bone('tongue', 'jaw', tp);
  const tongue = loftZ([
    { z: tp[2], rx: sR * 0.55, ry: sR * 0.18, y: tp[1] },
    { z: tp[2] + H.snout * 0.6, rx: sR * 0.62, ry: sR * 0.17, y: tp[1] - sR * 0.1 },
    { z: tp[2] + H.snout * 1.05, rx: sR * 0.5, ry: sR * 0.15, y: tp[1] - sR * 0.6 },
  ], 10, { bulge: 0.9 });
  R.add('tongue', tongue, 0xef6f86, { pat: PAT.NONE });
  // teeth / fangs
  if (P.fangs) {
    for (const s of [-1, 1]) {
      R.add('head', cone(sR * 0.16, sR * 0.55, 6), 0xfbf7ee, { pos: [s * sR * 0.55, tipY - sR * 0.75, tipZ - sR * 0.6], rot: [Math.PI, 0, 0], pat: PAT.NONE });
      R.add('jaw', cone(sR * 0.13, sR * 0.42, 6), 0xfbf7ee, { pos: [s * sR * 0.45, tipY - sR * 0.42, tipZ - sR * 0.75], pat: PAT.NONE });
    }
  }
  if (P.tusks) {
    for (const s of [-1, 1]) {
      const t = tube([V(s * sR * 0.8, tipY - sR * 0.5, tipZ - sR * 1.4), V(s * sR * 1.35, tipY - sR * 0.1, tipZ - sR * 1.0), V(s * sR * 1.55, tipY + sR * 0.8, tipZ - sR * 1.2)], sR * 0.22, sR * 0.04, 6, 6);
      R.add('jaw', t, 0xf6efdc, { pat: PAT.NONE });
    }
  }
  // googly eyes
  const er = P.eye;
  const eyes = [];
  for (const s of [-1, 1]) {
    const ec = [sc.x + s * r * 0.5, sc.y + r * 0.42, sc.z + r * 0.55];
    eyes.push(R.googly('head', s > 0 ? 'pupilL' : 'pupilR', ec, [s * 0.5, 0.28, 0.82], er));
    // brow
    const bp = [ec[0], ec[1] + er * 1.05, ec[2] + er * 0.2];
    const bn = s > 0 ? 'browL' : 'browR';
    R.bone(bn, 'head', bp);
    R.add(bn, ellipsoid(er * 0.85, er * 0.18, er * 0.3, 10, 6), col(c.back), { pos: bp, rot: [0.2, s * 0.35, 0] });
  }
  // ears
  const E = P.ears;
  for (const s of [-1, 1]) {
    const bn = s > 0 ? 'earL' : 'earR';
    const ep = [s * r * 0.62, sc.y + r * 0.62, sc.z - r * 0.35];
    R.bone(bn, 'head', ep);
    const z = E.size;
    if (E.type === 'leaf') {
      R.add(bn, ellipsoid(z * 0.3, z * 0.62, z * 0.12, 12, 8), fur(c.main, c.main, c.back), { pos: [ep[0] + s * z * 0.5, ep[1] + z * 0.25, ep[2]], rot: [0, 0, -s * 1.05] });
      R.add(bn, ellipsoid(z * 0.22, z * 0.48, z * 0.05, 10, 6), col(c.inner), { pos: [ep[0] + s * z * 0.5, ep[1] + z * 0.26, ep[2] + z * 0.07], rot: [0, 0, -s * 1.05], pat: PAT.NONE });
    } else if (E.type === 'long') {
      R.add(bn, ellipsoid(z * 0.17, z * 0.62, z * 0.08, 12, 8), fur(c.main, c.main, c.back), { pos: [ep[0] + s * z * 0.08, ep[1] + z * 0.58, ep[2] - z * 0.08], rot: [-0.25, 0, -s * 0.18] });
      R.add(bn, ellipsoid(z * 0.11, z * 0.5, z * 0.04, 10, 6), col(c.inner), { pos: [ep[0] + s * z * 0.08, ep[1] + z * 0.6, ep[2] - z * 0.05], rot: [-0.25, 0, -s * 0.18], pat: PAT.NONE });
    } else if (E.type === 'pointy' || E.type === 'boar') {
      const g = cone(z * 0.42, z, 4);
      g.scale(1, 1, 0.42);
      const fwd = E.type === 'boar' ? 0.7 : 0.05;
      R.add(bn, g, fur(c.main, c.main, c.back), { pos: [ep[0] + s * z * 0.15, ep[1] + z * 0.42, ep[2]], rot: [fwd, s * 0.4, -s * 0.28] });
      const gi = cone(z * 0.28, z * 0.7, 4);
      gi.scale(1, 1, 0.2);
      R.add(bn, gi, col(c.inner), { pos: [ep[0] + s * z * 0.15, ep[1] + z * 0.36, ep[2] + z * 0.06], rot: [fwd, s * 0.4, -s * 0.28], pat: PAT.NONE });
    } else if (E.type === 'round') {
      R.add(bn, ellipsoid(z * 0.95, z * 0.9, z * 0.45, 10, 8), fur(c.main, c.main, c.back), { pos: [ep[0], ep[1] + z * 0.35, ep[2]] });
      R.add(bn, ellipsoid(z * 0.6, z * 0.55, z * 0.2, 8, 6), col(c.inner), { pos: [ep[0], ep[1] + z * 0.35, ep[2] + z * 0.28], pat: PAT.NONE });
    }
  }
  // cheek tufts
  if (P.cheeks) {
    for (const s of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const g = cone(r * 0.22, r * 0.6, 5);
        R.add('head', g, col(P.cheeks), { pos: [s * r * (0.85 + k * 0.05), sc.y - r * (0.3 + k * 0.2), sc.z - r * 0.15], rot: [-1.4 - k * 0.2, 0, s * 0.9] });
      }
    }
  }
  // antlers
  if (P.antlers === 'deer') {
    const ac = col(c.antler);
    const antPaint = (x, y, z, nx, ny, nz, out) => out.copy(col(0x8c7350)).lerp(ac, smoothstep(sc.y + r * 0.6, sc.y + r * 2.5, y)).lerp(col(0xfbf5e6), smoothstep(sc.y + r * 3.2, sc.y + r * 4.5, y));
    for (const s of [-1, 1]) {
      const b0 = V(s * r * 0.35, sc.y + r * 0.8, sc.z - r * 0.1);
      const main = [b0, V(s * r * 1.2, sc.y + r * 1.8, sc.z - r * 0.6), V(s * r * 1.9, sc.y + r * 2.8, sc.z - r * 0.2), V(s * r * 1.7, sc.y + r * 3.5, sc.z + r * 0.8), V(s * r * 1.2, sc.y + r * 3.9, sc.z + r * 1.5)];
      R.add('head', tube(main, r * 0.16, r * 0.05, 7, 12), antPaint, { pat: PAT.NONE });
      const curve = new THREE.CatmullRomCurve3(main);
      for (const [t, len, lean] of [[0.3, 1.2, -0.2], [0.55, 1.6, 0.0], [0.78, 1.3, 0.2]]) {
        const p0 = curve.getPoint(t);
        const p1 = p0.clone().add(V(s * r * 0.1, r * len * 0.6, r * lean));
        const p2 = p0.clone().add(V(s * r * 0.05, r * len, r * (lean + 0.25)));
        R.add('head', tube([p0, p1, p2], r * 0.1, r * 0.03, 6, 6), antPaint, { pat: PAT.NONE });
      }
      // brow tine
      const p0 = curve.getPoint(0.08);
      R.add('head', tube([p0, p0.clone().add(V(s * r * 0.15, r * 0.4, r * 0.4)), p0.clone().add(V(s * r * 0.1, r * 0.75, r * 0.75))], r * 0.08, r * 0.03, 6, 5), antPaint, { pat: PAT.NONE });
      // burr
      R.add('head', sphere(r * 0.2, 8, 6), col(0x7a6446), { pos: [b0.x, b0.y, b0.z], pat: PAT.NONE });
    }
  } else if (P.antlers === 'moose') {
    const antPaint = (x, y, z, nx, ny, nz, out) => out.copy(col(0x9c8463)).lerp(col(c.antler), smoothstep(sc.y, sc.y + r * 2, y));
    for (const s of [-1, 1]) {
      const b0 = V(s * r * 0.45, sc.y + r * 0.7, sc.z - r * 0.15);
      R.add('head', tube([b0, V(s * r * 1.2, sc.y + r * 1.0, sc.z - r * 0.25), V(s * r * 1.8, sc.y + r * 1.15, sc.z - r * 0.2)], r * 0.17, r * 0.12, 7, 6), antPaint, { pat: PAT.NONE });
      // palm
      const palm = loftZ([
        { z: -r * 0.9, rx: r * 0.5, ry: r * 0.08 },
        { z: -r * 0.2, rx: r * 1.15, ry: r * 0.1 },
        { z: r * 0.6, rx: r * 1.25, ry: r * 0.09 },
        { z: r * 1.3, rx: r * 0.7, ry: r * 0.07 },
      ], 12, { bulge: 0.3 });
      palm.rotateZ(s * 0.5);
      palm.rotateX(-0.25);
      palm.translate(s * r * 2.6, sc.y + r * 1.6, sc.z - r * 0.25);
      R.add('head', palm, antPaint, { pat: PAT.NONE });
      for (let k = 0; k < 6; k++) {
        const g = cone(r * 0.09, r * 0.6, 5);
        const t = k / 5;
        R.add('head', g, col(0xf0e6cc), { pos: [s * r * (2.4 + t * 1.3), sc.y + r * (2.1 + Math.sin(t * Math.PI) * 0.55), sc.z + r * (-0.9 + t * 1.9)], rot: [0.2, 0, -s * (0.3 + t * 0.5)], pat: PAT.NONE });
      }
    }
  }
  return { eyes, sc, tipZ, tipY };
}

function buildTail(R, P, bodyY) {
  const B = P.body, T = P.tail, c = P.c;
  const tp = [0, bodyY + B.ry * 0.45, -B.len * 0.46];
  R.bone('tail', 'body', tp);
  const len = T.len;
  const tp2 = [0, tp[1] + len * 0.2, tp[2] - len * 0.55];
  R.bone('tail2', 'tail', tp2);
  if (T.type === 'flag') {
    R.add('tail', ellipsoid(len * 0.35, len * 0.2, len * 0.6, 10, 8), (x, y, z, nx, ny, nz, out) => out.copy(col(c.back)).lerp(col(0xfbf8f2), smoothstep(0.1, -0.4, ny)), { pos: [0, tp[1] - len * 0.05, tp[2] - len * 0.4], rot: [0.6, 0, 0] });
    R.add('tail', ellipsoid(len * 0.38, len * 0.35, len * 0.2, 8, 6), 0xfbf8f2, { pos: [0, tp[1] - len * 0.25, tp[2] - len * 0.05] });
  } else if (T.type === 'puff') {
    const g = new THREE.IcosahedronGeometry(len * 1.15, 2);
    lumpify(g, len * 0.2, 25, 3);
    R.add('tail', g, 0xfdfcf8, { pos: [0, tp[1], tp[2] - len * 0.2] });
  } else if (T.type === 'bushy') {
    const tip = T.tip || c.back;
    const g1 = loftZ([{ z: 0, rx: len * 0.1, ry: len * 0.1 }, { z: -len * 0.45, rx: len * 0.2, ry: len * 0.2 }, { z: -len * 0.62, rx: len * 0.22, ry: len * 0.22 }], 10);
    g1.rotateX(-0.5);
    g1.translate(tp[0], tp[1], tp[2]);
    R.add('tail', g1, fur(c.main, c.belly, c.back));
    const g2 = loftZ([{ z: 0, rx: len * 0.21, ry: len * 0.21 }, { z: -len * 0.3, rx: len * 0.19, ry: len * 0.19 }, { z: -len * 0.55, rx: len * 0.06, ry: len * 0.06 }], 10, { bulge: 0.7 });
    const p2 = V(0, tp[1] - len * 0.3, tp[2] - len * 0.5);
    R.bone('tail3', 'tail2', [p2.x, p2.y, p2.z]);
    g2.rotateX(-0.9);
    g2.translate(p2.x, p2.y, p2.z);
    R.add('tail3', g2, (x, y, z, nx, ny, nz, out) => out.copy(col(c.main)).lerp(col(tip), smoothstep(p2.z - len * 0.2, p2.z - len * 0.4, z)));
  } else if (T.type === 'thin') {
    R.add('tail', tube([V(tp[0], tp[1], tp[2]), V(0, tp[1] - len * 0.3, tp[2] - len * 0.2), V(0, tp[1] - len * 0.7, tp[2] - len * 0.25)], len * 0.06, len * 0.04, 6, 6), col(c.main));
    R.add('tail', ellipsoid(len * 0.1, len * 0.22, len * 0.1, 6, 6), col(c.back), { pos: [0, tp[1] - len * 0.8, tp[2] - len * 0.25] });
  } else {
    R.add('tail', ellipsoid(len * 0.6, len * 0.5, len * 0.8, 8, 6), col(c.main), { pos: [0, tp[1], tp[2] - len * 0.2] });
  }
}

export function buildQuadruped(key, opts = {}) {
  const P = MODELS[key];
  const R = new RigBuilder(PAT.FUR);
  const B = P.body;
  const bodyY = B.y;
  const c = P.c;
  if (opts.legendary) {
    c.__orig = c.__orig || { ...c };
  }
  R.bone('root', null, [0, 0, 0]);
  R.bone('body', 'root', [0, bodyY, 0]);
  // body
  const shape = P.shape || DEFAULT_SHAPE;
  const bodyG = loftZ(shape.map(([z, rx, ry, y]) => ({ z: z * B.len, rx: rx * B.rx, ry: ry * B.ry, y: bodyY + y * B.ry })), 18, { bulge: 0.6 });
  R.add('body', bodyG, fur(c.main, c.belly, c.back, -0.35));
  if (P.hump) R.add('body', ellipsoid(B.rx * 0.75, B.ry * 0.45, B.len * 0.22, 12, 8), fur(c.main, c.main, c.back), { pos: [0, bodyY + B.ry * 0.82, B.len * 0.24] });
  if (P.mane) {
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const z = lerp(-B.len * 0.25, B.len * 0.55, t);
      const yy = bodyY + B.ry * (0.95 + Math.sin(t * Math.PI) * 0.12);
      const g = cone(B.rx * 0.12, B.ry * (0.28 + Math.sin(t * Math.PI) * 0.18), 4);
      R.add('body', g, col(0x2a1d15), { pos: [0, yy, z], rot: [-0.5, 0, (i % 2 ? 0.25 : -0.25)] });
    }
  }
  if (P.chestFluff) {
    for (let i = 0; i < 4; i++) {
      R.add('body', ellipsoid(B.rx * 0.5, B.ry * 0.38, B.rx * 0.38, 8, 6), col(P.chestFluff), { pos: [(i % 2 - 0.5) * B.rx * 0.5, bodyY - B.ry * (0.05 + i * 0.12), B.len * 0.47 + (i < 2 ? 0 : -0.02)] });
    }
  }
  // neck
  const N = P.neck;
  const nb = [0, bodyY + B.ry * 0.38, B.len * 0.36];
  R.bone('neck', 'body', nb);
  const ne = [0, nb[1] + Math.sin(N.angle) * N.len, nb[2] + Math.cos(N.angle) * N.len];
  const dir = V(0, ne[1] - nb[1], ne[2] - nb[2]).normalize();
  const nr = N.r;
  const neckG = sweep(
    [V(0, nb[1] - dir.y * nr, nb[2] - dir.z * nr), V(...nb), V(0, (nb[1] + ne[1]) / 2, (nb[2] + ne[2]) / 2), V(...ne), V(0, ne[1] + dir.y * nr * 0.6, ne[2] + dir.z * nr * 0.6)],
    [[nr * 1.5, nr * 1.6 * N.ry], [nr * 1.35, nr * 1.45 * N.ry], [nr * 1.08, nr * 1.15 * N.ry], [nr * 0.95, nr * N.ry], [nr * 0.8, nr * 0.85 * N.ry]],
    { segs: 14, bulge: 0.5 },
  );
  R.add('neck', neckG, fur(c.main, c.muzzle, c.back, -0.2));
  if (key === 'doe' || key === 'buck') {
    R.add('neck', ellipsoid(nr * 0.7, nr * 0.55, nr * 0.35, 8, 6), 0xfbf8f2, { pos: [0, ne[1] - nr * 0.6, ne[2] + nr * 0.55] });
  }
  if (P.bell) {
    R.bone('bell', 'neck', [0, ne[1] - nr * 1.0, ne[2] - nr * 0.2]);
    R.add('bell', ellipsoid(nr * 0.3, nr * 1.2, nr * 0.4, 8, 8), col(c.back), { pos: [0, ne[1] - nr * 1.9, ne[2] - nr * 0.3] });
  }
  R.bone('head', 'neck', ne);
  const head = buildHead(R, P, ne);
  // legs
  const L = P.legs;
  const legs = {};
  const fj = (s) => [s * L.spread, bodyY - B.ry * 0.38, B.len * L.fz];
  const bj = (s) => [s * L.spread, bodyY - B.ry * 0.3, -B.len * L.bz];
  legs.FL = buildLeg(R, P, 'legFL', fj(1), true, 1);
  legs.FR = buildLeg(R, P, 'legFR', fj(-1), true, -1);
  legs.BL = buildLeg(R, P, 'legBL', bj(1), false, 1);
  legs.BR = buildLeg(R, P, 'legBR', bj(-1), false, -1);
  buildTail(R, P, bodyY);
  const mat = opts.material || characterMaterial();
  const out = R.build(mat);
  out.kind = 'quad';
  out.key = key;
  out.P = P;
  out.eyes = head.eyes;
  out.dims = { bodyY, len: B.len, rx: B.rx, ry: B.ry, headR: P.head.r, height: head.sc.y + P.head.r, legs };
  out.hitboxes = [
    { bone: 'body', off: V(0, 0, B.len * 0.22), r: Math.max(B.rx, B.ry) * 1.08, part: 'body' },
    { bone: 'body', off: V(0, 0, -B.len * 0.22), r: Math.max(B.rx, B.ry) * 1.05, part: 'body' },
    { bone: 'neck', off: V(0, (ne[1] - nb[1]) * 0.5, (ne[2] - nb[2]) * 0.5), r: nr * 1.5, part: 'neck' },
    { bone: 'head', off: V(0, P.head.r * 0.25, P.head.r * 0.5 + P.head.snout * 0.3), r: P.head.r * 1.25 + P.head.snout * 0.15, part: 'head' },
    { bone: 'legFLL', off: V(0, -legs.FL.lower * 0.4, 0), r: L.r * 2.2, part: 'leg' },
    { bone: 'legFRL', off: V(0, -legs.FR.lower * 0.4, 0), r: L.r * 2.2, part: 'leg' },
    { bone: 'legBLU', off: V(0, -legs.BL.upper * 0.5, 0), r: L.r * 2.4, part: 'leg' },
    { bone: 'legBRU', off: V(0, -legs.BR.upper * 0.5, 0), r: L.r * 2.4, part: 'leg' },
  ];
  return out;
}

// ------------------------------------------------------------------ birds
export const BIRDS = {
  turkey: {
    body: { len: 0.62, rx: 0.22, ry: 0.23, y: 0.5 },
    neckLen: 0.34, headR: 0.06, eye: 0.042, legLen: 0.3,
    c: { main: 0x5a3c28, belly: 0x3a2618, back: 0x7a5a2e, head: 0x8fd0ec, beak: 0xd9c48a, leg: 0xc98b84, wing: 0x8a6a4a },
  },
  duck: {
    body: { len: 0.44, rx: 0.13, ry: 0.12, y: 0.21 },
    neckLen: 0.14, headR: 0.065, eye: 0.034, legLen: 0.16,
    c: { main: 0xb9b2a6, belly: 0xd8d2c8, back: 0x8a8378, head: 0x1f7040, beak: 0xe8c23a, leg: 0xf08a2a, wing: 0x9b9285, chest: 0x7a3f22 },
  },
};

export function buildBird(key, opts = {}) {
  const P = BIRDS[key];
  const R = new RigBuilder(PAT.FEATHER);
  const B = P.body, c = P.c;
  const by = B.y;
  R.bone('root', null, [0, 0, 0]);
  R.bone('body', 'root', [0, by, 0]);
  const isDuck = key === 'duck';
  const bodyPaint = isDuck
    ? (x, y, z, nx, ny, nz, out) => {
      out.copy(col(c.main));
      if (z > B.len * 0.18) out.copy(col(c.chest));
      if (z < -B.len * 0.32) out.copy(col(0x1d1d22));
      if (ny < -0.3 && z < B.len * 0.18) out.lerp(col(c.belly), 0.6);
      return out;
    }
    : (x, y, z, nx, ny, nz, out) => {
      out.copy(col(c.main)).lerp(col(0x2f6f5a), smoothstep(0.3, 0.9, ny) * 0.25);
      out.lerp(col(0x8a5a2e), (noise.noise(x * 30, z * 30 + y * 20) * 0.5 + 0.5) * 0.35);
      if (ny < -0.4) out.lerp(col(c.belly), 0.6);
      return out;
    };
  const bodyG = loftZ([
    { z: -B.len * 0.5, rx: B.rx * 0.3, ry: B.ry * 0.3, y: by + B.ry * 0.25 },
    { z: -B.len * 0.36, rx: B.rx * 0.85, ry: B.ry * 0.85, y: by + B.ry * 0.08 },
    { z: -B.len * 0.05, rx: B.rx, ry: B.ry, y: by },
    { z: B.len * 0.25, rx: B.rx * 0.92, ry: B.ry * 0.98, y: by + B.ry * 0.05 },
    { z: B.len * 0.44, rx: B.rx * 0.55, ry: B.ry * 0.65, y: by + B.ry * 0.25 },
    { z: B.len * 0.5, rx: B.rx * 0.25, ry: B.ry * 0.3, y: by + B.ry * 0.35 },
  ], 16, { bulge: 0.5 });
  R.add('body', bodyG, bodyPaint);
  // neck + head
  const nb = [0, by + B.ry * 0.55, B.len * 0.36];
  R.bone('neck', 'body', nb);
  const ne = [0, nb[1] + P.neckLen * 0.92, nb[2] + P.neckLen * (isDuck ? 0.35 : 0.3)];
  const neckPaint = isDuck ? (x, y, z, nx, ny, nz, out) => out.copy(y > ne[1] - P.neckLen * 0.45 ? col(c.head) : col(c.chest)).lerp(col(0xffffff), Math.abs(y - (ne[1] - P.neckLen * 0.45)) < 0.012 ? 1 : 0)
    : (x, y, z, nx, ny, nz, out) => out.copy(col(0xd76a7a)).lerp(col(c.head), smoothstep(nb[1] + 0.05, ne[1], y));
  const nr = isDuck ? 0.045 : 0.035;
  R.add('neck', sweep([V(...nb).add(V(0, -0.04, -0.02)), V(...nb), V(0, (nb[1] + ne[1]) / 2, (nb[2] + ne[2]) / 2 + 0.01), V(...ne)], [nr * 1.6, nr * 1.3, nr * 1.0, nr * 0.95], { segs: 10 }), neckPaint, { pat: isDuck ? PAT.FEATHER : PAT.SKIN });
  if (!isDuck) {
    // caruncles
    for (let i = 0; i < 7; i++) R.add('neck', sphere(0.014, 6, 4), 0xd5344a, { pos: [(i % 2 - 0.5) * 0.05, lerp(nb[1], ne[1], i / 7), lerp(nb[2], ne[2], i / 7) + 0.03], pat: PAT.NONE });
  }
  R.bone('head', 'neck', ne);
  const hr = P.headR;
  const hc = [0, ne[1] + hr * 0.6, ne[2] + hr * 0.25];
  R.add('head', ellipsoid(hr * 0.9, hr, hr * 1.05, 14, 10), col(c.head), { pos: hc, pat: isDuck ? PAT.FEATHER : PAT.SKIN });
  // beak
  R.bone('jaw', 'head', [0, hc[1] - hr * 0.2, hc[2] + hr * 0.6]);
  if (isDuck) {
    const bill = loftZ([{ z: hc[2] + hr * 0.6, rx: hr * 0.45, ry: hr * 0.22, y: hc[1] - hr * 0.05 }, { z: hc[2] + hr * 1.5, rx: hr * 0.48, ry: hr * 0.12, y: hc[1] - hr * 0.25 }, { z: hc[2] + hr * 1.75, rx: hr * 0.4, ry: hr * 0.08, y: hc[1] - hr * 0.28 }], 12, { bulge: 0.6 });
    R.add('head', bill, col(c.beak), { pat: PAT.NONE });
    R.add('jaw', loftZ([{ z: hc[2] + hr * 0.65, rx: hr * 0.38, ry: hr * 0.08, y: hc[1] - hr * 0.28 }, { z: hc[2] + hr * 1.6, rx: hr * 0.38, ry: hr * 0.06, y: hc[1] - hr * 0.36 }], 10, { bulge: 0.6 }), col(0xd8a52a), { pat: PAT.NONE });
  } else {
    const bk = cone(hr * 0.3, hr * 0.8, 8);
    R.add('head', bk, col(c.beak), { pos: [0, hc[1] - hr * 0.05, hc[2] + hr * 1.2], rot: [Math.PI / 2 + 0.3, 0, 0], pat: PAT.NONE });
    R.add('jaw', cone(hr * 0.2, hr * 0.5, 6), col(c.beak), { pos: [0, hc[1] - hr * 0.3, hc[2] + hr * 1.0], rot: [Math.PI / 2 + 0.6, 0, 0], pat: PAT.NONE });
    // snood + wattle
    R.bone('snood', 'head', [0, hc[1] + hr * 0.3, hc[2] + hr * 0.8]);
    R.add('snood', tube([V(0, hc[1] + hr * 0.3, hc[2] + hr * 0.8), V(0.01, hc[1] + hr * 0.1, hc[2] + hr * 1.3), V(0.02, hc[1] - hr * 0.6, hc[2] + hr * 1.4)], hr * 0.16, hr * 0.12, 6, 6), 0xd52a40, { pat: PAT.NONE });
    R.bone('wattle', 'head', [0, hc[1] - hr * 0.6, hc[2] + hr * 0.4]);
    const w = new THREE.IcosahedronGeometry(hr * 0.5, 1);
    lumpify(w, hr * 0.12, 40, 2);
    R.add('wattle', w, 0xd52a40, { pos: [0, hc[1] - hr * 1.1, hc[2] + hr * 0.3], scale: [0.8, 1.4, 0.8], pat: PAT.NONE });
    // beard tuft on chest
    R.add('body', tube([V(0, by + B.ry * 0.3, B.len * 0.42), V(0, by - B.ry * 0.1, B.len * 0.5), V(0, by - B.ry * 0.45, B.len * 0.47)], 0.025, 0.012, 6, 6), 0x1d1712, { pat: PAT.FUR });
  }
  // eyes
  const eyes = [];
  for (const s of [-1, 1]) {
    eyes.push(R.googly('head', s > 0 ? 'pupilL' : 'pupilR', [s * hr * 0.55, hc[1] + hr * 0.35, hc[2] + hr * 0.45], [s * 0.55, 0.25, 0.8], P.eye));
  }
  // wings (authored spread along ±x, folded by the animator)
  const wl = B.len * 1.05;
  for (const s of [-1, 1]) {
    const n1 = s > 0 ? 'wingL' : 'wingR', n2 = s > 0 ? 'wingL2' : 'wingR2';
    const sh = [s * B.rx * 0.85, by + B.ry * 0.4, B.len * 0.12];
    R.bone(n1, 'body', sh);
    const elbow = [sh[0] + s * wl * 0.45, sh[1], sh[2]];
    R.bone(n2, n1, elbow);
    const wingPaint = (x, y, z, nx, ny, nz, out) => {
      out.copy(col(c.wing));
      const ax = Math.abs(x);
      if (isDuck && ax > B.rx + wl * 0.2 && ax < B.rx + wl * 0.42 && z < sh[2] - 0.02) out.copy(col(0x3554c9));
      if (!isDuck && Math.sin(z * 90) > 0.4 && z < sh[2] - 0.05) out.lerp(col(0xf1ead8), 0.75);
      if (ny > 0.3) out.lerp(col(c.back), 0.35);
      return out;
    };
    const inner = loftZ([{ z: 0, rx: wl * 0.24, ry: 0.025 }, { z: -0.04, rx: wl * 0.25, ry: 0.03 }, { z: -wl * 0.35, rx: wl * 0.22, ry: 0.015 }], 10, { bulge: 0.2 });
    inner.translate(sh[0] + s * wl * 0.22, sh[1], sh[2]);
    R.add(n1, inner, wingPaint);
    const outer = loftZ([{ z: 0.02, rx: wl * 0.25, ry: 0.02 }, { z: -wl * 0.15, rx: wl * 0.26, ry: 0.018 }, { z: -wl * 0.4, rx: wl * 0.12, ry: 0.01 }], 10, { bulge: 0.2 });
    outer.translate(elbow[0] + s * wl * 0.22, elbow[1], elbow[2]);
    R.add(n2, outer, wingPaint);
    // feather tips
    for (let f = 0; f < 5; f++) {
      const g = ellipsoid(0.02, 0.006, wl * 0.16, 6, 4);
      R.add(n2, g, isDuck ? col(0x4b4740) : col(0x2a2018), { pos: [elbow[0] + s * wl * (0.1 + f * 0.08), elbow[1], elbow[2] - wl * 0.38 - f * 0.01], rot: [0, s * (0.15 + f * 0.05), 0] });
    }
  }
  // tail
  const tp = [0, by + B.ry * 0.3, -B.len * 0.45];
  R.bone('tail', 'body', tp);
  if (isDuck) {
    R.add('tail', cone(B.rx * 0.5, B.len * 0.25, 6), col(0xe9e6df), { pos: [0, tp[1] + 0.01, tp[2] - B.len * 0.1], rot: [-Math.PI / 2 - 0.3, 0, 0] });
    R.add('tail', tube([V(0, tp[1] + 0.02, tp[2] - 0.02), V(0, tp[1] + 0.07, tp[2] - 0.02), V(0, tp[1] + 0.07, tp[2] + 0.03)], 0.008, 0.004, 5, 6), 0x111111, { pat: PAT.NONE });
  } else {
    // fan of feathers authored DISPLAYED (vertical semicircle), animator folds it
    const fanR = B.len * 0.85;
    for (let f = 0; f < 15; f++) {
      const a = (f / 14) * Math.PI * 0.95 + Math.PI * 0.025;
      const dx = Math.cos(a), dy = Math.sin(a);
      const g = ellipsoid(fanR * 0.1, fanR * 0.5, 0.012, 10, 6);
      g.translate(0, fanR * 0.5, 0);
      g.rotateZ(a - Math.PI / 2);
      g.translate(tp[0], tp[1], tp[2] - 0.02 - f * 0.0004);
      R.add('tail', g, (x, y, z, nx, ny, nz, out) => {
        const d = Math.hypot(x - tp[0], y - tp[1]) / fanR;
        out.copy(col(0x5d3d24));
        if (d > 0.72) out.copy(col(0x16100c));
        if (d > 0.84) out.copy(col(0xe6c992));
        if (d < 0.5 && Math.sin(d * 60) > 0.6) out.lerp(col(0x2a1a10), 0.6);
        return out;
      });
      void dx; void dy;
    }
  }
  // legs
  const legs = {};
  for (const s of [-1, 1]) {
    const n = s > 0 ? 'legL' : 'legR';
    const hip = [s * B.rx * 0.45, by - B.ry * 0.4, -B.len * 0.02];
    R.bone(n + 'U', 'body', hip);
    const knee = [hip[0], hip[1] - P.legLen * 0.45, hip[2] - 0.02];
    R.bone(n + 'L', n + 'U', knee);
    R.add(n + 'U', ellipsoid(B.rx * 0.32, B.ry * 0.4, B.rx * 0.35, 8, 6), col(c.belly), { pos: [hip[0], hip[1] + 0.01, hip[2]] });
    R.add(n + 'U', tube([V(...hip), V(...knee)], 0.022, 0.016, 6, 2), col(c.leg), { pat: PAT.SKIN });
    R.add(n + 'L', sphere(0.018, 6, 4), col(c.leg), { pos: knee, pat: PAT.SKIN });
    R.add(n + 'L', tube([V(...knee), V(knee[0], 0.02, knee[2] + 0.01)], 0.015, 0.013, 6, 2), col(c.leg), { pat: PAT.SKIN });
    // toes
    for (const a of [-0.5, 0, 0.5]) {
      const tl = isDuck ? 0.07 : 0.08;
      R.add(n + 'L', cyl(0.008, 0.01, tl, 5), col(c.leg), { pos: [knee[0] + Math.sin(a) * tl * 0.5, 0.012, knee[2] + Math.cos(a) * tl * 0.5], rot: [Math.PI / 2, 0, -a], pat: PAT.NONE });
    }
    if (isDuck) {
      const web = new THREE.CircleGeometry(0.06, 8, -Math.PI * 0.3 + Math.PI / 2, Math.PI * 0.6);
      R.add(n + 'L', web, col(c.leg), { pos: [knee[0], 0.01, knee[2] + 0.005], rot: [-Math.PI / 2, 0, 0], pat: PAT.NONE });
    } else {
      R.add(n + 'L', cyl(0.007, 0.009, 0.05, 5), col(c.leg), { pos: [knee[0], 0.012, knee[2] - 0.025], rot: [Math.PI / 2, 0, 0], pat: PAT.NONE });
    }
    legs[s > 0 ? 'L' : 'R'] = { len: P.legLen };
  }
  const mat = opts.material || characterMaterial();
  const out = R.build(mat);
  out.kind = 'bird';
  out.key = key;
  out.P = P;
  out.eyes = eyes;
  out.dims = { bodyY: by, len: B.len, rx: B.rx, ry: B.ry, headR: hr, height: hc[1] + hr };
  out.hitboxes = [
    { bone: 'body', off: V(0, 0, 0), r: Math.max(B.rx, B.ry) * 1.25, part: 'body' },
    { bone: 'head', off: V(0, hr * 0.6, hr * 0.4), r: hr * 1.5, part: 'head' },
    { bone: 'neck', off: V(0, P.neckLen * 0.45, 0), r: nr * 2.2, part: 'neck' },
  ];
  return out;
}

export function buildAnimalModel(key, opts = {}) {
  if (BIRDS[key]) return buildBird(key, opts);
  return buildQuadruped(key, opts);
}

// ------------------------------------------------------------------ animation
const LEG_OFF = {
  walk: { FL: 0.5, FR: 0.0, BL: 0.75, BR: 0.25 },
  run: { FL: 0.0, FR: 0.12, BL: 0.55, BR: 0.67 },
  hop: { FL: 0.0, FR: 0.05, BL: 0.5, BR: 0.5 },
};

export class Animator {
  constructor(model) {
    this.m = model;
    this.b = model.bones;
    this.phase = Math.random();
    this.t = Math.random() * 10;
    this.w = { graze: 0, alert: 0, attack: 0, dead: 0, run: 0, move: 0, roar: 0, display: 0, fly: 0, swim: 0, rear: 0 };
    this.googly = new GooglySim(model.eyes, model.bones);
    this.googly.scale = Math.max(0.4, model.dims.headR / 0.14);
    this.look = { yaw: 0, pitch: 0 };
    this.earTwitch = 0;
    this.deathSide = Math.random() < 0.5 ? 1 : -1;
    this.deadT = 0;
    this.hitT = 0;
    this.attackT = 0;
    this.chew = 0;
    this.blinkTongue = 0;
  }

  hit() { this.hitT = 1; }
  attack() { this.attackT = 1; }

  /**
   * o: { speed, state: idle|graze|alert|flee|walk|attack|roar|display|fly|swim|dead, lookYaw, lookPitch }
   */
  update(dt, o) {
    this.t += dt;
    const w = this.w;
    const st = o.state;
    const dead = st === 'dead';
    w.dead = dead ? Math.min(1, w.dead + dt * 2.2) : 0;
    w.graze = damp(w.graze, st === 'graze' ? 1 : 0, 3, dt);
    w.alert = damp(w.alert, st === 'alert' ? 1 : 0, 6, dt);
    w.roar = damp(w.roar, st === 'roar' ? 1 : 0, 5, dt);
    w.display = damp(w.display, st === 'display' ? 1 : 0, 3, dt);
    w.fly = damp(w.fly, st === 'fly' ? 1 : 0, 4, dt);
    w.swim = damp(w.swim, st === 'swim' ? 1 : 0, 4, dt);
    w.rear = damp(w.rear, o.rear ? 1 : 0, 4, dt);
    this.hitT = Math.max(0, this.hitT - dt * 3);
    this.attackT = Math.max(0, this.attackT - dt * 2.2);
    this.look.yaw = damp(this.look.yaw, clamp(o.lookYaw || 0, -1.1, 1.1), 6, dt);
    this.look.pitch = damp(this.look.pitch, clamp(o.lookPitch || 0, -0.5, 0.5), 6, dt);
    if (this.m.kind === 'bird') this._bird(dt, o);
    else this._quad(dt, o);
    this.googly.look.set(clamp(this.look.yaw * 0.8, -1, 1), clamp(-this.look.pitch, -1, 1) * 0.5 + (w.alert * 0.2));
    this.googly.update(dt, dead && w.dead > 0.6);
  }

  _quad(dt, o) {
    const b = this.b, m = this.m, P = m.P, d = m.dims, w = this.w;
    const speed = o.speed || 0;
    const runW = smoothstep(P.stride * 1.2, P.runStride * 1.6, speed);
    w.run = damp(w.run, runW, 5, dt);
    w.move = damp(w.move, smoothstep(0.05, 0.5, speed), 6, dt);
    const stride = lerp(P.stride, P.runStride, w.run);
    this.phase += (dt * speed) / Math.max(0.1, stride);
    const ph = this.phase * Math.PI * 2;
    const T = this.t;
    const hop = P.hop;
    const offs = hop ? LEG_OFF.hop : null;

    // ---- legs: planted stance (foot sweeps back at ground speed, so hooves don't skate)
    // followed by a quicker lifted swing. Swing amplitude is solved from stride and hip height.
    const duty = hop ? 0.5 : lerp(0.64, 0.36, w.run);
    const hipH = Math.max(0.1, d.bodyY - d.ry * 0.34);
    const ampFit = Math.asin(clamp((duty * stride) / (2 * hipH), 0.05, 0.92));
    for (const k of ['FL', 'FR', 'BL', 'BR']) {
      const front = k[0] === 'F';
      const off = offs ? offs[k] : lerp(LEG_OFF.walk[k], LEG_OFF.run[k], w.run);
      const u = ((this.phase + off) % 1 + 1) % 1;
      const amp = clamp(ampFit, 0.18, front ? 0.85 : 0.78) * w.move;
      let hipA, lift, squash = 0;
      if (u < duty) {
        const s = u / duty;
        hipA = lerp(-amp, amp, s + (smoothstep(0, 1, s) - s) * 0.3);
        lift = 0;
        squash = Math.sin(s * Math.PI); // weight-bearing knee give
      } else {
        const s = (u - duty) / (1 - duty);
        hipA = lerp(amp, -amp, smoothstep(0, 1, s));
        lift = Math.sin(s * Math.PI);
      }
      const U = b['leg' + k + 'U'], L = b['leg' + k + 'L'];
      U.rotation.set(hipA, 0, 0);
      const knee = (lift * lerp(0.55, 1.15, w.run) + squash * 0.08) * w.move * (front ? 1 : 0.75);
      L.rotation.set(knee, 0, 0);
      // rear up on hind legs (bear roar)
      if (w.rear > 0.01) {
        if (front) { U.rotation.x = lerp(U.rotation.x, -0.9, w.rear); L.rotation.x = lerp(L.rotation.x, 0.9 + Math.sin(T * 9) * 0.15, w.rear); }
        else { U.rotation.x = lerp(U.rotation.x, 0.8, w.rear); L.rotation.x = lerp(L.rotation.x, -0.2, w.rear); }
      }
    }
    // ---- body
    const body = b.body;
    // walk: gentle double dip per cycle + hip sway; gallop: smooth bound with a rocking spine
    const sph = Math.sin(ph);
    const bob = (Math.sin(ph * 2 - 0.6) * 0.022 * (1 - w.run) + (sph * sph - 0.5) * 0.09 * w.run) * w.move * d.bodyY;
    const breathe = Math.sin(T * (2.2 + w.run * 4)) * 0.012;
    body.position.y = body.userData.rest.y + bob - w.graze * 0.02 * d.bodyY;
    const bodyPitch = Math.sin(ph - 0.4) * 0.075 * w.run * w.move;
    body.rotation.set(bodyPitch - w.rear * 0.95, sph * 0.045 * w.move * (1 - w.run), Math.sin(ph + 0.8) * 0.03 * w.move * (1 - w.run));
    body.scale.set(1 + breathe, 1 + breathe, 1);
    if (w.rear > 0.01) body.position.y += w.rear * d.len * 0.32;
    // ---- neck & head
    const neck = b.neck, head = b.head;
    const hitK = this.hitT;
    const atk = Math.sin(this.attackT * Math.PI);
    // the neck nods with each walking step and counters the galloping spine so the head stays steady
    const neckPitch = w.graze * 1.15 - w.alert * 0.35 + w.run * 0.25 + atk * 0.35 - hitK * 0.4 + w.roar * -0.2 + Math.sin(ph * 2 + 0.5) * 0.05 * w.move * (1 - w.run) - bodyPitch * 0.8 + w.rear * 0.7;
    neck.rotation.set(neckPitch, this.look.yaw * 0.45 * (1 - w.graze) - sph * 0.04 * w.move * (1 - w.run), 0);
    const headPitch = w.graze * 0.35 + w.alert * 0.15 - w.run * 0.15 + this.look.pitch - atk * 0.25 - w.roar * 0.35;
    head.rotation.set(headPitch, this.look.yaw * 0.55 * (1 - w.graze), Math.sin(T * 0.7) * 0.05 * (1 - w.move) + hitK * 0.3);
    // ---- jaw / chew / roar
    this.chew = w.graze * (Math.sin(T * 10) * 0.5 + 0.5) * 0.18;
    b.jaw.rotation.set(this.chew + w.roar * (0.55 + Math.sin(T * 30) * 0.05) + atk * 0.6 + w.dead * 0.3, 0, 0);
    // ---- ears
    this.earTwitch -= dt;
    let twitchL = 0, twitchR = 0;
    if (this.earTwitch < 0) { this.earTwitch = 1.5 + Math.random() * 3; this._tw = Math.random() < 0.5 ? 1 : -1; this._twT = 0.25; }
    if (this._twT > 0) { this._twT -= dt; const v = Math.sin((this._twT / 0.25) * Math.PI) * 0.5; if (this._tw > 0) twitchL = v; else twitchR = v; }
    const flat = w.run * 0.7 + atk * 0.6 + w.roar * 0.6;
    if (b.earL) {
      b.earL.rotation.set(-w.alert * 0.4 + flat * 0.9 + twitchL, 0, -w.alert * 0.2 + Math.sin(T * 13) * 0.05 * w.run);
      b.earR.rotation.set(-w.alert * 0.4 + flat * 0.9 + twitchR, 0, w.alert * 0.2 - Math.sin(T * 13) * 0.05 * w.run);
    }
    // brows: angry when attacking
    const angry = Math.max(atk, w.roar, o.angry ? 1 : 0);
    if (b.browL) {
      b.browL.rotation.set(0, 0, -angry * 0.5 + w.alert * 0.25);
      b.browR.rotation.set(0, 0, angry * 0.5 - w.alert * 0.25);
      b.browL.position.y = b.browL.userData.rest.y + w.alert * 0.012 - angry * 0.01;
      b.browR.position.y = b.browR.userData.rest.y + w.alert * 0.012 - angry * 0.01;
    }
    // ---- tail
    if (b.tail) {
      const wag = Math.sin(T * (3 + w.alert * 8)) * (0.25 + w.alert * 0.2);
      const up = (P.tail.type === 'flag' ? w.alert * 1.2 + w.run * 1.3 : w.run * 0.3) - w.graze * 0.1;
      b.tail.rotation.set(-up + Math.sin(ph * 2) * 0.1 * w.move, wag * (1 - w.run * 0.5), 0);
      if (b.tail2) b.tail2.rotation.set(Math.sin(T * 2 + 1) * 0.15 + w.run * 0.3, wag * 0.6, 0);
      if (b.tail3) b.tail3.rotation.set(Math.sin(T * 2 + 2) * 0.2, wag * 0.6, 0);
    }
    if (b.bell) b.bell.rotation.set(Math.sin(T * 5 + ph) * 0.25 * (0.3 + w.move), 0, Math.sin(T * 3) * 0.1);
    // ---- tongue
    const tongueOut = w.dead > 0.6 ? 1 : w.roar * 0.0 + (o.pant ? 0.6 : 0);
    const ts = Math.max(0.001, tongueOut);
    b.tongue.scale.set(ts, ts, ts);
    b.tongue.rotation.set(w.dead * 0.35 + Math.sin(T * 6) * 0.05 * tongueOut, w.dead * 0.6 * this.deathSide, 0);
    // ---- death pose (cartoon: rolls over, legs stiff)
    const root = b.root;
    if (w.dead > 0) {
      const e = w.dead;
      const bounce = e < 1 ? Math.sin(e * Math.PI) * 0.15 : 0;
      const ang = (Math.PI / 2) * Math.min(1, e * 1.15) * this.deathSide - bounce * this.deathSide;
      root.rotation.set(0, 0, ang);
      const f = Math.min(1, Math.abs(ang) / (Math.PI / 2));
      root.position.set(Math.sin(ang) * d.bodyY, lerp(d.bodyY, d.rx * 0.95, f) - Math.cos(ang) * d.bodyY, 0);
      this.deadT += dt;
      const twitch = this.deadT < 2.5 ? Math.max(0, Math.sin(this.deadT * 18)) * 0.25 * Math.max(0, 1 - this.deadT / 2.5) : 0;
      for (const k of ['FL', 'FR', 'BL', 'BR']) {
        const U = b['leg' + k + 'U'], L = b['leg' + k + 'L'];
        const front = k[0] === 'F';
        U.rotation.set(lerp(U.rotation.x, front ? -0.45 : 0.45, e), 0, lerp(0, (k[1] === 'L' ? 1 : -1) * 0.15, e));
        L.rotation.set(lerp(L.rotation.x, 0.05 + (k === 'BL' || k === 'FR' ? twitch : 0), e), 0, 0);
      }
      neck.rotation.x = lerp(neck.rotation.x, 0.25, e);
      neck.rotation.y = lerp(neck.rotation.y, 0, e);
      head.rotation.x = lerp(head.rotation.x, 0.1, e);
      body.rotation.set(0, 0, 0);
      body.position.y = body.userData.rest.y;
      if (b.earL) { b.earL.rotation.x = lerp(b.earL.rotation.x, 0.8, e); b.earR.rotation.x = lerp(b.earR.rotation.x, 0.8, e); }
    } else {
      root.rotation.set(0, 0, 0);
      root.position.set(0, 0, 0);
      this.deadT = 0;
    }
  }

  _bird(dt, o) {
    const b = this.b, m = this.m, d = m.dims, w = this.w;
    const speed = o.speed || 0;
    const isDuck = m.key === 'duck';
    w.move = damp(w.move, smoothstep(0.05, 0.4, speed) * (1 - w.fly), 6, dt);
    const T = this.t;
    this.phase += dt * (w.fly > 0.5 ? 0 : speed / 0.28);
    const ph = this.phase * Math.PI * 2;
    // legs
    const legAmp = 0.65 * w.move;
    const tuck = w.fly;
    if (b.legLU) {
      b.legLU.rotation.set(-Math.sin(ph) * legAmp + tuck * 1.1 + w.swim * Math.sin(T * 6) * 0.4, 0, 0);
      b.legRU.rotation.set(Math.sin(ph) * legAmp + tuck * 1.1 - w.swim * Math.sin(T * 6) * 0.4, 0, 0);
      b.legLL.rotation.set(Math.max(0, Math.cos(ph)) * 0.6 * w.move + tuck * 0.8, 0, 0);
      b.legRL.rotation.set(Math.max(0, -Math.cos(ph)) * 0.6 * w.move + tuck * 0.8, 0, 0);
    }
    const body = b.body;
    const bob = Math.abs(Math.sin(ph)) * 0.03 * w.move;
    body.position.y = body.userData.rest.y + bob + Math.sin(T * 2) * 0.008 * w.swim;
    body.rotation.set(-w.fly * 0.15 + Math.sin(T * 10) * 0.05 * w.fly + w.graze * 0.25 + w.display * -0.15, 0, Math.sin(ph) * 0.08 * w.move);
    const breathe = Math.sin(T * 3) * 0.015 + w.display * 0.12;
    body.scale.set(1 + breathe, 1 + breathe, 1 + w.display * 0.05);
    // wings: folded vs flapping
    const flap = Math.sin(T * (isDuck ? 18 : 13));
    const fold = 1 - w.fly;
    const disp = w.display * 0.35;
    if (b.wingL) {
      b.wingL.rotation.set(0, fold * 1.45, w.fly * flap * 0.9 - fold * (0.12 + disp));
      b.wingR.rotation.set(0, -fold * 1.45, -w.fly * flap * 0.9 + fold * (0.12 + disp));
      b.wingL2.rotation.set(0, fold * 0.15, w.fly * flap * 0.5);
      b.wingR2.rotation.set(0, -fold * 0.15, -w.fly * flap * 0.5);
      if (w.dead > 0) {
        b.wingL.rotation.set(0, 0.4, 0.3 * w.dead); b.wingR.rotation.set(0, -0.4, -0.3 * w.dead);
      }
    }
    // tail fan: folded backwards at rest, vertical when displaying
    if (b.tail) {
      if (isDuck) b.tail.rotation.set(Math.sin(T * 7) * 0.1 * w.move, Math.sin(T * 9) * 0.25 * (w.move + w.swim * 0.4), 0);
      else b.tail.rotation.set(lerp(-1.0, 0.15, w.display), 0, Math.sin(T * 4) * 0.05);
      if (!isDuck) b.tail.scale.set(lerp(0.45, 1, w.display), lerp(0.75, 1, w.display), 1);
    }
    // neck/head
    const peck = w.graze * (Math.sin(T * 5) > 0.3 ? 1.1 : 0.5);
    const gobble = w.roar;
    b.neck.rotation.set(peck + Math.sin(ph * 2) * 0.15 * w.move + w.fly * 0.6 - w.display * 0.3 + gobble * Math.sin(T * 25) * 0.25 - w.alert * 0.2, this.look.yaw * 0.4, 0);
    b.head.rotation.set(-peck * 0.4 + this.look.pitch - w.fly * 0.5, this.look.yaw * 0.6, Math.sin(T * 1.3) * 0.12 * (1 - w.move));
    b.jaw.rotation.set(gobble * (Math.sin(T * 30) * 0.5 + 0.5) * 0.4 + w.dead * 0.4, 0, 0);
    if (b.snood) b.snood.rotation.set(Math.sin(T * 6 + ph) * 0.4 * (0.3 + w.move + gobble), 0, Math.sin(T * 4) * 0.3);
    if (b.wattle) b.wattle.rotation.set(Math.sin(T * 7) * 0.25 * (0.3 + w.move + gobble), 0, 0);
    // death: flop on back, feet up
    const root = b.root;
    if (w.dead > 0) {
      const e = w.dead;
      const ang = Math.PI * 0.85 * Math.min(1, e * 1.1) * this.deathSide;
      root.rotation.set(0, 0, ang);
      root.position.set(Math.sin(ang) * d.bodyY, d.bodyY * 0.25 * e + (d.ry * 1.1 - Math.cos(ang) * d.bodyY - d.bodyY * 0.25) * e, 0);
      this.deadT += dt;
      const tw = this.deadT < 2 ? Math.max(0, Math.sin(this.deadT * 20)) * 0.4 * (1 - this.deadT / 2) : 0;
      if (b.legLU) { b.legLU.rotation.set(-0.2 + tw, 0, 0.2); b.legRU.rotation.set(-0.2, 0, -0.2); b.legLL.rotation.set(0, 0, 0); b.legRL.rotation.set(tw, 0, 0); }
      b.neck.rotation.x = lerp(b.neck.rotation.x, 0.8, e);
    } else {
      root.rotation.set(0, 0, 0);
      root.position.set(0, 0, 0);
      this.deadT = 0;
    }
  }
}
