// Canyon terrain: a height field carved along the track. Near the line it follows the
// (banked) track surface; further out it rises to the mesa plateau.
import * as THREE from 'three';
import { fbm, smoothstep, clamp } from './rng.js';
import { HALF_WIDTH } from './track.js';

export const CELL = 5;
const MARGIN = 520;

export function buildHeightField(track) {
  const bb = new THREE.Box3().setFromPoints(track.P);
  const x0 = Math.floor((bb.min.x - MARGIN) / CELL) * CELL;
  const z0 = Math.floor((bb.min.z - MARGIN) / CELL) * CELL;
  const nx = Math.ceil((bb.max.x + MARGIN - x0) / CELL) + 1;
  const nz = Math.ceil((bb.max.z + MARGIN - z0) / CELL) + 1;
  const d2 = new Float32Array(nx * nz).fill(1e12);
  const near = new Int32Array(nx * nz).fill(-1);
  const R = Math.ceil(90 / CELL);
  for (let i = 0; i < track.N; i++) {
    const p = track.P[i];
    const cx = Math.round((p.x - x0) / CELL), cz = Math.round((p.z - z0) / CELL);
    for (let gz = Math.max(0, cz - R); gz <= Math.min(nz - 1, cz + R); gz++) {
      for (let gx = Math.max(0, cx - R); gx <= Math.min(nx - 1, cx + R); gx++) {
        const dx = x0 + gx * CELL - p.x, dz = z0 + gz * CELL - p.z;
        const q = dx * dx + dz * dz, idx = gz * nx + gx;
        if (q < d2[idx]) { d2[idx] = q; near[idx] = i; }
      }
    }
  }

  // The side chasm the bridge crosses: a segment through the bridge midpoint, across the line.
  const bi = Math.floor(track.N * 0.82);
  const bp = track.P[bi], bt = track.T[bi];
  const perp = new THREE.Vector2(-bt.z, bt.x).normalize();
  const chA = new THREE.Vector2(bp.x, bp.z).addScaledVector(perp, -420);
  const chB = new THREE.Vector2(bp.x, bp.z).addScaledVector(perp, 170);
  const chasm = { a: chA, b: chB, floor: bp.y - 78, y: bp.y };
  // The ridge the rock arch goes through.
  const ai = Math.floor(track.N * 0.725);
  const ridge = { x: track.P[ai].x, z: track.P[ai].z, r: 190, h: 46 };

  const h = new Float32Array(nx * nz);
  const tmp = new THREE.Vector2();
  const plateau = (x, z) => {
    let p = 66 + fbm(x * 0.0035, z * 0.0035, 4, 7) * 26 + fbm(x * 0.021, z * 0.021, 3, 11) * 5;
    const rd = Math.hypot(x - ridge.x, z - ridge.z);
    p += ridge.h * (1 - smoothstep(ridge.r * 0.35, ridge.r, rd));
    return p;
  };
  const chasmDist = (x, z) => {
    const ab = tmp.subVectors(chasm.b, chasm.a);
    const t = clamp(((x - chasm.a.x) * ab.x + (z - chasm.a.y) * ab.y) / ab.lengthSq(), 0, 1);
    return Math.hypot(x - (chasm.a.x + ab.x * t), z - (chasm.a.y + ab.y * t));
  };
  const heightAtIdx = (x, z, idx) => {
    let y = plateau(x, z);
    const i = near[idx];
    if (i >= 0) {
      const dist = Math.sqrt(d2[idx]);
      const p = track.P[i], r = track.R[i];
      const lat = (x - p.x) * r.x + (z - p.z) * r.z;
      const floor = p.y + r.y * clamp(lat, -HALF_WIDTH - 4, HALF_WIDTH + 4) - 1.6
        + fbm(x * 0.05, z * 0.05, 2, 3) * 0.8;
      const run = 30 + 16 * fbm(x * 0.012, z * 0.012, 2, 5);
      let t = smoothstep(HALF_WIDTH + 3, HALF_WIDTH + 3 + run, dist);
      // Terraces: rock strata step the wall instead of one smooth slope.
      const steps = 4;
      const ts = (Math.floor(t * steps) + smoothstep(0.55, 1, (t * steps) % 1)) / steps;
      t = t * 0.35 + ts * 0.65;
      if (floor < y) y = floor + (y - floor) * t;
    }
    const cd = chasmDist(x, z);
    if (cd < 130) {
      const w = 34 + 10 * fbm(x * 0.02, z * 0.02, 2, 9);
      const ct = smoothstep(w, w + 50, cd);
      const cy = chasm.floor + fbm(x * 0.03, z * 0.03, 2, 13) * 4 + (y - chasm.floor) * ct;
      if (cy < y) y = cy;
    }
    return y;
  };
  for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) {
    const idx = gz * nx + gx;
    h[idx] = heightAtIdx(x0 + gx * CELL, z0 + gz * CELL, idx);
  }

  const field = { x0, z0, nx, nz, h, chasm, ridge };
  // Bilinear height lookup for placing scenery.
  field.heightAt = (x, z) => {
    const fx = clamp((x - x0) / CELL, 0, nx - 1.001), fz = clamp((z - z0) / CELL, 0, nz - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = h[iz * nx + ix], b = h[iz * nx + ix + 1], c = h[(iz + 1) * nx + ix], d = h[(iz + 1) * nx + ix + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };
  field.distToTrack = (x, z) => {
    const gx = clamp(Math.round((x - x0) / CELL), 0, nx - 1), gz = clamp(Math.round((z - z0) / CELL), 0, nz - 1);
    return Math.sqrt(d2[gz * nx + gx]);
  };
  return field;
}

export function buildTerrainGeometry(field) {
  const { x0, z0, nx, nz, h } = field;
  const pos = new Float32Array(nx * nz * 3);
  for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) {
    const i = gz * nx + gx;
    pos[i * 3] = x0 + gx * CELL; pos[i * 3 + 1] = h[i]; pos[i * 3 + 2] = z0 + gz * CELL;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let k = 0;
  for (let gz = 0; gz < nz - 1; gz++) for (let gx = 0; gx < nx - 1; gx++) {
    const a = gz * nx + gx, b = a + 1, c = a + nx, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}
