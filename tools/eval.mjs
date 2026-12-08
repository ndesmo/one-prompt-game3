// Like shot.mjs, but runs a JavaScript snippet in the page before the screenshot.
//   node tools/eval.mjs <name> "<query>" <ticks> "<js>"
import { withPage } from './lib.mjs';
const [name = 'eval', query = '', steps = '120', js = ''] = process.argv.slice(2);
await withPage(async (page, base) => {
  await page.goto(`${base}?test=1&${query}`);
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 60000 });
  await page.evaluate((n) => window.__sv.step(n), Number(steps));
  const out = await page.evaluate(js);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `.playwright-mcp/${name}.png` });
  console.log('saved', name, JSON.stringify(out));
});
process.exit(0);
