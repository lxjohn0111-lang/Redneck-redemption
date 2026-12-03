// GPU grass & wildflowers: a fixed grid of clumps that wraps around the camera.
// Heights/density come from the terrain height texture, so no CPU work per frame.
import * as THREE from 'three';
import { RNG } from '../core/noise.js';
import { globalUniforms } from '../gfx/materials.js';
import { WORLD, GLSL_NOISE } from './terrain.js';

function bladeClump(blades = 5, seed = 1) {
  const rng = new RNG(seed);
  const pos = [], cols = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const a = rng.range(0, Math.PI * 2);
    const ox = rng.range(-0.22, 0.22), oz = rng.range(-0.22, 0.22);
    const h = rng.range(0.32, 0.58);
    const w = rng.range(0.035, 0.055);
    const bend = rng.range(0.08, 0.22);
    const dx = Math.cos(a), dz = Math.sin(a); // blade facing
    const px = -dz, pz = dx; // width direction
    const base = pos.length / 3;
    const pts = [
      [ox + px * w, 0, oz + pz * w],
      [ox - px * w, 0, oz - pz * w],
      [ox + px * w * 0.7 + dx * bend * 0.35, h * 0.5, oz + pz * w * 0.7 + dz * bend * 0.35],
      [ox - px * w * 0.7 + dx * bend * 0.35, h * 0.5, oz - pz * w * 0.7 + dz * bend * 0.35],
      [ox + dx * bend, h, oz + dz * bend],
    ];
    for (const p of pts) pos.push(...p);
    const cBase = [0.16, 0.33, 0.07], cMid = [0.33, 0.58, 0.13], cTip = [0.62, 0.8, 0.22];
    cols.push(...cBase, ...cBase, ...cMid, ...cMid, ...cTip);
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3, base + 2, base + 4, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function flowerGeo() {
  const pos = [], cols = [], idx = [];
  // stem
  const sw = 0.012, sh = 0.42;
  pos.push(-sw, 0, 0, sw, 0, 0, 0, sh, 0);
  cols.push(0.2, 0.45, 0.1, 0.2, 0.45, 0.1, 0.3, 0.55, 0.15);
  idx.push(0, 2, 1, 0, 1, 2);
  // 5 petals around a centre, tilted up
  const c = pos.length / 3;
  pos.push(0, sh + 0.015, 0);
  cols.push(1.0, 0.85, 0.2); // centre marker colour (yellow), petals flagged white => tinted in shader
  const petals = 6;
  for (let i = 0; i < petals * 2; i++) {
    const a = (i / (petals * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.085 : 0.035;
    pos.push(Math.cos(a) * r, sh + (i % 2 === 0 ? -0.01 : 0.0), Math.sin(a) * r);
    cols.push(1, 1, 1);
  }
  for (let i = 0; i < petals * 2; i++) {
    const a = c + 1 + i, b = c + 1 + ((i + 1) % (petals * 2));
    idx.push(c, b, a, c, a, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function fieldMaterial(terrain, area, kind) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const uniforms = {
    uCam: { value: new THREE.Vector3() },
    uPlayer: { value: new THREE.Vector3() },
    uArea: { value: area },
    uHeightTex: { value: terrain.heightTex },
    uTexN: { value: terrain.N + 1 },
    uWorldSize: { value: WORLD.size },
    uTime: globalUniforms.uTime,
    uWind: globalUniforms.uWind,
  };
  m.userData.uniforms = uniforms;
  const isFlower = kind === 'flower';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aOff;
        uniform vec3 uCam; uniform vec3 uPlayer; uniform float uArea; uniform sampler2D uHeightTex;
        uniform float uTexN; uniform float uWorldSize; uniform float uTime; uniform float uWind;
        ${GLSL_NOISE}`)
      .replace('#include <color_vertex>', `
        vec2 gBase = uCam.xz - uArea * 0.5;
        vec2 wp = gBase + mod(aOff.xy - gBase, uArea);
        vec2 huv = ((wp + uWorldSize * 0.5) / uWorldSize) * ((uTexN - 1.0) / uTexN) + 0.5 / uTexN;
        vec4 ht = texture2D(uHeightTex, huv);
        float gr = aOff.z;
        float dens = ${isFlower ? 'ht.b' : 'ht.g'};
        float keep = step(gr, dens * 1.04);
        float dist = length(wp - uCam.xz) / (uArea * 0.5);
        float fade = 1.0 - smoothstep(0.6, 0.98, dist);
        float hS = (0.6 + 0.55 * fract(gr * 7.13)) * (0.6 + 0.45 * dens) * keep * fade;
        ${isFlower ? 'hS = (0.7 + 0.6 * fract(gr * 5.3)) * keep * fade;' : ''}
        float gAng = gr * 43.7;
        float cs = cos(gAng), sn = sin(gAng);
        vec3 lp = position;
        lp.xz = mat2(cs, -sn, sn, cs) * lp.xz;
        float hf = clamp(position.y / 0.8, 0.0, 1.0);
        lp.y *= hS;
        lp.xz *= mix(0.0, 1.0, step(0.001, hS)) * (0.85 + 0.3 * fract(gr * 3.3));
        float wv = sin(uTime * 1.7 + wp.x * 0.21 + wp.y * 0.17) * 0.6 + sin(uTime * 0.7 + wp.x * 0.05) * 0.6 + (bbNoise(wp * 0.07 + vec2(uTime * 0.45, uTime * 0.2)) - 0.5) * 2.0;
        lp.xz += vec2(0.8, 0.55) * wv * hf * hf * 0.14 * uWind * hS;
        vec2 dp = wp + lp.xz - uPlayer.xz;
        float pd = length(dp);
        float push = smoothstep(1.1, 0.0, pd) * step(abs(ht.r - uPlayer.y), 2.5);
        lp.xz += (dp / max(pd, 0.001)) * push * hf * 0.45;
        lp.y -= push * hf * 0.25 * hS;
        vec3 gPos = vec3(wp.x, ht.r - 0.03, wp.y) + lp;
        #if defined( USE_COLOR )
          vColor = color;
          ${isFlower
            ? `float pick = fract(gr * 13.37);
               vec3 petal = pick < 0.3 ? vec3(0.25, 0.45, 1.0) : pick < 0.55 ? vec3(1.0, 1.0, 1.0) : pick < 0.75 ? vec3(1.0, 0.82, 0.15) : pick < 0.9 ? vec3(1.0, 0.45, 0.7) : vec3(0.7, 0.4, 1.0);
               if (color.r > 0.9 && color.b > 0.9) vColor = petal;`
            : `float pn = bbFbm(wp * 0.045);
               vec3 tint = mix(vec3(0.82, 0.95, 0.78), vec3(1.15, 1.08, 0.72), smoothstep(0.35, 0.75, pn));
               tint = mix(tint, vec3(0.72, 0.82, 0.6), ht.a * 0.6);
               vColor *= tint * (0.92 + 0.16 * fract(gr * 17.0));`}
        #endif
      `)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(sn * 0.25, 1.0, cs * 0.25));')
      .replace('#include <begin_vertex>', 'vec3 transformed = gPos;');
  };
  m.customProgramCacheKey = () => 'field_' + kind;
  return m;
}

export class GrassField {
  constructor(scene, terrain, quality = 'high') {
    const grid = quality === 'low' ? 110 : quality === 'medium' ? 160 : 210;
    const area = quality === 'low' ? 50 : quality === 'medium' ? 60 : 68;
    this.meshes = [];
    const make = (geo, n, kind, seed) => {
      const ig = new THREE.InstancedBufferGeometry();
      ig.index = geo.index;
      ig.setAttribute('position', geo.attributes.position);
      ig.setAttribute('normal', geo.attributes.normal);
      ig.setAttribute('color', geo.attributes.color);
      const rng = new RNG(seed);
      const off = new Float32Array(n * n * 3);
      const sp = area / n;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const k = (j * n + i) * 3;
          off[k] = (i + rng.range(0.1, 0.9)) * sp;
          off[k + 1] = (j + rng.range(0.1, 0.9)) * sp;
          off[k + 2] = rng.next();
        }
      }
      ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
      ig.instanceCount = n * n;
      const mat = fieldMaterial(terrain, area, kind);
      const mesh = new THREE.Mesh(ig, mat);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      scene.add(mesh);
      this.meshes.push(mesh);
    };
    make(bladeClump(5, 7), grid, 'grass', 11);
    make(flowerGeo(), Math.floor(grid * 0.42), 'flower', 23);
  }

  update(camPos, playerPos) {
    for (const m of this.meshes) {
      m.material.userData.uniforms.uCam.value.copy(camPos);
      m.material.userData.uniforms.uPlayer.value.copy(playerPos);
    }
  }
}
