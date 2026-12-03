// Spatial-hash colliders used for movement blocking and bullet traces.
import * as THREE from 'three';

const _v = new THREE.Vector3();

export class Colliders {
  constructor(cell = 8) {
    this.cell = cell;
    this.map = new Map();
    this.list = [];
    this._stamp = 0;
  }

  _key(i, j) { return i * 100003 + j; }

  _insert(c, minX, maxX, minZ, maxZ) {
    const s = this.cell;
    const i0 = Math.floor(minX / s), i1 = Math.floor(maxX / s);
    const j0 = Math.floor(minZ / s), j1 = Math.floor(maxZ / s);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = this._key(i, j);
        let arr = this.map.get(k);
        if (!arr) { arr = []; this.map.set(k, arr); }
        arr.push(c);
      }
    }
    c._stamp = 0;
    this.list.push(c);
    return c;
  }

  /** vertical cylinder (tree trunks, posts) */
  addCircle(x, z, r, y0, y1, type = 'wood', data = null) {
    const c = { kind: 'circle', x, z, r, y0, y1, type, data, block: true };
    return this._insert(c, x - r, x + r, z - r, z + r);
  }

  /** sphere (boulders) */
  addSphere(x, y, z, r, type = 'rock', data = null) {
    const c = { kind: 'sphere', x, y, z, r, type, data, block: true };
    return this._insert(c, x - r, x + r, z - r, z + r);
  }

  /** oriented box (rotation around Y) */
  addBox(x, z, hw, hd, rot, y0, y1, type = 'wood', data = null) {
    const c = { kind: 'box', x, z, hw, hd, rot, y0, y1, type, data, block: true, cos: Math.cos(rot), sin: Math.sin(rot) };
    const R = Math.hypot(hw, hd);
    return this._insert(c, x - R, x + R, z - R, z + R);
  }

  query(x, z, r, out = []) {
    out.length = 0;
    const s = this.cell;
    const stamp = ++this._stamp;
    const i0 = Math.floor((x - r) / s), i1 = Math.floor((x + r) / s);
    const j0 = Math.floor((z - r) / s), j1 = Math.floor((z + r) / s);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const arr = this.map.get(this._key(i, j));
        if (!arr) continue;
        for (const c of arr) {
          if (c._stamp === stamp) continue;
          c._stamp = stamp;
          out.push(c);
        }
      }
    }
    return out;
  }

  /**
   * Push a circle (radius rad) at pos out of blocking colliders.
   * feetY/headY limit vertical overlap so you can stand on low things.
   * Returns highest walkable top under the circle (for standing on props), or -Infinity.
   */
  resolve(pos, rad, feetY, headY) {
    const near = this.query(pos.x, pos.z, rad + 2, this._tmp || (this._tmp = []));
    let ground = -Infinity;
    for (const c of near) {
      if (!c.block) continue;
      if (c.kind === 'circle') {
        if (feetY > c.y1 - 0.05 || headY < c.y0) {
          if (feetY > c.y1 - 0.45 && c.walkable) {
            const d = Math.hypot(pos.x - c.x, pos.z - c.z);
            if (d < c.r) ground = Math.max(ground, c.y1);
          }
          continue;
        }
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const min = c.r + rad;
        if (d < min && d > 1e-5) {
          pos.x = c.x + (dx / d) * min;
          pos.z = c.z + (dz / d) * min;
        }
      } else if (c.kind === 'sphere') {
        const top = c.y + c.r * 0.75;
        if (feetY > top - 0.35) {
          const d = Math.hypot(pos.x - c.x, pos.z - c.z);
          if (d < c.r * 0.6) ground = Math.max(ground, top);
          continue;
        }
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const rr = c.r * 0.85 + rad;
        if (d < rr && d > 1e-5) {
          pos.x = c.x + (dx / d) * rr;
          pos.z = c.z + (dz / d) * rr;
        }
      } else if (c.kind === 'box') {
        const lx0 = pos.x - c.x, lz0 = pos.z - c.z;
        const lx = lx0 * c.cos - lz0 * c.sin;
        const lz = lx0 * c.sin + lz0 * c.cos;
        if (feetY > c.y1 - 0.4 || headY < c.y0) {
          if (c.walkable && feetY > c.y1 - 0.6 && Math.abs(lx) < c.hw && Math.abs(lz) < c.hd) ground = Math.max(ground, c.y1);
          continue;
        }
        const ex = c.hw + rad, ez = c.hd + rad;
        if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
          const px = ex - Math.abs(lx), pz = ez - Math.abs(lz);
          let nx = lx, nz = lz;
          if (px < pz) nx = Math.sign(lx || 1) * ex; else nz = Math.sign(lz || 1) * ez;
          // back to world
          pos.x = c.x + nx * c.cos + nz * c.sin;
          pos.z = c.z - nx * c.sin + nz * c.cos;
        }
      }
    }
    return ground;
  }

  /** nearest hit of ray (origin, unit dir) within maxDist */
  raycast(o, d, maxDist, filter = null) {
    let best = null;
    let bestT = maxDist;
    const stepLen = this.cell * 0.5;
    const steps = Math.ceil(maxDist / stepLen);
    const stamp = ++this._stamp;
    const seen = [];
    for (let s = 0; s <= steps; s++) {
      const t = s * stepLen;
      if (t > bestT + this.cell) break;
      const px = o.x + d.x * t, pz = o.z + d.z * t;
      const i = Math.floor(px / this.cell), j = Math.floor(pz / this.cell);
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const arr = this.map.get(this._key(i + di, j + dj));
          if (!arr) continue;
          for (const c of arr) {
            if (c._stamp === stamp) continue;
            c._stamp = stamp;
            seen.push(c);
            if (filter && !filter(c)) continue;
            const hit = this._rayHit(c, o, d, bestT);
            if (hit && hit.t < bestT) { bestT = hit.t; best = hit; best.collider = c; }
          }
        }
      }
    }
    return best;
  }

  _rayHit(c, o, d, maxT) {
    if (c.kind === 'circle') {
      const ox = o.x - c.x, oz = o.z - c.z;
      const a = d.x * d.x + d.z * d.z;
      if (a < 1e-8) return null;
      const b = 2 * (ox * d.x + oz * d.z);
      const cc = ox * ox + oz * oz - c.r * c.r;
      const disc = b * b - 4 * a * cc;
      if (disc < 0) return null;
      const sq = Math.sqrt(disc);
      let t = (-b - sq) / (2 * a);
      if (t < 0) t = (-b + sq) / (2 * a);
      if (t < 0 || t > maxT) return null;
      const y = o.y + d.y * t;
      if (y < c.y0 || y > c.y1) return null;
      const px = o.x + d.x * t, pz = o.z + d.z * t;
      const n = new THREE.Vector3(px - c.x, 0, pz - c.z).normalize();
      return { t, point: new THREE.Vector3(px, y, pz), normal: n };
    }
    if (c.kind === 'sphere') {
      _v.set(o.x - c.x, o.y - c.y, o.z - c.z);
      const b = _v.dot(d);
      const cc = _v.lengthSq() - c.r * c.r;
      const disc = b * b - cc;
      if (disc < 0) return null;
      let t = -b - Math.sqrt(disc);
      if (t < 0) t = -b + Math.sqrt(disc);
      if (t < 0 || t > maxT) return null;
      const p = new THREE.Vector3(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
      return { t, point: p, normal: p.clone().sub(new THREE.Vector3(c.x, c.y, c.z)).normalize() };
    }
    if (c.kind === 'box') {
      // into local space
      const ox0 = o.x - c.x, oz0 = o.z - c.z;
      const ox = ox0 * c.cos - oz0 * c.sin, oz = ox0 * c.sin + oz0 * c.cos;
      const dx = d.x * c.cos - d.z * c.sin, dz = d.x * c.sin + d.z * c.cos;
      const mid = (c.y0 + c.y1) / 2, hh = (c.y1 - c.y0) / 2;
      const oy = o.y - mid, dy = d.y;
      let tmin = 0, tmax = maxT, axis = -1, sgn = 1;
      const slabs = [[ox, dx, c.hw], [oy, dy, hh], [oz, dz, c.hd]];
      for (let k = 0; k < 3; k++) {
        const [oo, dd, h] = slabs[k];
        if (Math.abs(dd) < 1e-9) { if (oo < -h || oo > h) return null; continue; }
        let t1 = (-h - oo) / dd, t2 = (h - oo) / dd;
        let s = -1;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
        if (t1 > tmin) { tmin = t1; axis = k; sgn = s; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
      const ln = [0, 0, 0];
      if (axis >= 0) ln[axis] = sgn;
      const n = new THREE.Vector3(ln[0] * c.cos + ln[2] * c.sin, ln[1], -ln[0] * c.sin + ln[2] * c.cos);
      const t = tmin;
      return { t, point: new THREE.Vector3(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t), normal: n };
    }
    return null;
  }
}
