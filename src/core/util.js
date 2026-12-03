import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
export const smoothstep = (a, b, v) => { const t = invLerp(a, b, v); return t * t * (3 - 2 * t); };
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
export function dampAngle(a, b, lambda, dt) {
  return a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));
}

// sRGB hex -> linear THREE.Color (vertex colours and uniforms are linear)
const _cache = new Map();
export function col(hex) {
  let c = _cache.get(hex);
  if (!c) { c = new THREE.Color(hex); _cache.set(hex, c); }
  return c;
}
export function mixCol(a, b, t, out = new THREE.Color()) {
  const ca = typeof a === 'number' ? col(a) : a;
  const cb = typeof b === 'number' ? col(b) : b;
  return out.copy(ca).lerp(cb, clamp(t, 0, 1));
}

// keyframe helper: kf(t, [[t0, v0], [t1, v1], ...]) with smooth easing between keys
export function kf(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      let u = (t - t0) / Math.max(1e-6, t1 - t0);
      u = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * u;
    }
  }
  return keys[keys.length - 1][1];
}

export function fmtMoney(v) {
  return '$' + Math.floor(v).toLocaleString('en-US');
}

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
