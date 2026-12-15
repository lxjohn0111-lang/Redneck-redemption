// Sky dome, sun/moon/stars, low-poly clouds, distant snowy peaks and the day cycle.
import * as THREE from 'three';
import { RNG, noise } from '../core/noise.js';
import { clamp, lerp, smoothstep, col } from '../core/util.js';
import { paint } from '../gfx/geo.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const C = (hex) => new THREE.Color(hex);

// lighting keys by sun elevation
const KEYS = {
  day: {
    sun: C(0xfff1d8), sunI: 2.9, hemiSky: C(0xcfe6ff), hemiGround: C(0x7a9548), hemiI: 1.35,
    fog: C(0xc4dcec), top: C(0x2f86e8), horizon: C(0xcfe7f7), rim: C(0xfff6e0),
  },
  golden: {
    sun: C(0xffb46a), sunI: 2.4, hemiSky: C(0xf3cfa8), hemiGround: C(0x7a6a3e), hemiI: 1.1,
    fog: C(0xf0c7a0), top: C(0x5b7ec4), horizon: C(0xffc58e), rim: C(0xffc88c),
  },
  night: {
    sun: C(0x9db6ff), sunI: 0.75, hemiSky: C(0x5a72a8), hemiGround: C(0x2c3a30), hemiI: 0.75,
    fog: C(0x2a3b5e), top: C(0x07112a), horizon: C(0x2b4270), rim: C(0x9fb4ff),
  },
};

function blendKeys(e) {
  // e = sun elevation (-1..1)
  const goldenT = smoothstep(0.42, 0.08, e);
  const nightT = smoothstep(0.02, -0.16, e);
  const out = {};
  for (const k of Object.keys(KEYS.day)) {
    const d = KEYS.day[k], g = KEYS.golden[k], n = KEYS.night[k];
    if (typeof d === 'number') out[k] = lerp(lerp(d, g, goldenT), n, nightT);
    else out[k] = d.clone().lerp(g, goldenT).lerp(n, nightT);
  }
  out.nightT = nightT;
  out.goldenT = goldenT;
  return out;
}

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.time = 0.355; // morning
    this.dayLength = 1080; // seconds of real time for a full day
    this.sunDir = new THREE.Vector3();
    this.lightDir = new THREE.Vector3();
    this.cloudDrift = 0;

    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 420;
    this.shadowExtent = 70;
    this.setShadowSize(2048);
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x7a9548, 1.3);
    scene.add(this.hemi);

    this.fog = new THREE.Fog(0xc4dcec, 90, 720);
    scene.fog = this.fog;

    this._buildDome();
    this._buildClouds();
    this._buildMountains();
    this.state = blendKeys(0.5);
  }

  setShadowSize(sz) {
    const s = this.sun.shadow;
    s.mapSize.set(sz, sz);
    const e = this.shadowExtent;
    s.camera.left = -e; s.camera.right = e; s.camera.top = e; s.camera.bottom = -e;
    s.camera.updateProjectionMatrix();
    if (s.map) { s.map.dispose(); s.map = null; }
  }

  _buildDome() {
    const g = new THREE.SphereGeometry(2200, 48, 24);
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uSunVis: { value: 1 },
        uNight: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main(){
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
        uniform float uSunVis; uniform float uNight; uniform float uTime;
        varying vec3 vDir;
        float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.02, 0.62, h), 0.75));
          col = mix(col, uHorizon * 0.85, smoothstep(0.0, -0.3, h));
          float sd = max(dot(d, uSunDir), 0.0);
          col += uSunColor * (pow(sd, 5.0) * 0.22 + pow(sd, 48.0) * 0.55) * uSunVis;
          float disc = smoothstep(0.99920, 0.99955, sd);
          col = mix(col, uSunColor * 6.0 + vec3(2.0), disc * uSunVis * (1.0 - uNight));
          // moon
          vec3 md = normalize(-uSunDir + vec3(0.15, 0.0, -0.1));
          float mdd = max(dot(d, md), 0.0);
          float moon = smoothstep(0.99945, 0.99965, mdd);
          col += vec3(0.9, 0.95, 1.1) * (moon * 2.2 + pow(mdd, 300.0) * 0.4) * uNight;
          // stars
          if (uNight > 0.01 && h > 0.0) {
            vec2 sp = vec2(atan(d.z, d.x), asin(d.y)) * 140.0;
            vec2 cell = floor(sp);
            float r = h21(cell);
            vec2 f = fract(sp) - 0.5;
            float star = step(0.985, r) * smoothstep(0.28, 0.0, length(f));
            star *= 0.6 + 0.4 * sin(uTime * (2.0 + r * 5.0) + r * 40.0);
            col += vec3(star) * uNight * smoothstep(0.0, 0.25, h) * 1.6;
          }
          gl_FragColor = vec4(col, 0.0);
        }`,
    });
    this.dome = new THREE.Mesh(g, this.domeMat);
    this.dome.renderOrder = -100;
    this.dome.frustumCulled = false;
    this.scene.add(this.dome);
  }

  _buildClouds() {
    const rng = new RNG(77);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false, emissive: 0x6b7686 });
    this.cloudMat = mat;
    this.clouds = new THREE.Group();
    for (let c = 0; c < 26; c++) {
      const parts = [];
      const blobs = rng.int(5, 10);
      const len = rng.range(40, 95);
      for (let b = 0; b < blobs; b++) {
        const g = new THREE.IcosahedronGeometry(1, 1);
        const t = b / (blobs - 1) - 0.5;
        const r = rng.range(12, 24) * (1 - Math.abs(t) * 0.9);
        g.scale(r * rng.range(1.0, 1.4), r * rng.range(0.7, 0.95), r);
        g.translate(t * len + rng.range(-6, 6), rng.range(-2, 5) + (1 - Math.abs(t) * 2) * 6, rng.range(-10, 10));
        parts.push(g);
      }
      let g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }));
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i);
        if (y < 0) y *= 0.25; // flat bottoms
        p.setY(i, y);
      }
      if (g.index) g = g.toNonIndexed();
      g.computeVertexNormals();
      paint(g, (x, y, z, nx, ny, nz, out) => out.setRGB(0.78, 0.84, 0.95).lerp(col(0xffffff), smoothstep(-2, 12, y)));
      const m = new THREE.Mesh(g, mat);
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(260, 1000);
      m.position.set(Math.cos(ang) * dist, rng.range(170, 300), Math.sin(ang) * dist);
      m.rotation.y = rng.range(-0.4, 0.4);
      const s = rng.range(0.8, 1.6);
      m.scale.set(s, s * rng.range(0.8, 1.1), s);
      m.userData.speed = rng.range(1.2, 3.0);
      m.renderOrder = -50;
      this.clouds.add(m);
    }
    this.scene.add(this.clouds);
  }

  _buildMountains() {
    const rng = new RNG(4242);
    const parts = [];
    const ringCount = 30;
    for (let i = 0; i < ringCount; i++) {
      const ang = (i / ringCount) * Math.PI * 2 + rng.range(-0.08, 0.08);
      for (let layer = 0; layer < 2; layer++) {
        const dist = layer === 0 ? rng.range(700, 820) : rng.range(980, 1250);
        const hgt = layer === 0 ? rng.range(170, 300) : rng.range(280, 460);
        const rad = hgt * rng.range(0.9, 1.4);
        const g = new THREE.ConeGeometry(rad, hgt, 11, 6, true);
        g.deleteAttribute('uv');
        const p = g.attributes.position;
        const seed = rng.range(0, 100);
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
          const t = (y + hgt / 2) / hgt;
          const n = noise.noise(x * 0.012 + seed, z * 0.012 + y * 0.01) * (1 - t) * 0.35 + noise.noise(x * 0.04, z * 0.04 + seed) * 0.08;
          p.setXYZ(k, x * (1 + n), y + noise.noise(x * 0.02 + seed, z * 0.02) * hgt * 0.06 * (1 - t), z * (1 + n));
        }
        g.translate(Math.cos(ang) * dist, hgt / 2 - 30, Math.sin(ang) * dist);
        const ng = g.index ? g.toNonIndexed() : g;
        ng.computeVertexNormals();
        const snowLine = hgt * rng.range(0.42, 0.6) - 30;
        const haze = layer === 0 ? 0.25 : 0.5;
        paint(ng, (x, y, z, nx, ny, nz, out) => {
          const rock = new THREE.Color(0x7d8fae).lerp(new THREE.Color(0x9fb3d0), smoothstep(0, 200, y));
          const sn = smoothstep(snowLine - 10, snowLine + 15, y + noise.noise(x * 0.05, z * 0.05) * 25) * smoothstep(0.1, 0.45, ny);
          out.copy(rock).lerp(new THREE.Color(0xf4f8ff), sn);
          out.lerp(new THREE.Color(0xb9d2ea), haze);
          return out;
        });
        parts.push(ng);
      }
    }
    const geo = mergeGeometries(parts);
    this.mountMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false });
    this.mountMat.onBeforeCompile = (shader) => {
      shader.uniforms.uHaze = { value: this.fog.color };
      shader.uniforms.uHazeAmt = { value: 0.35 };
      this.mountShader = shader;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHaze; uniform float uHazeAmt;')
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, uHaze, uHazeAmt);\n#include <opaque_fragment>');
    };
    this.mountains = new THREE.Mesh(geo, this.mountMat);
    this.mountains.renderOrder = -60;
    this.mountains.frustumCulled = false;
    this.scene.add(this.mountains);

    // hazy ground skirt to hide the void beyond the playable terrain
    const skirt = new THREE.Mesh(
      new THREE.RingGeometry(480, 3000, 48, 1),
      new THREE.MeshBasicMaterial({ color: 0x8fa58a, fog: true }),
    );
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = 70;
    this.skirt = skirt;
    this.scene.add(skirt);
  }

  get isNight() { return this.state.nightT > 0.6; }
  get daylight() { return 1 - this.state.nightT; }

  clockString() {
    const hrs = (this.time * 24 + 24) % 24;
    const h = Math.floor(hrs), m = Math.floor((hrs - h) * 60);
    const ap = h >= 12 ? 'PM' : 'AM';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:${m.toString().padStart(2, '0')} ${ap}`;
  }

  update(dt, camPos) {
    // nights pass ~2.5x faster so the world stays bright most of the time
    const nightish = this.state ? this.state.nightT : 0;
    this.time = (this.time + (dt / this.dayLength) * (1 + nightish * 1.6)) % 1;
    const a = (this.time - 0.25) * Math.PI * 2;
    this.sunDir.set(Math.cos(a), Math.sin(a) * 0.92 + 0.02, 0.36).normalize();
    const e = this.sunDir.y;
    const s = blendKeys(e);
    this.state = s;

    // light follows sun by day, moon by night
    if (e > -0.05) this.lightDir.copy(this.sunDir);
    else this.lightDir.set(-this.sunDir.x * 0.6, Math.max(0.35, -this.sunDir.y), -0.3).normalize();
    if (this.lightDir.y < 0.12) { this.lightDir.y = 0.12; this.lightDir.normalize(); }

    this.sun.color.copy(s.sun);
    // brief dip at the sun/moon handover
    const handover = smoothstep(0.0, 0.08, Math.abs(e + 0.05));
    this.sun.intensity = s.sunI * (0.25 + 0.75 * handover);
    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiI;
    this.fog.color.copy(s.fog);
    this.skirt.material.color.copy(s.fog).multiplyScalar(0.92);

    // shadow camera centred on the player and snapped to texels to avoid shimmering
    const ext = this.shadowExtent;
    const texel = (ext * 2) / this.sun.shadow.mapSize.x;
    const cx = Math.round(camPos.x / texel) * texel;
    const cz = Math.round(camPos.z / texel) * texel;
    this.sun.target.position.set(cx, camPos.y, cz);
    this.sun.position.set(cx + this.lightDir.x * 200, camPos.y + this.lightDir.y * 200, cz + this.lightDir.z * 200);

    const u = this.domeMat.uniforms;
    u.uTop.value.copy(s.top);
    u.uHorizon.value.copy(s.horizon);
    u.uSunDir.value.copy(this.sunDir);
    u.uSunColor.value.copy(s.sun);
    u.uSunVis.value = smoothstep(-0.12, 0.02, e);
    u.uNight.value = s.nightT;
    u.uTime.value += dt;
    this.dome.position.copy(camPos);

    this.cloudMat.emissive.setRGB(0.42, 0.47, 0.55).multiplyScalar(0.25 + 0.75 * (1 - s.nightT));
    this.cloudMat.emissive.lerp(new THREE.Color(0.55, 0.35, 0.25), s.goldenT * (1 - s.nightT) * 0.5);
    for (const c of this.clouds.children) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 1100) c.position.x = -1100;
    }
    if (this.mountShader) {
      this.mountShader.uniforms.uHazeAmt.value = 0.3 + s.nightT * 0.35;
    }
  }
}
