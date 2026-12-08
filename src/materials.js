// Materials and the textures drawn in code.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';

const loader = new THREE.TextureLoader();
export function loadTex(url, { repeat = true, srgb = false, aniso = 8 } = {}) {
  const t = loader.load(url);
  if (repeat) { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}

export function canvasTex(w, h, draw, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}

// Multiplies direct (sun) light by a mask so baked canyon shadows apply to standard materials.
// `maskGLSL` is a float expression available in the fragment shader.
const SUN_MASK = 'reflectedLight.directDiffuse *= sunMask; reflectedLight.directSpecular *= sunMask;';

// --- canyon rock ---------------------------------------------------------------
export function makeRockMaterial(env) {
  const rand = mulberry32(77);
  // Strata colour ramp: bands of sandstone colours, bottom of the canvas = low altitude.
  const strata = canvasTex(4, 1024, (g, w, h) => {
    const pal = ['#7d3320', '#a0492b', '#b85a33', '#c8703f', '#d49a68', '#b9694a', '#8f3d26', '#c98056', '#e0b88a', '#9c452c'];
    let y = 0;
    while (y < h) {
      const bh = 6 + Math.floor(rand() * rand() * 90);
      g.fillStyle = pal[Math.floor(rand() * pal.length)];
      g.fillRect(0, y, w, bh);
      if (rand() < 0.35) { g.fillStyle = 'rgba(40,16,10,0.55)'; g.fillRect(0, y, w, 1 + Math.floor(rand() * 3)); }
      if (rand() < 0.2) { g.fillStyle = 'rgba(245,215,170,0.5)'; g.fillRect(0, y + bh - 2, w, 2); }
      y += bh;
    }
  }, { aniso: 1 });
  strata.wrapS = strata.wrapT = THREE.MirroredRepeatWrapping;
  strata.generateMipmaps = true;
  const rock = loadTex('./tex/rock.jpg');
  const ground = loadTex('./tex/ground.jpg');

  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0, envMapIntensity: 0.3 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tStrata: { value: strata }, tRock: { value: rock }, tGround: { value: ground }, uWet: env.u.uWet, uDawn: env.u.uDawn, uNight: env.u.uNight, uLamp: env.u.uLamp });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSun; attribute float aLamp;\nvarying vec3 vWPos; varying vec3 vWN; varying vec3 vSunA; varying float vLamp;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); vSunA = aSun; vLamp = aLamp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tStrata, tRock, tGround; uniform float uWet, uDawn, uNight; uniform vec3 uLamp;
varying vec3 vWPos; varying vec3 vWN; varying vec3 vSunA; varying float vLamp;
float rockH; vec3 rockBump; vec3 wnG;`)
      .replace('#include <map_fragment>', `
vec3 wn = normalize(vWN);
float sx = abs(wn.x), sz = abs(wn.z);
float wsum = sx * sx + sz * sz + 1e-4;
// Side detail: strata texture projected from the two horizontal axes.
float dA = texture2D(tRock, vec2(vWPos.z, vWPos.y) / 38.0).r;
float dB = texture2D(tRock, vec2(vWPos.x, vWPos.y) / 38.0).r;
float big = texture2D(tRock, vec2(vWPos.x + vWPos.z, vWPos.y * 1.3) / 140.0).r;
float sideD = (dA * sx * sx + dB * sz * sz) / wsum;
const float OFS = 1.0 / 400.0;
vec2 uA = vec2(vWPos.z, vWPos.y) / 38.0, uB = vec2(vWPos.x, vWPos.y) / 38.0, uG = vWPos.xz / 11.0;
vec3 gA = vec3(0.0, texture2D(tRock, uA + vec2(0.0, OFS)).r - dA, texture2D(tRock, uA + vec2(OFS, 0.0)).r - dA);
vec3 gB = vec3(texture2D(tRock, uB + vec2(OFS, 0.0)).r - dB, texture2D(tRock, uB + vec2(0.0, OFS)).r - dB, 0.0);
float g0 = texture2D(tGround, uG).r;
vec3 gG = vec3(texture2D(tGround, uG + vec2(OFS, 0.0)).r - g0, 0.0, texture2D(tGround, uG + vec2(0.0, OFS)).r - g0);
float gD = texture2D(tGround, vWPos.xz / 11.0).r * 0.6 + texture2D(tGround, vWPos.xz / 53.0).r * 0.4;
float warp = (texture2D(tGround, vWPos.xz / 900.0, 5.0).r - 0.5) * 0.22 + (texture2D(tRock, vWPos.xz / 310.0, 3.0).r - 0.5) * 0.05;
vec3 strataCol = texture2D(tStrata, vec2(0.5, vWPos.y / 130.0 + warp)).rgb;
vec3 sideCol = strataCol * (0.58 + 0.7 * sideD) * (0.7 + 0.6 * big);
float patchN = texture2D(tGround, vWPos.xz / 260.0).r;
vec3 topCol = mix(vec3(0.62, 0.36, 0.22), vec3(0.78, 0.55, 0.36), smoothstep(0.25, 0.7, patchN)) * (0.78 + 0.4 * gD);
float topW = smoothstep(0.6, 0.86, wn.y);
diffuseColor.rgb = mix(sideCol, topCol, topW);
// Undersides (the arch ceiling): no height bands, just dark broken rock.
float botW = smoothstep(0.35, 0.8, -wn.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.21, 0.13) * (0.55 + 0.9 * gD), botW);
topW = max(topW, botW);
rockH = mix(sideD, gD, topW);
wnG = wn;
rockBump = -mix((gA * sx * sx + gB * sz * sz) / wsum * 7.0, gG * 3.0, topW) * (1.0 - 0.45 * uWet);
// Occlusion deep in the canyon and darkening when wet.
diffuseColor.rgb *= mix(0.42, 1.0, vSunA.z);
diffuseColor.rgb *= mix(1.0, 0.55, uWet);
`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62 + 0.3 * rockH, uWet);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // Detail normals from the textures themselves (stable, unlike screen-space derivatives).
  vec3 wb = rockBump - wnG * dot(rockBump, wnG);
  normal = normalize(normal + mat3(viewMatrix) * wb);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * uLamp * vLamp * 0.75;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float sunMask = mix(vSunA.x, vSunA.y, uDawn); ${SUN_MASK} reflectedLight.directSpecular *= 0.25; reflectedLight.indirectSpecular *= 0.5;`);
  };
  return m;
}

// --- track surface ---------------------------------------------------------------
export function makeTrackMaterial(env) {
  const rand = mulberry32(5);
  // One tile = full width x 24 m of track.
  const W = 1024, H = 1024;
  const map = canvasTex(W, H, (g) => {
    g.fillStyle = '#2b2d31'; g.fillRect(0, 0, W, H);
    // Aggregate grain.
    for (let i = 0; i < 60000; i++) {
      const v = 30 + Math.floor(rand() * 40);
      g.fillStyle = `rgba(${v + 10},${v + 10},${v + 14},${0.35 + rand() * 0.4})`;
      g.fillRect(rand() * W, rand() * H, 1 + rand() * 1.6, 1 + rand() * 1.6);
    }
    // Long scuffs along the direction of travel.
    for (let i = 0; i < 160; i++) {
      const x = W * (0.1 + rand() * 0.8), y = rand() * H, len = 60 + rand() * 300;
      g.strokeStyle = `rgba(${rand() < 0.5 ? '10,10,12' : '80,80,86'},${0.05 + rand() * 0.12})`;
      g.lineWidth = 1 + rand() * 5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rand() - 0.5) * 14, y + len); g.stroke();
    }
    // Panel joints: across every 12 m, lengthwise at the thirds.
    g.fillStyle = 'rgba(8,8,10,0.85)';
    g.fillRect(0, 0, W, 4); g.fillRect(0, H / 2, W, 4);
    g.fillRect(W / 3, 0, 3, H); g.fillRect((2 * W) / 3, 0, 3, H);
    g.fillStyle = 'rgba(120,122,130,0.25)';
    g.fillRect(0, 4, W, 2); g.fillRect(0, H / 2 + 4, W, 2);
    // Edge bands: dark shoulder with hazard hatching, then a solid amber line.
    for (const side of [0, 1]) {
      const x0 = side ? W - 70 : 0;
      g.fillStyle = '#1b1c1f'; g.fillRect(x0, 0, 70, H);
      g.save(); g.beginPath(); g.rect(x0 + 8, 0, 40, H); g.clip();
      g.strokeStyle = 'rgba(214,150,40,0.85)'; g.lineWidth = 14;
      for (let y = -100; y < H + 100; y += 64) { g.beginPath(); g.moveTo(x0, y + (side ? 0 : 56)); g.lineTo(x0 + 56, y + (side ? 56 : 0)); g.stroke(); }
      g.restore();
      g.fillStyle = '#e8e2d2'; g.fillRect(side ? W - 84 : 72, 0, 10, H);
    }
    // Centre dashes.
    g.fillStyle = 'rgba(225,222,210,0.8)';
    g.fillRect(W / 2 - 5, 40, 10, H / 2 - 150);
    g.fillRect(W / 2 - 5, H / 2 + 40, 10, H / 2 - 150);
    // Wear over the paint.
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(36,37,41,${rand() * 0.6})`; g.fillRect(rand() * W, rand() * H, 2 + rand() * 9, 1 + rand() * 3); }
  });
  const rough = canvasTex(256, 256, (g) => {
    g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5000; i++) { const v = 130 + Math.floor(rand() * 110); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rand() * 256, rand() * 256, 2 + rand() * 6, 2 + rand() * 6); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(70,70,70,0.5)'; g.beginPath(); g.ellipse(rand() * 256, rand() * 256, 6 + rand() * 20, 10 + rand() * 40, 0, 0, 7); g.fill(); }
  }, { srgb: false });
  const m = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uWet: env.u.uWet, uNight: env.u.uNight, uDawn: env.u.uDawn, uLamp: env.u.uLamp });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSun; varying vec3 vSunA; varying vec2 vTUv;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvSunA = aSun; vTUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet, uNight, uDawn; uniform vec3 uLamp; varying vec3 vSunA; varying vec2 vTUv;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.6, 1.0, vSunA.z) * mix(1.5, 0.62, uWet);')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
// Wet: standing water in the low patches (mirror), damp road between them.
float pud = smoothstep(0.5, 0.68, texture2D(roughnessMap, vRoughnessMapUv * 0.11 + 0.3).g * 0.6 + texture2D(roughnessMap, vRoughnessMapUv * 0.37).g * 0.4);
roughnessFactor = mix(0.78 + 0.2 * roughnessFactor, mix(roughnessFactor * 0.45 + 0.16, 0.025, pud), uWet);
diffuseColor.rgb *= 1.0 - 0.45 * pud * uWet;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // Light from the rail lamps: soft pools when dry, long grazing reflections when wet.
  float e = min(vTUv.x, 1.0 - vTUv.x);
  float pulse = pow(0.5 + 0.5 * cos(6.2832 * vTUv.y), 2.0);
  float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 5.0);
  float pool = exp(-e * 15.0) * (0.12 + 0.88 * pulse * pulse) * 0.2;
  float refl = exp(-e * 11.0) * fres * (0.06 + 0.94 * pulse * pulse * pulse) * 0.6 * (1.0 - roughnessFactor);
  totalEmissiveRadiance += uLamp * (pool + refl * uWet);
}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float sunMask = mix(vSunA.x, vSunA.y, uDawn); ${SUN_MASK}`);
  };
  return m;
}

// Standard material whose sun light is scaled by a shared uniform (for skiffs and props that
// have no baked shadow of their own).
export function sunMasked(material, uniform) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uSunVis = uniform;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSunVis;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nfloat sunMask = uSunVis; ${SUN_MASK}`);
  };
  return material;
}

// Soft round sprite texture for glows and blobs.
export function glowTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  return canvasTex(size, size, (g) => {
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, inner); gr.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)')); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
  }, { repeat: false });
}
