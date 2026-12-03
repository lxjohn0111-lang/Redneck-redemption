// Stylized lake / pond water with depth tint, shore foam and sun glints.
import * as THREE from 'three';
import { globalUniforms } from '../gfx/materials.js';
import { WORLD, LAKE, PONDS, GLSL_NOISE } from './terrain.js';

export class Water {
  constructor(scene, terrain, sky) {
    this.sky = sky;
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uHeightTex: { value: null },
        uTexN: { value: terrain.N + 1 },
        uWorldSize: { value: WORLD.size },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color(1, 1, 1) },
        uSky: { value: new THREE.Color(0.6, 0.8, 1) },
        uDay: { value: 1 },
      },
    ]);
    this.uniforms.uHeightTex.value = terrain.heightTex;
    this.uniforms.uTime = globalUniforms.uTime;
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      fog: true,
      depthWrite: false,
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        varying vec3 vW;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform sampler2D uHeightTex; uniform float uTexN; uniform float uWorldSize;
        uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSky; uniform float uTime; uniform float uDay;
        varying vec3 vW;
        ${GLSL_NOISE}
        void main(){
          vec2 huv = ((vW.xz + uWorldSize * 0.5) / uWorldSize) * ((uTexN - 1.0) / uTexN) + 0.5 / uTexN;
          float ground = texture2D(uHeightTex, huv).r;
          float depth = vW.y - ground;
          if (depth < 0.0) discard;
          vec2 p = vW.xz;
          float t = uTime;
          float n1 = bbNoise(p * 0.35 + vec2(t * 0.25, t * 0.1));
          float n2 = bbNoise(p * 0.8 - vec2(t * 0.18, t * 0.3));
          vec3 nrm = normalize(vec3((n1 - 0.5) * 0.35 + (n2 - 0.5) * 0.25, 1.0, (n2 - 0.5) * 0.35 - (n1 - 0.5) * 0.2));
          vec3 shallow = srgb(vec3(0.42, 0.80, 0.78));
          vec3 deep = srgb(vec3(0.10, 0.40, 0.58));
          vec3 col = mix(shallow, deep, smoothstep(0.0, 3.2, depth));
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(V, nrm), 0.0), 3.0);
          col = mix(col, uSky * 1.05, fres * 0.6);
          // stylized ripple bands
          float bands = smoothstep(0.82, 0.9, bbNoise(p * 0.5 + vec2(t * 0.3, 0.0)) * 0.5 + n2 * 0.5);
          col += vec3(0.12) * bands * uDay;
          // sun glints
          vec3 H = normalize(V + uSunDir);
          float spec = pow(max(dot(nrm, H), 0.0), 220.0);
          col += uSunColor * spec * 3.5 * uDay;
          // shore foam
          float foam = smoothstep(0.32, 0.0, depth + (n1 - 0.5) * 0.18) * (0.6 + 0.4 * sin(t * 2.0 + depth * 30.0));
          col = mix(col, vec3(0.95, 0.98, 1.0), foam * 0.75);
          float alpha = clamp(0.55 + depth * 0.35 + foam * 0.3 + fres * 0.2, 0.0, 0.94);
          col *= mix(0.25, 1.0, uDay);
          gl_FragColor = vec4(col, alpha);
          #include <fog_fragment>
        }`,
    });
    this.meshes = [];
    const bodies = [LAKE, ...PONDS];
    for (const b of bodies) {
      const g = new THREE.CircleGeometry(b.r * 1.45, 64);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, this.mat);
      m.position.set(b.x, WORLD.waterY, b.z);
      m.renderOrder = 2;
      scene.add(m);
      this.meshes.push(m);
    }
  }

  update() {
    const s = this.sky;
    this.uniforms.uSunDir.value.copy(s.sunDir);
    this.uniforms.uSunColor.value.copy(s.state.sun);
    this.uniforms.uSky.value.copy(s.state.horizon).lerp(s.state.top, 0.4);
    this.uniforms.uDay.value = 0.35 + 0.65 * s.daylight;
  }
}
