// Characters: "Uncle Dewey" the jerky-wagon trader, plus first-person arms.
import * as THREE from 'three';
import { RigBuilder, PatBuilder, PAT, GooglySim, characterMaterial } from './rig.js';
import { loftY, loftZ, sweep, tube, ellipsoid, sphere, cone, cyl, lumpify, box, torus } from '../gfx/geo.js';
import { col, damp, lerp, clamp, smoothstep } from '../core/util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SKIN = 0xe8a27c;

function fingers(R, bone, base, dir, curl, len, r, color) {
  // a finger as a curled tube from base along dir, curling downward (-y local)
  const pts = [V(...base)];
  let p = V(...base), d = V(...dir).normalize();
  const seg = len / 3;
  for (let i = 0; i < 3; i++) {
    d = d.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), curl);
    p = p.clone().addScaledVector(d, seg);
    pts.push(p);
  }
  R.add(bone, tube(pts, r, r * 0.8, 7, 6), color, { pat: PAT.SKIN });
  R.add(bone, sphere(r * 0.85, 6, 4), color, { pos: [p.x, p.y, p.z], pat: PAT.SKIN });
}

export function buildTrader() {
  const R = new RigBuilder(PAT.NONE);
  const skin = col(SKIN);
  R.bone('root', null, [0, 0, 0]);
  R.bone('hips', 'root', [0, 0.95, 0]);
  R.bone('spine', 'hips', [0, 1.08, 0]);
  R.bone('chest', 'spine', [0, 1.36, 0]);
  R.bone('neck', 'chest', [0, 1.56, 0.0]);
  R.bone('head', 'neck', [0, 1.64, 0.02]);
  // legs
  for (const s of [-1, 1]) {
    const n = s > 0 ? 'L' : 'R';
    R.bone('leg' + n + 'U', 'hips', [s * 0.12, 0.92, 0]);
    R.bone('leg' + n + 'L', 'leg' + n + 'U', [s * 0.12, 0.5, 0.01]);
    R.bone('foot' + n, 'leg' + n + 'L', [s * 0.12, 0.1, 0.0]);
    R.add('leg' + n + 'U', loftY([{ x: s * 0.12, y: 1.0, rx: 0.12 }, { x: s * 0.12, y: 0.9, rx: 0.115, rz: 0.12 }, { x: s * 0.12, y: 0.55, rx: 0.085 }, { x: s * 0.12, y: 0.47, rx: 0.08 }], 12), 0x3c5d8c, { pat: PAT.DENIM });
    R.add('leg' + n + 'L', sphere(0.082, 10, 8), 0x3c5d8c, { pos: [s * 0.12, 0.5, 0.01], pat: PAT.DENIM });
    R.add('leg' + n + 'L', loftY([{ x: s * 0.12, y: 0.5, rx: 0.08 }, { x: s * 0.12, y: 0.25, rx: 0.075 }, { x: s * 0.12, y: 0.14, rx: 0.085 }], 12), 0x3c5d8c, { pat: PAT.DENIM });
    // boots
    R.add('foot' + n, loftY([{ x: s * 0.12, y: 0.22, rx: 0.075 }, { x: s * 0.12, y: 0.08, rx: 0.08 }], 10), 0x5a3a22, { pat: PAT.WOOD });
    R.add('foot' + n, ellipsoid(0.085, 0.06, 0.16, 12, 8), 0x5a3a22, { pos: [s * 0.12, 0.055, 0.06] });
    R.add('foot' + n, box(0.17, 0.025, 0.3, 0.01), 0x2a1c12, { pos: [s * 0.12, 0.012, 0.06] });
  }
  // torso: big belly in overalls, plaid shirt up top
  const torsoPaint = (x, y, z, nx, ny, nz, out) => {
    const bib = z > 0.02 && y < 1.42 && Math.abs(x) < 0.17;
    const pants = y < 1.0;
    if (pants || bib) return out.copy(col(0x3c5d8c));
    return out.copy(col(0xb8322c));
  };
  const torso = loftY([
    { y: 1.0, rx: 0.2, rz: 0.17 },
    { y: 1.08, rx: 0.25, rz: 0.27, z: 0.05 },
    { y: 1.2, rx: 0.27, rz: 0.31, z: 0.08 },
    { y: 1.32, rx: 0.26, rz: 0.27, z: 0.05 },
    { y: 1.45, rx: 0.25, rz: 0.17, z: 0.0 },
    { y: 1.54, rx: 0.17, rz: 0.12 },
  ], 18, { bulge: 0.4 });
  // split pattern per vertex: plaid shirt vs denim
  const tg = torso.clone();
  R.add('spine', tg, torsoPaint, { pat: PAT.PLAID });
  // fix pattern ids for denim area
  const last = R.parts[R.parts.length - 1];
  {
    const p = last.attributes.position, pa = last.attributes.aPat;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < 1.0 || (z > 0.02 && y < 1.42 && Math.abs(x) < 0.17)) pa.setW(i, PAT.DENIM);
    }
  }
  // straps & buttons
  for (const s of [-1, 1]) {
    R.add('chest', tube([V(s * 0.12, 1.41, 0.2), V(s * 0.13, 1.5, 0.13), V(s * 0.12, 1.55, 0.0), V(s * 0.1, 1.48, -0.15), V(s * 0.06, 1.3, -0.2)], 0.022, 0.022, 4, 8), 0x3c5d8c, { pat: PAT.DENIM, scale: [1, 1, 1] });
    R.add('chest', cyl(0.022, 0.022, 0.012, 10), 0xd9b13b, { pos: [s * 0.12, 1.4, 0.205], rot: [Math.PI / 2 - 0.3, 0, 0], pat: PAT.METAL });
  }
  R.add('spine', box(0.12, 0.08, 0.02, 0.008), 0x34537f, { pos: [0, 1.26, 0.37], rot: [0.25, 0, 0], pat: PAT.DENIM });
  // belly button peek lol
  R.add('spine', ellipsoid(0.06, 0.04, 0.02, 8, 6), skin, { pos: [0, 1.06, 0.31], pat: PAT.SKIN });
  // arms
  for (const s of [-1, 1]) {
    const n = s > 0 ? 'L' : 'R';
    const sh = [s * 0.3, 1.46, 0];
    R.bone('arm' + n + 'U', 'chest', sh);
    const el = [s * 0.36, 1.18, 0.02];
    R.bone('arm' + n + 'L', 'arm' + n + 'U', el);
    const wr = [s * 0.38, 0.93, 0.06];
    R.bone('hand' + n, 'arm' + n + 'L', wr);
    R.add('arm' + n + 'U', sphere(0.1, 10, 8), 0xb8322c, { pos: sh, pat: PAT.PLAID });
    R.add('arm' + n + 'U', sweep([V(...sh), V(...el)], [0.09, 0.075], { segs: 12 }), 0xb8322c, { pat: PAT.PLAID });
    // rolled cuff
    R.add('arm' + n + 'L', torus(0.068, 0.025, 8, 14), 0x9a2924, { pos: [el[0], el[1] - 0.04, el[2]], rot: [Math.PI / 2, 0, 0], pat: PAT.PLAID });
    R.add('arm' + n + 'L', sphere(0.07, 10, 8), skin, { pos: el, pat: PAT.SKIN });
    R.add('arm' + n + 'L', sweep([V(...el), V(...wr)], [0.066, 0.05], { segs: 12 }), skin, { pat: PAT.SKIN });
    // hand
    const hc = [wr[0], wr[1] - 0.06, wr[2] + 0.01];
    R.add('hand' + n, ellipsoid(0.045, 0.06, 0.03, 10, 8), skin, { pos: hc, pat: PAT.SKIN });
    for (let f = 0; f < 4; f++) {
      fingers(R, 'hand' + n, [hc[0] + s * 0.0, hc[1] - 0.05, hc[2] + 0.025 - f * 0.017], [0, -1, 0.15], -0.25, 0.07, 0.012, skin);
    }
    fingers(R, 'hand' + n, [hc[0] - s * 0.02, hc[1] - 0.01, hc[2] + 0.03], [-s * 0.4, -0.6, 0.6], -0.2, 0.06, 0.014, skin);
  }
  // neck & head
  R.add('neck', cyl(0.075, 0.09, 0.16, 12), skin, { pos: [0, 1.58, 0.01], pat: PAT.SKIN });
  const hc = [0, 1.76, 0.04];
  R.add('head', ellipsoid(0.15, 0.17, 0.155, 18, 14), skin, { pos: hc, pat: PAT.SKIN });
  // rosy cheeks
  for (const s of [-1, 1]) R.add('head', ellipsoid(0.045, 0.035, 0.02, 8, 6), 0xf08a7a, { pos: [s * 0.095, 1.73, 0.17], rot: [0, s * 0.5, 0], pat: PAT.SKIN });
  // big nose
  R.add('head', ellipsoid(0.045, 0.05, 0.055, 12, 10), 0xe9907a, { pos: [0, 1.74, 0.21], pat: PAT.SKIN });
  R.add('head', sphere(0.03, 10, 8), 0xf07c6a, { pos: [0, 1.715, 0.245], pat: PAT.SKIN });
  // ears
  for (const s of [-1, 1]) R.add('head', ellipsoid(0.03, 0.05, 0.02, 8, 6), skin, { pos: [s * 0.155, 1.76, 0.02], rot: [0, s * 0.4, 0], pat: PAT.SKIN });
  // beard (on jaw so he can talk)
  R.bone('jaw', 'head', [0, 1.68, 0.06]);
  const beard = new THREE.IcosahedronGeometry(0.15, 2);
  lumpify(beard, 0.03, 18, 5);
  R.add('jaw', beard, 0x7a5232, { pos: [0, 1.6, 0.1], scale: [1.05, 0.95, 0.85], pat: PAT.FUR });
  R.add('jaw', ellipsoid(0.05, 0.015, 0.02, 8, 6), 0x8a2a2a, { pos: [0, 1.665, 0.205] });
  // moustache
  for (const s of [-1, 1]) R.add('head', ellipsoid(0.07, 0.022, 0.03, 10, 6), 0x6a4428, { pos: [s * 0.045, 1.69, 0.215], rot: [0, 0, s * -0.35], pat: PAT.FUR });
  // hair: mullet!
  const mullet = new THREE.IcosahedronGeometry(0.13, 2);
  lumpify(mullet, 0.025, 20, 9);
  R.add('head', mullet, 0x6a4428, { pos: [0, 1.66, -0.1], scale: [1.05, 1.3, 0.6], pat: PAT.FUR });
  // cap
  R.add('head', new THREE.SphereGeometry(0.165, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), (x, y, z, nx, ny, nz, out) => out.copy(z > 0.08 ? col(0xd23a2a) : col(0xf1eee6)), { pos: [0, 1.82, 0.03], scale: [1, 0.85, 1.05], pat: PAT.KNIT });
  R.add('head', cyl(0.13, 0.13, 0.012, 16), 0xb02a1f, { pos: [0, 1.83, 0.19], scale: [1, 1, 0.9] });
  R.add('head', sphere(0.02, 6, 4), 0xd23a2a, { pos: [0, 1.96, 0.03] });
  // cap patch (antler emblem)
  R.add('head', ellipsoid(0.06, 0.04, 0.01, 10, 6), 0xf2d27a, { pos: [0, 1.87, 0.18], rot: [-0.5, 0, 0] });
  // eyes + brows
  const eyes = [];
  for (const s of [-1, 1]) {
    const ec = [s * 0.062, 1.8, 0.15];
    eyes.push(R.googly('head', s > 0 ? 'pupilL' : 'pupilR', ec, [s * 0.25, 0.08, 0.96], 0.055));
    const bn = s > 0 ? 'browL' : 'browR';
    R.bone(bn, 'head', [ec[0], ec[1] + 0.065, ec[2] + 0.02]);
    R.add(bn, ellipsoid(0.05, 0.016, 0.02, 10, 6), 0x5a3a22, { pos: [ec[0], ec[1] + 0.065, ec[2] + 0.02], rot: [0, 0, s * -0.15], pat: PAT.FUR });
  }
  const out = R.build(characterMaterial({ rim: 0.35 }));
  out.eyes = eyes;
  return out;
}

export class TraderAnimator {
  constructor(model) {
    this.m = model; this.b = model.bones; this.t = 0;
    this.googly = new GooglySim(model.eyes, model.bones);
    this.googly.gravity = 0.6;
    this.wave = 0; this.talk = 0; this.scratch = 0; this.scratchTimer = 6;
    this.lookYaw = 0; this.lookPitch = 0;
  }
  update(dt, o) {
    this.t += dt;
    const b = this.b, T = this.t;
    this.wave = damp(this.wave, o.wave ? 1 : 0, 4, dt);
    this.talk = damp(this.talk, o.talk ? 1 : 0, 8, dt);
    this.scratchTimer -= dt;
    if (this.scratchTimer < 0) { this.scratchTimer = 7 + Math.random() * 6; this._scr = 2.2; }
    if (this._scr > 0) this._scr -= dt;
    this.scratch = damp(this.scratch, this._scr > 0 && !o.wave ? 1 : 0, 5, dt);
    const breathe = Math.sin(T * 1.6);
    b.spine.scale.set(1 + breathe * 0.02, 1 + breathe * 0.01, 1 + breathe * 0.03);
    b.chest.rotation.set(breathe * 0.02, Math.sin(T * 0.5) * 0.04, 0);
    b.hips.rotation.set(0, 0, Math.sin(T * 0.8) * 0.02);
    this.lookYaw = damp(this.lookYaw, clamp(o.lookYaw || 0, -1, 1), 4, dt);
    this.lookPitch = damp(this.lookPitch, clamp(o.lookPitch || 0, -0.4, 0.4), 4, dt);
    b.neck.rotation.set(this.lookPitch * 0.4, this.lookYaw * 0.4, 0);
    b.head.rotation.set(this.lookPitch * 0.6 + Math.sin(T * 7) * 0.03 * this.talk, this.lookYaw * 0.6, Math.sin(T * 0.9) * 0.05);
    b.jaw.rotation.set(this.talk * (Math.sin(T * 14) * 0.5 + 0.5) * 0.22, 0, 0);
    b.browL.position.y = b.browL.userData.rest.y + this.talk * Math.sin(T * 5) * 0.008 + this.wave * 0.01;
    b.browR.position.y = b.browR.userData.rest.y + this.talk * Math.sin(T * 5 + 1) * 0.008 + this.wave * 0.01;
    // right arm: wave / scratch belly; left arm: rests on hip
    const w = this.wave, sc = this.scratch;
    b.armRU.rotation.set(-w * 0.2 - sc * 0.5, 0, -w * 2.3 + sc * 0.1 + 0.08);
    b.armRL.rotation.set(-sc * 1.2, 0, -w * (0.5 + Math.sin(T * 10) * 0.35));
    b.handR.rotation.set(0, 0, sc * Math.sin(T * 18) * 0.3);
    b.armLU.rotation.set(0.1 + this.talk * Math.sin(T * 3) * 0.2, 0, 0.35);
    b.armLL.rotation.set(-0.9 - this.talk * Math.sin(T * 3 + 1) * 0.3, 0, -0.4);
    this.googly.look.set(this.lookYaw * 0.4, -this.lookPitch * 0.4);
    this.googly.update(dt);
  }
}

// ------------------------------------------------------------------ first person arms
/** Builds a hand mesh in "grip" or "support" pose. Origin = wrist, hand points along -z. */
export function buildHand(kind, mat, side = 1) {
  const B = new PatBuilder(PAT.SKIN);
  const skin = col(SKIN);
  // palm
  B.add(ellipsoid(0.042, 0.022, 0.05, 12, 8), skin, { pos: [0, 0, -0.05] });
  B.add(sphere(0.03, 10, 8), skin, { pos: [0, 0.0, -0.005] });
  const curlFinger = (bx, by, bz, curl, len, r) => {
    const pts = [V(bx, by, bz)];
    let p = V(bx, by, bz), d = V(0, 0, -1);
    for (let i = 0; i < 3; i++) {
      d = d.clone().applyAxisAngle(V(1, 0, 0), -curl);
      p = p.clone().addScaledVector(d, len / 3);
      pts.push(p);
    }
    B.add(tube(pts, r, r * 0.82, 7, 6), skin);
    B.add(sphere(r * 0.84, 6, 4), skin, { pos: [p.x, p.y, p.z] });
    // fingernail
    B.add(ellipsoid(r * 0.6, r * 0.2, r * 0.7, 6, 4), 0xf3c6b0, { pos: [p.x, p.y + r * 0.55, p.z + r * 0.2] });
  };
  if (kind === 'grip') {
    // fingers wrapped around a vertical grip (curl down)
    for (let f = 0; f < 4; f++) {
      const isTrigger = f === 0;
      curlFinger(side * (0.028 - f * 0.019), -0.004, -0.085, isTrigger ? 0.35 : 0.95, isTrigger ? 0.07 : 0.075, 0.0105);
    }
    curlFinger(-side * 0.035, 0.012, -0.03, 0.35, 0.06, 0.012);
  } else if (kind === 'support') {
    for (let f = 0; f < 4; f++) curlFinger(side * (0.028 - f * 0.019), 0.0, -0.088, 0.7, 0.07, 0.0105);
    curlFinger(-side * 0.038, 0.012, -0.04, 0.5, 0.058, 0.012);
  } else {
    for (let f = 0; f < 4; f++) curlFinger(side * (0.028 - f * 0.019), 0.0, -0.088, 0.45, 0.07, 0.0105);
    curlFinger(-side * 0.04, 0.012, -0.04, 0.3, 0.058, 0.012);
  }
  // knuckles
  for (let f = 0; f < 4; f++) B.add(sphere(0.011, 6, 4), skin, { pos: [side * (0.028 - f * 0.019), 0.012, -0.085] });
  const m = B.mesh(mat);
  return m;
}

/** forearm: unit length along -z (from wrist 0 to elbow -1), scaled each frame */
export function buildForearm(mat) {
  const B = new PatBuilder(PAT.SKIN);
  const skin = col(SKIN);
  B.add(loftZ([{ z: 0, rx: 0.028, ry: 0.024 }, { z: 0.35, rx: 0.036, ry: 0.032 }, { z: 0.75, rx: 0.045, ry: 0.04 }, { z: 1.0, rx: 0.046, ry: 0.042 }], 12), skin);
  // rolled flannel sleeve at the elbow end
  B.add(loftZ([{ z: 0.72, rx: 0.058, ry: 0.054 }, { z: 0.82, rx: 0.062, ry: 0.058 }, { z: 1.05, rx: 0.062, ry: 0.058 }, { z: 1.4, rx: 0.06, ry: 0.058 }], 14, { capStart: false }), 0xb8322c, { pat: PAT.PLAID });
  B.add(torus(0.06, 0.016, 8, 16), 0x9a2924, { pos: [0, 0, 0.74], pat: PAT.PLAID });
  // watch on left wrist
  const m = B.mesh(mat);
  return m;
}
