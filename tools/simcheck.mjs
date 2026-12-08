// Runs the race simulation without a browser, with every craft on autopilot, and prints
// lap times, wall hits and the finishing order for each heat. Used for tuning.
import { buildTrack } from '../src/track.js';
import { Race, DT, HEATS } from '../src/sim.js';
const track = buildTrack();
let kmax = 0; for (let i = 0; i < track.N; i++) kmax = Math.max(kmax, Math.abs(track.kappa[i]));
console.log('length', track.length.toFixed(0), 'min radius', (1 / kmax).toFixed(0));
for (let h = 0; h < HEATS.length; h++) {
  const r = new Race(track, h, 1234);
  r.craft.forEach((c) => { c.auto = true; });
  const walls = r.craft.map(() => 0);
  let n = 0;
  while (r.finishOrder.length < r.craft.length && n < 120 * 400) {
    r.step(); n++;
    for (const e of r.events) if (e.type === 'wall') walls[e.craft.i]++;
    r.events.length = 0;
  }
  console.log(HEATS[h].name, r.finishOrder.map((c) => `${c.name} ${c.finishTime.toFixed(1)} (best ${c.bestLap.toFixed(1)}, walls ${walls[c.i]})`).join(' | '));
}
