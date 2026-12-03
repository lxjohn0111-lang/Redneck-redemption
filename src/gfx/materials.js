// Shared stylized materials: soft toon shading + rim light, foliage wind sway.
import * as THREE from 'three';

export const globalUniforms = {
  uTime: { value: 0 },
  uWind: { value: 1 },
  uRimColor: { value: new THREE.Color(1.0, 0.95, 0.85) },
  uSense: { value: 0 },
};

let _gradient = null;
export function toonGradient() {
  if (_gradient) return _gradient;
  // soft 5 step ramp, linear filtered => painterly bands rather than hard cel lines
  const data = new Uint8Array([92, 140, 190, 232, 255]);
  const t = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  _gradient = t;
  return t;
}

function addRim(shader, strength) {
  shader.uniforms.uRimColor = globalUniforms.uRimColor;
  shader.uniforms.uRimStrength = { value: strength };
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;')
    .replace(
      '#include <opaque_fragment>',
      `{
        vec3 vd = normalize(vViewPosition);
        float rimF = 1.0 - clamp(dot(normal, vd), 0.0, 1.0);
        outgoingLight += uRimColor * pow(rimF, 3.0) * uRimStrength * (0.4 + 0.6 * diffuseColor.rgb);
      }
      #include <opaque_fragment>`,
    );
}

function addWind(shader, amp, mode) {
  shader.uniforms.uTime = globalUniforms.uTime;
  shader.uniforms.uWind = globalUniforms.uWind;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float hh = max(position.y, 0.0);
        float ph = ip.x * 0.071 + ip.z * 0.053;
        float sw = sin(uTime * 1.25 + ph) * 0.6 + sin(uTime * 2.3 + ph * 1.7) * 0.25 + sin(uTime * 0.37 + ph*0.3) * 0.5;
        ${mode === 'leaf'
          ? `float fl = sin(uTime * 4.0 + position.x * 3.0 + position.z * 2.0 + ph) * 0.5;
             transformed.x += (sw * hh * hh * ${amp.toFixed(5)} + fl * 0.02 * hh) * uWind;
             transformed.z += (sw * 0.6 * hh * hh * ${amp.toFixed(5)}) * uWind;
             transformed.y += fl * 0.015 * hh * uWind;`
          : `transformed.x += sw * hh * hh * ${amp.toFixed(5)} * uWind;
             transformed.z += sw * 0.55 * hh * hh * ${amp.toFixed(5)} * uWind;`}
      }`,
    );
}

/**
 * Stylized toon material. opts: { color, vertexColors, rim, wind, windMode, emissive, map, side, transparent, opacity, flat }
 */
export function toon(opts = {}) {
  const m = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: opts.vertexColors ?? true,
    gradientMap: toonGradient(),
    map: opts.map || null,
    side: opts.side ?? THREE.FrontSide,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    alphaTest: opts.alphaTest ?? 0,
  });
  if (opts.flat) m.flatShading = true;
  const rim = opts.rim ?? 0.25;
  const wind = opts.wind || 0;
  m.onBeforeCompile = (shader) => {
    if (rim > 0) addRim(shader, rim);
    if (wind > 0) addWind(shader, wind, opts.windMode || 'trunk');
    m.userData.shader = shader;
  };
  m.customProgramCacheKey = () => `toon_${rim}_${wind}_${opts.windMode || ''}`;
  return m;
}

/** Lambert variant (cheaper, smooth) */
export function lambert(opts = {}) {
  const m = new THREE.MeshLambertMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: opts.vertexColors ?? true,
    side: opts.side ?? THREE.FrontSide,
    emissive: opts.emissive ?? 0x000000,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    map: opts.map || null,
  });
  if (opts.flat) m.flatShading = true;
  const wind = opts.wind || 0;
  if (wind > 0) {
    m.onBeforeCompile = (shader) => addWind(shader, wind, opts.windMode || 'trunk');
    m.customProgramCacheKey = () => `lam_wind_${wind}_${opts.windMode || ''}`;
  }
  return m;
}

/** Unlit additive / glow material for flashes, fire, sparks */
export function glow(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
}

// soft round sprite texture used by particles
let _dot = null;
export function dotTexture() {
  if (_dot) return _dot;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.75)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _dot = new THREE.CanvasTexture(c);
  return _dot;
}

let _puff = null;
export function puffTexture() {
  if (_puff) return _puff;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = 64 + Math.cos(i * 0.7) * 26 * (i % 3) / 2;
    const y = 64 + Math.sin(i * 1.3) * 22 * (i % 3) / 2;
    const r = 28 + (i % 4) * 6;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  _puff = new THREE.CanvasTexture(c);
  return _puff;
}

let _flash = null;
export function flashTexture() {
  if (_flash) return _flash;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 64);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 60);
  gr.addColorStop(0, 'rgba(255,255,240,1)');
  gr.addColorStop(0.25, 'rgba(255,220,120,0.95)');
  gr.addColorStop(0.6, 'rgba(255,140,40,0.45)');
  gr.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  const spikes = 7;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 62 : 22;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath(); g.fill();
  g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fill();
  _flash = new THREE.CanvasTexture(c);
  return _flash;
}
