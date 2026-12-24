// Render pipeline: HDR scene target (+ first-person viewmodel pass), half-res
// god rays, then a single grading pass (tonemap, saturation, vignette, effects).
import * as THREE from 'three';

const QUAD_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Every preset renders the 3D view at least at the page's own (CSS pixel) resolution, so it stays
// sharp on Safari, Chromebooks and phones; slower presets save work on effects, never on sharpness.
export const QUALITY = {
  low: { scale: 1.0, samples: 2, shadow: 1024, rays: 0, maxDpr: 1 },
  medium: { scale: 1.0, samples: 2, shadow: 1536, rays: 20, maxDpr: 1.25 },
  high: { scale: 1.0, samples: 4, shadow: 2048, rays: 32, maxDpr: 1.5 },
};
/** lowest render resolution, as a fraction of CSS pixels (dynamic resolution never goes below it) */
export const MIN_RES = 0.92;

export class Renderer {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    const r = this.gl;
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    this.dynScale = 1;
    this.quality = quality;
    this.q = QUALITY[quality];
    this.params = {
      sunUv: new THREE.Vector2(0.5, 0.5), sunVis: 0, sunColor: new THREE.Color(1, 0.95, 0.85),
      focus: 0, sense: 0, damage: 0, exposure: 1.0, flash: 0, saturation: 1.07, rays: 0.9, warm: 0,
    };
    this._makeTargets();
    this._makePasses();
  }

  setQuality(q) {
    this.quality = q;
    this.q = QUALITY[q];
    this.rtScene.dispose();
    this.rtRays.dispose();
    this._makeTargets();
    this.resize();
  }

  _makeTargets() {
    // half-float targets where the browser can render to them, plain 8-bit otherwise (some Safari /
    // older GPUs), so the image is never broken or downgraded by an unsupported format
    if (this.rtType === undefined) {
      const ext = this.gl.extensions;
      this.rtType = ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
    }
    this.rtScene = new THREE.WebGLRenderTarget(4, 4, {
      type: this.rtType, samples: this.q.samples, depthBuffer: true,
    });
    this.rtRays = new THREE.WebGLRenderTarget(4, 4, { type: this.rtType, depthBuffer: false });
  }

  _makePasses() {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.raysMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } },
      defines: { SAMPLES: 32 },
      vertexShader: QUAD_VS,
      fragmentShader: `
        uniform sampler2D tScene; uniform vec2 uSun; uniform float uAspect; varying vec2 vUv;
        void main(){
          vec2 delta = (vUv - uSun) / float(SAMPLES) * 0.9;
          vec2 p = vUv; float illum = 0.0; float decay = 1.0;
          for (int i = 0; i < SAMPLES; i++) {
            p -= delta;
            vec4 s = texture2D(tScene, clamp(p, vec2(0.001), vec2(0.999)));
            vec2 dd = (p - uSun) * vec2(uAspect, 1.0);
            float m = (1.0 - s.a) * exp(-dot(dd, dd) * 7.0);
            illum += m * decay; decay *= 0.962;
          }
          gl_FragColor = vec4(vec3(illum / float(SAMPLES)), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.raysScene = new THREE.Scene();
    this.raysScene.add(new THREE.Mesh(quad, this.raysMat));

    this.finalMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tRays: { value: null },
        uSun: { value: new THREE.Vector2() }, uSunVis: { value: 0 }, uSunCol: { value: new THREE.Color() },
        uFocus: { value: 0 }, uSense: { value: 0 }, uDamage: { value: 0 }, uExposure: { value: 1 },
        uAspect: { value: 1 }, uRays: { value: 1 }, uSat: { value: 1.15 }, uFlash: { value: 0 }, uTime: { value: 0 },
        uWarm: { value: 0 },
      },
      vertexShader: QUAD_VS,
      fragmentShader: `
        uniform sampler2D tScene; uniform sampler2D tRays;
        uniform vec2 uSun; uniform float uSunVis; uniform vec3 uSunCol;
        uniform float uFocus; uniform float uSense; uniform float uDamage; uniform float uExposure;
        uniform float uAspect; uniform float uRays; uniform float uSat; uniform float uFlash; uniform float uTime; uniform float uWarm;
        varying vec2 vUv;
        vec3 neutralTM(vec3 color){
          float x = min(color.r, min(color.g, color.b));
          float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
          color -= offset;
          float peak = max(color.r, max(color.g, color.b));
          const float sc = 0.76;
          if (peak < sc) return color;
          const float d = 1.0 - sc;
          float np = 1.0 - d * d / (peak + d - sc);
          color *= np / peak;
          float g = 1.0 - 1.0 / (0.15 * (peak - np) + 1.0);
          return mix(color, vec3(np), g);
        }
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec2 c = vUv - 0.5;
          float ca = uFocus * 0.012 * dot(c, c) * 4.0;
          vec3 col;
          col.r = texture2D(tScene, vUv + c * ca).r;
          col.g = texture2D(tScene, vUv).g;
          col.b = texture2D(tScene, vUv - c * ca).b;
          col += texture2D(tRays, vUv).rgb * uSunCol * uRays;
          vec2 sd = (vUv - uSun) * vec2(uAspect, 1.0);
          col += uSunCol * uSunVis * (exp(-length(sd) * 5.0) * 0.3 + exp(-length(sd) * 22.0) * 0.5);
          col *= uExposure;
          col = neutralTM(col);
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, uSat);
          col *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), uWarm);
          vec3 sep = vec3(l * 1.2, l * 0.98, l * 0.68);
          col = mix(col, mix(col, sep, 0.7), uFocus);
          vec3 cool = vec3(l) * vec3(0.7, 0.85, 1.05);
          col = mix(col, mix(cool, col, 0.4), uSense * 0.75);
          float vig = smoothstep(1.0, 0.3, length(c * vec2(uAspect * 0.75, 1.0)));
          col *= mix(1.0, vig, 0.32 + uFocus * 0.5 + uSense * 0.25);
          float dv = smoothstep(0.3, 0.85, length(c * vec2(uAspect * 0.7, 1.0)));
          col = mix(col, vec3(0.55, 0.02, 0.02), dv * uDamage * 0.85);
          col += vec3(uFlash);
          col = clamp(col, 0.0, 1.0);
          col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
          col += (h12(vUv * 913.0 + uTime) - 0.5) * 0.012;
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.finalScene = new THREE.Scene();
    this.finalScene.add(new THREE.Mesh(quad, this.finalMat));
  }

  /** smallest dynamic-resolution factor allowed for the current preset and screen */
  get minDyn() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.maxDpr);
    return Math.min(1, MIN_RES / (dpr * this.q.scale));
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.maxDpr);
    this.dynScale = Math.max(this.dynScale, this.minDyn);
    const s = dpr * this.q.scale * this.dynScale;
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.canvas.width = Math.max(1, Math.floor(w * Math.min(dpr, 1.5)));
    this.canvas.height = Math.max(1, Math.floor(h * Math.min(dpr, 1.5)));
    this.gl.setViewport(0, 0, this.canvas.width, this.canvas.height);
    const rw = Math.max(1, Math.floor(w * s)), rh = Math.max(1, Math.floor(h * s));
    this.rtScene.setSize(rw, rh);
    this.rtRays.setSize(Math.max(1, rw >> 1), Math.max(1, rh >> 1));
    this.width = w; this.height = h;
    this.aspect = w / h;
  }

  render(scene, camera, vmScene, vmCamera, time) {
    const r = this.gl;
    const p = this.params;
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(scene, camera);
    if (vmScene) {
      r.clearDepth();
      r.render(vmScene, vmCamera);
    }
    const useRays = this.q.rays > 0 && p.sunVis > 0.01;
    if (useRays) {
      if (this.raysMat.defines.SAMPLES !== this.q.rays) { this.raysMat.defines.SAMPLES = this.q.rays; this.raysMat.needsUpdate = true; }
      this.raysMat.uniforms.tScene.value = this.rtScene.texture;
      this.raysMat.uniforms.uSun.value.copy(p.sunUv);
      this.raysMat.uniforms.uAspect.value = this.aspect;
      r.setRenderTarget(this.rtRays);
      r.render(this.raysScene, this.orthoCam);
    } else {
      r.setRenderTarget(this.rtRays);
      r.setClearColor(0x000000, 1);
      r.clear(true, false, false);
    }
    const u = this.finalMat.uniforms;
    u.tScene.value = this.rtScene.texture;
    u.tRays.value = this.rtRays.texture;
    u.uSun.value.copy(p.sunUv);
    u.uSunVis.value = p.sunVis;
    u.uSunCol.value.copy(p.sunColor);
    u.uFocus.value = p.focus;
    u.uSense.value = p.sense;
    u.uDamage.value = p.damage;
    u.uExposure.value = p.exposure;
    u.uAspect.value = this.aspect;
    u.uRays.value = useRays ? p.rays * 2.2 : 0;
    u.uSat.value = p.saturation;
    u.uFlash.value = p.flash;
    u.uTime.value = time % 100;
    u.uWarm.value = p.warm;
    r.setRenderTarget(null);
    r.setViewport(0, 0, this.canvas.width, this.canvas.height);
    r.clear(true, true, false);
    r.render(this.finalScene, this.orthoCam);
  }
}
