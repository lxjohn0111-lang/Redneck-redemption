// First-person weapon models. Origin = trigger area, barrel along -Z, +Y up.
// Each returns { group, parts, muzzle, eject, rh, lh, sightY, adsZ, hip }.
import * as THREE from 'three';
import { PatBuilder, PAT } from './rig.js';
import { loftZ, loftY, sweep, tube, ellipsoid, sphere, cone, cyl, box, torus } from '../gfx/geo.js';
import { col } from '../core/util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const RX = [Math.PI / 2, 0, 0];
const WOOD = 0xb86a32, WOOD_D = 0x8a4b22, BLUED = 0x4a5466, BLUED_D = 0x2c3340, BRASS = 0xd8a640, BLACK = 0x26282c;

function zcyl(B, r0, r1, len, z, y = 0, x = 0, color = BLUED, seg = 12, pat = PAT.METAL) {
  B.add(cyl(r0, r1, len, seg), color, { pos: [x, y, z], rot: RX, pat });
}

function ironSights(B, frontZ, rearZ, y) {
  // chunky, readable sights: hooded front post with a bright bead, U-notch rear leaf
  B.add(box(0.012, 0.008, 0.016, 0.002), BLUED_D, { pos: [0, y + 0.002, frontZ], pat: PAT.METAL });
  B.add(box(0.004, 0.022, 0.006), BLUED_D, { pos: [0, y + 0.013, frontZ], pat: PAT.METAL });
  B.add(sphere(0.0042, 8, 6), 0xffd23a, { pos: [0, y + 0.025, frontZ], pat: PAT.NONE });
  B.add(box(0.03, 0.006, 0.012, 0.002), BLUED_D, { pos: [0, y + 0.003, rearZ], pat: PAT.METAL });
  for (const s of [-1, 1]) {
    B.add(box(0.009, 0.02, 0.005, 0.0015), BLUED_D, { pos: [s * 0.0095, y + 0.014, rearZ], pat: PAT.METAL });
    B.add(sphere(0.0018, 6, 4), 0xf4f0e6, { pos: [s * 0.0062, y + 0.021, rearZ - 0.003], pat: PAT.NONE });
  }
}

function scope(B, z0, z1, y, big = false) {
  const r = big ? 0.02 : 0.016;
  const len = z1 - z0;
  zcyl(B, r, r, len * 0.55, z0 + len * 0.5, y, 0, BLACK, 16);
  B.add(loftZ([{ z: z0, rx: r * 1.45 }, { z: z0 + len * 0.15, rx: r * 1.45 }, { z: z0 + len * 0.24, rx: r }], 16, { capStart: false, capEnd: false }), BLACK, { pos: [0, y, 0], pat: PAT.METAL });
  B.add(loftZ([{ z: z1 - len * 0.22, rx: r }, { z: z1 - len * 0.12, rx: r * 1.3 }, { z: z1, rx: r * 1.3 }], 16, { capStart: false, capEnd: false }), BLACK, { pos: [0, y, 0], pat: PAT.METAL });
  // turrets
  B.add(cyl(0.008, 0.008, 0.014, 10), BLACK, { pos: [0, y + r + 0.006, (z0 + z1) / 2], pat: PAT.METAL });
  B.add(cyl(0.008, 0.008, 0.014, 10), BLACK, { pos: [r + 0.006, y, (z0 + z1) / 2], rot: [0, 0, Math.PI / 2], pat: PAT.METAL });
  // lenses
  B.add(cyl(r * 1.35, r * 1.35, 0.003, 16), 0x3a7fc0, { pos: [0, y, z0 + 0.002], rot: RX, pat: PAT.NONE });
  B.add(cyl(r * 1.2, r * 1.2, 0.003, 16), 0x2a5a90, { pos: [0, y, z1 - 0.002], rot: RX, pat: PAT.NONE });
  // rings
  for (const z of [z0 + len * 0.32, z1 - len * 0.32]) {
    B.add(torus(r + 0.002, 0.004, 6, 16), BLUED_D, { pos: [0, y, z], pat: PAT.METAL });
    B.add(box(0.012, y - 0.02, 0.012), BLUED_D, { pos: [0, (y + 0.02) / 2, z], pat: PAT.METAL });
  }
}

function triggerGroup(B, z, y = -0.026) {
  B.add(torus(0.017, 0.003, 6, 14, Math.PI), BLUED_D, { pos: [0, y, z], rot: [0, Math.PI / 2, Math.PI], pat: PAT.METAL });
  B.add(box(0.004, 0.018, 0.005, 0.0015), BLUED_D, { pos: [0, y + 0.002, z + 0.002], rot: [0.3, 0, 0], pat: PAT.METAL });
}

function stock(B, color = WOOD, z0 = -0.02, z1 = 0.36, drop = 1, pat = PAT.WOOD) {
  B.add(loftZ([
    { z: z0, rx: 0.02, ry: 0.024, y: -0.01 },
    { z: z0 + 0.07, rx: 0.019, ry: 0.028, y: -0.028 * drop },
    { z: z0 + 0.15, rx: 0.022, ry: 0.042, y: -0.042 * drop },
    { z: z0 + 0.27, rx: 0.025, ry: 0.057, y: -0.056 * drop },
    { z: z1, rx: 0.026, ry: 0.064, y: -0.064 * drop },
  ], 14, { bulge: 0.08 }), color, { pat });
  B.add(box(0.052, 0.13, 0.014, 0.006), 0x2a1d16, { pos: [0, -0.064 * drop, z1 + 0.008], pat: PAT.NONE });
  B.add(loftY([{ y: -0.02, rx: 0.017, rz: 0.021, z: z0 + 0.07 }, { y: -0.07, rx: 0.016, rz: 0.019, z: z0 + 0.1 }], 12, { bulge: 0.4 }), color, { pat });
}

function finish(group, parts, cfg) {
  const muzzle = new THREE.Object3D();
  muzzle.position.copy(cfg.muzzle);
  group.add(muzzle);
  const eject = new THREE.Object3D();
  eject.position.copy(cfg.eject || V(0.02, 0.02, -0.02));
  group.add(eject);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
  return { group, parts, ...cfg, muzzle, eject };
}

// ------------------------------------------------------------------ guns
export function buildRifle(mat, { scoped = false, sniper = false } = {}) {
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.METAL);
  const wood = sniper ? 0x4f5a3a : WOOD;
  const pat = sniper ? PAT.CAMO : PAT.WOOD;
  stock(B, wood, -0.02, sniper ? 0.38 : 0.36, 1, pat);
  if (sniper) B.add(box(0.03, 0.025, 0.12, 0.008), 0x3a4230, { pos: [0, 0.012, 0.22], pat: PAT.CAMO }); // cheek rest
  // fore-end
  B.add(loftZ([{ z: sniper ? -0.46 : -0.5, rx: 0.015, ry: 0.014, y: -0.002 }, { z: -0.4, rx: 0.019, ry: 0.021, y: -0.006 }, { z: -0.02, rx: 0.021, ry: 0.023, y: -0.009 }], 14, { bulge: 0.3 }), wood, { pat });
  zcyl(B, 0.0155, 0.0155, 0.17, -0.045, 0.016, 0, BLUED, 16);
  zcyl(B, sniper ? 0.011 : 0.0085, sniper ? 0.012 : 0.0098, 0.52, -0.38, 0.018, 0, BLUED, 12);
  zcyl(B, 0.0105, 0.0105, 0.02, -0.255, 0.017, 0, BLUED_D, 12);
  if (sniper) { zcyl(B, 0.016, 0.016, 0.05, -0.655, 0.018, 0, BLACK, 10); for (const s of [-1, 1]) B.add(box(0.004, 0.01, 0.03), 0x111111, { pos: [s * 0.016, 0.018, -0.655] }); }
  else zcyl(B, 0.011, 0.011, 0.012, -0.64, 0.018, 0, BLUED_D, 12);
  zcyl(B, 0.013, 0.013, 0.012, -0.44, 0.012, 0, BLUED_D, 12); // barrel band
  if (!scoped) ironSights(B, -0.62, -0.17, 0.026);
  else scope(B, -0.26, 0.02, 0.062, sniper);
  triggerGroup(B, 0.025);
  B.add(box(0.026, 0.012, 0.07, 0.004), BLUED_D, { pos: [0, -0.016, -0.05] }); // floorplate
  // sling swivels
  B.add(torus(0.007, 0.0018, 5, 10), BLUED_D, { pos: [0, -0.025, -0.42], rot: [0, Math.PI / 2, 0] });
  if (sniper) {
    // folded bipod
    for (const s of [-1, 1]) B.add(cyl(0.0035, 0.0035, 0.16, 6), BLACK, { pos: [s * 0.012, -0.025, -0.38], rot: [Math.PI / 2 - 0.08, 0, 0] });
  }
  const body = B.mesh(mat);
  group.add(body);
  // bolt
  const bolt = new THREE.Group();
  bolt.position.set(0, 0.016, 0.02);
  const BB = new PatBuilder(PAT.METAL);
  zcyl(BB, 0.0085, 0.0085, 0.08, 0.0, 0, 0, 0x9aa3b0, 12);
  BB.add(cyl(0.0036, 0.0036, 0.036, 8), 0x9aa3b0, { pos: [0.0225, -0.016, 0.032], rot: [0, 0, -2.17] });
  BB.add(sphere(0.0085, 10, 8), BLUED_D, { pos: [0.0405, -0.0278, 0.032] });
  bolt.add(BB.mesh(mat));
  group.add(bolt);
  return finish(group, { bolt }, {
    muzzle: V(0, 0.018, sniper ? -0.69 : -0.65), eject: V(0.025, 0.03, -0.02),
    sightY: scoped ? 0.062 : 0.051, adsZ: scoped ? -0.12 : -0.34,
    hip: V(0.12, -0.135, -0.4),
    rh: { p: V(0.034, -0.048, 0.165), r: [-0.3, 0, -Math.PI / 2], kind: 'grip' },
    lh: { p: V(-0.042, -0.055, -0.27), r: [0.12, -0.9, Math.PI], kind: 'support' },
  });
}

export function buildRevolver(mat) {
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.METAL);
  // grip (walnut, angled)
  B.add(loftY([{ y: 0.0, rx: 0.014, rz: 0.02, z: 0.012 }, { y: -0.04, rx: 0.016, rz: 0.023, z: 0.022 }, { y: -0.085, rx: 0.017, rz: 0.024, z: 0.035 }], 12, { bulge: 0.4 }), 0x8a4a22, { pat: PAT.WOOD });
  B.add(sphere(0.006, 6, 4), BRASS, { pos: [0.017, -0.045, 0.024], pat: PAT.METAL });
  // frame
  B.add(box(0.02, 0.032, 0.07, 0.006), BLUED, { pos: [0, 0.012, -0.012] });
  zcyl(B, 0.0075, 0.0085, 0.13, -0.11, 0.022, 0, BLUED, 12);
  B.add(box(0.008, 0.012, 0.11, 0.003), BLUED, { pos: [0, 0.026, -0.105] }); // rib
  B.add(box(0.012, 0.008, 0.1), BLUED_D, { pos: [0, 0.008, -0.1] }); // ejector housing
  B.add(box(0.003, 0.01, 0.006), BLUED_D, { pos: [0, 0.035, -0.17] }); // front sight
  B.add(box(0.012, 0.005, 0.006), BLUED_D, { pos: [0, 0.031, 0.015] }); // rear notch
  triggerGroup(B, 0.0, -0.014);
  group.add(B.mesh(mat));
  // cylinder
  const cylG = new THREE.Group();
  cylG.position.set(0, 0.014, -0.025);
  const CB = new PatBuilder(PAT.METAL);
  zcyl(CB, 0.019, 0.019, 0.042, 0, 0, 0, 0x8892a0, 18);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    CB.add(box(0.005, 0.005, 0.044), BLUED_D, { pos: [Math.cos(a) * 0.019, Math.sin(a) * 0.019, 0], rot: [0, 0, a] });
    CB.add(cyl(0.0045, 0.0045, 0.003, 8), BRASS, { pos: [Math.cos(a + Math.PI / 6) * 0.011, Math.sin(a + Math.PI / 6) * 0.011, 0.021], rot: RX });
  }
  cylG.add(CB.mesh(mat));
  group.add(cylG);
  // hammer
  const hammer = new THREE.Group();
  hammer.position.set(0, 0.02, 0.018);
  const HB = new PatBuilder(PAT.METAL);
  HB.add(box(0.006, 0.02, 0.01, 0.002), BLUED_D, { pos: [0, 0.008, 0.004] });
  HB.add(box(0.01, 0.006, 0.012, 0.002), BLUED_D, { pos: [0, 0.018, 0.01] });
  hammer.add(HB.mesh(mat));
  group.add(hammer);
  return finish(group, { cyl: cylG, hammer }, {
    muzzle: V(0, 0.022, -0.18), eject: V(0.0, 0.014, -0.02),
    sightY: 0.034, adsZ: -0.3, hip: V(0.11, -0.12, -0.38),
    rh: { p: V(0.03, -0.04, 0.125), r: [-0.55, 0, -Math.PI / 2], kind: 'grip' },
    lh: { p: V(-0.035, -0.085, 0.1), r: [0.35, -1.15, Math.PI], kind: 'support' },
  });
}

export function buildShotgun(mat) {
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.METAL);
  stock(B, 0xa35a28, -0.02, 0.34);
  B.add(box(0.034, 0.03, 0.08, 0.008), 0x9aa3b0, { pos: [0, 0.006, -0.03] }); // action (silver)
  triggerGroup(B, 0.02, -0.022);
  group.add(B.mesh(mat));
  // barrels group pivots at hinge
  const barrels = new THREE.Group();
  barrels.position.set(0, -0.004, -0.07);
  const BB = new PatBuilder(PAT.METAL);
  for (const s of [-1, 1]) {
    zcyl(BB, 0.0105, 0.0115, 0.5, -0.25, 0.018, s * 0.0115, BLUED, 14);
    BB.add(torus(0.0105, 0.0018, 6, 14), BLUED_D, { pos: [s * 0.0115, 0.018, -0.5] });
  }
  BB.add(box(0.006, 0.005, 0.48), BLUED_D, { pos: [0, 0.03, -0.25] }); // rib
  BB.add(sphere(0.0032, 6, 4), 0xf0f0f0, { pos: [0, 0.035, -0.49], pat: PAT.NONE }); // bead
  BB.add(loftZ([{ z: -0.24, rx: 0.02, ry: 0.016, y: 0.0 }, { z: -0.1, rx: 0.024, ry: 0.02, y: -0.002 }, { z: -0.0, rx: 0.022, ry: 0.018, y: 0.0 }], 12, { bulge: 0.3 }), 0xa35a28, { pat: PAT.WOOD });
  barrels.add(BB.mesh(mat));
  group.add(barrels);
  // hammers
  const hammers = [];
  for (const s of [-1, 1]) {
    const h = new THREE.Group();
    h.position.set(s * 0.013, 0.02, -0.01);
    const HB = new PatBuilder(PAT.METAL);
    HB.add(box(0.005, 0.02, 0.008, 0.002), 0x9aa3b0, { pos: [0, 0.008, 0.004] });
    HB.add(box(0.008, 0.005, 0.012, 0.002), 0x9aa3b0, { pos: [0, 0.018, 0.01] });
    h.add(HB.mesh(mat));
    group.add(h);
    hammers.push(h);
  }
  // loose shells for reload anim
  const shells = new THREE.Group();
  const SB = new PatBuilder(PAT.NONE);
  for (const s of [-1, 1]) {
    zcyl(SB, 0.0105, 0.0105, 0.05, 0, 0, s * 0.012, 0xc8302c, 10, PAT.NONE);
    zcyl(SB, 0.011, 0.011, 0.012, 0.026, 0, s * 0.012, BRASS, 10, PAT.METAL);
  }
  shells.add(SB.mesh(mat));
  shells.visible = false;
  group.add(shells);
  return finish(group, { barrels, hammers, shells }, {
    muzzle: V(0, 0.014, -0.58), eject: V(0, 0.02, -0.08),
    sightY: 0.037, adsZ: -0.3, hip: V(0.12, -0.135, -0.4),
    rh: { p: V(0.034, -0.048, 0.165), r: [-0.3, 0, -Math.PI / 2], kind: 'grip' },
    lh: { p: V(-0.042, -0.05, -0.17), r: [0.12, -0.9, Math.PI], kind: 'support' },
  });
}

export function buildLever(mat) {
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.METAL);
  stock(B, 0xc27a3a, 0.02, 0.36);
  B.add(box(0.026, 0.045, 0.12, 0.006), BRASS, { pos: [0, 0.008, -0.03] }); // brass receiver
  B.add(sphere(0.003, 6, 4), 0x6a5020, { pos: [0.013, 0.015, -0.03] });
  zcyl(B, 0.0085, 0.0095, 0.48, -0.33, 0.018, 0, BLUED, 12);
  zcyl(B, 0.007, 0.007, 0.42, -0.3, -0.0, 0, BLUED, 10); // tube mag
  zcyl(B, 0.0095, 0.0095, 0.012, -0.5, 0.009, 0, BLUED_D, 12); // band
  B.add(loftZ([{ z: -0.26, rx: 0.017, ry: 0.016, y: -0.004 }, { z: -0.12, rx: 0.02, ry: 0.02, y: -0.006 }, { z: -0.09, rx: 0.02, ry: 0.02, y: -0.006 }], 12), 0xc27a3a, { pat: PAT.WOOD });
  ironSights(B, -0.55, -0.12, 0.026);
  group.add(B.mesh(mat));
  // lever
  const lever = new THREE.Group();
  lever.position.set(0, -0.016, -0.0);
  const LB = new PatBuilder(PAT.METAL);
  LB.add(box(0.006, 0.006, 0.06), BLUED, { pos: [0, -0.002, 0.02] });
  LB.add(torus(0.018, 0.0035, 6, 16), BLUED, { pos: [0, -0.016, 0.065], rot: [0, Math.PI / 2, 0] });
  LB.add(box(0.004, 0.016, 0.004), BLUED_D, { pos: [0, -0.01, 0.01] }); // trigger
  lever.add(LB.mesh(mat));
  group.add(lever);
  const hammer = new THREE.Group();
  hammer.position.set(0, 0.025, 0.03);
  const HB = new PatBuilder(PAT.METAL);
  HB.add(box(0.005, 0.02, 0.008, 0.002), BLUED_D, { pos: [0, 0.006, 0.004] });
  hammer.add(HB.mesh(mat));
  group.add(hammer);
  return finish(group, { lever, hammer }, {
    muzzle: V(0, 0.018, -0.58), eject: V(0, 0.035, -0.03),
    sightY: 0.051, adsZ: -0.31, hip: V(0.12, -0.135, -0.4),
    rh: { p: V(0.034, -0.05, 0.2), r: [-0.3, 0, -Math.PI / 2], kind: 'grip' },
    lh: { p: V(-0.042, -0.052, -0.15), r: [0.12, -0.9, Math.PI], kind: 'support' },
  });
}

export function buildLMG(mat) {
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.METAL);
  const G1 = 0x4b5058, G2 = 0x30343a;
  B.add(box(0.05, 0.075, 0.3, 0.008), G1, { pos: [0, 0.015, -0.05] }); // receiver
  B.add(box(0.054, 0.012, 0.25, 0.004), G2, { pos: [0, 0.058, -0.05] }); // rail
  for (let i = 0; i < 10; i++) B.add(box(0.056, 0.004, 0.008), G2, { pos: [0, 0.066, -0.16 + i * 0.022] });
  // heat shield barrel with holes look
  zcyl(B, 0.02, 0.02, 0.3, -0.35, 0.02, 0, G2, 14);
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) B.add(cyl(0.005, 0.005, 0.004, 6), 0x111111, { pos: [s * 0.019, 0.02, -0.24 - i * 0.03], rot: [0, 0, Math.PI / 2] });
  zcyl(B, 0.009, 0.009, 0.14, -0.56, 0.02, 0, BLACK, 10);
  zcyl(B, 0.014, 0.014, 0.05, -0.64, 0.02, 0, BLACK, 8); // flash hider
  // carry handle
  B.add(tube([V(0, 0.06, -0.14), V(0, 0.1, -0.11), V(0, 0.1, -0.03), V(0, 0.06, 0.0)], 0.007, 0.007, 6, 8), BLACK);
  // red dot sight
  B.add(box(0.03, 0.03, 0.05, 0.006), BLACK, { pos: [0, 0.084, 0.03] });
  B.add(torus(0.014, 0.004, 6, 14), BLACK, { pos: [0, 0.095, 0.03] });
  B.add(cyl(0.012, 0.012, 0.002, 12), 0x88c0ff, { pos: [0, 0.095, 0.03], rot: RX, pat: PAT.NONE });
  // pistol grip + guard
  B.add(loftY([{ y: -0.02, rx: 0.016, rz: 0.022, z: 0.08 }, { y: -0.1, rx: 0.017, rz: 0.024, z: 0.105 }], 10, { bulge: 0.4 }), BLACK);
  triggerGroup(B, 0.06, -0.03);
  // skeleton stock
  B.add(tube([V(0, 0.03, 0.1), V(0, 0.03, 0.3)], 0.008, 0.008, 6, 2), G2);
  B.add(tube([V(0, -0.02, 0.1), V(0, -0.04, 0.3)], 0.008, 0.008, 6, 2), G2);
  B.add(box(0.04, 0.11, 0.02, 0.006), BLACK, { pos: [0, -0.005, 0.31] });
  // ammo box
  B.add(box(0.06, 0.08, 0.09, 0.006), 0x5a6a3a, { pos: [-0.02, -0.055, -0.05] });
  B.add(box(0.062, 0.012, 0.03, 0.003), 0x3a4428, { pos: [-0.02, -0.02, -0.05] });
  // bipod legs folded
  for (const s of [-1, 1]) B.add(cyl(0.004, 0.004, 0.2, 6), BLACK, { pos: [s * 0.012, -0.0, -0.45], rot: [Math.PI / 2, 0, 0] });
  // front grip
  B.add(cyl(0.013, 0.015, 0.08, 10), BLACK, { pos: [0, -0.04, -0.25] });
  group.add(B.mesh(mat));
  // belt of rounds draped from ammo box into receiver
  const belt = new THREE.Group();
  const RB = new PatBuilder(PAT.METAL);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = -0.032 + Math.sin(t * Math.PI) * -0.012;
    const y = -0.02 + t * 0.05;
    const z = -0.05 + Math.sin(t * Math.PI) * 0.0;
    RB.add(cyl(0.004, 0.0045, 0.03, 6), BRASS, { pos: [x - t * 0.0, y, z], rot: [0, 0, Math.PI / 2] });
    RB.add(cone(0.004, 0.008, 6), 0xc58a3a, { pos: [x - 0.019, y, z], rot: [0, 0, Math.PI / 2] });
    RB.add(box(0.006, 0.003, 0.012), 0x3a3a3a, { pos: [x + 0.004, y, z] });
  }
  belt.add(RB.mesh(mat));
  belt.position.set(-0.012, 0.0, 0);
  group.add(belt);
  return finish(group, { belt }, {
    muzzle: V(0, 0.02, -0.67), eject: V(0.03, 0.02, -0.04),
    sightY: 0.095, adsZ: -0.28, hip: V(0.13, -0.16, -0.42),
    rh: { p: V(0.034, -0.06, 0.2), r: [-0.45, 0, -Math.PI / 2], kind: 'grip' },
    lh: { p: V(-0.034, -0.065, -0.17), r: [-0.2, 0, Math.PI / 2], kind: 'grip' },
  });
}

export function buildBow(mat) {
  // held vertically by the left hand, arrow along -Z
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.WOOD);
  const riserC = 0x7a4426;
  B.add(loftY([{ y: 0.17, rx: 0.012, rz: 0.018 }, { y: 0.05, rx: 0.014, rz: 0.03, z: -0.01 }, { y: -0.04, rx: 0.016, rz: 0.022 }, { y: -0.17, rx: 0.012, rz: 0.018 }], 10), riserC);
  // grip wrap
  B.add(cyl(0.018, 0.018, 0.08, 10), 0x2c2a26, { pos: [0, -0.0, 0.002], pat: PAT.KNIT });
  // arrow shelf
  B.add(box(0.012, 0.004, 0.02), 0x4a2a16, { pos: [-0.012, 0.045, -0.008] });
  group.add(B.mesh(mat));
  // limbs (separate so they can flex)
  const limbs = [];
  for (const s of [1, -1]) {
    const limb = new THREE.Group();
    limb.position.set(0, s * 0.16, 0);
    const LB = new PatBuilder(PAT.WOOD);
    const pts = [V(0, 0, 0), V(0, s * 0.18, 0.03), V(0, s * 0.33, 0.05), V(0, s * 0.42, 0.02), V(0, s * 0.46, -0.03)];
    LB.add(tube(pts, 0.012, 0.006, 8, 12), 0x9a5a2c);
    LB.add(sphere(0.007, 6, 4), 0xe8d8b0, { pos: [0, s * 0.46, -0.03], pat: PAT.NONE });
    limb.add(LB.mesh(mat));
    group.add(limb);
    limbs.push(limb);
  }
  // string (two segments to the nock point)
  const strMat = new THREE.MeshBasicMaterial({ color: 0xf3ead2 });
  const strings = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 1, 4), strMat);
    m.frustumCulled = false;
    group.add(m);
    return m;
  });
  // arrow
  const arrow = new THREE.Group();
  const AB = new PatBuilder(PAT.NONE);
  zcyl(AB, 0.0035, 0.0035, 0.7, -0.3, 0, 0, 0x6a4a2c, 6, PAT.WOOD);
  AB.add(cone(0.012, 0.045, 4), 0xb9c2cc, { pos: [0, 0, -0.67], rot: [-Math.PI / 2, 0, 0], scale: [1, 1, 0.3], pat: PAT.METAL });
  for (let f = 0; f < 3; f++) {
    const a = (f / 3) * Math.PI * 2;
    AB.add(box(0.001, 0.012, 0.07), f === 0 ? 0xe03a2a : 0xf4f0e6, { pos: [Math.cos(a) * 0.007, Math.sin(a) * 0.007, 0.0], rot: [0, 0, a] });
  }
  AB.add(cyl(0.0045, 0.0045, 0.012, 6), 0xe03a2a, { pos: [0, 0, 0.05], rot: RX });
  arrow.add(AB.mesh(mat));
  arrow.position.set(-0.012, 0.05, 0.0);
  group.add(arrow);
  const tipTop = V(0, 0.16 + 0.46, -0.03), tipBot = V(0, -0.16 - 0.46, -0.03);
  return finish(group, { limbs, strings, arrow, tipTop, tipBot }, {
    muzzle: V(-0.012, 0.05, -0.65), eject: V(0, 0, 0),
    sightY: 0.118, adsX: 0.036, adsZ: -0.5, hip: V(0.03, -0.07, -0.5),
    lh: { p: V(-0.032, -0.0, 0.065), r: [0.0, 0, Math.PI / 2], kind: 'grip' },
    rh: { p: V(0.012, 0.0, 0.085), r: [0.75, 0, -Math.PI / 2], kind: 'pinch' },
    bow: true,
  });
}

/** knife for harvesting */
export function buildKnife(mat) {
  const group = new THREE.Group();
  const B = new PatBuilder(PAT.METAL);
  B.add(loftZ([{ z: 0.0, rx: 0.011, ry: 0.016 }, { z: 0.1, rx: 0.012, ry: 0.017 }], 10), 0x5a3218, { pat: PAT.WOOD });
  B.add(box(0.028, 0.03, 0.006, 0.003), BRASS, { pos: [0, 0, -0.003] });
  B.add(loftZ([{ z: -0.005, rx: 0.003, ry: 0.016, y: 0.0 }, { z: -0.1, rx: 0.0025, ry: 0.015, y: 0.002 }, { z: -0.15, rx: 0.001, ry: 0.004, y: 0.01 }], 6), 0xd7dde4);
  group.add(B.mesh(mat));
  return group;
}
