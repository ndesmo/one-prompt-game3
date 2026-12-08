// Builds everything you can see that is not a skiff: terrain, track, lamps, pads, gates,
// turbines, the rock arch and the bridge.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH, makeFrame } from './track.js';
import { buildTerrain } from './terrain.js';
import { PRESETS, NOISE } from './env.js';
import { makeRockMaterial, makeTrackMaterial, canvasTex, glowTex, sunMasked } from './materials.js';
import { mulberry32, fbm, clamp } from './rng.js';

const TILES = 168; // track texture tiles per lap; lamps sit on tile boundaries
const _f = makeFrame();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export function placeOnTrack(obj, track, s, d, h) {
  track.frame(s, _f);
  obj.position.copy(_f.pos).addScaledVector(_f.R, d).addScaledVector(_f.U, h);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(_f.R, _f.U, _f.T.clone().negate()));
}

export function buildWorld(scene, track, course, env) {
  const world = { track, gates: [], pads: [] };
  const field = buildTerrain(track);
  world.field = field;
  const duskDir = PRESETS.dusk.sunDir, dawnDir = PRESETS.dawn.sunDir;
  const sunAttr = (g) => {
    const pos = g.attributes.position, a = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      a[i * 3] = field.sunVis(x, y + 1, z, duskDir); a[i * 3 + 1] = field.sunVis(x, y + 1, z, dawnDir);
      a[i * 3 + 2] = Math.min(1, field.skyVis(x, y + 1, z) + 0.15);
    }
    g.setAttribute('aSun', new THREE.BufferAttribute(a, 3));
    return g;
  };

  // --- terrain ---
  const rockMat = makeRockMaterial(env);
  const fine = new THREE.Mesh(field.fineGeo, rockMat);
  const coarse = new THREE.Mesh(field.coarseGeo, rockMat);
  fine.receiveShadow = true; coarse.receiveShadow = false;
  scene.add(fine, coarse);

  // --- track ---
  const trackMat = makeTrackMaterial(env);
  const ribbon = new THREE.Mesh(sunAttr(buildRibbon(track)), trackMat);
  ribbon.receiveShadow = true;
  scene.add(ribbon);
  // Rail skin: pale panels with joints, scuffs from years of contact, an amber band low on the track side.
  const railRand = mulberry32(99);
  const railTex = canvasTex(256, 512, (g) => {
    g.fillStyle = '#8d9096'; g.fillRect(0, 0, 256, 512);
    g.fillStyle = '#b9bbbf'; g.fillRect(0, 0, 92, 512); // track-side faces
    g.fillStyle = '#d9892b'; g.fillRect(8, 0, 14, 512);
    g.fillStyle = '#23252a'; g.fillRect(0, 0, 8, 512);
    for (let i = 0; i < 4; i++) { g.fillStyle = '#17181b'; g.fillRect(0, i * 128, 256, 3); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, i * 128 + 3, 256, 2); }
    for (let i = 0; i < 8; i++) { g.fillStyle = '#3a3c41'; g.beginPath(); g.arc(110 + (i % 2) * 30, 20 + Math.floor(i / 2) * 128, 4, 0, 7); g.fill(); }
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(${railRand() < 0.6 ? '20,20,24' : '200,90,40'},${0.1 + railRand() * 0.35})`; g.lineWidth = 1 + railRand() * 3; const x = 24 + railRand() * 66, y = railRand() * 512; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (railRand() - 0.5) * 6, y + 20 + railRand() * 110); g.stroke(); }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(30,30,34,${railRand() * 0.25})`; g.fillRect(railRand() * 256, railRand() * 512, 1 + railRand() * 4, 1 + railRand() * 4); }
  });
  railTex.repeat.set(1 / 2.7, 0.25);
  const railMat = sunMasked(new THREE.MeshStandardMaterial({ map: railTex, roughness: 0.5, metalness: 0.45 }), env.u.uSunVis);
  const rails = new THREE.Mesh(buildRails(track), railMat);
  rails.castShadow = true; rails.receiveShadow = true;
  scene.add(rails);
  // Glowing strip along the inside top of each rail.
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
  world.stripMat = stripMat;
  scene.add(new THREE.Mesh(buildStrips(track), stripMat));

  // --- start line and gantry ---
  const checker = canvasTex(256, 32, (g) => {
    for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#101114' : '#eeeae0'; g.fillRect(x * 8, y * 8, 8, 8); }
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2, 2.6), new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
  placeOnTrack(line, track, 0, 0, 0.03); line.rotateX(-Math.PI / 2);
  scene.add(line);
  scene.add(buildGantry(track, env, world));

  // --- lamps: posts along both rails with a glow sprite on each ---
  buildLamps(scene, track, env, world);

  // --- boost pads ---
  const padTex = canvasTex(128, 256, (g) => {
    g.clearRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(40,220,255,0.07)'; g.fillRect(0, 0, 128, 256);
    g.strokeStyle = 'rgba(190,250,255,1)'; g.lineWidth = 15; g.lineJoin = 'miter';
    for (let y = 0; y < 4; y++) { g.beginPath(); g.moveTo(16, 60 + y * 64); g.lineTo(64, 14 + y * 64); g.lineTo(112, 60 + y * 64); g.stroke(); }
    g.strokeStyle = 'rgba(120,240,255,0.9)'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 250);
  });
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(0.5, 0.95, 1.25), polygonOffset: true, polygonOffsetFactor: -3 });
  world.padTex = padTex;
  for (const p of course.pads) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 13), padMat);
    placeOnTrack(m, track, p.s + 6.5, p.d, 0.05); m.rotateX(-Math.PI / 2);
    scene.add(m); world.pads.push(m);
  }

  // --- arc gates ---
  const gateMat0 = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: env.u.uTime, uPower: { value: 1 }, uSeed: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime, uPower, uSeed; varying vec2 vUv; ${NOISE}
void main(){ float r = length(vUv); float a = atan(vUv.y, vUv.x);
  float ring = 1.0 - smoothstep(0.0, 0.035, abs(r - 0.8));
  float halo = (1.0 - smoothstep(0.0, 0.22, abs(r - 0.8))) * 0.16;
  float seg = smoothstep(0.2, 0.6, sin(a * 6.0 + uTime * 2.2 + uSeed));
  float inner = (1.0 - smoothstep(0.0, 0.02, abs(r - 0.68))) * seg;
  float n = fbm(vec2(a * 5.0 + uSeed, uTime * 5.0));
  float spark = pow(smoothstep(0.55, 0.8, n), 2.0) * (1.0 - smoothstep(0.0, 0.12, abs(r - 0.8)));
  float flick = 0.85 + 0.15 * sin(uTime * 31.0 + uSeed * 9.0);
  vec3 col = vec3(1.0, 0.7, 0.22) * (ring * 2.4 + halo + inner * 1.2) + vec3(1.0, 0.95, 0.8) * spark * 2.0;
  gl_FragColor = vec4(col * flick * uPower, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mastGeo = new THREE.CylinderGeometry(0.1, 0.22, 9, 8); mastGeo.translate(0, 4.5, 0);
  const mastMat = sunMasked(new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.8 }), env.u.uSunVis);
  course.gates.forEach((g, n) => {
    const mat = gateMat0.clone();
    mat.uniforms.uTime = env.u.uTime; mat.uniforms.uSeed.value = n * 3.7;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 11.6), mat);
    placeOnTrack(m, track, g.s, g.d, 4.3);
    scene.add(m);
    for (const sd of [-1, 1]) {
      const mast = new THREE.Mesh(mastGeo, mastMat);
      placeOnTrack(mast, track, g.s, g.d + sd * 5.4, 0); mast.castShadow = true;
      scene.add(mast);
    }
    world.gates.push({ mesh: m, mat, cool: 0 });
  });

  // --- turbines ---
  buildTurbines(scene, track, field, env, world);
  // --- rock arch and bridge ---
  scene.add(buildArch(track, rockMat));
  scene.add(buildBridge(track, field, env));
  // Work lights strung under the arch, so the tunnel is a lit room rather than a black hole at night.
  {
    const [a0, a1] = track.sections.arch, bars = [], wires = [];
    for (let s = a0 * track.length + 10; s < a1 * track.length - 6; s += 15) {
      track.frame(s, _f);
      const basis = new THREE.Matrix4().makeBasis(_f.R, new THREE.Vector3(0, 1, 0), new THREE.Vector3().crossVectors(_f.R, new THREE.Vector3(0, 1, 0)));
      for (const sd of [-1, 1]) {
        const bar = new THREE.BoxGeometry(5.5, 0.14, 0.22); bar.translate(sd * 5.2, 9.5, 0); bar.applyMatrix4(basis); bar.translate(_f.pos.x, _f.pos.y, _f.pos.z); bars.push(bar);
        for (const o of [-2.4, 2.4]) { const w = new THREE.BoxGeometry(0.04, 14, 0.04); w.translate(sd * 5.2 + o, 16.6, 0); w.applyMatrix4(basis); w.translate(_f.pos.x, _f.pos.y, _f.pos.z); wires.push(w); }
      }
    }
    world.archLightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    scene.add(new THREE.Mesh(mergeGeometries(bars), world.archLightMat));
    scene.add(new THREE.Mesh(mergeGeometries(wires), new THREE.MeshBasicMaterial({ color: 0x0c0c0e })));
  }
  // --- corner boards ---
  buildChevrons(scene, track, env, world);
  // --- boulders on the canyon floor ---
  buildBoulders(scene, track, field, env);

  world.gateHit = (n) => { world.gates[n].cool = 1; };
  world.update = (t, dt) => {
    const p = env.preset;
    world.padTex.offset.y = -(t * 1.6) % 1;
    for (const g of world.gates) {
      g.cool = Math.max(0, g.cool - dt * 0.6);
      g.mat.uniforms.uPower.value = (1 - g.cool * 0.85) * (0.75 + p.night * 0.5) + (g.cool > 0.9 ? 0.7 : 0);
    }
    world.updateTurbines(t, p.spin);
    const lampI = 0.55 + p.night * 1.6;
    world.stripMat.color.setRGB(1.0 * lampI, 0.62 * lampI, 0.24 * lampI);
    world.lampMat.color.setRGB(2.2 * lampI, 1.4 * lampI, 0.6 * lampI);
    world.lampMat.opacity = 0.5 + p.night * 0.5;
    world.beaconMat.opacity = (Math.sin(t * 2.4) > 0.55 ? 1 : 0.04) * (0.5 + p.night * 0.5);
    world.chevMat.color.setScalar(0.7 + p.night * 1.5);
    world.archLightMat.color.setRGB(1.5 + p.night * 1.6, 0.95 + p.night * 1.0, 0.45 + p.night * 0.5);
    world.gantryMat.color.setRGB(1.3 + p.night, 0.85 + p.night * 0.6, 0.4 + p.night * 0.3);
  };
  return world;
}

function buildRibbon(track) {
  const N = track.N, w = HALF_WIDTH + 0.7, skirt = 3.4;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const j = i % N;
    const p = track.P[j], r = track.R[j], u = track.U[j];
    const v = (i / N) * TILES;
    const add = (d, h, uu) => { pos.push(p.x + r.x * d + u.x * h, p.y + r.y * d + u.y * h, p.z + r.z * d + u.z * h); uv.push(uu, v); };
    add(-w, -skirt, 0.03); add(-w, 0, 0.005); add(-w, 0, 0); add(w, 0, 1); add(w, 0, 0.995); add(w, -skirt, 0.97);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 6, b = (i + 1) * 6;
    for (const q of [0, 2, 4]) idx.push(a + q, a + q + 1, b + q, a + q + 1, b + q + 1, b + q);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Rail: a low barrier with a sloped inner face.
function sweep(track, prof, side, uvScale = 4) {
  const N = track.N, pos = [], idx = [], uv = [];
  const k = prof.length;
  for (let i = 0; i <= N; i++) {
    const j = i % N;
    const p = track.P[j], r = track.R[j], u = track.U[j];
    let acc = 0;
    for (let q = 0; q < k; q++) {
      const [o, h] = prof[q];
      if (q) acc += Math.hypot(o - prof[q - 1][0], h - prof[q - 1][1]);
      const d = side * (HALF_WIDTH + o);
      pos.push(p.x + r.x * d + u.x * h, p.y + r.y * d + u.y * h, p.z + r.z * d + u.z * h);
      uv.push(acc, (i * track.ds) / uvScale);
    }
  }
  for (let i = 0; i < N; i++) for (let q = 0; q < k - 1; q++) {
    const a = i * k + q, b = (i + 1) * k + q;
    if (side > 0) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function buildRails(track) {
  // Doubled points give hard edges between the faces.
  const prof = [[-0.05, 0], [0.12, 0.62], [0.12, 0.62], [0.2, 0.95], [0.2, 0.95], [0.62, 0.95], [0.62, 0.95], [0.7, 0], [0.7, 0], [0.7, -0.6]];
  const g = mergeGeometries([sweep(track, prof, -1), sweep(track, prof, 1)]);
  g.computeVertexNormals();
  return g;
}
function buildStrips(track) {
  const prof = [[0.115, 0.66], [0.185, 0.9]];
  const a = sweep(track, prof.map(([o, h]) => [o - 0.012, h]), -1), b = sweep(track, prof.map(([o, h]) => [o - 0.012, h]), 1);
  return mergeGeometries([a, b]);
}

function buildGantry(track, env, world) {
  const g = new THREE.Group();
  const mat = sunMasked(new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.5, metalness: 0.7 }), env.u.uSunVis);
  const W = HALF_WIDTH + 2.2, H = 9.5;
  for (const sd of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, 0.9), mat); leg.position.set(sd * W, H / 2 - 0.5, 0); g.add(leg);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4.6, 0.35), mat); brace.position.set(sd * (W - 1.5), H - 1.9, 0); brace.rotation.z = sd * 0.75; g.add(brace);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 0.9, 1.5, 1.1), mat); beam.position.set(0, H, 0); g.add(beam);
  const beam2 = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 0.9, 0.25, 1.5), mat); beam2.position.set(0, H - 1.0, 0); g.add(beam2);
  // Sign face: name of the cup, lit.
  const sign = canvasTex(1024, 96, (c) => {
    c.fillStyle = '#0a0b0e'; c.fillRect(0, 0, 1024, 96);
    c.fillStyle = '#ffd9a0'; c.font = 'italic 700 62px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('S T O R M V A N E   C U P', 512, 50);
    c.fillStyle = '#ff8a2a'; c.fillRect(0, 0, 1024, 6); c.fillRect(0, 90, 1024, 6);
  }, { repeat: false });
  world.gantryMat = new THREE.MeshBasicMaterial({ map: sign });
  for (const zz of [-0.56, 0.56]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 1, 1.25), world.gantryMat);
    face.position.set(0, H, zz); if (zz < 0) face.rotation.y = Math.PI; g.add(face);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  placeOnTrack(g, track, 0, 0, 0);
  return g;
}

function buildLamps(scene, track, env, world) {
  const postGeo = new THREE.CylinderGeometry(0.07, 0.11, 3.6, 6); postGeo.translate(0, 1.8, 0);
  const headGeo = new THREE.BoxGeometry(0.9, 0.16, 0.34); headGeo.translate(-0.3, 3.62, 0);
  const geo = mergeGeometries([postGeo, headGeo]);
  const mat = sunMasked(new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.5, metalness: 0.7 }), env.u.uSunVis);
  const n = TILES * 2;
  const inst = new THREE.InstancedMesh(geo, mat, n);
  const pts = new Float32Array(n * 3);
  let k = 0;
  for (let i = 0; i < TILES; i++) for (const sd of [-1, 1]) {
    const s = (i / TILES) * track.length;
    track.frame(s, _f);
    _p.copy(_f.pos).addScaledVector(_f.R, sd * (HALF_WIDTH + 0.42)).addScaledVector(_f.U, 0.9);
    // Head points inward: local -X toward the track centre.
    const rx = _f.R.clone().multiplyScalar(sd);
    _m.makeBasis(rx, _f.U, new THREE.Vector3().crossVectors(rx, _f.U));
    _m.setPosition(_p);
    inst.setMatrixAt(k, _m);
    _p.addScaledVector(_f.U, 3.5).addScaledVector(rx, -0.45);
    pts[k * 3] = _p.x; pts[k * 3 + 1] = _p.y; pts[k * 3 + 2] = _p.z;
    k++;
  }
  inst.castShadow = false;
  scene.add(inst);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  world.lampMat = new THREE.PointsMaterial({ map: glowTex(), size: 1.7, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffffff });
  const lampPts = new THREE.Points(pg, world.lampMat);
  lampPts.frustumCulled = false;
  scene.add(lampPts);
}

// --- turbines -------------------------------------------------------------------
function bladeGeometry(len) {
  const secs = 14, ring = 10, pos = [], col = [], idx = [];
  for (let i = 0; i <= secs; i++) {
    const t = i / secs, r = 1.6 + t * len;
    const chord = t < 0.16 ? 1.3 + (4.4 - 1.3) * (t / 0.16) : 4.4 - (4.4 - 0.7) * Math.pow((t - 0.16) / 0.84, 0.85);
    const thick = t < 0.1 ? 1.2 : Math.max(0.12, 1.2 - (t - 0.1) * 3.2) * (t < 0.3 ? 1 : 0.55);
    const twist = 0.5 * (1 - t) * (1 - t);
    const red = (t > 0.8 && t < 0.88) || t > 0.955;
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      // Teardrop section: rounder at the leading edge.
      let x = Math.cos(a) * chord * 0.5 - chord * 0.18, z = Math.sin(a) * thick * 0.5 * (0.55 + 0.45 * Math.cos(a) * 0.5 + 0.25);
      const xr = x * Math.cos(twist) - z * Math.sin(twist), zr = x * Math.sin(twist) + z * Math.cos(twist);
      pos.push(xr, r, zr);
      if (red) col.push(0.75, 0.1, 0.07); else col.push(0.86, 0.85, 0.82);
    }
  }
  for (let i = 0; i < secs; i++) for (let j = 0; j < ring; j++) {
    const a = i * ring + j, b = i * ring + ((j + 1) % ring), c = a + ring, d = b + ring;
    idx.push(a, b, c, b, d, c);
  }
  const tip = pos.length / 3; pos.push(0, 1.6 + len + 0.4, 0); col.push(0.75, 0.1, 0.07);
  for (let j = 0; j < ring; j++) idx.push(secs * ring + j, secs * ring + ((j + 1) % ring), tip);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function withColor(g, r, gg, b) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g.index ? g : g;
}

function buildTurbines(scene, track, field, env, world) {
  const BL = 52;
  const blade = bladeGeometry(BL);
  const parts = [];
  for (let b = 0; b < 3; b++) { const g = blade.clone(); g.rotateZ((b * Math.PI * 2) / 3); parts.push(g); }
  const hub = new THREE.SphereGeometry(2.3, 16, 10); hub.scale(1, 1, 1.5); hub.translate(0, 0, 0.6);
  parts.push(withColor(hub.toNonIndexed ? hub : hub, 0.86, 0.85, 0.82));
  const rotorGeo = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  rotorGeo.computeVertexNormals();
  const towerGeo = new THREE.CylinderGeometry(1.5, 3.3, 1, 20, 1, true); towerGeo.translate(0, 0.5, 0);
  const nac = new THREE.CapsuleGeometry(2.3, 7.5, 6, 14); nac.rotateX(Math.PI / 2); nac.translate(0, 0, -3.4);
  const white = sunMasked(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05, vertexColors: true, fog: false }), env.u.uSunFar);
  // Tower skin: section seams, a door and red aviation bands low down give the masts some scale.
  const towerTex = canvasTex(256, 1024, (g) => {
    g.fillStyle = '#d8d5cd'; g.fillRect(0, 0, 256, 1024);
    const grad = g.createLinearGradient(0, 0, 0, 1024); grad.addColorStop(0, 'rgba(255,255,255,0.12)'); grad.addColorStop(1, 'rgba(60,50,45,0.28)'); g.fillStyle = grad; g.fillRect(0, 0, 256, 1024);
    for (let i = 1; i < 9; i++) { g.fillStyle = 'rgba(40,40,44,0.5)'; g.fillRect(0, i * 114, 256, 3); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, i * 114 + 3, 256, 2); }
    g.fillStyle = '#b6392a'; g.fillRect(0, 830, 256, 46); g.fillRect(0, 920, 256, 46);
    g.fillStyle = '#3a3c42'; g.fillRect(118, 984, 20, 40);
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(70,60,55,${Math.random() * 0 + 0.08})`; g.fillRect((i * 37) % 256, 300 + ((i * 113) % 700), 3, 40 + ((i * 29) % 120)); }
  }, { repeat: false });
  const towerMat = sunMasked(new THREE.MeshStandardMaterial({ map: towerTex, roughness: 0.6, metalness: 0.05, fog: false }), env.u.uSunFar);

  const rand = mulberry32(99);
  const spots = [];
  // Hand-placed giants whose blades sweep over the track.
  const hero = [[0.085, 1, 34, 78], [0.215, -1, 36, 84], [0.345, 1, 32, 80], [0.495, -1, 36, 82], [0.585, 1, 34, 70], [0.655, -1, 38, 72], [0.875, 1, 40, 86], [0.955, -1, 34, 80]];
  for (const [f, side, off, H] of hero) {
    track.frame(f * track.length, _f);
    const p = _f.pos.clone().addScaledVector(_f.R, side * off);
    const yaw = Math.atan2(_f.T.x, _f.T.z);
    spots.push({ p, H, yaw, base: field.heightAt(p.x, p.z), speed: 0.45 + rand() * 0.2, phase: rand() * 6.28 });
  }
  // The field on the mesa and along the rims.
  for (let n = 0; n < 900 && spots.length < 46; n++) {
    const s = rand() * track.length, side = rand() < 0.5 ? -1 : 1, off = 70 + rand() * 330;
    const p = track.point(s, side * off, 0, new THREE.Vector3());
    if (field.distToTrack(p.x, p.z) < 64) continue;
    if (spots.some((q) => q.p.distanceTo(p) < 120)) continue;
    const base = field.heightAt(p.x, p.z);
    if (base < 50 || base > 150) continue; // rims and plateau only
    spots.push({ p, H: 95 + rand() * 35, yaw: 0.9 + (rand() - 0.5) * 0.25, base, speed: 0.4 + rand() * 0.25, phase: rand() * 6.28 });
  }
  const n = spots.length;
  const towers = new THREE.InstancedMesh(towerGeo, towerMat, n);
  const nacs = new THREE.InstancedMesh(nac, towerMat, n);
  const rotors = new THREE.InstancedMesh(rotorGeo, white, n);
  const beacons = new Float32Array(n * 3);
  const up = new THREE.Vector3(0, 1, 0);
  spots.forEach((t, i) => {
    const qy = new THREE.Quaternion().setFromAxisAngle(up, t.yaw);
    _m.compose(_p.set(t.p.x, t.base - 3, t.p.z), qy, _s.set(1, t.H + 3, 1)); towers.setMatrixAt(i, _m);
    _m.compose(_p.set(t.p.x, t.base + t.H + 1.6, t.p.z), qy, _s.set(1, 1, 1)); nacs.setMatrixAt(i, _m);
    t.hub = new THREE.Vector3(0, 0, 3.2).applyQuaternion(qy).add(new THREE.Vector3(t.p.x, t.base + t.H + 1.6, t.p.z));
    t.q = qy;
    beacons[i * 3] = t.p.x; beacons[i * 3 + 1] = t.base + t.H + 4.6; beacons[i * 3 + 2] = t.p.z;
  });
  for (const m of [towers, nacs, rotors]) { m.frustumCulled = false; scene.add(m); }
  rotors.castShadow = true; towers.castShadow = true;
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(beacons, 3));
  world.beaconMat = new THREE.PointsMaterial({ map: glowTex(), size: 16, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(3.0, 0.25, 0.12), fog: false });
  const bp = new THREE.Points(bg, world.beaconMat); bp.frustumCulled = false; scene.add(bp);
  const qz = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1);
  world.turbines = spots;
  world.updateTurbines = (time, spin) => {
    spots.forEach((t, i) => {
      qz.setFromAxisAngle(zAxis, t.phase + time * t.speed * spin);
      _q.copy(t.q).multiply(qz);
      _m.compose(t.hub, _q, one); rotors.setMatrixAt(i, _m);
    });
    rotors.instanceMatrix.needsUpdate = true;
  };
  world.updateTurbines(0, 1);
}

// --- the rock arch: a roof over the slot through the ridge -------------------------
function buildArch(track, rockMat) {
  const [f0, f1] = track.sections.arch;
  const i0 = Math.floor(f0 * track.N), i1 = Math.floor(f1 * track.N);
  const seg = 18, pos = [], sun = [], idx = [];
  const rows = [];
  for (let i = i0; i <= i1; i += 2) rows.push(i);
  rows.forEach((i, ri) => {
    const p = track.P[i], r = track.R[i], t = track.T[i];
    const endT = Math.min(ri, rows.length - 1 - ri) / 6; // flare the mouth
    const flare = 1 + 0.35 * Math.max(0, 1 - endT);
    for (const shell of [0, 1]) for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI;
      const nz = fbm(p.x * 0.05 + j * 0.7, p.z * 0.05 + shell * 9, 3, 61);
      const rad = shell ? 74 : (23 + nz * 5) * flare;
      const hgt = shell ? 70 : (25 + nz * 6) * flare;
      const lx = Math.cos(a) * (shell ? rad : rad * 1.25), ly = Math.sin(a) * hgt - (shell ? 0 : 2);
      const jit = shell ? 0 : nz * 2.5;
      pos.push(p.x + r.x * lx + t.x * jit, p.y + ly + (shell ? 8 : 0), p.z + r.z * lx + t.z * jit);
      const dark = shell ? 1 : 0.1 + 0.5 * Math.max(0, 1 - endT);
      sun.push(shell ? 1 : 0, shell ? 1 : 0, shell ? 0.9 : dark);
    }
  });
  const k = (seg + 1) * 2;
  for (let ri = 0; ri < rows.length - 1; ri++) for (let j = 0; j < seg; j++) {
    const a = ri * k + j, b = a + 1, c = a + k, d = c + 1;
    idx.push(a, b, c, b, d, c); // inner faces look down
    const a2 = a + seg + 1, b2 = a2 + 1, c2 = a2 + k, d2 = c2 + 1;
    idx.push(a2, c2, b2, b2, c2, d2); // outer faces look up
  }
  // Mouths: join inner and outer shells at both ends.
  for (const ri of [0, rows.length - 1]) for (let j = 0; j < seg; j++) {
    const a = ri * k + j, b = a + 1, c = a + seg + 1, d = c + 1;
    if (ri === 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSun', new THREE.Float32BufferAttribute(sun, 3));
  g.setAttribute('aLamp', new THREE.Float32BufferAttribute(sun.filter((_, i) => i % 3 === 0).map((v) => (v ? 0 : 1.1)), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, rockMat);
  return m;
}

// --- the bridge: piers and a girder under the deck, a truss rail above -------------
function buildBridge(track, field, env) {
  const grp = new THREE.Group();
  const [f0, f1] = track.sections.bridge;
  const mat = sunMasked(new THREE.MeshStandardMaterial({ color: 0x3b3e45, roughness: 0.55, metalness: 0.6 }), env.u.uSunVis);
  const conc = sunMasked(new THREE.MeshStandardMaterial({ color: 0x77706a, roughness: 0.9 }), env.u.uSunVis);
  const L = track.length;
  const parts = [], piers = [], bars = [];
  for (let s = f0 * L; s <= f1 * L; s += 6) {
    track.frame(s, _f);
    const basis = new THREE.Matrix4().makeBasis(_f.R, new THREE.Vector3(0, 1, 0), new THREE.Vector3().crossVectors(_f.R, new THREE.Vector3(0, 1, 0)));
    const n = Math.round((s - f0 * L) / 6);
    for (const sd of [-1, 1]) {
      // Upright and diagonal of the side truss.
      const up = new THREE.BoxGeometry(0.3, 5.2, 0.3); up.translate(sd * (HALF_WIDTH + 1.4), 2.6, 0);
      up.applyMatrix4(basis); up.translate(_f.pos.x, _f.pos.y, _f.pos.z); parts.push(up);
      const dg = new THREE.BoxGeometry(0.22, 7.9, 0.22); dg.rotateX(n % 2 ? 0.86 : -0.86); dg.translate(sd * (HALF_WIDTH + 1.4), 2.6, 3);
      dg.applyMatrix4(basis); dg.translate(_f.pos.x, _f.pos.y, _f.pos.z); parts.push(dg);
      const top = new THREE.BoxGeometry(0.4, 0.4, 6.2); top.translate(sd * (HALF_WIDTH + 1.4), 5.2, 3);
      top.applyMatrix4(basis); top.translate(_f.pos.x, _f.pos.y, _f.pos.z); parts.push(top);
    }
    if (n % 2 === 0) {
      // Portal frame overhead with a light bar under it.
      const beam = new THREE.BoxGeometry(HALF_WIDTH * 2 + 3.2, 0.5, 0.5); beam.translate(0, 5.45, 0);
      beam.applyMatrix4(basis); beam.translate(_f.pos.x, _f.pos.y, _f.pos.z); parts.push(beam);
      const bar = new THREE.BoxGeometry(HALF_WIDTH * 1.5, 0.1, 0.16); bar.translate(0, 5.14, 0);
      bar.applyMatrix4(basis); bar.translate(_f.pos.x, _f.pos.y, _f.pos.z); bars.push(bar);
    }
    const gird = new THREE.BoxGeometry(HALF_WIDTH * 2 + 3.4, 2.6, 6.2); gird.translate(0, -2.2, 3);
    gird.applyMatrix4(basis); gird.translate(_f.pos.x, _f.pos.y, _f.pos.z); parts.push(gird);
    if (n % 6 === 3) {
      const ground = field.heightAt(_f.pos.x, _f.pos.z);
      const h = _f.pos.y - 3 - ground + 6;
      if (h > 8) {
        const pier = new THREE.BoxGeometry(HALF_WIDTH * 1.5, h, 4.5); pier.translate(0, -3 - h / 2, 0);
        pier.applyMatrix4(basis); pier.translate(_f.pos.x, _f.pos.y, _f.pos.z); piers.push(pier);
      }
    }
  }
  const steel = new THREE.Mesh(mergeGeometries(parts), mat); steel.castShadow = true; steel.receiveShadow = true;
  grp.add(steel);
  if (piers.length) grp.add(new THREE.Mesh(mergeGeometries(piers), conc));
  grp.add(new THREE.Mesh(mergeGeometries(bars), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.7) })));
  return grp;
}

// --- arrow boards on the outside of corners ---------------------------------------
function buildChevrons(scene, track, env, world) {
  const tex = canvasTex(128, 64, (g) => {
    g.fillStyle = '#0b0c0f'; g.fillRect(0, 0, 128, 64);
    g.strokeStyle = '#ffb030'; g.lineWidth = 13;
    for (const x of [22, 62]) { g.beginPath(); g.moveTo(x, 8); g.lineTo(x + 28, 32); g.lineTo(x, 56); g.stroke(); }
  }, { repeat: false });
  world.chevMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  const geoR = new THREE.PlaneGeometry(3.4, 1.7);
  const geoL = geoR.clone(); geoL.scale(-1, 1, 1);
  const list = [];
  for (let s = 0; s < track.length; s += 15) {
    const k = track.kappaAt(s);
    if (Math.abs(k) < 0.0052) continue;
    list.push({ s, right: k > 0 });
  }
  for (const [geo, right] of [[geoR, true], [geoL, false]]) {
    const items = list.filter((c) => c.right === right);
    const inst = new THREE.InstancedMesh(geo, world.chevMat, items.length);
    items.forEach((c, i) => {
      track.frame(c.s, _f);
      const side = right ? -1 : 1; // boards stand on the outside of the bend
      _p.copy(_f.pos).addScaledVector(_f.R, side * (HALF_WIDTH + 2.4)).addScaledVector(_f.U, 2.6);
      // Face back along the track toward oncoming skiffs, angled in a little.
      const zdir = _f.T.clone().negate().addScaledVector(_f.R, -side * 0.45).normalize();
      const xdir = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), zdir).normalize();
      _m.makeBasis(xdir, new THREE.Vector3().crossVectors(zdir, xdir), zdir); _m.setPosition(_p);
      inst.setMatrixAt(i, _m);
    });
    inst.frustumCulled = false;
    scene.add(inst);
  }
}

function buildBoulders(scene, track, field, env) {
  const rand = mulberry32(313);
  let base = new THREE.IcosahedronGeometry(1, 3);
  base.deleteAttribute('uv'); base.deleteAttribute('normal');
  base = mergeVertices(base);
  const pos = base.attributes.position;
  const bcol = [];
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    const n = 1 + fbm(_p.x * 1.7 + 3, _p.y * 1.7 + _p.z * 1.3, 3, 71) * 0.45;
    const fine = fbm(_p.x * 6 + 1, _p.y * 9 + _p.z * 6, 3, 17);
    const band = 0.72 + 0.3 * fbm(_p.y * 7, 0.5, 2, 5) + fine * 0.25;
    bcol.push(band, band * 0.93, band * 0.88);
    const nn = n + fine * 0.06;
    pos.setXYZ(i, _p.x * nn, _p.y * nn * 0.75, _p.z * nn);
  }
  base.setAttribute('color', new THREE.Float32BufferAttribute(bcol, 3));
  base.computeVertexNormals();
  const mat = sunMasked(new THREE.MeshStandardMaterial({ color: 0xa2553a, roughness: 0.95, vertexColors: true }), env.u.uSunVis);
  const items = [];
  for (let n = 0; n < 3000 && items.length < 420; n++) {
    const s = rand() * track.length, side = rand() < 0.5 ? -1 : 1, off = HALF_WIDTH + 2.5 + rand() * 16;
    const p = track.point(s, side * off, 0, new THREE.Vector3());
    const y = field.height(p.x, p.z);
    track.frame(s, _f);
    if (Math.abs(y - _f.pos.y) > 9 || y < _f.pos.y - 6) continue;
    items.push({ p: p.setY(y), sc: 0.5 + rand() * rand() * 3.2, r: rand() * 6.28 });
  }
  const inst = new THREE.InstancedMesh(base, mat, items.length);
  items.forEach((b, i) => {
    _q.setFromEuler(new THREE.Euler(b.r * 0.3, b.r, b.r * 0.2));
    _m.compose(_p.copy(b.p).setY(b.p.y + b.sc * 0.15), _q, _s.set(b.sc, b.sc * 0.8, b.sc));
    inst.setMatrixAt(i, _m);
  });
  inst.castShadow = true; inst.receiveShadow = true;
  scene.add(inst);
}
