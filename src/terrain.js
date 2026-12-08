// Canyon terrain: a height function carved along the track. Near the line it follows the
// (banked) track surface; further out it rises in terraced walls to the mesa plateau.
// Two meshes are built from it: a fine one (2.5 m) hugging the track and a coarse one beyond.
import * as THREE from 'three';
import { fbm, smoothstep, clamp } from './rng.js';
import { HALF_WIDTH } from './track.js';
import { PRESETS } from './env.js';

export const CELL = 5;
const FINE = 2.5;
const MARGIN = 900;
const FINE_REACH = 104;

export function buildTerrain(track) {
  const bb = new THREE.Box3().setFromPoints(track.P);
  const x0 = Math.floor((bb.min.x - MARGIN) / CELL) * CELL;
  const z0 = Math.floor((bb.min.z - MARGIN) / CELL) * CELL;
  const nx = Math.ceil((bb.max.x + MARGIN - x0) / CELL) + 1;
  const nz = Math.ceil((bb.max.z + MARGIN - z0) / CELL) + 1;
  const d2 = new Float32Array(nx * nz).fill(1e12);
  const near = new Int32Array(nx * nz).fill(-1);
  const R = Math.ceil(125 / CELL);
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
  const chA = new THREE.Vector2(bp.x, bp.z).addScaledVector(perp, -460);
  const chB = new THREE.Vector2(bp.x, bp.z).addScaledVector(perp, 150);
  const chasm = { a: chA, b: chB, floor: bp.y - 85, y: bp.y };
  // The ridge the rock arch goes through.
  const ai = Math.floor(track.N * 0.725);
  const ridge = { x: track.P[ai].x, z: track.P[ai].z, r: 200, h: 44 };

  const tmp = new THREE.Vector2();
  const plateau = (x, z) => {
    let p = 68 + fbm(x * 0.0032, z * 0.0032, 4, 7) * 24 + fbm(x * 0.019, z * 0.019, 3, 11) * 5
      + fbm(x * 0.07, z * 0.07, 2, 21) * 1.2;
    const rd = Math.hypot(x - ridge.x, z - ridge.z);
    p += ridge.h * (1 - smoothstep(ridge.r * 0.3, ridge.r, rd));
    // Distant buttes so the horizon is not flat.
    const far = smoothstep(380, 800, Math.sqrt(d2Near(x, z)));
    p += far * Math.max(0, fbm(x * 0.0021, z * 0.0021, 3, 31) + 0.05) * 240;
    return p;
  };
  function d2Near(x, z) {
    const gx = clamp(Math.round((x - x0) / CELL), 0, nx - 1), gz = clamp(Math.round((z - z0) / CELL), 0, nz - 1);
    return Math.min(d2[gz * nx + gx], 1e7);
  }
  const chasmDist = (x, z) => {
    const ab = tmp.subVectors(chasm.b, chasm.a);
    const t = clamp(((x - chasm.a.x) * ab.x + (z - chasm.a.y) * ab.y) / ab.lengthSq(), 0, 1);
    return Math.hypot(x - (chasm.a.x + ab.x * t), z - (chasm.a.y + ab.y * t));
  };
  // Nearest track sample to a point, starting from the coarse grid's guess.
  const nearestSample = (x, z) => {
    const gx = clamp(Math.round((x - x0) / CELL), 0, nx - 1), gz = clamp(Math.round((z - z0) / CELL), 0, nz - 1);
    let best = near[gz * nx + gx];
    if (best < 0) return -1;
    let bq = 1e12, bi2 = best;
    for (let k = -5; k <= 5; k++) {
      const j = (best + k + track.N) % track.N, p = track.P[j];
      const q = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
      if (q < bq) { bq = q; bi2 = j; }
    }
    return bi2;
  };
  const height = (x, z) => {
    let y = plateau(x, z);
    const i = nearestSample(x, z);
    if (i >= 0) {
      const p = track.P[i], r = track.R[i];
      const dist = Math.hypot(x - p.x, z - p.z);
      const lat = (x - p.x) * r.x + (z - p.z) * r.z;
      const floor = p.y + r.y * clamp(lat, -HALF_WIDTH - 4, HALF_WIDTH + 4) - 1.7
        + fbm(x * 0.06, z * 0.06, 2, 3) * 0.7;
      // Buttresses and alcoves: the wall's foot and steepness vary along the canyon.
      const sgn = lat >= 0 ? 1 : -1;
      const along = i * track.ds;
      const foot = HALF_WIDTH + 4 + 9 * Math.max(0, fbm(along * 0.011 + sgn * 40, sgn * 3.1, 3, 41) + 0.15)
        + 3 * Math.max(0, fbm(x * 0.045, z * 0.045, 2, 43));
      const run = 22 + 20 * (fbm(along * 0.006 + sgn * 9, 1.7, 2, 5) * 0.5 + 0.5);
      let t = smoothstep(foot, foot + run, dist);
      const steps = 4;
      const fr = (t * steps) % 1;
      const ts = (Math.floor(t * steps) + smoothstep(0.5, 0.95, fr)) / steps;
      t = t * 0.3 + ts * 0.7;
      if (floor < y) {
        y = floor + (y - floor) * t;
        // Rough rock on the wall faces.
        y += fbm(x * 0.09, z * 0.09, 3, 51) * 2.4 * Math.sin(Math.PI * clamp(t, 0, 1));
      }
    }
    const cd = chasmDist(x, z);
    if (cd < 150) {
      const w = 30 + 12 * fbm(x * 0.02, z * 0.02, 2, 9);
      const ct = smoothstep(w, w + 55, cd);
      const cts = (Math.floor(ct * 3) + smoothstep(0.45, 0.95, (ct * 3) % 1)) / 3;
      const cy = chasm.floor + fbm(x * 0.03, z * 0.03, 2, 13) * 5 + (y - chasm.floor) * (ct * 0.35 + cts * 0.65);
      if (cy < y) y = cy;
    }
    return y;
  };

  // Coarse grid of heights, also used for shadows, ambient occlusion and placing scenery.
  const h = new Float32Array(nx * nz);
  for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) h[gz * nx + gx] = height(x0 + gx * CELL, z0 + gz * CELL);

  const field = { x0, z0, nx, nz, h, chasm, ridge, height };
  field.heightAt = (x, z) => {
    const fx = clamp((x - x0) / CELL, 0, nx - 1.001), fz = clamp((z - z0) / CELL, 0, nz - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = h[iz * nx + ix], b = h[iz * nx + ix + 1], c = h[(iz + 1) * nx + ix], d = h[(iz + 1) * nx + ix + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };
  field.distToTrack = (x, z) => Math.sqrt(d2Near(x, z));

  // How much direct sun reaches a point: march toward the sun over the coarse grid.
  field.sunVis = (x, y, z, dir) => {
    let vis = 1;
    const hx = dir.x, hy = dir.y, hz = dir.z;
    const hl = Math.hypot(hx, hz) || 1e-6;
    for (let k = 1; k <= 48; k++) {
      const dist = k * 7;
      const px = x + (hx / hl) * dist, pz = z + (hz / hl) * dist;
      const py = y + (hy / hl) * dist;
      const gap = py - field.heightAt(px, pz);
      vis = Math.min(vis, 0.5 + (6 * gap) / dist);
      if (vis <= 0) return 0;
    }
    return clamp(vis, 0, 1);
  };
  const DIRS = [];
  for (let k = 0; k < 8; k++) DIRS.push([Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
  field.skyVis = (x, y, z) => {
    let occ = 0;
    for (const [dx, dz] of DIRS) {
      let m = 0;
      for (const rr of [14, 34, 70]) m = Math.max(m, (field.heightAt(x + dx * rr, z + dz * rr) - y) / Math.hypot(rr, Math.max(0, field.heightAt(x + dx * rr, z + dz * rr) - y)));
      occ += clamp(m, 0, 1);
    }
    return 1 - (occ / 8) * 0.85;
  };

  const duskDir = PRESETS.dusk.sunDir, dawnDir = PRESETS.dawn.sunDir;
  const finish = (pos, idx, lampOn) => {
    const n = pos.length / 3;
    const sunA = new Float32Array(n * 3), lamp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      sunA[i * 3] = field.sunVis(x, y + 0.6, z, duskDir);
      sunA[i * 3 + 1] = field.sunVis(x, y + 0.6, z, dawnDir);
      sunA[i * 3 + 2] = field.skyVis(x, y + 0.5, z);
      if (lampOn) {
        const j = nearestSample(x, z);
        if (j >= 0) {
          const p = track.P[j];
          const dd = Math.max(0, Math.hypot(x - p.x, z - p.z) - HALF_WIDTH), dy = Math.max(0, y - p.y - 2);
          lamp[i] = Math.exp(-dd / 13) * Math.exp(-dy / 9);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('aSun', new THREE.BufferAttribute(sunA, 3));
    g.setAttribute('aLamp', new THREE.BufferAttribute(lamp, 1));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    g.computeVertexNormals();
    return g;
  };

  // --- fine mesh near the track ---
  {
    const fnx = (nx - 1) * 2 + 1, fnz = (nz - 1) * 2 + 1;
    const map = new Int32Array(fnx * fnz).fill(-1);
    const pos = [], idx = [];
    const reach2 = FINE_REACH * FINE_REACH;
    const dAt = (fx, fz) => d2[Math.min(nz - 1, Math.round(fz / 2)) * nx + Math.min(nx - 1, Math.round(fx / 2))];
    for (let fz = 0; fz < fnz; fz++) for (let fx = 0; fx < fnx; fx++) {
      const q = dAt(fx, fz);
      if (q > reach2 * 1.25) continue;
      const x = x0 + fx * FINE, z = z0 + fz * FINE;
      let y = height(x, z);
      if (q > reach2 * 0.86) y -= 2.5; // skirt tucked under the coarse mesh
      map[fz * fnx + fx] = pos.length / 3;
      pos.push(x, y, z);
    }
    for (let fz = 0; fz < fnz - 1; fz++) for (let fx = 0; fx < fnx - 1; fx++) {
      const a = map[fz * fnx + fx], b = map[fz * fnx + fx + 1], c = map[(fz + 1) * fnx + fx], d = map[(fz + 1) * fnx + fx + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      idx.push(a, c, b, b, c, d);
    }
    field.fineGeo = finish(pos, idx, true);
  }
  // --- coarse mesh beyond ---
  {
    const S = 2; // 10 m cells
    const cnx = Math.floor((nx - 1) / S) + 1, cnz = Math.floor((nz - 1) / S) + 1;
    const pos = [], idx = [];
    const inner = (FINE_REACH * 0.9) ** 2;
    for (let cz = 0; cz < cnz; cz++) for (let cx = 0; cx < cnx; cx++) {
      const i = cz * S * nx + cx * S;
      pos.push(x0 + cx * S * CELL, h[i] - (d2[i] < inner ? 4 : 0), z0 + cz * S * CELL);
    }
    const keep = (cx, cz) => d2[cz * S * nx + cx * S] > inner * 0.8;
    for (let cz = 0; cz < cnz - 1; cz++) for (let cx = 0; cx < cnx - 1; cx++) {
      if (!(keep(cx, cz) || keep(cx + 1, cz) || keep(cx, cz + 1) || keep(cx + 1, cz + 1))) continue;
      const a = cz * cnx + cx, b = a + 1, c = a + cnx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    field.coarseGeo = finish(pos, idx, false);
  }
  return field;
}
