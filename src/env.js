// Sky, sun, fog, lightning: the weather of each heat. Other materials read the shared
// uniforms in `env.u` so the whole scene changes together.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

export const PRESETS = {
  dusk: {
    sunDir: V(0.985, 0.13, 0.09), sunCol: C(1.0, 0.55, 0.26), sunInt: 3.6, sunGlow: 1.0,
    zenith: C(0.07, 0.13, 0.3), horizon: C(1.0, 0.5, 0.24),
    cloudDark: C(0.1, 0.07, 0.13), cloudLit: C(1.05, 0.5, 0.3), cover: 0.56, wind: 0.008,
    fog: C(0.62, 0.36, 0.26), fogDensity: 0.00095,
    hemiSky: C(0.42, 0.5, 0.8), hemiGround: C(0.5, 0.26, 0.16), hemiInt: 0.75,
    exposure: 1.0, wet: 0, rain: 0, night: 0, lightning: 0, shadows: true, spin: 1, envInt: 0.9,
  },
  squall: {
    sunDir: V(0.5, 0.55, -0.4), sunCol: C(0.72, 0.8, 0.95), sunInt: 1.0, sunGlow: 0.12,
    zenith: C(0.1, 0.125, 0.16), horizon: C(0.42, 0.45, 0.47),
    cloudDark: C(0.07, 0.085, 0.11), cloudLit: C(0.5, 0.54, 0.58), cover: 0.93, wind: 0.03,
    fog: C(0.33, 0.37, 0.41), fogDensity: 0.0021,
    hemiSky: C(0.55, 0.62, 0.72), hemiGround: C(0.3, 0.24, 0.2), hemiInt: 1.0,
    exposure: 1.0, wet: 1, rain: 1, night: 0.35, lightning: 0.55, shadows: false, spin: 1.9, envInt: 1.0,
  },
  tempest: {
    sunDir: V(-0.4, 0.7, 0.3), sunCol: C(0.45, 0.6, 1.0), sunInt: 0.5, sunGlow: 0.0,
    zenith: C(0.012, 0.018, 0.04), horizon: C(0.06, 0.085, 0.15),
    cloudDark: C(0.012, 0.016, 0.03), cloudLit: C(0.11, 0.14, 0.23), cover: 0.9, wind: 0.05,
    fog: C(0.035, 0.05, 0.09), fogDensity: 0.0024,
    hemiSky: C(0.2, 0.28, 0.5), hemiGround: C(0.08, 0.07, 0.09), hemiInt: 0.7,
    exposure: 1.05, wet: 1, rain: 1.4, night: 1, lightning: 1, shadows: false, spin: 2.6, envInt: 0.7,
  },
  dawn: {
    sunDir: V(-0.8, 0.13, 0.58), sunCol: C(1.0, 0.62, 0.42), sunInt: 3.0, sunGlow: 1.0,
    zenith: C(0.16, 0.24, 0.46), horizon: C(1.0, 0.62, 0.48),
    cloudDark: C(0.2, 0.15, 0.24), cloudLit: C(1.1, 0.66, 0.55), cover: 0.42, wind: 0.01,
    fog: C(0.7, 0.47, 0.42), fogDensity: 0.0011,
    hemiSky: C(0.55, 0.6, 0.9), hemiGround: C(0.55, 0.34, 0.26), hemiInt: 1.0,
    exposure: 1.08, wet: 0.45, rain: 0, night: 0, lightning: 0, shadows: true, spin: 0.7, envInt: 0.9,
  },
};
export const HEAT_PRESETS = ['dusk', 'squall', 'tempest'];

const NOISE = /* glsl */ `
// Integer hash: exact, so a lattice corner gets the same value from every cell that shares it.
// (A float hash differed by call site on this GPU and drew the cell edges into the clouds.)
float hash21(vec2 p){ ivec2 q = ivec2(floor(p + 0.5)); uint h = uint(q.x) * 1597334673u ^ uint(q.y) * 3812015801u; h ^= h >> 15u; h *= 2246822519u; h ^= h >> 13u; h *= 3266489917u; h ^= h >> 16u; return float(h >> 8u) / 16777216.0; }
vec2 grad2(vec2 p){ float h = hash21(p) * 6.2831853; return vec2(cos(h), sin(h)); }
// Gradient noise: no grid-aligned blocks, unlike value noise.
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  float a = dot(grad2(i), f), b = dot(grad2(i+vec2(1,0)), f-vec2(1,0));
  float c = dot(grad2(i+vec2(0,1)), f-vec2(0,1)), d = dot(grad2(i+vec2(1,1)), f-vec2(1,1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 0.75 + 0.5; }
float fbm(vec2 p){ float a = 0.5, s = 0.0; mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for(int i=0;i<5;i++){ s += a*vnoise(p); p = r * p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return s; }
`;
export { NOISE };

const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0); gl_Position = p.xyww; }
`;
// The view of the sky in the game is one screen-filling quad whose rays are computed per corner;
// rays interpolated across a dome's triangles showed the triangle edges in the clouds.
const SKY_VS_SCREEN = /* glsl */ `
varying vec3 vDir;
void main(){ vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix)) * (v.xyz / v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }
`;
const SKY_FS = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uCloudDark, uCloudLit, uFogCol, uFlashDir;
uniform float uTime, uCover, uWind, uSunGlow, uFlash;
varying vec3 vDir;
${NOISE}
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.42));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * uSunGlow * (pow(sd, 900.0) * 30.0 + pow(sd, 40.0) * 0.5 + pow(sd, 5.0) * 0.22);
  // Two cloud decks projected on a plane overhead.
  vec2 uv = d.xz / (d.y + 0.14);
  vec2 w = vec2(uTime * uWind, uTime * uWind * 0.35);
  float n = fbm(uv * 1.5 + w);
  float n2 = fbm(uv * 3.7 + w * 1.7 + n * 0.55);
  float shape = n * 0.62 + n2 * 0.38;
  float dens = smoothstep(1.0 - uCover - 0.05, 1.0 - uCover + 0.32, shape + 0.28);
  vec2 sdir = normalize(uSunDir.xz + 1e-4) * 0.22;
  float nl = fbm((uv + sdir) * 1.5 + w) * 0.62 + fbm((uv + sdir) * 3.7 + w * 1.7 + n * 0.55) * 0.38;
  float lit = smoothstep(0.0, 1.0, (shape - nl) * 3.4 + 0.44);
  vec3 ccol = mix(uCloudDark, uCloudLit, lit * lit);
  ccol = mix(ccol, uCloudDark * 0.7, smoothstep(0.55, 1.0, dens) * 0.6);
  ccol += uSunCol * uSunGlow * pow(sd, 8.0) * (1.0 - dens) * 0.9;
  float fl = uFlash * (0.3 + 2.2 * pow(max(dot(d.xz / max(length(d.xz), 1e-4), normalize(uFlashDir.xz + 1e-5)), 0.0), 6.0));
  ccol += vec3(0.75, 0.82, 1.0) * fl * (0.35 + shape);
  float hz = smoothstep(0.0, 0.2, d.y);
  col = mix(col, ccol, dens * hz);
  col = mix(uFogCol + vec3(0.6, 0.7, 1.0) * uFlash * 0.15, col, smoothstep(-0.03, 0.13, d.y) * 0.85 + 0.15 * step(0.0, d.y));
  // Far country: two ranges of flat-topped buttes in the haze along the horizon.
  vec2 hd = d.xz / max(length(d.xz), 1e-4);
  float r1 = 0.012 + 0.05 * smoothstep(0.42, 0.62, vnoise(hd * 2.6 + 11.0)) + 0.022 * vnoise(hd * 9.0 + 3.0) + 0.006 * vnoise(hd * 40.0);
  float r2 = 0.004 + 0.034 * smoothstep(0.4, 0.58, vnoise(hd * 4.3 + 37.0)) + 0.016 * vnoise(hd * 15.0 + 8.0) + 0.005 * vnoise(hd * 60.0);
  vec3 hazeFar = mix(uFogCol, uHorizon, 0.35) * 0.86 + vec3(0.6, 0.7, 1.0) * uFlash * 0.1;
  vec3 hazeNear = mix(uFogCol, uCloudDark, 0.45) * 0.9;
  col = mix(col, hazeFar, 1.0 - smoothstep(r1 - 0.002, r1 + 0.002, d.y));
  col = mix(col, hazeNear, 1.0 - smoothstep(r2 - 0.002, r2 + 0.002, d.y));
  col = mix(uFogCol, col, smoothstep(-0.02, 0.012, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createEnv(scene, renderer) {
  const u = {
    uTime: { value: 0 }, uSunDir: { value: V(1, 0.2, 0) }, uSunCol: { value: C(1, 1, 1) },
    uZenith: { value: C(0, 0, 0) }, uHorizon: { value: C(0, 0, 0) },
    uCloudDark: { value: C(0, 0, 0) }, uCloudLit: { value: C(0, 0, 0) }, uFogCol: { value: C(0, 0, 0) },
    uCover: { value: 0.5 }, uWind: { value: 0.01 }, uSunGlow: { value: 1 },
    uFlash: { value: 0 }, uFlashDir: { value: V(1, 0, 0) },
    uWet: { value: 0 }, uNight: { value: 0 }, uSunInt: { value: 1 },
    uDawn: { value: 0 }, uLamp: { value: C(1, 0.6, 0.25) }, uSunVis: { value: 1 }, uSunFar: { value: 1 },
  };
  const skyMat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const skyScreenMat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SKY_VS_SCREEN, fragmentShader: SKY_FS, side: THREE.DoubleSide, depthWrite: false, depthTest: true, fog: false });
  const skyDome = new THREE.SphereGeometry(100, 32, 16);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyScreenMat);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 700;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  scene.add(sun); scene.add(sun.target);
  scene.fog = new THREE.FogExp2(0x000000, 0.001);

  // A copy of the sky in its own scene, used to bake the reflection environment.
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(skyDome, skyMat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;

  const env = { u, sky, sun, hemi, preset: null, name: '', flash: 0, bolts: [], onThunder: null };
  const rand = mulberry32(4242);
  let nextStrike = 4, strikeT = -1, strikeSeed = 0;

  env.set = (name) => {
    const p = PRESETS[name];
    env.preset = p; env.name = name;
    u.uSunDir.value.copy(p.sunDir); u.uSunCol.value.copy(p.sunCol);
    u.uZenith.value.copy(p.zenith); u.uHorizon.value.copy(p.horizon);
    u.uCloudDark.value.copy(p.cloudDark); u.uCloudLit.value.copy(p.cloudLit);
    u.uFogCol.value.copy(p.fog); u.uCover.value = p.cover; u.uWind.value = p.wind; u.uSunGlow.value = p.sunGlow;
    u.uWet.value = p.wet; u.uNight.value = p.night; u.uSunInt.value = p.sunInt;
    u.uDawn.value = name === 'dawn' ? 1 : 0;
    u.uLamp.value.setRGB(1.0, 0.56, 0.2).multiplyScalar(0.25 + p.night * 0.9);
    sun.color.copy(p.sunCol); sun.intensity = p.sunInt; sun.castShadow = p.shadows;
    hemi.color.copy(p.hemiSky); hemi.groundColor.copy(p.hemiGround); hemi.intensity = p.hemiInt;
    scene.fog.color.copy(p.fog); scene.fog.density = p.fogDensity;
    renderer.toneMappingExposure = p.exposure;
    u.uFlash.value = 0;
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0, 1, 500);
    scene.environment = envRT.texture;
    scene.environmentIntensity = p.envInt;
    nextStrike = 3 + rand() * 4;
  };

  env.update = (t, dt, camera, focus) => {
    const p = env.preset;
    u.uTime.value = t;
    // Keep the shadow box centred on the focus point.
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(p.sunDir, 300);
    // Lightning.
    if (p.lightning > 0) {
      nextStrike -= dt * p.lightning;
      if (nextStrike <= 0 && strikeT < 0) {
        strikeT = 0; strikeSeed = rand() * 100;
        const tgt = env.pickTarget ? env.pickTarget(rand) : null;
        let dist = 300 + rand() * 1200;
        if (tgt) { u.uFlashDir.value.subVectors(tgt, camera.position); dist = u.uFlashDir.value.length(); u.uFlashDir.value.normalize(); }
        else { const a = rand() * Math.PI * 2; u.uFlashDir.value.set(Math.cos(a), 0.3, Math.sin(a)).normalize(); }
        if (env.onStrike) env.onStrike(tgt, dist);
        nextStrike = 2.5 + rand() * 4.5;
      }
    }
    let f = 0;
    if (strikeT >= 0) {
      strikeT += dt;
      // Two or three quick pulses, then gone.
      const k = strikeT * 9 + strikeSeed;
      f = Math.max(0, Math.sin(k * 3.1) * 0.5 + 0.5) * Math.exp(-strikeT * 5.5) * (strikeT < 0.5 ? 1 : 0);
      if (strikeT < 0.05) f = 1;
      if (strikeT > 0.6) strikeT = -1;
    }
    env.flash = f;
    u.uFlash.value = f;
    hemi.intensity = p.hemiInt + f * 3.2;
    hemi.color.copy(p.hemiSky).lerp(C(0.8, 0.88, 1), Math.min(1, f));
    scene.fog.color.copy(p.fog).lerp(C(0.5, 0.56, 0.7), Math.min(1, f * 0.5));
  };
  return env;
}
