// Runs the game in real time (no test stepping) with real keys, to check frame rate, audio
// start-up and console errors.  node tools/realtime.mjs [query] [seconds] [name]
import { withPage } from './lib.mjs';
const [query = '', secs = '8', name = 'realtime'] = process.argv.slice(2);
await withPage(async (page, base, errors) => {
  await page.goto(`${base}?${query}`);
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 });
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.keyboard.down('ArrowUp');
  const fpsList = [];
  for (let i = 0; i < Number(secs); i++) {
    await page.waitForTimeout(1000);
    if (i === 5) { await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(250); await page.keyboard.up('ArrowLeft'); }
    fpsList.push(Math.round(await page.evaluate(() => window.__sv.fps())));
  }
  const st = await page.evaluate(() => window.__sv.state());
  await page.screenshot({ path: `.playwright-mcp/${name}.png` });
  console.log('fps per second:', fpsList.join(' '), '| mode', st.mode, 'u', st.u.toFixed(1), 'tris', st.tris, '| errors', errors.length);
}, { timeoutMs: 60000 });
process.exit(0);
