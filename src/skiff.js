// The skiffs: the Blender model (public/models/skiff.glb), recoloured per pilot, with engine
// flames, light trails, an under-glow and a contact shadow. Local axes: -Z forward, +Y up.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { canvasTex, glowTex, loadTex, sunMasked } from './materials.js';

let proto = null;
export async function loadSkiffModel() {
  const gltf = await new GLTFLoader().loadAsync('./models/skiff.glb');
  proto = gltf.scene;
  return proto;
}

const TRAIL_N = 14;
let hullTex, blobTex, glowT;

function numberTex(num, color) {
  const t = canvasTex(128, 128, (g) => {
    g.fillStyle = '#f1ede2'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#15161a'; g.font = 'italic 700 92px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(num), 62, 70);
    g.fillStyle = '#' + new THREE.Color(color).getHexString(); g.fillRect(0, 0, 128, 10); g.fillRect(0, 118, 128, 10);
  }, { repeat: false });
  t.flipY = false; // glTF texture coordinates
  return t;
}

export function makeSkiff(pilot, env) {
  if (!hullTex) { hullTex = loadTex('./tex/hull.jpg', { srgb: true }); hullTex.repeat.set(2.5, 2.5); }
  blobTex = blobTex || glowTex('rgba(0,0,0,1)', 'rgba(0,0,0,0)');
  glowT = glowT || glowTex();
  const g = new THREE.Group();
  const body = proto.clone(true);
  const mats = {};
  const mk = (name) => {
    if (mats[name]) return mats[name];
    let m;
    const std = (o) => sunMasked(new THREE.MeshStandardMaterial(o), env.u.uSunVis);
    if (name === 'Paint') m = std({ color: new THREE.Color(pilot.color).multiplyScalar(1.25), map: hullTex, roughness: 0.3, metalness: 0.3 });
    else if (name === 'Stripe') m = std({ color: 0xe9e4d6, map: hullTex, roughness: 0.4, metalness: 0.15 });
    else if (name === 'Dark') m = std({ color: 0x17181c, roughness: 0.5, metalness: 0.7 });
    else if (name === 'Metal') m = std({ color: 0x9a9ca4, roughness: 0.25, metalness: 1.0 });
    else if (name === 'Glass') m = std({ color: 0x06090f, roughness: 0.16, metalness: 0.95 });
    else if (name === 'Glow') m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3.2, 4.2) });
    else if (name === 'Under') m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.7, 2.4) });
    else if (name === 'Decal') m = std({ map: numberTex(pilot.num, pilot.color), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    else m = std({ color: 0x888888 });
    mats[name] = m;
    return m;
  };
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.material = mk(o.material.name);
    o.castShadow = !['Glow', 'Under', 'Decal'].includes(o.material.name) && true;
    o.receiveShadow = false;
  });
  g.add(body);
  g.userData.body = body;
  g.userData.glowMat = mats.Glow;

  // Engine flames: two additive cones behind the nozzles.
  const flameGeo = new THREE.ConeGeometry(0.19, 1, 12, 4, true); flameGeo.rotateX(Math.PI / 2); flameGeo.translate(0, 0, 0.5);
  {
    const p = flameGeo.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const f = Math.pow(1 - p.getZ(i), 1.8); c[i * 3] = f; c[i * 3 + 1] = f; c[i * 3 + 2] = f; }
    flameGeo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.8, 2.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6, side: THREE.DoubleSide, vertexColors: true });
  const flames = [];
  for (const sx of [-1.52, 1.52]) {
    const f = new THREE.Mesh(flameGeo, flameMat); f.position.set(sx, 0.1, 2.64); body.add(f); flames.push(f);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: new THREE.Color(0.5, 1.5, 2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.position.set(sx, 0.1, 2.7); sp.scale.setScalar(1.0); body.add(sp); flames.push(sp);
  }
  g.userData.flames = flames; g.userData.flameMat = flameMat;

  // Contact shadow and under-glow: flat quads that stay on the track surface.
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 9), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.62, polygonOffset: true, polygonOffsetFactor: -4 }));
  shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 2;
  const under = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 6.4), new THREE.MeshBasicMaterial({ map: glowT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(0.12, 0.45, 0.7), opacity: 0.32, polygonOffset: true, polygonOffsetFactor: -5 }));
  under.rotation.x = -Math.PI / 2; under.renderOrder = 3;
  g.userData.shadow = shadow; g.userData.under = under;
  g.add(shadow, under);
  return g;
}

// Light trails: a camera-facing ribbon behind each nozzle, shared by all skiffs.
export class Trails {
  constructor(scene, count) {
    this.count = count * 2;
    const verts = this.count * TRAIL_N * 3;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    this.hist = new Float32Array(this.count * TRAIL_N * 3);
    this.init = new Uint8Array(this.count);
    const idx = [];
    for (let t = 0; t < this.count; t++) for (let i = 0; i < TRAIL_N - 1; i++) {
      const a = (t * TRAIL_N + i) * 3;
      idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.acc = 0;
    this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3(); this.side = new THREE.Vector3();
  }
  reset() { this.init.fill(0); }
  // nozzle: world position; power 0..1.3; boost flag changes the colour.
  update(t, nozzle, power, boost, shift) {
    const h = this.hist, o = t * TRAIL_N * 3;
    if (!this.init[t]) { for (let i = 0; i < TRAIL_N; i++) { h[o + i * 3] = nozzle.x; h[o + i * 3 + 1] = nozzle.y; h[o + i * 3 + 2] = nozzle.z; } this.init[t] = 1; }
    // Points sit a fixed distance apart behind the nozzle, however far the skiff moved this
    // frame, so the trail is the same length at any frame rate.
    const SP = 0.26;
    let moved = Math.hypot(nozzle.x - h[o + 3], nozzle.y - h[o + 4], nozzle.z - h[o + 5]);
    if (moved > 12) { for (let i = 0; i < TRAIL_N; i++) { h[o + i * 3] = nozzle.x; h[o + i * 3 + 1] = nozzle.y; h[o + i * 3 + 2] = nozzle.z; } }
    else for (let n = 0; n < TRAIL_N && moved > SP; n++) {
      const k = SP / moved;
      const nx = h[o + 3] + (nozzle.x - h[o + 3]) * k, ny = h[o + 4] + (nozzle.y - h[o + 4]) * k, nz = h[o + 5] + (nozzle.z - h[o + 5]) * k;
      h.copyWithin(o + 6, o + 3, o + (TRAIL_N - 1) * 3);
      h[o + 3] = nx; h[o + 4] = ny; h[o + 5] = nz;
      moved -= SP;
    }
    h[o] = nozzle.x; h[o + 1] = nozzle.y; h[o + 2] = nozzle.z;
    this.power = this.power || []; this.power[t] = power; this.boost = this.boost || []; this.boost[t] = boost;
  }
  build(camera) {
    const h = this.hist, pos = this.pos, col = this.col, cp = camera.position;
    for (let t = 0; t < this.count; t++) {
      const o = t * TRAIL_N * 3, power = (this.power && this.power[t]) || 0, boost = this.boost && this.boost[t];
      for (let i = 0; i < TRAIL_N; i++) {
        const a = o + i * 3, b = o + Math.min(TRAIL_N - 1, i + 1) * 3, p = o + Math.max(0, i - 1) * 3;
        this.tmp.set(h[b] - h[p], h[b + 1] - h[p + 1], h[b + 2] - h[p + 2]);
        this.tmp2.set(h[a] - cp.x, h[a + 1] - cp.y, h[a + 2] - cp.z);
        this.side.crossVectors(this.tmp, this.tmp2).normalize();
        // Three vertices across: dark edges, bright core, so the ribbon has soft sides.
        const f = i / (TRAIL_N - 1), w = (0.15 - f * 0.07) * (0.7 + power * 0.3);
        const v = (t * TRAIL_N + i) * 3;
        pos[v * 3] = h[a] + this.side.x * w; pos[v * 3 + 1] = h[a + 1] + this.side.y * w; pos[v * 3 + 2] = h[a + 2] + this.side.z * w;
        pos[v * 3 + 3] = h[a]; pos[v * 3 + 4] = h[a + 1]; pos[v * 3 + 5] = h[a + 2];
        pos[v * 3 + 6] = h[a] - this.side.x * w; pos[v * 3 + 7] = h[a + 1] - this.side.y * w; pos[v * 3 + 8] = h[a + 2] - this.side.z * w;
        const fade = Math.pow(1 - f, 2.2) * Math.min(1, i / 1.5 + 0.35) * power * (boost ? 0.5 : 0.34);
        const r = boost ? 2.2 : 0.35, gg = boost ? 0.85 : 1.1, bb = boost ? 0.25 : 2.2;
        for (let q = v; q < v + 3; q++) { const e = q === v + 1 ? fade : 0; col[q * 4] = r * e; col[q * 4 + 1] = gg * e; col[q * 4 + 2] = bb * e; col[q * 4 + 3] = 1; }
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
