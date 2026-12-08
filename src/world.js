// Builds everything you can see that is not a skiff: terrain, track, pads, gates, turbines.
import * as THREE from 'three';
import { HALF_WIDTH, makeFrame } from './track.js';
import { buildHeightField, buildTerrainGeometry } from './terrain.js';
import { mulberry32 } from './rng.js';

export function buildWorld(scene, track, course) {
  const world = { track, turbines: [], gates: [], pads: [], update() {} };
  const field = buildHeightField(track);
  world.field = field;

  // --- terrain ---
  const tg = buildTerrainGeometry(field);
  const terrainMat = new THREE.MeshStandardMaterial({ color: 0x9a5a3c, roughness: 0.95, flatShading: false });
  const terrain = new THREE.Mesh(tg, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);
  world.terrain = terrain;

  // --- track ribbon ---
  const trackMesh = new THREE.Mesh(buildRibbon(track), new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.7, metalness: 0.2 }));
  trackMesh.receiveShadow = true;
  scene.add(trackMesh);
  world.trackMesh = trackMesh;
  const rails = new THREE.Mesh(buildRails(track), new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.5, metalness: 0.6 }));
  scene.add(rails);
  world.rails = rails;

  // --- start line ---
  const f = makeFrame();
  track.frame(0, f);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2, 2.4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  placeOnTrack(line, track, 0, 0, 0.06);
  line.rotateX(-Math.PI / 2);
  scene.add(line);

  // --- pads ---
  const padGeo = new THREE.PlaneGeometry(6.4, 12);
  const padMat = new THREE.MeshBasicMaterial({ color: 0x3cf0ff, transparent: true, opacity: 0.85 });
  for (const p of course.pads) {
    const m = new THREE.Mesh(padGeo, padMat);
    placeOnTrack(m, track, p.s + 6, p.d, 0.07);
    m.rotateX(-Math.PI / 2);
    scene.add(m);
    world.pads.push(m);
  }
  // --- arc gates ---
  const gateGeo = new THREE.TorusGeometry(4.4, 0.28, 8, 40);
  for (const g of course.gates) {
    const m = new THREE.Mesh(gateGeo, new THREE.MeshBasicMaterial({ color: 0xffd34a }));
    placeOnTrack(m, track, g.s, g.d, 3.4);
    scene.add(m);
    world.gates.push(m);
  }

  // --- turbines (grey-box) ---
  const rand = mulberry32(99);
  const towerGeo = new THREE.CylinderGeometry(2.2, 4.2, 120, 12);
  towerGeo.translate(0, 60, 0);
  const bladeGeo = new THREE.BoxGeometry(3.2, 58, 0.8);
  bladeGeo.translate(0, 29, 0);
  const tMat = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.6 });
  const spots = [];
  for (let n = 0; n < 400 && spots.length < 34; n++) {
    const s = rand() * track.length;
    const side = rand() < 0.5 ? -1 : 1;
    const off = 55 + rand() * 170;
    const p = track.point(s, side * off, 0, new THREE.Vector3());
    if (field.distToTrack(p.x, p.z) < 48) continue;
    if (spots.some((q) => q.distanceTo(p) < 90)) continue;
    spots.push(p);
    const g = new THREE.Group();
    const y = field.heightAt(p.x, p.z);
    g.position.set(p.x, y - 2, p.z);
    g.add(new THREE.Mesh(towerGeo, tMat));
    const hub = new THREE.Group();
    hub.position.set(0, 120, 5);
    for (let b = 0; b < 3; b++) {
      const bl = new THREE.Mesh(bladeGeo, tMat);
      bl.rotation.z = (b * Math.PI * 2) / 3;
      hub.add(bl);
    }
    g.add(hub);
    g.rotation.y = 0.6 + rand() * 0.3;
    scene.add(g);
    world.turbines.push({ group: g, hub, speed: 0.5 + rand() * 0.4, phase: rand() * 6.28 });
  }

  world.update = (t, dt, env) => {
    const spin = env ? env.spin : 1;
    for (const tb of world.turbines) tb.hub.rotation.z = tb.phase + t * tb.speed * spin;
    for (const g of world.gates) g.rotation.z = t * 0.6;
  };
  return world;
}

const _f = makeFrame();
export function placeOnTrack(obj, track, s, d, h) {
  track.frame(s, _f);
  obj.position.copy(_f.pos).addScaledVector(_f.R, d).addScaledVector(_f.U, h);
  const m = new THREE.Matrix4().makeBasis(_f.R, _f.U, _f.T.clone().negate());
  obj.quaternion.setFromRotationMatrix(m);
}

function buildRibbon(track) {
  const N = track.N, w = HALF_WIDTH + 0.7, skirt = 3.2;
  // Cross-section: skirt-left-bottom, left edge, right edge, skirt-right-bottom.
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const j = i % N;
    const p = track.P[j], r = track.R[j], u = track.U[j];
    const v = (i * track.ds) / 12;
    const add = (d, h, uu) => {
      pos.push(p.x + r.x * d + u.x * h, p.y + r.y * d + u.y * h, p.z + r.z * d + u.z * h);
      uv.push(uu, v);
    };
    add(-w, -skirt, -0.15); add(-w, 0, 0); add(-w, 0, 0); add(w, 0, 1); add(w, 0, 1); add(w, -skirt, 1.15);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 6, b = (i + 1) * 6;
    for (const q of [0, 2, 4]) {
      idx.push(a + q, a + q + 1, b + q, a + q + 1, b + q + 1, b + q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildRails(track) {
  const N = track.N, pos = [], idx = [], uv = [];
  const prof = [[0, 0], [0, 0.9], [0.5, 0.9], [0.5, 0]]; // outward offset, height
  for (const side of [-1, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const j = i % N;
      const p = track.P[j], r = track.R[j], u = track.U[j];
      for (const [o, h] of prof) {
        const d = side * (HALF_WIDTH + o);
        pos.push(p.x + r.x * d + u.x * h, p.y + r.y * d + u.y * h, p.z + r.z * d + u.z * h);
        uv.push(o + h, (i * track.ds) / 4);
      }
    }
    for (let i = 0; i < N; i++) {
      for (let q = 0; q < 3; q++) {
        const a = base + i * 4 + q, b = base + (i + 1) * 4 + q;
        if (side > 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
        else idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
