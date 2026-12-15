// Procedural geometry kit: swept tubes (organic limbs, trunks, antlers),
// vertex painting and part merging. Everything in the game is built from this.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { col } from '../core/util.js';
import { noise } from '../core/noise.js';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * Sweep an elliptical cross-section along a polyline.
 * radii[i] can be a number or [rx, ry]. Returns an indexed geometry with
 * smooth normals and rounded/capped ends.
 */
export function sweep(points, radii, opts = {}) {
  const segs = opts.segs ?? 12;
  const n = points.length;
  const T = [], N = [], B = [];
  for (let i = 0; i < n; i++) {
    const t = new THREE.Vector3();
    if (i === 0) t.subVectors(points[1], points[0]);
    else if (i === n - 1) t.subVectors(points[n - 1], points[n - 2]);
    else t.subVectors(points[i + 1], points[i - 1]);
    T.push(t.normalize());
  }
  const up = opts.up ? opts.up.clone() : new THREE.Vector3(0, 1, 0);
  let n0 = up.clone().sub(T[0].clone().multiplyScalar(up.dot(T[0])));
  if (n0.lengthSq() < 1e-6) {
    const alt = Math.abs(T[0].x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    n0 = alt.sub(T[0].clone().multiplyScalar(alt.dot(T[0])));
  }
  n0.normalize();
  N.push(n0);
  B.push(new THREE.Vector3().crossVectors(T[0], n0).normalize());
  for (let i = 1; i < n; i++) {
    const nn = N[i - 1].clone();
    const axis = new THREE.Vector3().crossVectors(T[i - 1], T[i]);
    if (axis.lengthSq() > 1e-12) {
      axis.normalize();
      nn.applyAxisAngle(axis, Math.acos(THREE.MathUtils.clamp(T[i - 1].dot(T[i]), -1, 1)));
    }
    nn.normalize();
    N.push(nn);
    B.push(new THREE.Vector3().crossVectors(T[i], nn).normalize());
  }
  const pos = [];
  const idx = [];
  const twist = opts.twist || 0;
  for (let i = 0; i < n; i++) {
    const r = radii[i];
    const rx = Array.isArray(r) ? r[0] : r;
    const ry = Array.isArray(r) ? r[1] : r;
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2 + twist;
      const c = Math.cos(a), s = Math.sin(a);
      const p = points[i];
      pos.push(
        p.x + B[i].x * c * rx + N[i].x * s * ry,
        p.y + B[i].y * c * rx + N[i].y * s * ry,
        p.z + B[i].z * c * rx + N[i].z * s * ry,
      );
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j, b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j, d = (i + 1) * segs + ((j + 1) % segs);
      idx.push(a, c, b, b, c, d);
    }
  }
  const capS = opts.capStart !== false, capE = opts.capEnd !== false;
  const bulge = opts.bulge ?? 0.35;
  if (capS) {
    const r = radii[0];
    const rr = Array.isArray(r) ? Math.min(r[0], r[1]) : r;
    const c = points[0].clone().addScaledVector(T[0], -rr * bulge);
    const ci = pos.length / 3;
    pos.push(c.x, c.y, c.z);
    for (let j = 0; j < segs; j++) idx.push(ci, j, (j + 1) % segs);
  }
  if (capE) {
    const r = radii[n - 1];
    const rr = Array.isArray(r) ? Math.min(r[0], r[1]) : r;
    const c = points[n - 1].clone().addScaledVector(T[n - 1], rr * bulge);
    const ci = pos.length / 3;
    pos.push(c.x, c.y, c.z);
    const base = (n - 1) * segs;
    for (let j = 0; j < segs; j++) idx.push(ci, base + ((j + 1) % segs), base + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Loft along +Z: sections [{z, rx, ry, x?, y?}] */
export function loftZ(sections, segs = 14, opts = {}) {
  const pts = sections.map((s) => new THREE.Vector3(s.x || 0, s.y || 0, s.z));
  const radii = sections.map((s) => [s.rx, s.ry ?? s.rx]);
  return sweep(pts, radii, { segs, ...opts });
}

/** Loft along -Y from y=0 down (legs, trunks): sections [{y, rx, rz, x?, z?}] */
export function loftY(sections, segs = 12, opts = {}) {
  const pts = sections.map((s) => new THREE.Vector3(s.x || 0, s.y, s.z || 0));
  const radii = sections.map((s) => [s.rx, s.rz ?? s.rx]);
  return sweep(pts, radii, { segs, up: new THREE.Vector3(0, 0, 1), ...opts });
}

/** A smooth tapered tube along a Catmull-Rom curve through pts. */
export function tube(pts, r0, r1, segs = 8, steps = 10, opts = {}) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const points = [];
  const radii = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    points.push(curve.getPoint(t));
    const r = r0 + (r1 - r0) * Math.pow(t, opts.taperPow ?? 1);
    radii.push(Math.max(0.0005, r));
  }
  return sweep(points, radii, { segs, ...opts });
}

export function ellipsoid(rx, ry, rz, w = 16, h = 12) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  return g;
}

export function box(w, h, d, r = 0, seg = 2) {
  if (r > 0) return roundedBox(w, h, d, r, seg);
  return new THREE.BoxGeometry(w, h, d);
}

// Lightweight rounded box (avoids pulling extra examples modules)
export function roundedBox(w, h, d, r, seg = 2) {
  const g = new THREE.BoxGeometry(w, h, d, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1);
  const p = g.attributes.position;
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const cx = THREE.MathUtils.clamp(x, -hw, hw);
    const cy = THREE.MathUtils.clamp(y, -hh, hh);
    const cz = THREE.MathUtils.clamp(z, -hd, hd);
    _a.set(x - cx, y - cy, z - cz);
    if (_a.lengthSq() > 1e-9) _a.normalize().multiplyScalar(r);
    p.setXYZ(i, cx + _a.x, cy + _a.y, cz + _a.z);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVerticesSimple(g);
  m.computeVertexNormals();
  return m;
}

export function cyl(rTop, rBot, h, seg = 12, open = false) {
  return new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
}

export function cone(r, h, seg = 10) {
  return new THREE.ConeGeometry(r, h, seg);
}

export function sphere(r, w = 12, h = 10) {
  return new THREE.SphereGeometry(r, w, h);
}

export function torus(r, tube, rs = 8, ts = 16, arc = Math.PI * 2) {
  return new THREE.TorusGeometry(r, tube, rs, ts, arc);
}

/** merges vertices with identical positions (keeps flat attributes simple) */
export function mergeVerticesSimple(g, tol = 1e-4) {
  const p = g.attributes.position;
  const map = new Map();
  const newPos = [];
  const remap = new Uint32Array(p.count);
  const inv = 1 / tol;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const key = `${Math.round(x * inv)}_${Math.round(y * inv)}_${Math.round(z * inv)}`;
    let id = map.get(key);
    if (id === undefined) { id = newPos.length / 3; map.set(key, id); newPos.push(x, y, z); }
    remap[i] = id;
  }
  const oldIdx = g.index ? g.index.array : [...Array(p.count).keys()];
  const idx = [];
  for (let i = 0; i < oldIdx.length; i += 3) {
    const a = remap[oldIdx[i]], b = remap[oldIdx[i + 1]], c = remap[oldIdx[i + 2]];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
  out.setIndex(idx);
  return out;
}

/** Displace vertices along their normal with simplex noise (organic lumps) */
export function lumpify(g, amount = 0.1, freq = 1.5, seed = 0) {
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  // Vertices that share a position (non-indexed/flat-shaded meshes, UV seams, cap rims)
  // must move together along ONE averaged normal, otherwise the surface tears open.
  const acc = new Map();
  const keys = new Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 1e4)}_${Math.round(p.getY(i) * 1e4)}_${Math.round(p.getZ(i) * 1e4)}`;
    keys[i] = k;
    let a = acc.get(k);
    if (!a) { a = [0, 0, 0]; acc.set(k, a); }
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i);
  }
  for (const a of acc.values()) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    a[0] /= l; a[1] /= l; a[2] /= l;
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = acc.get(keys[i]);
    const d = noise.noise(x * freq + seed * 13.1, z * freq + y * freq * 0.7 - seed * 7.7) * amount;
    p.setXYZ(i, x + a[0] * d, y + a[1] * d, z + a[2] * d);
  }
  g.computeVertexNormals();
  return g;
}

/** Paint a vertex colour attribute. colour can be hex, THREE.Color or fn(x,y,z,nx,ny,nz,out) */
export function paint(g, c) {
  const p = g.attributes.position;
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.normal;
  const arr = new Float32Array(p.count * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    let cc;
    if (typeof c === 'function') {
      cc = c(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), tmp) || tmp;
    } else cc = typeof c === 'number' ? col(c) : c;
    arr[i * 3] = cc.r; arr[i * 3 + 1] = cc.g; arr[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** normalise a geometry for merging: indexed, position+normal(+color), no uv */
export function prep(g, keepUV = false) {
  if (!g.index) {
    const count = g.attributes.position.count;
    const idx = new Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    g.setIndex(idx);
  }
  if (!keepUV && g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  if (g.attributes.uv2) g.deleteAttribute('uv2');
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export function xform(g, pos, rot, scale) {
  _p.set(0, 0, 0); _s.set(1, 1, 1); _q.identity();
  if (pos) _p.set(pos[0], pos[1], pos[2]);
  if (rot) _q.setFromEuler(_e.set(rot[0], rot[1], rot[2], rot[3] || 'XYZ'));
  if (scale !== undefined) {
    if (typeof scale === 'number') _s.set(scale, scale, scale);
    else _s.set(scale[0], scale[1], scale[2]);
  }
  _m.compose(_p, _q, _s);
  g.applyMatrix4(_m);
  return g;
}

/**
 * Collects coloured parts and merges them into one geometry (one draw call).
 */
export class PartBuilder {
  constructor() { this.parts = []; }
  add(geo, color, t = {}) {
    const g = prep(geo.index ? geo.clone() : geo.clone(), !!t.keepUV);
    xform(g, t.pos, t.rot, t.scale);
    if (t.matrix) g.applyMatrix4(t.matrix);
    if (t.flat) { const ng = g.index ? g.toNonIndexed() : g; ng.computeVertexNormals(); prep(ng); this._finish(ng, color, t); return ng; }
    this._finish(g, color, t);
    return g;
  }
  _finish(g, color, t) {
    paint(g, color);
    if (t.normalBias) biasNormals(g, t.normalBias);
    this.parts.push(g);
  }
  build() {
    const g = mergeGeometries(this.parts, false);
    this.parts = [];
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** bend normals toward a direction (soft, painterly lighting on foliage) */
export function biasNormals(g, [bx, by, bz, amt]) {
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) {
    _b.set(n.getX(i) + bx * amt, n.getY(i) + by * amt, n.getZ(i) + bz * amt).normalize();
    n.setXYZ(i, _b.x, _b.y, _b.z);
  }
}

export function mergeAll(list) {
  return mergeGeometries(list.map((g) => prep(g)), false);
}

/** Canvas texture helper for signs, labels, patterns */
export function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
