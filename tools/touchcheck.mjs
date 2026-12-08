// Phone-size check with real touch events (CDP touch points): starts from the title by tapping,
// steers by sliding the left thumb, boosts with the right, then repeats with tilt steering
// using synthetic deviceorientation events (a simulated sensor, not a real phone).
import { withPage } from './lib.mjs';
const W = 844, H = 390;
const fail = (m) => { console.error('TOUCH CHECK FAILED: ' + m); process.exitCode = 1; };
await withPage(async (page, base, errors) => {
  const cdp = await page.context().newCDPSession(page);
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.values()] });
  const down = async (id, x, y) => { pts.set(id, { x, y, id }); await send('touchStart'); };
  const move = async (id, x, y) => { pts.set(id, { x, y, id }); await send('touchMove'); };
  const up = async (id) => { pts.delete(id); await send(pts.size ? 'touchMove' : 'touchEnd'); };
  const st = () => page.evaluate(() => { const s = window.__sv, c = s.game.race.player; return { mode: s.game.mode, started: s.game.race.started, d: c.d, psi: c.psi, u: c.u, boosting: !!c.boosting, charge: c.charge, steer: s.touch.steer, tilt: s.touch.tilt, tiltSteer: s.touch.tiltSteer, live: document.getElementById('touch').className }; });
  const step = (n) => page.evaluate((k) => window.__sv.step(k), n);

  // --- touch steering ---
  await page.goto(base + '?test=1&touch=1&mute=1&seed=7');
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 });
  await step(30);
  await page.screenshot({ path: '.playwright-mcp/touch-title.png' });
  await page.tap('[data-act="start-touch"]');
  await step(5);
  let s = await st();
  if (s.mode !== 'race') fail('tap did not start the race: ' + JSON.stringify(s));
  await step(120 * 9.5); // fly-over, lights, launch
  s = await st();
  if (!s.started || s.u < 20) fail('auto-throttle did not launch: ' + JSON.stringify(s));
  const d0 = s.d;
  await down(1, 200, 260); await move(1, 290, 260); // left thumb slides right
  await step(70);
  s = await st();
  await page.screenshot({ path: '.playwright-mcp/touch-steer.png' });
  if (!(s.steer > 0.9)) fail('slide did not steer: ' + JSON.stringify(s));
  if (!(s.d > d0 + 0.5)) fail('skiff did not move right: ' + d0 + ' -> ' + s.d);
  await page.waitForTimeout(60); await move(1, 150, 260); await page.waitForTimeout(60); await step(60);
  const s2 = await st();
  if (!(s2.steer < -0.5)) fail('reverse slide did not steer left: ' + JSON.stringify(s2));
  await up(1); await step(120);
  await page.evaluate(() => { window.__sv.game.race.player.charge = 1; }); // test-only: fill the charge to check the button
  await down(2, 700, 320); await step(40);
  s = await st();
  await page.screenshot({ path: '.playwright-mcp/touch-boost.png' });
  if (!s.boosting) fail('right thumb did not boost: ' + JSON.stringify(s));
  await up(2); await step(10);
  await page.tap('#hud-pause'); await step(3);
  const paused = await page.evaluate(() => window.__sv.game.paused);
  await page.screenshot({ path: '.playwright-mcp/touch-pause.png' });
  await page.goto(base + '?test=1&touch=1&mute=1&state=results&heat=2'); await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 }); await step(60); await page.screenshot({ path: '.playwright-mcp/touch-results.png' });
  await page.goto(base + '?test=1&touch=1&mute=1&state=ending'); await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 }); await step(60); await page.screenshot({ path: '.playwright-mcp/touch-ending.png' });
  if (!paused) fail('pause button did not pause');
  console.log('touch steering ok');

  // --- tilt steering (simulated sensor) ---
  await page.goto(base + '?test=1&touch=1&mute=1&seed=7');
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 });
  const pump = page.evaluate(async () => { for (let i = 0; i < 50; i++) { window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 0, gamma: 0 })); await new Promise((r) => setTimeout(r, 80)); } });
  await page.tap('[data-act="start-tilt"]');
  await pump;
  await step(120 * 9.5);
  s = await st();
  if (!s.tilt) fail('tilt mode not active: ' + JSON.stringify(s));
  const d1 = s.d;
  await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 18, gamma: 0 })));
  await step(70);
  s = await st();
  await page.screenshot({ path: '.playwright-mcp/touch-tilt.png' });
  if (!(s.tiltSteer > 0.5) || !(s.d > d1 + 0.5)) fail('tilt did not steer: ' + JSON.stringify(s) + ' from d ' + d1);
  await down(3, 150, 250); await step(20);
  const air = await page.evaluate(() => window.__sv.touch.air);
  if (!air) fail('left thumb is not the airbrake in tilt mode');
  await up(3);
  console.log('tilt steering ok (simulated sensor)');
  if (errors.length) fail('page errors: ' + errors.join('; '));
  if (!process.exitCode) console.log('TOUCH CHECK PASSED');
}, { width: W, height: H, touch: true, timeoutMs: 90000 });
process.exit(process.exitCode || 0);
