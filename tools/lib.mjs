// Shared helper: start Vite in-process, open one headless page, always clean up.
import { createServer } from 'vite';
import { chromium } from 'playwright';

export async function withPage(fn, { width = 1280, height = 720, touch = false, timeoutMs = 120000 } = {}) {
  let server, browser;
  const killer = setTimeout(() => { console.error('TIMEOUT, exiting'); process.exit(2); }, timeoutMs);
  try {
    server = await createServer({ logLevel: 'error', server: { port: 5199, strictPort: false, host: '127.0.0.1' } });
    await server.listen();
    const base = server.resolvedUrls.local[0];
    browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { errors.push(String(e)); console.error('PAGE ERROR:', e.message); });
    page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE:', m.text()); });
    return await fn(page, base, errors);
  } finally {
    clearTimeout(killer);
    if (browser) await browser.close().catch(() => {});
    if (server) await server.close().catch(() => {});
  }
}
