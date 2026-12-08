// Screenshot any state of the game. Usage:
//   node tools/shot.mjs <name> "<query string>" [steps] [width] [height]
// e.g. node tools/shot.mjs slot "heat=2&lap=1&s=0.3&auto=1" 240
// Saves .playwright-mcp/<name>.png. Runs the page in test mode and steps time by hand.
import { withPage } from './lib.mjs';
const [name = 'shot', query = '', steps = '120', w = '1280', h = '720'] = process.argv.slice(2);
const t0 = Date.now();
await withPage(async (page, base) => {
  await page.goto(`${base}?test=1&${query}`);
  await page.waitForFunction(() => window.__sv && (!window.__sv.ready || window.__sv.ready()), null, { timeout: 60000 });
  await page.evaluate((n) => window.__sv.step(n), Number(steps));
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ ...window.__sv.state(), fps: window.__sv.fps() }));
  await page.screenshot({ path: `.playwright-mcp/${name}.png` });
  console.log(`saved .playwright-mcp/${name}.png in ${Date.now() - t0} ms`, JSON.stringify(st));
}, { width: Number(w), height: Number(h) });
process.exit(0);
