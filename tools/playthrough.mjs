// The automated playthrough: title -> three heats -> ending, driven only by real key events.
// It reads the game state to decide which keys to hold (as a player reads the screen) and uses
// the test hook only to step time faster than real time. It never calls game functions.
//   node tools/playthrough.mjs [--shots]
import { withPage } from './lib.mjs';
const SHOTS = process.argv.includes('--shots');
const t0 = Date.now();
const STEP = 6; // ticks per decision = 50 ms of game time

const ok = await withPage(async (page, base, errors) => {
  await page.goto(`${base}?test=1`);
  await page.waitForFunction(() => window.__sv && (!window.__sv.ready || window.__sv.ready()), null, { timeout: 60000 });
  const held = new Set();
  const hold = async (key, on) => {
    if (on && !held.has(key)) { held.add(key); await page.keyboard.down(key); }
    else if (!on && held.has(key)) { held.delete(key); await page.keyboard.up(key); }
  };
  const releaseAll = async () => { for (const k of [...held]) await hold(k, false); };
  const step = (n) => page.evaluate((n) => { window.__sv.step(n); return window.__sv.state(); }, n);

  let st = await step(30);
  if (st.mode !== 'title') throw new Error('expected title, got ' + st.mode);
  await page.keyboard.press('Enter');
  st = await step(2);
  const places = [];
  let acc = 0, gameTicks = 0, lastMode = st.mode, shotN = 0;
  for (let i = 0; i < 40000; i++) {
    if (st.mode === 'race') {
      const turn = 0.92;
      const kAhead = st.k1 + st.k2;
      const dT = Math.max(-6, Math.min(6, kAhead * 60 * 11));
      const psiT = Math.atan2(dT - st.d, 26 + st.u * 0.3);
      const yawWant = st.k0 * st.u + (psiT - st.psi) * 3.0;
      const air = Math.abs(yawWant) > turn * 1.05;
      const cmd = Math.max(-1, Math.min(1, yawWant / (air ? 1.62 : turn)));
      // Sigma-delta: turn a proportional command into key taps.
      acc += cmd;
      let dir = 0;
      if (acc > 0.5) { dir = 1; acc -= 1; } else if (acc < -0.5) { dir = -1; acc += 1; }
      const kMax = Math.max(Math.abs(st.k0), Math.abs(st.k1), Math.abs(st.k2), Math.abs(st.k3));
      const vCorner = Math.sqrt(70 / Math.max(kMax, 1e-4));
      await hold('ArrowRight', dir > 0);
      await hold('ArrowLeft', dir < 0);
      await hold('ShiftLeft', air);
      await hold('ArrowUp', st.u < vCorner);
      await hold('ArrowDown', st.u > vCorner + 8);
      await hold('Space', st.energy > 0.25 && kMax < 0.004 && st.started);
      st = await step(STEP); gameTicks += STEP;
      if (SHOTS && gameTicks % (120 * 20) < STEP) await page.screenshot({ path: `.playwright-mcp/play-${String(shotN++).padStart(2, '0')}.png` });
    } else if (st.mode === 'results') {
      await releaseAll();
      places.push(st.place);
      console.log(`heat ${st.heat + 1} finished: place ${st.place}, race time ${st.time.toFixed(1)} s, cup ${st.cup.join(',')}`);
      if (SHOTS) await page.screenshot({ path: `.playwright-mcp/play-results-${st.heat + 1}.png` });
      await page.keyboard.press('Enter');
      st = await step(4);
    } else if (st.mode === 'ending') {
      await releaseAll();
      if (SHOTS) { await step(240); await page.screenshot({ path: '.playwright-mcp/play-ending.png' }); }
      console.log(`ENDING reached: cup place ${st.endingPlace}, heat places ${places.join(',')}, game time ${(gameTicks / 120).toFixed(0)} s`);
      await page.keyboard.press('Enter');
      st = await step(4);
      if (st.mode !== 'title') throw new Error('ending did not return to title');
      if (errors.length) throw new Error('page errors: ' + errors.join('; '));
      return places.length === 3;
    } else {
      throw new Error('unexpected mode ' + st.mode);
    }
    if (st.mode !== lastMode) { lastMode = st.mode; acc = 0; }
  }
  throw new Error('ran out of steps in mode ' + st.mode);
}, { timeoutMs: 280000 }).catch((e) => { console.error('PLAYTHROUGH FAILED:', e.message); return false; });
console.log(ok ? `PLAYTHROUGH PASSED in ${((Date.now() - t0) / 1000).toFixed(1)} s` : 'PLAYTHROUGH FAILED');
process.exit(ok ? 0 : 1);
