// Opens the deployed page, starts a race with real key presses, and reports errors and frame rate.
import { chromium } from 'playwright';
const url = process.argv[2] || 'https://ndesmo.github.io/one-prompt-game3/';
const killer = setTimeout(() => { console.error('TIMEOUT'); process.exit(2); }, 80000);
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => { bad++; console.error('PAGE ERROR:', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { bad++; console.error('CONSOLE:', m.text()); } });
  page.on('requestfailed', (r) => { bad++; console.error('REQUEST FAILED:', r.url()); });
  await page.goto(url + '?mute=1');
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '.playwright-mcp/public-title.png' });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter'); // skip the fly-over
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(12000);
  const s = await page.evaluate(() => ({ fps: window.__sv.fps(), st: window.__sv.state() }));
  await page.screenshot({ path: '.playwright-mcp/public-race.png' });
  console.log('public page ok:', JSON.stringify(s).slice(0, 300), 'errors', bad);
} finally { clearTimeout(killer); await browser.close(); }
process.exit(bad ? 1 : 0);
