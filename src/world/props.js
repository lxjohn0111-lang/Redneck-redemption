// Hand-placed world props: Dewey's Jerky Wagon & camp, hunting stands, cabin, dock, hives, signs.
import * as THREE from 'three';
import { PatBuilder, PAT, characterMaterial } from '../models/rig.js';
import { buildTrader, TraderAnimator } from '../models/human.js';
import { loftY, loftZ, sweep, tube, ellipsoid, sphere, cone, cyl, box, torus, lumpify, canvasTex } from '../gfx/geo.js';
import { glow, globalUniforms } from '../gfx/materials.js';
import { col, lerp, smoothstep, clamp } from '../core/util.js';
import { RNG } from '../core/noise.js';
import { CAMP, LAKE } from './terrain.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const WOOD = 0x9a6436, WOOD_D = 0x6e4426, WOOD_L = 0xc49058;

export const STANDS = [
  { x: 28, z: -38, rot: 2.6 },
  { x: 172, z: -62, rot: 0.4 },
  { x: 244, z: 26, rot: -1.2 },
  { x: -176, z: -92, rot: 1.9 },
  { x: -132, z: 176, rot: -0.6 },
  { x: 120, z: 222, rot: 2.2 },
  { x: 42, z: -246, rot: 0.8 },
  { x: -64, z: 60, rot: 3.0 },
];
export const CABIN = { x: -262, z: -38, rot: 0.6 };
export const DOCK = { x: 112, z: 150, rot: Math.atan2(LAKE.x - 112, LAKE.z - 150) };
export const VAN = { x: -11, z: -4, rot: -0.35 };
export const FIRE = { x: 7, z: -7 };

export function propBlockers() {
  const b = [
    { x: CAMP.x, z: CAMP.z, r: 30 },
    { x: CABIN.x, z: CABIN.z, r: 12 },
    { x: DOCK.x, z: DOCK.z, r: 10 },
  ];
  for (const s of STANDS) b.push({ x: s.x, z: s.z, r: 5 });
  return b;
}

function textTex(lines, w = 512, h = 256, bg = '#6e4426', fg = '#fff4dc') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // wood grain
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.06})`; g.beginPath(); const y = Math.random() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 6, w * 0.6, y - 6, w, y + 3); g.stroke(); }
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const n = lines.length;
    lines.forEach((l, i) => {
      const size = l.size || Math.floor(h / (n + 0.8));
      g.font = `${size}px "Luckiest Guy", Impact, sans-serif`;
      g.lineWidth = Math.max(4, size / 8); g.strokeStyle = 'rgba(40,20,5,0.9)';
      const y = h * ((i + 0.5) / n) + (n === 1 ? 4 : 0);
      g.strokeText(l.t || l, w / 2, y);
      g.fillStyle = l.c || fg; g.fillText(l.t || l, w / 2, y);
    });
  });
}

export class Props {
  constructor(scene, terrain, colliders) {
    this.scene = scene;
    this.terrain = terrain;
    this.colliders = colliders;
    this.mat = characterMaterial({ rim: 0.12 });
    this.interactables = [];
    this.stands = [];
    this.hives = [];
    this.lanterns = [];
    this.flames = [];
    this.t = 0;
  }

  h(x, z) { return this.terrain.heightAt(x, z); }

  place(mesh, x, z, rot = 0, yOff = 0) {
    mesh.position.set(x, this.h(x, z) + yOff, z);
    mesh.rotation.y = rot;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** local->world for collider placement */
  lw(x, z, rot, lx, lz) {
    const c = Math.cos(rot), s = Math.sin(rot);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
  }

  build(vegetation) {
    this._wagon();
    this._trader();
    this._camp();
    for (const s of STANDS) this._stand(s);
    this._cabin();
    this._dock();
    this._signs();
    this._hives(vegetation);
  }

  // ------------------------------------------------------------ Jerky Wagon
  _wagon() {
    const B = new PatBuilder(PAT.NONE);
    const L = 5.4, W = 2.2, H = 2.5, base = 0.62;
    // main body with candy stripes
    B.add(box(W, H, L, 0.28, 3), 0xffffff, { pos: [0, base + H / 2, -0.4], pat: PAT.STRIPE_Z });
    // cream roof band & skirt
    B.add(box(W + 0.04, 0.32, L + 0.04, 0.14, 2), 0xf1e6cc, { pos: [0, base + H - 0.1, -0.4] });
    B.add(box(W + 0.04, 0.34, L + 0.04, 0.12, 2), 0xa31a16, { pos: [0, base + 0.15, -0.4] });
    // cab nose
    B.add(box(W - 0.05, 1.75, 1.5, 0.3, 3), 0xf1e6cc, { pos: [0, base + 0.88, 2.55] });
    B.add(box(W - 0.1, 0.9, 0.4, 0.15, 2), 0xa31a16, { pos: [0, base + 0.45, 3.2] });
    // windshield & side windows
    B.add(box(W - 0.4, 0.55, 0.05, 0.08, 2), 0x2d4f6e, { pos: [0, base + 2.05, 0.95 + 0.01 + 1.35], rot: [0.12, 0, 0] });
    for (const s of [-1, 1]) B.add(box(0.05, 0.6, 0.9, 0.06, 2), 0x2d4f6e, { pos: [s * (W / 2 + 0.0), base + 1.75, 2.75], scale: [1, 0.9, 0.7] });
    // grille + headlights + bumpers
    for (let i = 0; i < 7; i++) B.add(box(0.06, 0.45, 0.04), 0xd8dde3, { pos: [-0.45 + i * 0.15, base + 0.62, 3.32], pat: PAT.METAL });
    for (const s of [-1, 1]) {
      B.add(cyl(0.2, 0.2, 0.12, 16), 0xd8dde3, { pos: [s * 0.78, base + 0.75, 3.3], rot: [Math.PI / 2, 0, 0], pat: PAT.METAL });
      B.add(cyl(0.15, 0.15, 0.14, 16), 0xfff3c0, { pos: [s * 0.78, base + 0.75, 3.31], rot: [Math.PI / 2, 0, 0] });
      B.add(box(0.1, 0.25, 0.08), 0xd8dde3, { pos: [s * (W / 2 + 0.05), base + 1.75, 1.95], pat: PAT.METAL }); // mirror arm
      B.add(box(0.06, 0.32, 0.22, 0.03), 0x222a33, { pos: [s * (W / 2 + 0.12), base + 1.95, 1.95] });
    }
    B.add(box(W + 0.15, 0.2, 0.25, 0.08), 0xd8dde3, { pos: [0, base + 0.15, 3.42], pat: PAT.METAL });
    B.add(box(W + 0.15, 0.2, 0.25, 0.08), 0xd8dde3, { pos: [0, base + 0.15, -3.22], pat: PAT.METAL });
    // wheels
    for (const [wx, wz] of [[1, 2.4], [-1, 2.4], [1, -2.2], [-1, -2.2]]) {
      B.add(cyl(0.56, 0.56, 0.36, 20), 0x1e1e22, { pos: [wx * (W / 2 - 0.12), 0.56, wz], rot: [0, 0, Math.PI / 2] });
      B.add(torus(0.42, 0.05, 6, 20), 0x2c2c30, { pos: [wx * (W / 2 + 0.07), 0.56, wz], rot: [0, Math.PI / 2, 0] });
      B.add(cyl(0.3, 0.3, 0.06, 18), 0xd8dde3, { pos: [wx * (W / 2 + 0.07), 0.56, wz], rot: [0, 0, Math.PI / 2], pat: PAT.METAL });
      B.add(cone(0.12, 0.12, 12), 0xeef1f4, { pos: [wx * (W / 2 + 0.14), 0.56, wz], rot: [0, 0, -wx * Math.PI / 2], pat: PAT.METAL });
      B.add(torus(0.66, 0.08, 6, 20, Math.PI), 0x8a1512, { pos: [wx * (W / 2 + 0.01), 0.62, wz], rot: [0, Math.PI / 2, 0] });
    }
    // serving hatch (+x side): dark opening, counter, awning
    B.add(box(0.04, 1.0, 2.6, 0.05), 0x2a1a12, { pos: [W / 2 + 0.01, base + 1.45, -0.6] });
    B.add(box(0.55, 0.08, 2.8, 0.03), WOOD_L, { pos: [W / 2 + 0.25, base + 0.95, -0.6], pat: PAT.WOOD });
    for (const z of [-1.8, 0.6]) B.add(box(0.05, 0.4, 0.05), WOOD_D, { pos: [W / 2 + 0.45, base + 0.75, z] });
    B.add(box(1.3, 0.05, 3.0, 0.02), 0xffffff, { pos: [W / 2 + 0.6, base + 2.25, -0.6], rot: [0, 0, -0.32], pat: PAT.STRIPE_Z });
    for (let i = 0; i < 8; i++) B.add(cone(0.12, 0.16, 3), i % 2 ? 0xa31a16 : 0xf1e6cc, { pos: [W / 2 + 1.22, base + 1.98, -1.98 + i * 0.4], rot: [Math.PI, 0, 0] });
    // jars of jerky and a register on the counter
    for (let i = 0; i < 4; i++) {
      B.add(cyl(0.1, 0.1, 0.22, 10), 0xcfe8f0, { pos: [W / 2 + 0.25, base + 1.1, -1.6 + i * 0.32] });
      B.add(cyl(0.085, 0.085, 0.14, 10), 0x7a2a14, { pos: [W / 2 + 0.25, base + 1.08, -1.6 + i * 0.32] });
      B.add(cyl(0.11, 0.11, 0.04, 10), 0xd23a2a, { pos: [W / 2 + 0.25, base + 1.23, -1.6 + i * 0.32] });
    }
    B.add(box(0.3, 0.22, 0.35, 0.03), 0xb8b0a0, { pos: [W / 2 + 0.25, base + 1.1, 0.35], pat: PAT.METAL });
    B.add(box(0.05, 0.12, 0.3), 0x2a2a2a, { pos: [W / 2 + 0.38, base + 1.25, 0.35], rot: [0, 0, -0.4] });
    // roof sign: giant drumstick
    B.add(cyl(0.06, 0.06, 0.8, 8), 0x8a8f96, { pos: [0, base + H + 0.4, -0.6], pat: PAT.METAL });
    const meat = new THREE.IcosahedronGeometry(0.75, 2);
    lumpify(meat, 0.06, 3, 7);
    B.add(meat, (x, y, z, nx, ny, nz, out) => out.copy(col(0xa8461e)).lerp(col(0xd8772e), clamp(ny * 0.6 + 0.4, 0, 1)), { pos: [0, base + H + 1.25, -0.9], scale: [0.9, 0.85, 1.25] });
    B.add(cyl(0.11, 0.11, 1.1, 10), 0xf6efdc, { pos: [0, base + H + 1.35, 0.25], rot: [Math.PI / 2 - 0.2, 0, 0] });
    for (const s of [-1, 1]) B.add(sphere(0.15, 10, 8), 0xf6efdc, { pos: [s * 0.1, base + H + 1.45, 0.78] });
    B.add(torus(0.3, 0.05, 6, 16), 0xffffff, { pos: [0, base + H + 1.32, -0.05], rot: [Math.PI / 2 - 0.2, 0, 0] });
    for (const z of [0.0, 1.8]) B.add(box(0.08, 0.6, 0.08), 0x5a3a22, { pos: [W / 2 - 0.3, base + H + 0.3, z], pat: PAT.WOOD });
    // roof vent + exhaust + ladder
    B.add(box(0.6, 0.18, 0.6, 0.05), 0xd8dde3, { pos: [0, base + H + 0.05, -2.2], pat: PAT.METAL });
    B.add(cyl(0.05, 0.05, 1.2, 8), 0x6b6f75, { pos: [-W / 2 + 0.1, base + 0.2, -3.3], rot: [Math.PI / 2, 0, 0], pat: PAT.METAL });
    for (let i = 0; i < 5; i++) B.add(box(0.5, 0.04, 0.04), 0xd8dde3, { pos: [-0.3, base + 0.4 + i * 0.45, -3.15], pat: PAT.METAL });
    const g = B.build();
    const mesh = new THREE.Mesh(g, this.mat);
    this.place(mesh, VAN.x, VAN.z, VAN.rot);
    // side sign
    const tex = textTex([{ t: "DEWEY'S", size: 70, c: '#ffd76a' }, { t: 'JERKY & PELTS', size: 62 }], 512, 200, '#8a1512');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.0), new THREE.MeshLambertMaterial({ map: tex }));
    sign.position.set(-W / 2 - 0.02, base + 1.5, -0.5);
    sign.rotation.y = -Math.PI / 2;
    mesh.add(sign);
    const bill = textTex([{ t: "DEWEY'S", size: 80, c: '#ffd76a' }, { t: 'JERKY WAGON', size: 64 }], 512, 220, '#8a1512');
    const billboard = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.03), new THREE.MeshLambertMaterial({ map: bill }));
    billboard.position.set(W / 2 - 0.25, base + H + 0.75, 0.9);
    billboard.rotation.y = Math.PI / 2;
    mesh.add(billboard);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.12), new THREE.MeshLambertMaterial({ color: 0x5a3a22 }));
    back.position.set(W / 2 - 0.27, base + H + 0.75, 0.9);
    back.rotation.y = -Math.PI / 2;
    mesh.add(back);
    const sign2 = sign.clone();
    sign2.position.set(0, base + H + 0.45, -3.25 + 0.0);
    sign2.rotation.y = Math.PI;
    sign2.scale.setScalar(0.7);
    mesh.add(sign2);
    // string lights
    const bulbG = new THREE.SphereGeometry(0.06, 8, 6);
    const colors = [0xffd76a, 0xff6a5a, 0x7ad0ff, 0x9aff7a];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(bulbG, new THREE.MeshBasicMaterial({ color: colors[i % 4] }));
      m.position.set(W / 2 + 1.25, base + 1.9 - Math.sin((i / 11) * Math.PI) * 0.15, -2.0 + i * 0.25);
      m.userData.base = new THREE.Color(colors[i % 4]);
      mesh.add(m);
      this.lanterns.push(m);
    }
    const [cx, cz] = this.lw(VAN.x, VAN.z, VAN.rot, 0.1, 0.07);
    const y0 = this.h(cx, cz);
    // collider: oriented box covering body + cab + counter
    this.colliders.addBox(cx, cz, W / 2 + 0.25, 3.45, VAN.rot, y0 - 1, y0 + 3.4, 'metal');
    this.wagon = mesh;
  }

  _trader() {
    const t = buildTrader();
    const g = new THREE.Group();
    g.add(t.mesh);
    const [x, z] = this.lw(VAN.x, VAN.z, VAN.rot, 2.2, -0.6);
    this.place(g, x, z, Math.atan2(CAMP.x - x, CAMP.z - z));
    this.trader = { model: t, anim: new TraderAnimator(t), group: g, x, z };
    this.colliders.addCircle(x, z, 0.45, this.h(x, z) - 1, this.h(x, z) + 2, 'flesh', { trader: true });
    this.interactables.push({ id: 'trader', x, z, y: this.h(x, z) + 1.2, r: 4.2, label: 'Trade with Dewey' });
  }

  // ------------------------------------------------------------ camp dressing
  _camp() {
    const rng = new RNG(5);
    // campfire
    {
      const B = new PatBuilder(PAT.NONE);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        const s = new THREE.IcosahedronGeometry(0.22, 1);
        lumpify(s, 0.05, 6, i);
        B.add(s, (x, y, z, nx, ny, nz, out) => out.copy(col(0x6f757c)).lerp(col(0xa9aeb3), clamp(ny, 0, 1)), { pos: [Math.cos(a) * 0.95, 0.12, Math.sin(a) * 0.95], scale: [1.2, 0.8, 1] });
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        B.add(cyl(0.08, 0.1, 1.2, 8), 0x5a3a22, { pos: [Math.cos(a) * 0.25, 0.3, Math.sin(a) * 0.25], rot: [Math.cos(a) * 0.9, 0, -Math.sin(a) * 0.9], pat: PAT.WOOD });
      }
      B.add(cyl(0.6, 0.6, 0.06, 12), 0x2a2420, { pos: [0, 0.03, 0] });
      // cooking spit
      for (const s of [-1, 1]) B.add(cyl(0.03, 0.03, 1.3, 6), WOOD_D, { pos: [s * 1.2, 0.65, 0], rot: [0, 0, s * 0.15] });
      B.add(cyl(0.025, 0.025, 2.6, 6), 0x8a8f96, { pos: [0, 1.25, 0], rot: [0, 0, Math.PI / 2], pat: PAT.METAL });
      B.add(cyl(0.18, 0.22, 0.28, 12), 0x2a2a2e, { pos: [0.3, 1.0, 0], pat: PAT.METAL }); // pot
      const m = new THREE.Mesh(B.build(), this.mat);
      this.place(m, FIRE.x, FIRE.z, 0);
      const flameMat = glow(0xff9a3a, 0.9);
      const flameMat2 = glow(0xffe07a, 0.9);
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.28 - i * 0.04, 1.0 - i * 0.12, 7, 1, true), i % 2 ? flameMat2 : flameMat);
        f.position.set(FIRE.x + (i - 1.5) * 0.12, this.h(FIRE.x, FIRE.z) + 0.55, FIRE.z + ((i % 2) - 0.5) * 0.15);
        f.userData.phase = i * 1.7;
        f.renderOrder = 5;
        this.scene.add(f);
        this.flames.push(f);
      }
      this.fireLight = new THREE.PointLight(0xff9040, 0, 26, 1.6);
      this.fireLight.position.set(FIRE.x, this.h(FIRE.x, FIRE.z) + 1.2, FIRE.z);
      this.scene.add(this.fireLight);
      this.fire = { x: FIRE.x, y: this.h(FIRE.x, FIRE.z), z: FIRE.z };
      this.colliders.addCircle(FIRE.x, FIRE.z, 1.0, this.h(FIRE.x, FIRE.z) - 1, this.h(FIRE.x, FIRE.z) + 0.4, 'rock');
      this.interactables.push({ id: 'fire', x: FIRE.x, z: FIRE.z, y: this.fire.y + 0.6, r: 3.2, label: 'Rest by the fire' });
      // log benches
      for (const [a, len] of [[0.3, 2.4], [2.2, 2.2], [4.1, 2.0]]) {
        const bx = FIRE.x + Math.cos(a) * 3.0, bz = FIRE.z + Math.sin(a) * 3.0;
        const lb = new PatBuilder(PAT.NONE);
        lb.add(cyl(0.26, 0.28, len, 12), (x, y, z, nx, ny, nz, out) => Math.abs(ny) > 0.9 ? out.copy(col(0xd9b47c)) : out.copy(col(0x6a4024)), { rot: [0, 0, Math.PI / 2], pos: [0, 0.26, 0], pat: PAT.WOOD });
        const lm = new THREE.Mesh(lb.build(), this.mat);
        this.place(lm, bx, bz, -a + Math.PI / 2);
        this.colliders.addBox(bx, bz, len / 2, 0.3, -a + Math.PI / 2, this.h(bx, bz) - 1, this.h(bx, bz) + 0.5, 'wood');
      }
    }
    // tent
    {
      const B = new PatBuilder(PAT.NONE);
      const canvas = 0x6f8a3c;
      for (const s of [-1, 1]) B.add(box(0.06, 2.6, 3.2, 0.03), canvas, { pos: [s * 0.82, 1.05, 0], rot: [0, 0, s * 0.62], pat: PAT.DENIM });
      B.add(cyl(0.04, 0.04, 3.6, 6), WOOD_D, { pos: [0, 2.12, 0], rot: [Math.PI / 2, 0, 0], pat: PAT.WOOD });
      for (const z of [-1.7, 1.7]) B.add(cyl(0.04, 0.04, 2.2, 6), WOOD_D, { pos: [0, 1.06, z], pat: PAT.WOOD });
      // back triangle
      const tri = new THREE.BufferGeometry();
      tri.setAttribute('position', new THREE.Float32BufferAttribute([-1.55, 0, -1.6, 1.55, 0, -1.6, 0, 2.1, -1.6], 3));
      tri.setIndex([0, 2, 1, 0, 1, 2]);
      tri.computeVertexNormals();
      B.add(tri, 0x5c7432, {});
      // front flaps open + dark inside
      const tri2 = tri.clone(); tri2.translate(0, 0, 3.18);
      B.add(tri2, 0x23281a, {});
      B.add(box(0.8, 0.25, 2.0, 0.1), 0x3a64a8, { pos: [0.2, 0.15, -0.2], pat: PAT.DENIM }); // sleeping bag
      const m = new THREE.Mesh(B.build(), this.mat);
      this.place(m, 15, -15, 0.7);
      this.colliders.addBox(15, -15, 1.6, 1.7, 0.7, this.h(15, -15) - 1, this.h(15, -15) + 2.2, 'cloth');
    }
    // bounty board
    {
      const B = new PatBuilder(PAT.NONE);
      for (const s of [-1, 1]) B.add(cyl(0.08, 0.1, 2.6, 8), WOOD_D, { pos: [s * 1.1, 1.3, 0], pat: PAT.WOOD });
      B.add(box(2.4, 1.4, 0.08, 0.02), WOOD, { pos: [0, 1.6, 0], pat: PAT.PLANK });
      B.add(box(2.7, 0.08, 0.5, 0.02), WOOD_D, { pos: [0, 2.45, 0.05], rot: [0.2, 0, 0], pat: PAT.WOOD });
      const m = new THREE.Mesh(B.build(), this.mat);
      this.place(m, -5, -15, 0.15);
      const tex = canvasTex(512, 300, (g, w, h) => {
        g.fillStyle = '#9a6436'; g.fillRect(0, 0, w, h);
        const papers = [[20, 20, 150, 180, '#f4ead2'], [185, 30, 140, 170, '#efe2c4'], [340, 15, 150, 190, '#f6edd8'], [80, 200, 160, 90, '#efe2c4'], [280, 210, 170, 80, '#f4ead2']];
        papers.forEach(([x, y, pw, ph, c], i) => {
          g.save(); g.translate(x + pw / 2, y + ph / 2); g.rotate((i % 2 ? 1 : -1) * 0.04);
          g.fillStyle = c; g.fillRect(-pw / 2, -ph / 2, pw, ph);
          g.fillStyle = '#b8322c'; g.font = '26px "Luckiest Guy", Impact'; g.textAlign = 'center';
          g.fillText(i < 3 ? 'BOUNTY' : 'WANTED', 0, -ph / 2 + 32);
          g.fillStyle = '#3a2a1a'; g.font = '40px serif';
          g.fillText(['🦌', '🐻', '🐗', '🦃', '🐺'][i], 0, 15);
          g.font = '22px "Luckiest Guy", Impact'; g.fillStyle = '#2a6a2a';
          g.fillText('$' + (50 + i * 75), 0, ph / 2 - 14);
          g.fillStyle = '#c0392b'; g.beginPath(); g.arc(0, -ph / 2 + 6, 6, 0, 7); g.fill();
          g.restore();
        });
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 1.3), new THREE.MeshLambertMaterial({ map: tex }));
      plane.position.set(0, 1.6, 0.05);
      m.add(plane);
      this.colliders.addBox(-5, -15, 1.3, 0.2, 0.15, this.h(-5, -15) - 1, this.h(-5, -15) + 2.6, 'wood');
      this.interactables.push({ id: 'board', x: -5, z: -14.4, y: this.h(-5, -15) + 1.6, r: 3.2, label: 'Read the Bounty Board' });
    }
    // outhouse with crescent moon
    {
      const B = new PatBuilder(PAT.PLANK);
      B.add(box(1.3, 2.2, 1.3, 0.03), 0x8a5a32, { pos: [0, 1.1, 0] });
      B.add(box(1.6, 0.08, 1.7, 0.02), 0x5a3a22, { pos: [0, 2.32, 0.05], rot: [0.18, 0, 0], pat: PAT.SHINGLE });
      B.add(box(0.9, 1.8, 0.05, 0.02), 0x9a6a3e, { pos: [0, 0.98, 0.66] });
      B.add(sphere(0.05, 6, 4), 0xd8a640, { pos: [0.33, 1.0, 0.7], pat: PAT.METAL });
      const m = new THREE.Mesh(B.build(), this.mat);
      this.place(m, 19, 9, -2.4);
      const moon = canvasTex(64, 64, (g) => { g.fillStyle = '#1a120a'; g.beginPath(); g.arc(32, 32, 24, 0, 7); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(42, 26, 22, 0, 7); g.fill(); });
      const mp = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: moon, transparent: true }));
      mp.position.set(0, 1.6, 0.69);
      m.add(mp);
      this.colliders.addBox(19, 9, 0.7, 0.7, -2.4, this.h(19, 9) - 1, this.h(19, 9) + 2.4, 'wood');
    }
    // pelt drying rack
    {
      const B = new PatBuilder(PAT.NONE);
      for (const s of [-1, 1]) B.add(cyl(0.06, 0.07, 2.4, 8), WOOD_D, { pos: [s * 1.6, 1.2, 0], pat: PAT.WOOD });
      B.add(cyl(0.05, 0.05, 3.4, 8), WOOD_D, { pos: [0, 2.3, 0], rot: [0, 0, Math.PI / 2], pat: PAT.WOOD });
      const pelts = [0x8a5a32, 0xc87a3a, 0x6a6a72, 0x5a3a24];
      for (let i = 0; i < 4; i++) {
        B.add(ellipsoid(0.33, 0.6, 0.04, 12, 8), pelts[i], { pos: [-1.15 + i * 0.77, 1.65, 0], pat: PAT.FUR });
        B.add(cyl(0.01, 0.01, 0.12, 4), 0x2a2a2a, { pos: [-1.15 + i * 0.77, 2.24, 0] });
      }
      const m = new THREE.Mesh(B.build(), this.mat);
      this.place(m, -16, 6, 0.4);
    }
    // barrels, crates, hay bales, lanterns, clothesline, fence
    const B = new PatBuilder(PAT.NONE);
    const ox = 0, oz = 0;
    const addAt = (geoFn, x, z, rot = 0) => { const y = this.h(x, z); geoFn(x - ox, y, z - oz, rot); };
    const barrel = (x, y, z) => {
      B.add(loftY([{ y: 0.9, rx: 0.32 }, { y: 0.45, rx: 0.38 }, { y: 0, rx: 0.32 }], 14, { capStart: true, capEnd: true }), 0x7a4a26, { pos: [x, y, z], pat: PAT.PLANK });
      for (const hy of [0.12, 0.45, 0.78]) B.add(torus(hy === 0.45 ? 0.385 : 0.345, 0.02, 4, 16), 0x3a3a3e, { pos: [x, y + hy, z], rot: [Math.PI / 2, 0, 0], pat: PAT.METAL });
      this.colliders.addCircle(x, z, 0.38, y - 1, y + 0.9, 'wood');
    };
    const crate = (x, y, z, rot) => {
      B.add(box(0.8, 0.8, 0.8, 0.03), 0xb07a44, { pos: [x, y + 0.4, z], rot: [0, rot, 0], pat: PAT.PLANK });
      this.colliders.addBox(x, z, 0.42, 0.42, rot, y - 1, y + 0.8, 'wood');
    };
    const hay = (x, y, z, rot) => {
      B.add(box(1.3, 0.6, 0.7, 0.12), 0xe0c060, { pos: [x, y + 0.3, z], rot: [0, rot, 0], pat: PAT.FUR });
      this.colliders.addBox(x, z, 0.65, 0.36, rot, y - 1, y + 0.6, 'cloth');
    };
    addAt(barrel, -13.8, 1.2); addAt(barrel, -13.0, 2.0); addAt(barrel, -6.5, -9.5);
    addAt(crate, -7.2, 4.2, 0.3); addAt(crate, -7.0, 5.2, 0.1);
    addAt(hay, 11, 8, 0.4); addAt(hay, 12.2, 8.6, 0.5); addAt(hay, -2, 11, 1.2);
    // fence along trail edge
    for (let i = 0; i < 6; i++) {
      const fx = -24 + i * 3.0, fz = 18 + i * 0.5;
      const y = this.h(fx, fz);
      B.add(cyl(0.07, 0.08, 1.2, 6), WOOD_D, { pos: [fx, y + 0.6, fz], pat: PAT.WOOD });
      if (i < 5) {
        for (const hh of [0.45, 0.9]) B.add(cyl(0.05, 0.05, 3.1, 6), WOOD, { pos: [fx + 1.5, y + hh, fz + 0.25], rot: [0, -0.16, Math.PI / 2], pat: PAT.WOOD });
      }
    }
    // clothesline with long johns
    {
      const ax = 10, az = 14, bx = 16, bz = 17;
      const ya = this.h(ax, az), yb = this.h(bx, bz);
      B.add(cyl(0.06, 0.07, 2.2, 6), WOOD_D, { pos: [ax, ya + 1.1, az], pat: PAT.WOOD });
      B.add(cyl(0.06, 0.07, 2.2, 6), WOOD_D, { pos: [bx, yb + 1.1, bz], pat: PAT.WOOD });
      B.add(tube([V(ax, ya + 2.1, az), V((ax + bx) / 2, (ya + yb) / 2 + 1.95, (az + bz) / 2), V(bx, yb + 2.1, bz)], 0.01, 0.01, 4, 6), 0xeeeeee);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, my = (ya + yb) / 2 + 1.95;
      const ang = Math.atan2(bz - az, bx - ax);
      // long johns
      B.add(box(0.55, 0.7, 0.05, 0.05), 0xd23a2a, { pos: [mx - 0.8, my - 0.4, mz - 0.4], rot: [0, -ang, 0], pat: PAT.KNIT });
      for (const s of [-1, 1]) B.add(box(0.2, 0.75, 0.05, 0.05), 0xd23a2a, { pos: [mx - 0.8 + s * 0.15 * Math.cos(ang), my - 1.1, mz - 0.4 + s * 0.15 * Math.sin(ang)], rot: [0, -ang, 0], pat: PAT.KNIT });
      B.add(box(0.5, 0.4, 0.04, 0.05), 0xf3efe2, { pos: [mx + 0.9, my - 0.25, mz + 0.45], rot: [0, -ang, 0], pat: PAT.KNIT });
      B.add(box(0.14, 0.32, 0.04, 0.03), 0x3a64a8, { pos: [mx + 0.2, my - 0.18, mz + 0.1], rot: [0, -ang, 0], pat: PAT.KNIT });
    }
    // lantern posts
    for (const [lx, lz] of [[-2, 7], [10, -1], [-6, -10], [4, 18]]) {
      const y = this.h(lx, lz);
      B.add(cyl(0.06, 0.08, 2.4, 6), WOOD_D, { pos: [lx, y + 1.2, lz], pat: PAT.WOOD });
      B.add(box(0.5, 0.05, 0.05), WOOD_D, { pos: [lx + 0.2, y + 2.35, lz], pat: PAT.WOOD });
      B.add(box(0.18, 0.06, 0.18, 0.02), 0x2a2a2e, { pos: [lx + 0.4, y + 2.15, lz], pat: PAT.METAL });
      B.add(box(0.18, 0.04, 0.18, 0.02), 0x2a2a2e, { pos: [lx + 0.4, y + 1.83, lz], pat: PAT.METAL });
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.24, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
      lamp.position.set(lx + 0.4, y + 1.98, lz);
      lamp.userData.base = new THREE.Color(0xffd27a);
      this.scene.add(lamp);
      this.lanterns.push(lamp);
      this.colliders.addCircle(lx, lz, 0.12, y - 1, y + 2.4, 'wood');
    }
    // axe in chopping stump + firewood
    {
      const x = 3, z = -14, y = this.h(x, z);
      B.add(cyl(0.38, 0.42, 0.6, 12), (px, py, pz, nx, ny, nz, out) => ny > 0.9 ? out.copy(col(0xd9b47c)) : out.copy(col(0x6a4024)), { pos: [x, y + 0.3, z], pat: PAT.WOOD });
      B.add(cyl(0.03, 0.035, 0.85, 6), 0xc49058, { pos: [x + 0.15, y + 0.95, z], rot: [0, 0, -0.6], pat: PAT.WOOD });
      B.add(box(0.05, 0.18, 0.28, 0.01), 0x9aa3b0, { pos: [x - 0.05, y + 0.65, z], rot: [0, 0, -0.6], pat: PAT.METAL });
      for (let i = 0; i < 9; i++) B.add(cyl(0.11, 0.11, 0.6, 7), (px, py, pz, nx, ny, nz, out) => Math.abs(nx) > 0.9 ? out.copy(col(0xd9b47c)) : out.copy(col(0x6a4024)), { pos: [x + 1.2 + (i % 3) * 0.22, y + 0.11 + Math.floor(i / 3) * 0.2, z + 0.3], rot: [0, 0, Math.PI / 2], pat: PAT.WOOD });
      this.colliders.addCircle(x, z, 0.45, y - 1, y + 0.6, 'wood');
    }
    const m = new THREE.Mesh(B.build(), this.mat);
    m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
  }

  _stand(s) {
    const B = new PatBuilder(PAT.WOOD);
    const H = 4.2, P = 1.7;
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      B.add(cyl(0.09, 0.12, H + 1.2, 7), WOOD_D, { pos: [lx * (P / 2 + 0.15), (H + 1.2) / 2, lz * (P / 2 + 0.15)], rot: [lz * -0.05, 0, lx * 0.05] });
    }
    // cross braces
    for (const lz of [-1, 1]) B.add(cyl(0.05, 0.05, 3.6, 6), WOOD, { pos: [0, H * 0.45, lz * (P / 2 + 0.17)], rot: [0, 0, 1.05] });
    B.add(box(P + 0.4, 0.12, P + 0.4, 0.02), WOOD, { pos: [0, H, 0], pat: PAT.PLANK });
    // railings
    for (const [rx, rz, rw, rd] of [[0, -1, P + 0.4, 0.06], [-1, 0, 0.06, P + 0.4], [1, 0, 0.06, P + 0.4]]) {
      B.add(box(rw, 0.08, rd), WOOD_D, { pos: [rx * (P / 2 + 0.17), H + 0.95, rz * (P / 2 + 0.17)] });
    }
    // camo skirt
    for (const [rx, rz, rw, rd] of [[0, -1, P + 0.4, 0.04], [-1, 0, 0.04, P + 0.4], [1, 0, 0.04, P + 0.4]]) {
      B.add(box(rw, 0.7, rd), 0x4a5a2a, { pos: [rx * (P / 2 + 0.19), H + 0.45, rz * (P / 2 + 0.19)], pat: PAT.CAMO });
    }
    // little roof
    B.add(box(P + 0.8, 0.06, P + 0.8, 0.02), 0x5a6a3a, { pos: [0, H + 2.1, 0], rot: [0.12, 0, 0], pat: PAT.SHINGLE });
    // ladder on +z side
    for (const sx of [-0.3, 0.3]) B.add(cyl(0.04, 0.04, H + 0.3, 6), WOOD_L, { pos: [sx, H / 2, P / 2 + 0.75], rot: [-0.18, 0, 0] });
    for (let i = 0; i < 9; i++) B.add(cyl(0.03, 0.03, 0.62, 6), WOOD_L, { pos: [0, 0.3 + i * 0.46, P / 2 + 0.75 + 0.08 - (0.3 + i * 0.46) * 0.18 + 0.32], rot: [0, 0, Math.PI / 2] });
    // seat
    B.add(box(0.8, 0.08, 0.4), WOOD_L, { pos: [0, H + 0.45, -0.4] });
    const m = new THREE.Mesh(B.build(), this.mat);
    this.place(m, s.x, s.z, s.rot);
    const y = this.h(s.x, s.z);
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const [wx, wz] = this.lw(s.x, s.z, s.rot, lx * (P / 2 + 0.15), lz * (P / 2 + 0.15));
      this.colliders.addCircle(wx, wz, 0.14, y - 1, y + H + 1.2, 'wood');
    }
    const [ladX, ladZ] = this.lw(s.x, s.z, s.rot, 0, P / 2 + 1.6);
    const stand = { x: s.x, z: s.z, y: y + H + 0.08, rot: s.rot, ladder: { x: ladX, z: ladZ } };
    this.stands.push(stand);
    this.interactables.push({ id: 'stand', stand, x: ladX, z: ladZ, y: y + 1.5, r: 2.6, label: 'Climb hunting stand' });
  }

  _cabin() {
    const B = new PatBuilder(PAT.WOOD);
    const W = 6, D = 5, H = 2.8;
    const logC = (x, y, z, nx, ny, nz, out) => Math.abs(nx) > 0.95 && false ? out : out.copy(col(0x8a5530)).lerp(col(0x6a3e22), Math.abs(Math.sin(y * 9)) * 0.4);
    for (let i = 0; i < 9; i++) {
      const y = 0.18 + i * 0.32;
      B.add(cyl(0.18, 0.18, W + 0.5, 10), logC, { pos: [0, y, D / 2], rot: [0, 0, Math.PI / 2] });
      B.add(cyl(0.18, 0.18, W + 0.5, 10), logC, { pos: [0, y, -D / 2], rot: [0, 0, Math.PI / 2] });
      B.add(cyl(0.18, 0.18, D + 0.5, 10), logC, { pos: [W / 2, y + 0.16, 0], rot: [Math.PI / 2, 0, 0] });
      B.add(cyl(0.18, 0.18, D + 0.5, 10), logC, { pos: [-W / 2, y + 0.16, 0], rot: [Math.PI / 2, 0, 0] });
    }
    // roof
    for (const s of [-1, 1]) B.add(box(W + 1.2, 0.15, D / 2 + 1.0, 0.03), 0x5a4030, { pos: [0, H + 0.95, s * (D / 4 + 0.25)], rot: [s * 0.62, 0, 0], pat: PAT.SHINGLE });
    // gable triangles
    for (const s of [-1, 1]) {
      const tri = new THREE.BufferGeometry();
      tri.setAttribute('position', new THREE.Float32BufferAttribute([s * W / 2, H, -D / 2, s * W / 2, H, D / 2, s * W / 2, H + 1.7, 0], 3));
      tri.setIndex([0, 1, 2, 0, 2, 1]);
      tri.computeVertexNormals();
      B.add(tri, 0x7a4a28, { pat: PAT.PLANK });
    }
    // chimney
    const stone = (x, y, z, nx, ny, nz, out) => out.copy(col(0x7f858c)).lerp(col(0xa4a9ae), Math.abs(Math.sin(y * 12) * Math.sin(x * 9 + z * 9)));
    B.add(box(0.9, H + 2.6, 0.9, 0.05), stone, { pos: [W / 2 - 0.6, (H + 2.6) / 2, -D / 2 + 0.8], pat: PAT.NONE });
    // door, windows, porch
    B.add(box(0.95, 1.9, 0.08, 0.03), 0x5a3418, { pos: [0, 0.95, D / 2 + 0.19], pat: PAT.PLANK });
    B.add(sphere(0.05, 6, 4), 0xd8a640, { pos: [0.35, 1.0, D / 2 + 0.25], pat: PAT.METAL });
    for (const s of [-1, 1]) {
      B.add(box(0.9, 0.8, 0.06, 0.02), 0xffd27a, { pos: [s * 1.8, 1.5, D / 2 + 0.17] });
      B.add(box(1.05, 0.08, 0.1), 0x4a2a16, { pos: [s * 1.8, 1.92, D / 2 + 0.2] });
      B.add(box(0.06, 0.8, 0.1), 0x4a2a16, { pos: [s * 1.8, 1.5, D / 2 + 0.2] });
    }
    B.add(box(W + 0.4, 0.12, 1.6, 0.02), 0x8a5a32, { pos: [0, 0.2, D / 2 + 0.95], pat: PAT.PLANK });
    for (const s of [-1, 1]) B.add(cyl(0.08, 0.08, 2.4, 6), 0x6a4024, { pos: [s * (W / 2), 1.3, D / 2 + 1.6] });
    B.add(box(W + 0.6, 0.08, 1.9, 0.02), 0x5a4030, { pos: [0, 2.45, D / 2 + 1.0], rot: [0.2, 0, 0], pat: PAT.SHINGLE });
    // rocking chair
    B.add(box(0.5, 0.05, 0.5), 0x6a4024, { pos: [1.6, 0.65, D / 2 + 1.0] });
    B.add(box(0.5, 0.6, 0.05), 0x6a4024, { pos: [1.6, 0.95, D / 2 + 0.75], rot: [-0.2, 0, 0] });
    for (const s of [-1, 1]) B.add(torus(0.5, 0.025, 4, 12, Math.PI * 0.4), 0x6a4024, { pos: [1.6 + s * 0.22, 0.62, D / 2 + 1.0], rot: [0, Math.PI / 2, Math.PI * 1.3] });
    const m = new THREE.Mesh(B.build(), this.mat);
    this.place(m, CABIN.x, CABIN.z, CABIN.rot, -0.1);
    const y = this.h(CABIN.x, CABIN.z);
    this.colliders.addBox(CABIN.x, CABIN.z, W / 2 + 0.2, D / 2 + 0.2, CABIN.rot, y - 1, y + H + 2, 'wood');
  }

  _dock() {
    const B = new PatBuilder(PAT.WOOD);
    const len = 15;
    for (let i = 0; i < len / 0.5; i++) {
      B.add(box(2.0, 0.08, 0.44, 0.02), i % 3 === 0 ? 0x8a5a32 : 0x9a6a3e, { pos: [0, 0.55, i * 0.5], rot: [0, 0, (i % 2 ? 0.02 : -0.02)] });
    }
    for (let i = 0; i <= len; i += 3) for (const s of [-1, 1]) B.add(cyl(0.1, 0.1, 2.8, 7), 0x5a3a22, { pos: [s * 1.0, -0.6, i] });
    // canoe
    const hull = loftZ([{ z: -2.3, rx: 0.05, ry: 0.05, y: 0.35 }, { z: -1.8, rx: 0.32, ry: 0.22, y: 0.18 }, { z: 0, rx: 0.42, ry: 0.28, y: 0.12 }, { z: 1.8, rx: 0.32, ry: 0.22, y: 0.18 }, { z: 2.3, rx: 0.05, ry: 0.05, y: 0.35 }], 14);
    const p = hull.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.22) p.setY(i, 0.22 + (p.getY(i) - 0.22) * 0.2);
    hull.computeVertexNormals();
    B.add(hull, (x, y, z, nx, ny, nz, out) => ny > 0.6 ? out.copy(col(0x6a4024)) : out.copy(col(0xc0392b)), { pos: [2.0, -0.1, 7] , pat: PAT.NONE });
    B.add(cyl(0.025, 0.025, 1.5, 6), WOOD_L, { pos: [2.0, 0.35, 7], rot: [0.2, 0, Math.PI / 2 - 0.2] });
    const m = new THREE.Mesh(B.build(), this.mat);
    m.position.set(DOCK.x, 0, DOCK.z);
    m.rotation.y = DOCK.rot;
    this.scene.add(m);
    m.castShadow = m.receiveShadow = true;
    // walkable deck colliders
    const [cx, cz] = this.lw(DOCK.x, DOCK.z, DOCK.rot, 0, len / 2);
    const c = this.colliders.addBox(cx, cz, 1.0, len / 2, DOCK.rot, -3, 0.59, 'wood');
    c.walkable = true;
    c.block = true;
    this.dock = { x: cx, z: cz };
  }

  _signs() {
    const signs = [
      { x: 6, z: -22, arrows: [['PINE RIDGE ⟵', 0.3], ['HIGHLANDS ↑', -0.1], ['MEADOWS ⟶', -0.4]] },
      { x: 16, z: 14, arrows: [['MIRROR LAKE ⟶', 0.2], ['OLD OAKS ⟵', -0.2]] },
    ];
    for (const s of signs) {
      const y = this.h(s.x, s.z);
      const g = new THREE.Group();
      const post = new PatBuilder(PAT.WOOD);
      post.add(cyl(0.07, 0.09, 2.8, 7), WOOD_D, { pos: [0, 1.4, 0] });
      g.add(new THREE.Mesh(post.build(), this.mat));
      s.arrows.forEach(([text, rot], i) => {
        const tex = textTex([text], 512, 110, '#a8703e');
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.36, 0.05), [this._plain(0x8a5a32), this._plain(0x8a5a32), this._plain(0x8a5a32), this._plain(0x8a5a32), new THREE.MeshLambertMaterial({ map: tex }), new THREE.MeshLambertMaterial({ map: tex })]);
        board.position.set(0, 2.4 - i * 0.45, 0);
        board.rotation.y = rot;
        board.castShadow = true;
        g.add(board);
      });
      g.position.set(s.x, y, s.z);
      g.rotation.y = 0.2;
      this.scene.add(g);
      this.colliders.addCircle(s.x, s.z, 0.12, y - 1, y + 2.8, 'wood');
    }
  }

  _plain(c) { return this._pm || (this._pm = new THREE.MeshLambertMaterial({ color: c })); }

  _hives(veg) {
    const oaks = veg.trees.filter((t) => t.kind === 'oak' && Math.hypot(t.x, t.z) > 50 && Math.hypot(t.x, t.z) < 330);
    const rng = new RNG(77);
    const B = new PatBuilder(PAT.NONE);
    for (let r = 0; r < 6; r++) {
      const y = -r * 0.11;
      const rr = 0.3 * Math.sin(((r + 0.6) / 6.6) * Math.PI) + 0.08;
      B.add(torus(rr, 0.07, 6, 14), (x, yy, z, nx, ny, nz, out) => out.copy(col(0xe0a83a)).lerp(col(0xa86a1a), clamp(-ny, 0, 1) * 0.5), { pos: [0, y, 0], rot: [Math.PI / 2, 0, 0] });
    }
    B.add(ellipsoid(0.27, 0.32, 0.27, 12, 10), 0xd89a32, { pos: [0, -0.28, 0] });
    B.add(ellipsoid(0.08, 0.06, 0.03, 8, 6), 0x1a120a, { pos: [0, -0.36, 0.26] });
    B.add(cyl(0.02, 0.02, 0.4, 5), 0x5a3a22, { pos: [0, 0.2, 0] });
    const geo = B.build();
    const picks = [];
    for (let i = 0; i < 14 && oaks.length; i++) {
      const t = oaks[Math.floor(rng.next() * oaks.length)];
      if (picks.includes(t)) continue;
      picks.push(t);
      const a = rng.range(0, Math.PI * 2);
      const m = new THREE.Mesh(geo, this.mat);
      const x = t.x + Math.cos(a) * 1.2 * t.s, z = t.z + Math.sin(a) * 1.2 * t.s;
      m.position.set(x, t.y + 4.2 * t.s, z);
      m.castShadow = true;
      this.scene.add(m);
      this.hives.push({ mesh: m, x, y: t.y + 4.0 * t.s, z, r: 0.42, alive: true, respawn: 0, baseY: t.y + 4.2 * t.s });
    }
  }

  update(dt, game) {
    this.t += dt;
    const night = game.sky.state.nightT;
    // fire flicker
    const T = this.t;
    for (const f of this.flames) {
      const p = f.userData.phase;
      const s = 1 + Math.sin(T * 9 + p) * 0.15 + Math.sin(T * 23 + p * 2) * 0.08;
      f.scale.set(1 + Math.sin(T * 7 + p) * 0.1, s, 1 + Math.cos(T * 8 + p) * 0.1);
      f.rotation.y = T * 0.8 + p;
    }
    if (this.fireLight) this.fireLight.intensity = (6 + Math.sin(T * 13) * 1.2 + Math.sin(T * 31) * 0.7) * (0.25 + night * 1.4);
    // lanterns brighten at night
    for (const l of this.lanterns) l.material.color.copy(l.userData.base).multiplyScalar(0.6 + night * 1.6);
    // trader
    if (this.trader) {
      const tr = this.trader;
      const p = game.player.pos;
      const dx = p.x - tr.x, dz = p.z - tr.z;
      const d = Math.hypot(dx, dz);
      const face = tr.group.rotation.y;
      let yaw = Math.atan2(dx, dz) - face;
      while (yaw > Math.PI) yaw -= Math.PI * 2;
      while (yaw < -Math.PI) yaw += Math.PI * 2;
      const near = d < 14;
      tr.anim.update(dt, {
        lookYaw: near ? clamp(yaw, -1.2, 1.2) : Math.sin(T * 0.3) * 0.4,
        lookPitch: near ? clamp(-(p.y + 1.6 - (tr.group.position.y + 1.7)) / Math.max(1, d) * 0.8, -0.4, 0.4) : 0,
        wave: d < 9 && d > 2.5 && game.traderWave > 0,
        talk: game.traderTalk > 0,
      });
    }
    // hives bob & respawn
    for (const h of this.hives) {
      if (!h.alive) {
        h.respawn -= dt;
        if (h.respawn <= 0) { h.alive = true; h.mesh.visible = true; h.mesh.position.y = h.baseY; }
      } else {
        h.mesh.rotation.z = Math.sin(T * 1.3 + h.x) * 0.05;
      }
    }
  }
}
