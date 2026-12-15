// Skinned-mesh builder: every creature/character is ONE draw call.
// Parts are authored in model space and rigidly (or blended) bound to bones;
// ball joints sit on pivots so limbs always stay connected.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { prep, xform, paint, ellipsoid, torus, sphere, box } from '../gfx/geo.js';
import { toonGradient, globalUniforms } from '../gfx/materials.js';
import { GLSL_NOISE } from '../world/terrain.js';

export const PAT = { NONE: 0, PLAID: 1, DENIM: 2, FUR: 3, CAMO: 4, FEATHER: 5, SKIN: 6, WOOD: 7, KNIT: 8, METAL: 9, STRIPE_Z: 10, STRIPE_X: 11, PLANK: 12, SHINGLE: 13 };

export class RigBuilder {
  constructor(defaultPat = PAT.NONE) {
    this.bones = [];
    this.byName = {};
    this.world = {};
    this.parts = [];
    this.defPat = defaultPat;
  }

  bone(name, parent, wp) {
    const b = new THREE.Bone();
    b.name = name;
    const w = new THREE.Vector3(wp[0], wp[1], wp[2]);
    this.world[name] = w;
    if (parent) {
      const pw = this.world[parent];
      b.position.set(w.x - pw.x, w.y - pw.y, w.z - pw.z);
      this.byName[parent].add(b);
    } else {
      b.position.copy(w);
    }
    b.userData.rest = b.position.clone();
    b.userData.index = this.bones.length;
    this.byName[name] = b;
    this.bones.push(b);
    return b;
  }

  wp(name) { return this.world[name].clone(); }

  /** geo is in model space after optional {pos,rot,scale}. blend: {bone, a:[x,y,z], b:[x,y,z]} */
  add(boneName, geo, color, t = {}) {
    const g = prep(geo.clone());
    xform(g, t.pos, t.rot, t.scale);
    if (t.flat) {
      const ng = g.index ? g.toNonIndexed() : g;
      ng.computeVertexNormals();
      prep(ng);
      return this._finish(boneName, ng, color, t);
    }
    return this._finish(boneName, g, color, t);
  }

  _finish(boneName, g, color, t) {
    paint(g, color);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    const pat = new Float32Array(n * 4);
    const bi = this.byName[boneName].userData.index;
    const p = g.attributes.position;
    let bi2 = -1, ax, bx;
    if (t.blend) {
      bi2 = this.byName[t.blend.bone].userData.index;
      ax = new THREE.Vector3(...t.blend.a);
      bx = new THREE.Vector3(...t.blend.b);
    }
    const dir = bi2 >= 0 ? bx.clone().sub(ax) : null;
    const len2 = dir ? dir.lengthSq() : 1;
    const v = new THREE.Vector3();
    const patId = t.pat ?? this.defPat;
    for (let i = 0; i < n; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i));
      if (bi2 >= 0) {
        let f = v.clone().sub(ax).dot(dir) / len2;
        f = Math.min(1, Math.max(0, f));
        f = f * f * (3 - 2 * f);
        si[i * 4] = bi; si[i * 4 + 1] = bi2;
        sw[i * 4] = 1 - f; sw[i * 4 + 1] = f;
      } else {
        si[i * 4] = bi; sw[i * 4] = 1;
      }
      pat[i * 4] = v.x; pat[i * 4 + 1] = v.y; pat[i * 4 + 2] = v.z; pat[i * 4 + 3] = patId;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('aPat', new THREE.Float32BufferAttribute(pat, 4));
    this.parts.push(g);
    return g;
  }

  /**
   * Googly eye: white dome + clear rim + black pupil on its own bone (so it can rattle).
   * center: model space, n: outward normal (model space), r: radius
   */
  googly(headBone, name, center, n, r) {
    const N = new THREE.Vector3(...n).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), N);
    const e = new THREE.Euler().setFromQuaternion(q);
    const rot = [e.x, e.y, e.z];
    const c = new THREE.Vector3(...center);
    // sclera dome
    const sclera = ellipsoid(r, r, r * 0.62, 18, 12);
    this.add(headBone, sclera, 0xfbfbf6, { pos: [c.x, c.y, c.z], rot, pat: PAT.NONE });
    // rim
    const rim = torus(r * 0.97, r * 0.09, 6, 22);
    this.add(headBone, rim, 0xd9dde2, { pos: [c.x + N.x * r * 0.05, c.y + N.y * r * 0.05, c.z + N.z * r * 0.05], rot, pat: PAT.NONE });
    // pupil on its own bone
    const pc = c.clone().addScaledVector(N, r * 0.6);
    this.bone(name, headBone, [pc.x, pc.y, pc.z]);
    const pupil = ellipsoid(r * 0.5, r * 0.5, r * 0.14, 14, 8);
    this.add(name, pupil, 0x111114, { pos: [pc.x, pc.y, pc.z], rot, pat: PAT.NONE });
    // glossy highlight (stays put on the dome)
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(N, up).normalize();
    const hp = c.clone().addScaledVector(N, r * 0.66).addScaledVector(up, r * 0.42).addScaledVector(side, r * 0.3);
    this.add(headBone, sphere(r * 0.13, 8, 6), 0xffffff, { pos: [hp.x, hp.y, hp.z], scale: [1, 1, 0.4], pat: PAT.NONE });
    // eye frame for the pupil sim (in model space at rest => head-local since bones have no rest rotation)
    const t1 = side.clone();
    const t2 = new THREE.Vector3().crossVectors(t1, N).normalize();
    return { bone: name, n: N, t1, t2, r, rest: null };
  }

  build(material) {
    const geo = mergeGeometries(this.parts, false);
    this.parts = [];
    geo.computeBoundingSphere();
    const mesh = new THREE.SkinnedMesh(geo, material);
    const root = this.bones[0];
    mesh.add(root);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(this.bones));
    const bs = geo.boundingSphere.clone();
    bs.radius *= 1.6;
    mesh.boundingSphere = bs;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return { mesh, bones: this.byName, world: this.world };
  }
}

/** Shared character material: soft toon + rim + per-vertex procedural patterns */
export function characterMaterial(opts = {}) {
  const m = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: toonGradient(),
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
  });
  const rimStrength = opts.rim ?? 0.4;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalUniforms.uTime;
    shader.uniforms.uRimColor = globalUniforms.uRimColor;
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uGlow = { value: opts.glow ? 1 : 0 };
    shader.uniforms.uSense = globalUniforms.uSense;
    shader.uniforms.uSenseOn = { value: opts.sense ? 1 : 0 };
    m.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPat;\nvarying vec4 vPat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = aPat;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vPat; uniform vec3 uRimColor; uniform float uRimStrength; uniform float uTime; uniform float uGlow; uniform float uSense; uniform float uSenseOn;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vPat.xyz; float id = floor(vPat.w + 0.5);
          if (id == 1.0) { // plaid
            float a = smoothstep(0.42, 0.5, abs(fract(p.x * 7.0 + p.z * 2.0) - 0.5));
            float b = smoothstep(0.42, 0.5, abs(fract(p.y * 7.0) - 0.5));
            float t = step(0.47, abs(fract(p.x * 21.0) - 0.5)) + step(0.47, abs(fract(p.y * 21.0) - 0.5));
            diffuseColor.rgb *= mix(1.0, 0.35, max(a, b) * 0.9) * mix(1.0, 0.75, a * b) * (1.0 - t * 0.12);
          } else if (id == 2.0) { // denim
            float n = bbNoise(vec2(p.x * 120.0 + p.y * 120.0, p.z * 90.0));
            diffuseColor.rgb *= 0.9 + 0.18 * n;
          } else if (id == 3.0) { // fur strokes
            float n = bbNoise(vec2(p.x * 32.0 + p.z * 6.0, p.y * 9.0 + p.z * 36.0));
            float n2 = bbNoise(p.xz * 8.0 + p.y * 3.0);
            diffuseColor.rgb *= 0.86 + 0.22 * n + (n2 - 0.5) * 0.12;
          } else if (id == 4.0) { // camo
            float n = bbFbm(p.xy * 6.0 + p.z * 4.0);
            vec3 c1 = vec3(0.18, 0.24, 0.1), c2 = vec3(0.32, 0.26, 0.14), c3 = vec3(0.05, 0.06, 0.04);
            diffuseColor.rgb = n < 0.42 ? c1 : n < 0.55 ? c2 : n < 0.62 ? c3 : diffuseColor.rgb;
          } else if (id == 5.0) { // feathers
            vec2 q = vec2(p.x * 26.0 + p.y * 4.0, p.z * 18.0 - p.y * 8.0);
            float row = fract(q.y + step(0.5, fract(q.x * 0.5)) * 0.5);
            diffuseColor.rgb *= 0.8 + 0.3 * smoothstep(0.0, 0.8, row);
          } else if (id == 6.0) { // skin
            float n = bbNoise(p.xy * 40.0 + p.z * 20.0);
            diffuseColor.rgb *= 0.96 + 0.07 * n;
          } else if (id == 7.0) { // wood grain
            float g = sin(p.z * 160.0 + p.y * 40.0 + bbNoise(p.xz * 25.0 + p.y * 10.0) * 7.0);
            diffuseColor.rgb *= 0.88 + 0.14 * smoothstep(-0.2, 1.0, g);
          } else if (id == 9.0) { // brushed metal
            float n = bbNoise(vec2(p.z * 400.0, p.x * 30.0 + p.y * 30.0));
            diffuseColor.rgb *= 0.93 + 0.12 * n;
          } else if (id == 10.0) { // candy stripes along z (wagon paint)
            float st = step(0.5, fract(p.z * 1.15 + 0.25));
            diffuseColor.rgb = mix(vec3(0.93, 0.88, 0.76), vec3(0.72, 0.09, 0.08), st);
          } else if (id == 11.0) { // candy stripes along x (awning)
            float st = step(0.5, fract(p.x * 2.6));
            diffuseColor.rgb = mix(vec3(0.95, 0.92, 0.84), vec3(0.78, 0.12, 0.1), st);
          } else if (id == 12.0) { // planks
            float pl = smoothstep(0.0, 0.06, abs(fract(p.y * 5.0) - 0.5) - 0.44);
            float g = bbNoise(vec2(p.x * 40.0 + p.z * 40.0, p.y * 5.0));
            diffuseColor.rgb *= (0.9 + 0.15 * g) * (1.0 - pl * 0.45);
          } else if (id == 13.0) { // shingles
            float row = fract(p.y * 9.0 + p.x * 0.0);
            float col2 = fract((p.z + p.x) * 4.0 + step(0.5, fract(p.y * 4.5)) * 0.5);
            diffuseColor.rgb *= 0.82 + 0.18 * smoothstep(0.0, 0.7, row) - step(0.93, col2) * 0.15;
          } else if (id == 8.0) { // knit
            float k = abs(sin(p.x * 160.0 + p.y * 40.0)) * abs(sin(p.y * 120.0));
            diffuseColor.rgb *= 0.88 + 0.16 * k;
          }
        }`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 vd = normalize(vViewPosition);
          float rimF = 1.0 - clamp(dot(normal, vd), 0.0, 1.0);
          outgoingLight += uRimColor * pow(rimF, 2.6) * uRimStrength * (0.35 + 0.65 * diffuseColor.rgb);
          outgoingLight += vec3(1.0, 0.78, 0.25) * uGlow * (0.25 + 0.35 * pow(rimF, 2.0)) * (0.8 + 0.2 * sin(uTime * 4.0));
          outgoingLight = mix(outgoingLight, vec3(1.0, 0.55, 0.16) * (0.55 + 1.6 * pow(rimF, 1.5)), uSense * uSenseOn * 0.72);
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'char_' + (opts.glow ? 'glow' : 'n') + (opts.sense ? 's' : '') + rimStrength;
  return m;
}

/**
 * Googly pupil physics: pupils rattle around inside the eye driven by gravity
 * and head acceleration, bouncing off the rim.
 */
export class GooglySim {
  constructor(eyes, bones) {
    this.eyes = eyes.map((e) => ({
      ...e,
      bone: bones[e.bone],
      rest: bones[e.bone].position.clone(),
      o: new THREE.Vector2(0, -e.r * 0.15),
      v: new THREE.Vector2(),
    }));
    this.head = this.eyes.length ? this.eyes[0].bone.parent : null;
    this.prevPos = new THREE.Vector3();
    this.prevVel = new THREE.Vector3();
    this.has = false;
    this._q = new THREE.Quaternion();
    this._g = new THREE.Vector3();
    this._a = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this.spin = 0;
    this.look = new THREE.Vector2();
    this.gravity = 1;
    this.scale = 1;
  }

  update(dt, dead = false) {
    if (!this.head || dt <= 0) return;
    dt = Math.min(dt, 0.05);
    const head = this.head;
    head.getWorldPosition(this._p);
    head.getWorldQuaternion(this._q);
    if (!this.has) { this.prevPos.copy(this._p); this.prevVel.set(0, 0, 0); this.has = true; }
    const vel = this._p.clone().sub(this.prevPos).divideScalar(dt);
    const acc = vel.clone().sub(this.prevVel).divideScalar(dt);
    if (acc.length() > 120) acc.setLength(120);
    this.prevPos.copy(this._p);
    this.prevVel.copy(vel);
    const qi = this._q.clone().invert();
    // world forces into head local
    this._g.set(0, -9.8 * this.gravity, 0).sub(acc.multiplyScalar(0.35 / this.scale)).applyQuaternion(qi);
    if (dead) this.spin += dt * 14;
    for (const e of this.eyes) {
      const max = e.r * 0.44;
      if (dead) {
        const tx = Math.cos(this.spin + (e.t1.x > 0 ? 0 : 2)) * max * 0.85;
        const ty = Math.sin(this.spin + (e.t1.x > 0 ? 0 : 2)) * max * 0.85;
        e.o.set(tx, ty);
      } else {
        const fx = this._g.dot(e.t1), fy = this._g.dot(e.t2);
        // spring back toward centre + look offset, damping
        const k = 28, damp = 3.2;
        e.v.x += (fx * 0.06 + (this.look.x * max - e.o.x) * k - e.v.x * damp) * dt;
        e.v.y += (fy * 0.06 + (this.look.y * max - e.o.y) * k - e.v.y * damp) * dt;
        e.o.x += e.v.x * dt;
        e.o.y += e.v.y * dt;
        const l = e.o.length();
        if (l > max) {
          e.o.multiplyScalar(max / l);
          const nrm = e.o.clone().normalize();
          const vn = e.v.dot(nrm);
          if (vn > 0) e.v.addScaledVector(nrm, -vn * 1.55);
        }
      }
      e.bone.position.copy(e.rest).addScaledVector(e.t1, e.o.x).addScaledVector(e.t2, e.o.y);
    }
  }
}

/** Static (non-skinned) builder that keeps the procedural pattern attribute. */
export class PatBuilder {
  constructor(defPat = PAT.NONE) { this.parts = []; this.defPat = defPat; }
  add(geo, color, t = {}) {
    let g = prep(geo.clone());
    xform(g, t.pos, t.rot, t.scale);
    if (t.flat) { if (g.index) g = g.toNonIndexed(); g.computeVertexNormals(); prep(g); }
    paint(g, color);
    const n = g.attributes.position.count;
    const pat = new Float32Array(n * 4);
    const p = g.attributes.position;
    const id = t.pat ?? this.defPat;
    for (let i = 0; i < n; i++) { pat[i * 4] = p.getX(i); pat[i * 4 + 1] = p.getY(i); pat[i * 4 + 2] = p.getZ(i); pat[i * 4 + 3] = id; }
    g.setAttribute('aPat', new THREE.Float32BufferAttribute(pat, 4));
    this.parts.push(g);
    return g;
  }
  build() {
    const g = mergeGeometries(this.parts, false);
    this.parts = [];
    g.computeBoundingSphere();
    return g;
  }
  mesh(mat) { return new THREE.Mesh(this.build(), mat); }
}
