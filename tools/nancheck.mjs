// Steps through a stretch of a heat and reports frames where a large part of the picture is
// pure black (the signature of a NaN pixel spread by the bloom pass).
//   node tools/nancheck.mjs "<query>" [frames] [ticksPerFrame]
import { withPage } from './lib.mjs';
const [query = 'heat=3&lap=1&s=0.80&go=1&auto=1&nointro=1', frames = '60', per = '6', hide = ''] = process.argv.slice(2);
let bad = 0;
await withPage(async (page, base) => {
  await page.goto(`${base}?test=1&mute=1&${query}`);
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 });
  await page.evaluate((h) => { for (const i of h.split(',').filter(Boolean)) window.__sv.scene.children[Number(i)].visible = false; }, hide);
  await page.evaluate(() => window.__sv.step(400));
  for (let i = 0; i < Number(frames); i++) {
    const r = await page.evaluate((n) => {
      const s = window.__sv; s.step(n); s.draw(n / 120);
      // Copy the frame in the same task it was drawn in (the drawing buffer is cleared afterwards).
      const c2 = window.__nc || (window.__nc = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }));
      const g = c2.getContext('2d', { willReadFrequently: true }); g.drawImage(s.renderer.domElement, 0, 0, 64, 36);
      const d = g.getImageData(0, 0, 64, 36).data; let black = 0; const tot = 64 * 36;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] === 0) black++;
      return { black, tot, sf: s.state().sf };
    }, Number(per));
    if (r.black > r.tot * 0.4) { bad++; console.log(`frame ${i}: ${r.black}/${r.tot} black at lap fraction ${r.sf.toFixed(4)}`); if (bad < 3) await page.screenshot({ path: `.playwright-mcp/nan-${bad}.png` });
      // Find the culprit: hide each top-level object in turn and draw again.
      const who = await page.evaluate(() => {
        const s = window.__sv, c2 = window.__nc, g = c2.getContext('2d');
        const blackNow = () => { s.draw(0); g.drawImage(s.renderer.domElement, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data; let b = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] === 0) b++; return b; };
        const out = ['still ' + blackNow()];
        s.scene.children.forEach((o, i) => { if (!o.visible) return; o.visible = false; const b = blackNow(); o.visible = true; if (b < 200) out.push(i + ':' + o.type + ':' + (o.material ? o.material.type : '') + ':' + (o.geometry && o.geometry.attributes.position ? o.geometry.attributes.position.count : o.children.length) + ' -> ' + b); });
        return out;
      });
      console.log('  culprit search:', who.join(' | '));
    }
  }
  console.log(bad ? `NAN CHECK FAILED: ${bad} black frames` : 'NAN CHECK PASSED');
}, { timeoutMs: 100000 });
process.exit(bad ? 1 : 0);
