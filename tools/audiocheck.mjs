// Starts a race with a real key press, taps an analyser onto the game's master output and
// reports the signal level: proves sound is being produced (not what it sounds like).
import { withPage } from './lib.mjs';
let ok = false;
await withPage(async (page, base, errors) => {
  await page.goto(base + '?heat=3&nointro=1');
  await page.waitForFunction(() => window.__sv && window.__sv.ready(), null, { timeout: 20000 });
  await page.keyboard.press('Enter');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(6500);
  const r = await page.evaluate(async () => {
    const a = window.__sv.audio; if (!a.ctx) return { err: 'no audio context' };
    const an = a.ctx.createAnalyser(); an.fftSize = 2048; a.master.connect(an);
    const buf = new Float32Array(2048), freq = new Uint8Array(1024); let peak = 0, sum = 0, n = 0; const bands = [0, 0, 0];
    for (let i = 0; i < 30; i++) {
      await new Promise((res) => setTimeout(res, 100));
      an.getFloatTimeDomainData(buf); an.getByteFrequencyData(freq);
      for (const v of buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; n++; }
      for (let k = 0; k < 1024; k++) bands[k < 12 ? 0 : k < 120 ? 1 : 2] += freq[k];
    }
    const hz = a.ctx.sampleRate / 2048;
    return { state: a.ctx.state, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / n).toFixed(4), lowBelowHz: Math.round(12 * hz), midBelowHz: Math.round(120 * hz), bands: bands.map((b) => Math.round(b / 30)) };
  });
  console.log('audio:', JSON.stringify(r), 'page errors', errors.length);
  ok = !r.err && r.state === 'running' && r.rms > 0.01 && r.peak < 1.0 && !errors.length;
  console.log(ok ? 'AUDIO CHECK PASSED' : 'AUDIO CHECK FAILED (silent, clipping or errors)');
}, { timeoutMs: 50000 });
process.exit(ok ? 0 : 1);
