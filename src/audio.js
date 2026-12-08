// All sound is synthesised here with WebAudio: engine, wind, rain, thunder, effects and a
// sequenced synth score that builds from heat to heat. No audio files.
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Chords as MIDI notes (root in the bass octave, then triad). D minor for the race.
const PROG_RACE = [
  [38, 62, 65, 69], [38, 62, 65, 69], [34, 58, 62, 65], [34, 58, 62, 65],
  [41, 60, 65, 69], [41, 60, 65, 69], [36, 60, 64, 67], [33, 57, 61, 64],
];
const PROG_END = [
  [41, 60, 65, 69], [36, 60, 64, 67], [38, 62, 65, 69], [34, 58, 62, 65],
  [41, 60, 65, 69], [36, 60, 64, 67], [34, 58, 62, 65], [36, 60, 64, 67],
];
const LEAD = [74, 0, 77, 0, 76, 74, 0, 72, 74, 0, 0, 69, 0, 72, 0, 0, 74, 0, 77, 0, 79, 77, 0, 76, 74, 0, 0, 0, 72, 0, 69, 0];
const LEAD_END = [77, 0, 0, 76, 0, 0, 72, 0, 74, 0, 0, 0, 0, 0, 69, 72, 77, 0, 0, 79, 0, 0, 76, 0, 74, 0, 0, 0, 0, 0, 0, 0];

export class GameAudio {
  constructor() { this.ctx = null; this.muted = false; this.scene = { mode: 'title', heat: 0, rain: 0, final: false, racing: false }; }

  start() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    comp.connect(this.master); this.master.connect(ctx.destination);
    this.out = comp;
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(comp);
    this.music = ctx.createGain(); this.music.gain.value = 0.42; this.music.connect(comp);
    // Echo for the arpeggio and lead.
    this.delay = ctx.createDelay(1); this.delay.delayTime.value = 0.33;
    const fb = ctx.createGain(); fb.gain.value = 0.35;
    const dl = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 2400;
    this.delay.connect(dl); dl.connect(fb); fb.connect(this.delay); dl.connect(this.music);

    // Noise buffer shared by wind, rain, thunder and drums.
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const loopNoise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };

    // Engine: two detuned saws and a sub, through a filter that opens with speed.
    const e = (this.eng = {});
    e.filter = ctx.createBiquadFilter(); e.filter.type = 'lowpass'; e.filter.frequency.value = 300; e.filter.Q.value = 2.5;
    e.gain = ctx.createGain(); e.gain.gain.value = 0;
    e.oscs = [['sawtooth', 1, 0.5], ['sawtooth', 1.008, 0.4], ['square', 0.5, 0.35], ['sawtooth', 2.01, 0.12]].map(([type, mul, g]) => {
      const o = ctx.createOscillator(); o.type = type; const gn = ctx.createGain(); gn.gain.value = g;
      o.connect(gn); gn.connect(e.filter); o.start(); return { o, mul };
    });
    e.filter.connect(e.gain); e.gain.connect(this.sfx);
    e.whine = ctx.createOscillator(); e.whine.type = 'sine'; e.whineGain = ctx.createGain(); e.whineGain.gain.value = 0;
    e.whine.connect(e.whineGain); e.whineGain.connect(this.sfx); e.whine.start();
    // Wind rush.
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.Q.value = 0.5;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    loopNoise().connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.sfx);
    // Rain.
    const rf = ctx.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 2200;
    this.rainG = ctx.createGain(); this.rainG.gain.value = 0;
    loopNoise().connect(rf); rf.connect(this.rainG); this.rainG.connect(this.sfx);
    // Boost roar.
    const bf = ctx.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = 500;
    this.boostG = ctx.createGain(); this.boostG.gain.value = 0;
    loopNoise().connect(bf); bf.connect(this.boostG); this.boostG.connect(this.sfx);
    // Scrape.
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 3200; sf.Q.value = 1.2;
    this.scrapeG = ctx.createGain(); this.scrapeG.gain.value = 0;
    loopNoise().connect(sf); sf.connect(this.scrapeG); this.scrapeG.connect(this.sfx);

    this.step = 0; this.nextT = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 30);
  }

  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.8; return this.muted; }
  setScene(s) { Object.assign(this.scene, s); }

  // Called every frame with the player's state.
  update(st) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime, e = this.eng, sp = Math.max(0, st.speed), on = +st.active || 0;
    const f = 44 + sp * 1.15 + st.throttle * 6 + (st.boosting ? 14 : 0);
    for (const { o, mul } of e.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.05);
    e.filter.frequency.setTargetAtTime(260 + sp * 26 + st.throttle * 500 + (st.boosting ? 1400 : 0), t, 0.08);
    e.gain.gain.setTargetAtTime(on * (0.1 + 0.1 * st.throttle + (st.boosting ? 0.07 : 0)), t, 0.08);
    e.whine.frequency.setTargetAtTime(300 + sp * 16, t, 0.05);
    e.whineGain.gain.setTargetAtTime(on * Math.min(0.035, sp * 0.0004), t, 0.1);
    const w = Math.min(1.4, sp / 86);
    this.windF.frequency.setTargetAtTime(350 + sp * 14, t, 0.1);
    this.windG.gain.setTargetAtTime((0.03 + on * w * w * 0.2) * (1 + this.scene.rain * 0.4), t, 0.15);
    this.rainG.gain.setTargetAtTime(this.scene.rain * 0.07, t, 0.5);
    this.boostG.gain.setTargetAtTime(on && st.boosting ? 0.3 : 0, t, 0.06);
    this.scrapeG.gain.setTargetAtTime(on && st.scrape ? 0.12 : 0, t, 0.03);
  }

  // --- one-shot sounds ---------------------------------------------------------
  tone(freq, dur, type = 'sine', gain = 0.2, dest = this.sfx, when = 0, slide = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, type, freq, gain, dest = this.sfx, when = 0, q = 1, sweep = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  event(type, a = {}) {
    if (!this.ctx) return;
    if (type === 'count') this.tone(440, 0.22, 'square', 0.12);
    else if (type === 'go') { this.tone(880, 0.6, 'square', 0.14); this.tone(1320, 0.6, 'sine', 0.08); }
    else if (type === 'pad') { this.noise(0.7, 'bandpass', 500, 0.4, this.sfx, 0, 1.2, 8); this.tone(180, 0.5, 'sawtooth', 0.12, this.sfx, 0, 3); }
    else if (type === 'gate') { [0, 0.06, 0.12].forEach((w, i) => this.tone(660 * Math.pow(1.26, i), 0.28, 'triangle', 0.16, this.sfx, w)); this.noise(0.25, 'highpass', 5000, 0.12); }
    else if (type === 'wall') { this.noise(0.28, 'lowpass', 900, 0.5 + a.hard * 0.4); this.tone(70, 0.25, 'sine', 0.5, this.sfx, 0, 0.5); this.noise(0.18, 'highpass', 4000, 0.18); }
    else if (type === 'bump') { this.tone(110, 0.14, 'triangle', 0.3, this.sfx, 0, 0.6); this.noise(0.1, 'bandpass', 1200, 0.2); }
    else if (type === 'lap') { this.tone(784, 0.18, 'triangle', 0.14); this.tone(1175, 0.4, 'triangle', 0.14, this.sfx, 0.12); }
    else if (type === 'finish') { [587, 740, 880, 1175].forEach((f, i) => this.tone(f, 1.2, 'triangle', 0.13, this.sfx, i * 0.11)); }
    else if (type === 'menu') this.tone(520, 0.12, 'triangle', 0.12);
    else if (type === 'pass') this.noise(0.5, 'bandpass', 700, 0.22, this.sfx, 0, 0.8, 0.4);
    else if (type === 'thunder') {
      const near = Math.max(0, 1 - a.dist / 1500), when = Math.min(3.5, a.dist / 340);
      this.noise(2.6 + near * 2, 'lowpass', 500 + near * 900, 0.35 + near * 0.6, this.sfx, when, 0.4, 0.12);
      if (near > 0.5) this.noise(0.25, 'highpass', 2500, 0.3 * near, this.sfx, when);
      this.tone(52, 2.2, 'sine', 0.3 + near * 0.3, this.sfx, when + 0.05, 0.6);
    }
  }

  // --- music -----------------------------------------------------------------------
  schedule() {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const sc = this.scene;
    const bpm = sc.mode === 'ending' ? 108 : sc.mode === 'race' ? 126 + sc.heat * 5 : 112;
    const s16 = 60 / bpm / 4;
    if (this.nextT < ctx.currentTime) this.nextT = ctx.currentTime + 0.05;
    while (this.nextT < ctx.currentTime + 0.16) { this.playStep(this.step, this.nextT, s16); this.step++; this.nextT += s16; }
  }
  playStep(step, t, s16) {
    const sc = this.scene, when = t - this.ctx.currentTime;
    const racing = sc.mode === 'race' && sc.racing;
    const ending = sc.mode === 'ending';
    const prog = ending ? PROG_END : PROG_RACE;
    const bar = Math.floor(step / 16) % prog.length, pos = step % 16, chord = prog[bar];
    const heat = sc.heat, hot = racing && (heat >= 2 || sc.final);
    const m = this.music;
    // Pad: one soft chord per bar, always.
    if (pos === 0) for (const n of chord.slice(1)) this.padNote(NOTE(n), s16 * 16, when, racing ? 0.035 : 0.05);
    if (racing) {
      if (pos % 4 === 0) { this.tone(150, 0.22, 'sine', 0.55, m, when, 0.28); this.noise(0.03, 'highpass', 3000, 0.1, m, when); }
      if (pos % 8 === 4) { this.noise(0.16, 'bandpass', 1700, 0.3, m, when, 0.8); this.tone(190, 0.1, 'triangle', 0.15, m, when, 0.6); }
      if (heat >= 1 || sc.final ? pos % 2 === 0 || hot : pos % 4 === 2) this.noise(pos % 4 === 2 ? 0.09 : 0.035, 'highpass', 7500, pos % 4 === 2 ? 0.1 : 0.05, m, when);
      // Bass: driving eighths with an octave jump.
      const bn = chord[0] + (pos % 8 === 6 ? 12 : 0) + (pos === 14 ? 7 : 0);
      if (pos % 2 === 0 || (hot && pos % 4 === 3)) this.bassNote(NOTE(bn), s16 * 1.6, when);
      if (heat >= 1) {
        const arp = [chord[1], chord[2], chord[3], chord[2] + 12, chord[3], chord[2], chord[1] + 12, chord[3]];
        if (pos % 2 === 0 || hot) this.arpNote(NOTE(arp[pos % 8] + 12), s16 * 0.9, when, 0.05);
      }
      if (hot) { const ln = LEAD[(Math.floor(step / 16) % 2) * 16 + pos]; if (ln) this.leadNote(NOTE(ln), s16 * 2.4, when); }
    } else {
      // Menus: slow arpeggio over the pad.
      const arp = [chord[1], chord[3], chord[2] + 12, chord[3]];
      if (pos % 4 === 0) this.arpNote(NOTE(arp[(pos / 4) % 4] + (ending ? 12 : 0)), s16 * 3, when, 0.06);
      if (ending) {
        const ln = LEAD_END[(Math.floor(step / 16) % 2) * 16 + pos]; if (ln) this.leadNote(NOTE(ln), s16 * 5, when);
        if (pos % 8 === 0) this.tone(NOTE(chord[0]), s16 * 7, 'triangle', 0.22, m, when);
      }
    }
  }
  env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); }
  padNote(freq, dur, when, gain) {
    const ctx = this.ctx, t = ctx.currentTime + when, f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 1100; this.env(g, t, 0.5, gain, dur * 1.25);
    for (const det of [-7, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur * 1.3); }
    f.connect(g); g.connect(this.music);
  }
  bassNote(freq, dur, when) {
    const ctx = this.ctx, t = ctx.currentTime + when, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = freq; f.type = 'lowpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(160, t + dur);
    this.env(g, t, 0.006, 0.3, dur); o.connect(f); f.connect(g); g.connect(this.music); o.start(t); o.stop(t + dur + 0.05);
  }
  arpNote(freq, dur, when, gain) {
    const ctx = this.ctx, t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = freq; this.env(g, t, 0.004, gain, dur);
    o.connect(g); g.connect(this.music); g.connect(this.delay); o.start(t); o.stop(t + dur + 0.05);
  }
  leadNote(freq, dur, when) {
    const ctx = this.ctx, t = ctx.currentTime + when, f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 3; this.env(g, t, 0.02, 0.085, dur);
    for (const det of [-9, 9]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
    f.connect(g); g.connect(this.music); g.connect(this.delay);
  }
}
