// The circuit: a closed spline sampled at even spacing, with a banked frame at each sample.
// Everything else (physics, rivals, terrain, scenery) is placed relative to it.
import * as THREE from 'three';
import { clamp } from './rng.js';

export const HALF_WIDTH = 11; // metres from centre line to the rail
const SCALE = 1.25;

// x, z, height. Laid out by hand; see DESIGN.md for the sections.
const RAW = [
  [-350, 0, 0], // start line, canyon floor
  [-100, 0, 0],
  [150, 20, 0],
  [330, 110, 2],
  [380, 260, 6],
  [300, 370, 10], // the slot: S-bends
  [350, 480, 14],
  [260, 580, 20],
  [100, 600, 30], // climb
  [-60, 520, 44],
  [-200, 580, 52], // mesa top, turbine field
  [-380, 620, 55],
  [-540, 540, 55],
  [-600, 380, 52], // rock arch
  [-520, 240, 44],
  [-600, 100, 34], // bridge
  [-680, -40, 22],
  [-620, -140, 10], // descent
  [-480, -60, 1],
];

export function buildTrack() {
  const pts = RAW.map(([x, z, y]) => new THREE.Vector3(x * SCALE, y, z * SCALE));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  curve.arcLengthDivisions = 6000;
  const length = curve.getLength();
  const N = Math.round(length / 2); // a sample every ~2 m
  const ds = length / N;
  const P = curve.getSpacedPoints(N); // N+1 points, last equals first
  P.pop();

  const T = [], R = [], U = [], kappa = new Float32Array(N), bank = new Float32Array(N);
  const worldUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    const a = P[(i - 1 + N) % N], b = P[(i + 1) % N];
    T.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  // Flat frame first, to measure horizontal curvature.
  const flatR = T.map((t) => new THREE.Vector3().crossVectors(t, worldUp).normalize());
  const rawK = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const dT = new THREE.Vector3().subVectors(T[(i + 1) % N], T[(i - 1 + N) % N]).multiplyScalar(1 / (2 * ds));
    rawK[i] = dT.dot(flatR[i]);
  }
  // Smooth the curvature so banking and the rivals' speed targets do not jitter.
  const W = 12;
  for (let i = 0; i < N; i++) {
    let sum = 0;
    for (let j = -W; j <= W; j++) sum += rawK[(i + j + N) % N];
    kappa[i] = sum / (2 * W + 1);
  }
  for (let i = 0; i < N; i++) {
    const b = clamp(kappa[i] * 22, -0.42, 0.42); // lean into the turn
    bank[i] = b;
    const r0 = flatR[i];
    const u0 = new THREE.Vector3().crossVectors(r0, T[i]).normalize();
    const c = Math.cos(b), s = Math.sin(b);
    R.push(new THREE.Vector3().copy(r0).multiplyScalar(c).addScaledVector(u0, -s));
    U.push(new THREE.Vector3().copy(u0).multiplyScalar(c).addScaledVector(r0, s));
  }

  const track = { curve, length, N, ds, P, T, R, U, kappa, bank };

  track.wrap = (s) => ((s % length) + length) % length;

  // Interpolated frame at distance s. `out` has pos, T, R, U vectors and kappa.
  track.frame = (s, out) => {
    const f = track.wrap(s) / ds;
    const i = Math.floor(f) % N, j = (i + 1) % N, t = f - Math.floor(f);
    out.pos.lerpVectors(P[i], P[j], t);
    out.T.lerpVectors(T[i], T[j], t).normalize();
    out.R.lerpVectors(R[i], R[j], t).normalize();
    out.U.lerpVectors(U[i], U[j], t).normalize();
    out.kappa = kappa[i] + (kappa[j] - kappa[i]) * t;
    return out;
  };
  track.kappaAt = (s) => {
    const f = track.wrap(s) / ds;
    const i = Math.floor(f) % N;
    return kappa[i];
  };
  // World position of a point at distance s, offset d to the right and h above the surface.
  const tmp = makeFrame();
  track.point = (s, d, h, out) => {
    track.frame(s, tmp);
    return out.copy(tmp.pos).addScaledVector(tmp.R, d).addScaledVector(tmp.U, h);
  };

  // Named sections as fractions of the lap, used for scenery and messages.
  track.sections = {
    slot: [0.27, 0.45],
    mesa: [0.52, 0.72],
    arch: [0.705, 0.745],
    bridge: [0.795, 0.845],
  };
  return track;
}

export function makeFrame() {
  return {
    pos: new THREE.Vector3(), T: new THREE.Vector3(), R: new THREE.Vector3(), U: new THREE.Vector3(), kappa: 0,
  };
}
