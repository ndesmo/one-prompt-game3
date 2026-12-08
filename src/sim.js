// The race simulation. Fixed timestep, seeded, no rendering. Craft live in track coordinates:
// s (metres along the line), d (metres right of centre), psi (heading relative to the line).
import { mulberry32, clamp } from './rng.js';
import { HALF_WIDTH } from './track.js';

export const DT = 1 / 120;
export const LAPS = 3;

export const TUNE = {
  vmax: 86, thrust: 34,
  boostVmax: 118, boostThrust: 62,
  brake: 46, airDrag: 0.42,
  turn: 0.92, airTurn: 1.62,
  grip: 5.2, airGrip: 3.4,
  yawResp: 9,
  wallLimit: HALF_WIDTH - 1.5,
  padTime: 1.25, energyUse: 0.4, gateCharge: 0.34,
};

// Rivals: name, colour, skill (share of the player's top speed), preferred lane.
export const PILOTS = [
  { name: 'YOU', color: 0xff5a1f, num: 7 },
  { name: 'Okoro', color: 0x2fd0c8, num: 12, skill: 1.0, lane: -2.5 },
  { name: 'Vance', color: 0xe8c230, num: 3, skill: 0.985, lane: 2.5 },
  { name: 'Ilse', color: 0xb05cff, num: 21, skill: 0.97, lane: -1 },
  { name: 'Marrow', color: 0x7fd43a, num: 9, skill: 0.955, lane: 3.5 },
  { name: 'Tacke', color: 0xe9e9f2, num: 44, skill: 0.94, lane: -4 },
];

// How hard each heat is: multiplies rival speed and cornering.
export const HEATS = [
  { name: 'DUSK', sub: 'Heat 1 of 3', ai: 1.0, edge: 0, line: 'Dry air and long shadows. Learn the line.' },
  { name: 'SQUALL', sub: 'Heat 2 of 3', ai: 1.06, edge: 0.03, line: 'The front is overhead. The pack is faster in the wet.' },
  { name: 'TEMPEST', sub: 'Final heat', ai: 1.12, edge: 0.06, line: 'Night, lightning, and the cup on the line.' },
];
export const POINTS = [10, 7, 5, 3, 2, 1];

export function makeCourse(track) {
  const L = track.length;
  // Boost pads: fraction of lap, lateral offset. Arc gates: fraction, offset.
  const pads = [
    [0.055, 0], [0.19, -4], [0.335, 3], [0.47, -3], [0.6, 4], [0.69, 0], [0.82, 0], [0.955, -3],
  ].map(([f, d]) => ({ s: f * L, d }));
  const gates = [
    [0.115, 4], [0.255, -3], [0.41, 0], [0.555, -4], [0.655, 3], [0.775, 0], [0.9, 3],
  ].map(([f, d]) => ({ s: f * L, d }));
  return { pads, gates };
}

export class Race {
  constructor(track, heatIndex = 0, seed = 1234, opts = {}) {
    this.track = track;
    this.heatIndex = heatIndex;
    this.heat = HEATS[heatIndex];
    this.rand = mulberry32(seed + heatIndex * 101);
    this.course = makeCourse(track);
    this.time = 0; // race clock, starts at the green light
    this.clock = 0; // sim clock including countdown
    this.intro = opts.intro || 0; // seconds of fly-over before the lights
    this.countdown = 3.6 + this.intro;
    this.pace = 1; // scales every craft's target speed (used for the ending's slow lap)
    this.started = false;
    this.events = []; // drained by the renderer/audio each frame
    this.finishOrder = [];
    this.craft = PILOTS.map((p, i) => this.makeCraft(p, i));
    this.player = this.craft[0];
    this.over = false;
  }

  makeCraft(p, i) {
    // Grid: player starts last-but-one row so there is something to chase.
    const slot = [4, 0, 1, 2, 3, 5][i];
    const row = Math.floor(slot / 2), side = slot % 2 ? 1 : -1;
    const startS = -14 - row * 12 - (side > 0 ? 5 : 0);
    return {
      i, name: p.name, color: p.color, num: p.num, isPlayer: i === 0,
      skill: p.skill || 1, lane: p.lane || 0,
      s: this.track.wrap(startS), dist: startS, d: side * 4.2, psi: 0,
      u: 0, v: 0, yaw: 0,
      energy: 0.34, boostT: 0, boosting: false, padT: 0,
      wallT: 0, lastPad: -1, lastGate: -1,
      lap: 0, lapStart: 0, bestLap: 0, lastLap: 0, finished: false, finishTime: 0, place: i + 1,
      in: { throttle: 0, brake: 0, steer: 0, air: 0, boost: 0 },
      ai: { boostHold: 0, wobble: this.rand() * 6.28, mistake: 0 },
      roll: 0, slip: 0,
    };
  }

  emit(type, data) { this.events.push({ type, ...data }); }

  step() {
    const dt = DT;
    this.clock += dt;
    if (!this.started) {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after > 0 && after <= 3) this.emit('count', { n: after });
      if (this.countdown <= 0) { this.started = true; this.emit('go', {}); }
    } else {
      this.time += dt;
    }
    for (const c of this.craft) {
      if (!c.isPlayer || c.finished || c.auto) this.driveAI(c);
      this.stepCraft(c, dt);
    }
    this.collide();
    this.rank();
  }

  // --- rivals -----------------------------------------------------------
  driveAI(c) {
    const tr = this.track, heat = this.heat;
    const inp = c.in;
    const pace = (c.isPlayer ? 0.97 : c.skill * heat.ai) * (c.finished ? 0.8 : 1);
    // Mild rubber band so the pack stays a race: rivals far ahead ease off, far behind push.
    let band = 1;
    if (!c.isPlayer) {
      const gap = c.dist - this.player.dist;
      band = 1 - clamp(gap / 500, -0.03, 0.04);
    }
    const vTop = TUNE.vmax * pace * band * this.pace;
    // Look ahead for the tightest curvature and the direction of the next bend.
    let kMax = 0, kSum = 0;
    const look = 30 + c.u * 1.1;
    for (let a = 8; a < look; a += 8) {
      const k = tr.kappaAt(c.s + a);
      kMax = Math.max(kMax, Math.abs(k));
      kSum += k;
    }
    const aLat = 80 * pace * pace;
    const vCorner = Math.sqrt(aLat / Math.max(kMax, 1e-4));
    const vTarget = Math.min(vTop, vCorner);
    // Racing line: drift to the inside of the coming bend, otherwise hold the lane.
    c.ai.wobble += DT * 0.6;
    let dT = c.lane + Math.sin(c.ai.wobble) * 0.8 + clamp(kSum * 55, -5.5, 5.5);
    // Steer around a craft directly ahead.
    for (const o of this.craft) {
      if (o === c) continue;
      let gap = o.dist - c.dist;
      if (gap > 0 && gap < 22 && Math.abs(o.d - c.d) < 3.2 && o.u < c.u + 4) {
        dT += (c.d >= o.d ? 1 : -1) * 3.6;
      }
    }
    dT = clamp(dT, -TUNE.wallLimit + 1.2, TUNE.wallLimit - 1.2);
    const ahead = 14 + c.u * 0.35;
    const psiT = Math.atan2(dT - c.d, ahead);
    const kHere = tr.kappaAt(c.s + 4);
    const yawWant = kHere * c.u + (psiT - c.psi) * 3.2;
    const air = Math.abs(yawWant) > TUNE.turn * 1.02 ? 1 : 0;
    inp.steer = clamp(yawWant / (air ? TUNE.airTurn : TUNE.turn), -1, 1);
    inp.air = air;
    inp.throttle = c.u < vTarget ? 1 : 0;
    inp.brake = c.u > vTarget + 6 ? 1 : 0;
    if (!this.started) { inp.throttle = 0; inp.brake = 0; }
    // Spend charge on straights.
    inp.boost = 0;
    if (c.energy > 0.34 && kMax < 0.0045 && this.started) c.ai.boostHold = 0.8;
    if (c.ai.boostHold > 0) { c.ai.boostHold -= DT; if (kMax < 0.006) inp.boost = 1; }
  }

  // --- one craft --------------------------------------------------------
  stepCraft(c, dt) {
    const tr = this.track, inp = c.in;
    const k = tr.kappaAt(c.s);
    const running = this.started;
    const throttle = running ? inp.throttle : 0;

    // Boost: pads give a fixed burst, the capacitor burns while held.
    c.boosting = false;
    if (c.padT > 0) { c.padT -= dt; c.boosting = true; }
    if (running && inp.boost && c.energy > 0) {
      c.energy = Math.max(0, c.energy - TUNE.energyUse * dt);
      c.boosting = true;
    }
    // Rivals get a small top-speed edge in the later heats (heat.edge); otherwise the same machine.
    const vmax = (c.boosting ? TUNE.boostVmax : TUNE.vmax) * (c.isPlayer ? 1 : 1 + (this.heat.edge || 0) * (c.skill || 1));
    const thrust = c.boosting ? TUNE.boostThrust : TUNE.thrust;
    const push = c.boosting ? 1 : throttle;

    // Yaw.
    const air = inp.air ? 1 : 0;
    const speedFactor = clamp(Math.abs(c.u) / 18, 0, 1);
    const yawT = inp.steer * (air ? TUNE.airTurn : TUNE.turn) * speedFactor;
    c.yaw += (yawT - c.yaw) * Math.min(1, TUNE.yawResp * dt);
    const dth = c.yaw * dt;
    // The nose turns; the velocity does not, so in the craft's frame it swings the other way.
    const cs = Math.cos(dth), sn = Math.sin(dth);
    const u0 = c.u, v0 = c.v;
    c.u = u0 * cs + v0 * sn;
    c.v = -u0 * sn + v0 * cs;
    // Grip pulls sideways slip back to zero.
    c.v -= c.v * Math.min(1, (air ? TUNE.airGrip : TUNE.grip) * dt);

    // Forward force.
    let a = push * thrust * (1 - c.u / vmax);
    if (c.u > vmax) a -= (c.u - vmax) * 1.4; // bleed off after a boost
    if (!push) a -= 3 + c.u * 0.12; // coasting drag
    if (inp.brake && running) a -= TUNE.brake * (c.u > 0 ? 1 : 0.2);
    if (air) a -= c.u * TUNE.airDrag;
    // Slope.
    const slope = tr.T[Math.floor(tr.wrap(c.s) / tr.ds) % tr.N].y;
    a -= 9.8 * slope * 0.6;
    if (c.wallT > 0) { c.wallT -= dt; }
    c.u += a * dt;
    if (!running && c.u < 0) c.u = 0;
    if (c.u < -8) c.u = -8;

    // Move in track coordinates.
    c.psi += dth;
    const cp = Math.cos(c.psi), sp = Math.sin(c.psi);
    const along = c.u * cp - c.v * sp;
    let lat = c.u * sp + c.v * cp;
    const sDot = along / Math.max(0.35, 1 - c.d * k);
    c.psi -= k * sDot * dt;
    c.s = tr.wrap(c.s + sDot * dt);
    const prevDist = c.dist;
    c.dist += sDot * dt;
    c.d += lat * dt;

    // Rails: a glancing touch slides along and costs a little; a square hit costs a lot.
    const lim = TUNE.wallLimit;
    c.scrape = false;
    if (Math.abs(c.d) > lim) {
      const side = Math.sign(c.d);
      c.d = side * lim;
      const into = lat * side; // speed into the rail
      if (into > 0) {
        const hard = clamp((into - 5) / 28, 0, 1);
        const newLat = into > 7 ? -lat * 0.16 : 0;
        const newAlong = along * (1 - 0.2 * hard);
        // The nose swings parallel to the rail.
        if (c.psi * side > 0) c.psi -= c.psi * Math.min(1, 8 * dt);
        const cp2 = Math.cos(c.psi), sp2 = Math.sin(c.psi);
        c.u = newAlong * cp2 + newLat * sp2;
        c.v = -newAlong * sp2 + newLat * cp2;
        if (into > 4 && c.wallT <= 0) {
          this.emit('wall', { craft: c, side, hard });
          c.wallT = 0.3;
        }
      }
      c.u -= c.u * 0.3 * dt; // scraping drag
      c.scrape = true;
    }

    // Pads and gates.
    if (running) {
      const L = tr.length;
      const pads = this.course.pads, gates = this.course.gates;
      for (let n = 0; n < pads.length; n++) {
        const p = pads[n];
        const rel = ((c.s - p.s + L * 1.5) % L) - L * 0.5;
        if (rel > 0 && rel < 14 && Math.abs(c.d - p.d) < 3.6 && c.lastPad !== n) {
          c.lastPad = n; c.padT = TUNE.padTime;
          this.emit('pad', { craft: c });
        } else if (c.lastPad === n && (rel < -20 || rel > 40)) c.lastPad = -1;
      }
      for (let n = 0; n < gates.length; n++) {
        const g = gates[n];
        const rel = ((c.s - g.s + L * 1.5) % L) - L * 0.5;
        if (rel > 0 && rel < 8 && Math.abs(c.d - g.d) < 4.6 && c.lastGate !== n) {
          c.lastGate = n; c.energy = Math.min(1, c.energy + TUNE.gateCharge);
          this.emit('gate', { craft: c, n });
        } else if (c.lastGate === n && (rel < -20 || rel > 40)) c.lastGate = -1;
      }
    }

    // Laps.
    if (running && !c.finished) {
      const L = tr.length;
      const lapNow = Math.floor(c.dist / L);
      if (c.dist >= 0 && prevDist < 0) { c.lap = 1; c.lapStart = this.time; }
      else if (lapNow + 1 > c.lap && c.dist > 0) {
        c.lastLap = this.time - c.lapStart;
        if (!c.bestLap || c.lastLap < c.bestLap) c.bestLap = c.lastLap;
        c.lapStart = this.time;
        if (lapNow >= LAPS) {
          c.finished = true; c.finishTime = this.time;
          this.finishOrder.push(c);
          this.emit('finish', { craft: c, place: this.finishOrder.length });
          if (c.isPlayer) this.over = true;
        } else {
          c.lap = lapNow + 1;
          this.emit('lap', { craft: c, lap: c.lap, time: c.lastLap });
        }
      }
    }

    // Values the renderer uses for lean and effects.
    c.slip = c.v;
    c.roll += ((-c.yaw * 0.42 - c.v * 0.012) - c.roll) * Math.min(1, 6 * dt);
  }

  collide() {
    const cs = this.craft, L = this.track.length;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      let ds = ((a.s - b.s + L * 1.5) % L) - L * 0.5;
      const dd = a.d - b.d;
      if (Math.abs(ds) < 5.2 && Math.abs(dd) < 2.7) {
        const push = (2.7 - Math.abs(dd)) * 0.5 * (dd >= 0 ? 1 : -1);
        a.d += push; b.d -= push;
        a.v += push * 2; b.v -= push * 2;
        // The one behind loses a little, the one ahead gains a nudge.
        const front = ds > 0 ? a : b, back = ds > 0 ? b : a;
        if (back.u > front.u) { const m = (back.u - front.u) * 0.5; back.u -= m; front.u += m * 0.6; }
        if (a.isPlayer || b.isPlayer) this.emit('bump', { a, b });
      }
    }
  }

  rank() {
    const order = [...this.craft].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.dist - a.dist;
    });
    order.forEach((c, n) => { c.place = n + 1; });
    this.order = order;
  }

  // Final classification, filling in craft that have not crossed the line yet.
  classification() {
    if (!this.order) this.rank();
    return this.order.map((c, n) => ({ craft: c, place: n + 1, time: c.finished ? c.finishTime : null }));
  }
}
