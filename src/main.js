import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildTrack, makeFrame, HALF_WIDTH } from './track.js';
import { Race, DT, LAPS, HEATS, POINTS, PILOTS, TUNE, makeCourse } from './sim.js';
import { buildWorld } from './world.js';
import { createEnv, HEAT_PRESETS } from './env.js';
import { loadSkiffModel, makeSkiff, Trails } from './skiff.js';
import { Streaks, Sparks, Bolts } from './fx.js';
import { GameAudio } from './audio.js';
import { initInput, readInput, consume, clearPressed, press, touch } from './input.js';
import { initTouch, isTouch, enableTilt, setTilt, tiltAvailable, calibrateTilt } from './touch.js';
import { clamp, mulberry32 } from './rng.js';

const Q = new URLSearchParams(location.search);
const qn = (k, d) => (Q.has(k) ? Number(Q.get(k)) : d);
const TEST = Q.get('test') === '1'; // time only advances through __sv.step()
const FAST = qn('fast', 1);
const SEED = qn('seed', 1234);
const TOUCH = isTouch();
const LOW = Q.get('q') === 'low' || (TOUCH && Q.get('q') !== 'high');
const INTRO = 4.4;

// --- renderer ---------------------------------------------------------------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, qn('pr', LOW ? 1.25 : 1.5)));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, 1, 0.5, 6000);

const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: LOW ? 0 : 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
// A single overflowing highlight (infinity in a half-float buffer) turns into a black rectangle
// once the bloom blurs it, so the picture is limited to a sane range first.
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; bvec3 ok = lessThan(abs(c), vec3(1.0e4)); c = vec3(ok.r ? c.r : 24.0, ok.g ? c.g : 24.0, ok.b ? c.b : 24.0); gl_FragColor = vec4(clamp(c, 0.0, 24.0), 1.0); }',
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// --- world ------------------------------------------------------------------
const track = buildTrack();
const env = createEnv(scene, renderer);
if (LOW) env.sun.shadow.mapSize.set(1024, 1024);
env.set('dusk');
const world = buildWorld(scene, track, makeCourse(track), env);
const streaks = new Streaks(scene, LOW ? 2500 : 5000);
const sparks = new Sparks(scene);
const bolts = new Bolts(scene);
env.pickTarget = (rand) => {
  // Lightning goes for a turbine somewhere ahead of the camera.
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const c = world.turbines.filter((t) => { const d = t.hub.clone().sub(camera.position); const l = d.length(); return l > 150 && l < 1300 && d.dot(fwd) / l > 0.2; });
  const list = c.length ? c : world.turbines;
  const t = list[Math.floor(rand() * list.length)];
  return t.hub.clone().setY(t.hub.y + 40);
};
env.onStrike = (tgt, dist) => { if (tgt) bolts.strike(tgt); audio.event('thunder', { dist }); };
let skiffs = [];
let trails = null;
let ready = false;

// --- game state ---------------------------------------------------------------
const game = {
  mode: 'title', // title | race | results | ending
  heat: 0, race: null, cup: PILOTS.map(() => 0), heatResults: [], overT: 0, simTime: 0, msgT: 0, goT: 0, endingPlace: 0,
  paused: false, wrongT: 0, lastPlace: 0,
};
initInput();
const touchUI = initTouch();
const audio = new GameAudio();
if (!TEST && Q.get('mute') !== '1') {
  const wake = () => audio.start();
  addEventListener('keydown', wake); addEventListener('pointerdown', wake);
}
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') audio.toggleMute();
  if ((e.code === 'Escape' || e.code === 'KeyP') && game.mode === 'race') setPaused(!game.paused);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && game.mode === 'race' && game.race.started && !game.race.over) setPaused(true); });

const best = { lap: Number(localStorage.getItem('stormvane.bestLap') || 0) };

function startHeat(i, opts = {}) {
  game.heat = i;
  game.race = new Race(track, i, SEED, { intro: opts.demo || opts.lap || opts.s || Q.get('nointro') === '1' ? 0 : INTRO });
  game.mode = 'race';
  game.overT = 0; game.wrongT = 0; game.lastPlace = 0;
  env.set(Q.get('env') || opts.env || HEAT_PRESETS[i]);
  const r = game.race;
  if (opts.demo) { r.craft.forEach((c) => { c.auto = true; }); r.countdown = 0.01; }
  if (opts.pace) r.pace = opts.pace;
  if (Q.get('auto') === '1') r.player.auto = true;
  if (opts.lap || opts.s) {
    // Jump straight into the race at a given lap and place on the lap.
    const L = track.length;
    const base = ((opts.lap || 1) - 1) * L + (opts.s || 0) * L;
    r.countdown = 0.01;
    r.craft.forEach((c, n) => {
      c.dist = base + [0, 30, 16, -16, -30, -44][n];
      c.s = track.wrap(c.dist); c.u = opts.pace ? 40 : 70; c.lap = Math.floor(c.dist / L) + 1; c.d = n === 0 ? 0 : c.lane;
    });
  }
  showScreen(null);
  hud.classList.toggle('hidden', !!opts.demo || r.intro > 0);
  E.count.textContent = '';
  E.msg.classList.remove('on', 'warn');
  camState.init = false; camState.tv = null;
  if (trails) trails.reset();
  if (!opts.demo && r.intro > 0) {
    E.cardSub.textContent = HEATS[i].sub.toUpperCase();
    E.cardName.textContent = HEATS[i].name;
    E.cardLine.textContent = HEATS[i].line;
    card.classList.remove('hidden');
  } else card.classList.add('hidden');
  setTouchLive(!opts.demo);
}

function setTouchLive(on) {
  touch.active = TOUCH && on;
  touchEl.classList.toggle('hidden', !(TOUCH && on));
  touchEl.classList.toggle('live', TOUCH && on);
  E.pause.classList.toggle('hidden', !(TOUCH && on));
  if (!on) touchUI.clear();
}

function setPaused(p) {
  if (game.mode !== 'race') return;
  game.paused = p;
  if (p) {
    const steer = TOUCH ? `<div class="btn" data-act="steer">STEERING: ${touch.tilt ? 'TILT' : 'TOUCH'}</div>` : '';
    showScreen(`<h2>PAUSED</h2><div><div class="btn main" data-act="resume">RESUME</div><div class="btn" data-act="restart">RESTART HEAT</div>${steer}<div class="btn" data-act="mute">SOUND: ${audio.muted ? 'OFF' : 'ON'}</div></div>${TOUCH ? '' : '<p class="small" style="margin-top:3vh">ESC resume · R restart heat · M sound</p>'}`);
    setTouchLive(false);
  } else { showScreen(null); setTouchLive(true); }
}

const dot = (i) => `<td class="dot"><i style="background:#${new THREE.Color(PILOTS[i].color).getHexString()}"></i></td>`;
function finishHeat() {
  const cls = game.race.classification();
  // Rivals still on the road get a projected time from the distance they have left.
  cls.forEach((e) => { if (!e.time && game.race.started) e.time = game.race.time + Math.max(0, LAPS * track.length - e.craft.dist) / Math.max(e.craft.u, 55); });
  cls.forEach((e) => { game.cup[e.craft.i] += POINTS[e.place - 1]; });
  game.heatResults.push(cls.map((e) => ({ i: e.craft.i, place: e.place, time: e.time })));
  game.mode = 'results';
  hud.classList.add('hidden');
  setTouchLive(false);
  const rows = cls.map((e) => `<tr class="${e.craft.isPlayer ? 'me' : ''}"><td>${e.place}</td>${dot(e.craft.i)}<td>${e.craft.name}</td><td class="r">${e.time ? fmt(e.time) : '—'}</td><td class="r">+${POINTS[e.place - 1]}</td><td class="r">${game.cup[e.craft.i]} pts</td></tr>`).join('');
  const last = game.heat >= HEATS.length - 1;
  const me = game.race.player;
  const lapLine = me.bestLap ? `<p class="small">YOUR BEST LAP ${fmt(me.bestLap)}${best.lap ? ' · RECORD ' + fmt(best.lap) : ''}</p>` : '';
  showScreen(`<h3>${HEATS[game.heat].sub.toUpperCase()}</h3><h2>${HEATS[game.heat].name} — RESULT</h2><div class="panel"><table>${rows}</table></div>${lapLine}<div class="go" data-act="enter">${TOUCH ? 'TAP' : 'ENTER'} — ${last ? 'THE CUP' : 'NEXT HEAT'}</div>`);
}

function cupOrder() {
  return PILOTS.map((p, i) => ({ i, name: p.name, pts: game.cup[i] })).sort((a, b) => b.pts - a.pts || a.i - b.i);
}

function showEnding() {
  startHeat(0, { demo: true, env: 'dawn', pace: 0.55, s: 0.53 });
  game.mode = 'ending';
  const order = cupOrder();
  const place = order.findIndex((o) => o.i === 0) + 1;
  const rows = order.map((o, n) => `<tr class="${o.i === 0 ? 'me' : ''}"><td>${n + 1}</td>${dot(o.i)}<td>${o.name}</td><td class="r">${o.pts} pts</td></tr>`).join('');
  const line = place === 1 ? 'The storm has blown itself out, and the Stormvane Cup is yours.'
    : place <= 3 ? `The storm has blown itself out. You are on the podium; the cup goes to ${order[0].name}.`
      : `The storm has blown itself out. The cup goes to ${order[0].name} — the line will be here next year.`;
  showScreen(`<h3>FIRST LIGHT OVER VANE CANYON</h3><h2>THE STORMVANE CUP</h2><p class="big">${line}</p><div class="panel"><table>${rows}</table></div><p class="small" style="margin-top:2vh">STORMVANE — a game made by an AI from a single prompt</p><div class="go" data-act="enter">${TOUCH ? 'TAP' : 'ENTER'} — TITLE</div>`);
  game.endingPlace = place;
}

function showTitle() {
  game.cup = PILOTS.map(() => 0);
  game.heatResults = [];
  startHeat(0, { demo: true });
  game.mode = 'title';
  const keys = TOUCH
    ? '<div class="keys">Tilt the phone to steer · left thumb airbrake · right thumb boost</div><div class="go" data-act="start-tilt">TAP TO RACE</div><div class="btn" data-act="start-touch" style="font-size:2vh">or steer by touch</div>'
    : '<div class="keys"><b>W</b>/<b>↑</b> accelerate &nbsp; <b>A</b> <b>D</b>/<b>←</b> <b>→</b> steer &nbsp; <b>SHIFT</b> airbrake for tight bends &nbsp; <b>SPACE</b> boost</div><div class="go" data-act="enter">PRESS ENTER</div>';
  showScreen(`<h3>THE FIRST STORM OF THE SEASON</h3><h1>STORMVANE</h1><p>Three heats through Vane Canyon as the weather comes in.</p>${keys}`, true);
}

// --- HUD --------------------------------------------------------------------
const hud = document.getElementById('hud');
const screen = document.getElementById('screen');
const card = document.getElementById('card');
const touchEl = document.getElementById('touch');
const el = (id) => document.getElementById(id);
const E = { pos: el('pos-n'), suf: el('pos-suffix'), lap: el('lap-n'), time: el('time-now'), best: el('time-best'), speed: el('speed-n'), fill: el('boost-fill'), boost: el('hud-boost'), msg: el('hud-msg'), count: el('hud-count'), cardSub: el('card-sub'), cardName: el('card-name'), cardLine: el('card-line'), pause: el('hud-pause'), map: el('map') };
E.boost.dataset.hint = TOUCH ? '  —  RIGHT THUMB' : '  —  SPACE';
function showScreen(html, plain = false) {
  if (html == null) { screen.classList.add('hidden'); screen.innerHTML = ''; } else { screen.classList.remove('hidden'); screen.classList.toggle('plain', plain); screen.classList.toggle('side', /class="panel"/.test(html)); screen.innerHTML = html; }
}
function fmt(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
function message(text, secs = 2, warn = false) { E.msg.textContent = text; E.msg.classList.add('on'); E.msg.classList.toggle('warn', warn); game.msgT = secs; }
const SUF = ['st', 'nd', 'rd', 'th', 'th', 'th'];
const ORD = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'];

// Clicks and taps on menus.
screen.addEventListener('click', async (e) => {
  const act = (e.target.closest('[data-act]') || {}).dataset ? e.target.closest('[data-act]').dataset.act : (game.paused ? '' : 'enter');
  if (act === 'start-tilt') { const ok = await enableTilt(); setTilt(ok); touchUI.refresh(); press('Enter'); }
  else if (act === 'start-touch') { setTilt(false); press('Enter'); }
  else if (act === 'resume') setPaused(false);
  else if (act === 'restart') { game.paused = false; startHeat(game.heat); }
  else if (act === 'mute') { audio.toggleMute(); setPaused(true); }
  else if (act === 'steer') { if (touch.tilt) setTilt(false); else if (tiltAvailable()) setTilt(true); else { const ok = await enableTilt(); setTilt(ok); } setPaused(true); }
  else if (act === 'enter') press('Enter');
});
E.pause.addEventListener('pointerdown', (e) => { e.stopPropagation(); setPaused(true); });

// Minimap: the circuit from above with a dot per skiff.
const mapCtx = E.map.getContext('2d');
const mapPts = (() => {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of track.P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const sc = 196 / Math.max(x1 - x0, z1 - z0), ox = (220 - (x1 - x0) * sc) / 2, oz = (220 - (z1 - z0) * sc) / 2;
  const f = (p) => [ox + (p.x - x0) * sc, oz + (p.z - z0) * sc];
  return { f, line: track.P.filter((_, i) => i % 6 === 0).map(f) };
})();
const mp = new THREE.Vector3();
function drawMap(r) {
  const g = mapCtx;
  g.clearRect(0, 0, 220, 220);
  g.lineJoin = 'round';
  for (const [w, col] of [[9, 'rgba(8,10,16,0.55)'], [3.5, 'rgba(255,255,255,0.85)']]) {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath();
    mapPts.line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath(); g.stroke();
  }
  const [sx, sy] = mapPts.f(track.P[0]);
  g.fillStyle = '#fff'; g.fillRect(sx - 2, sy - 7, 4, 14);
  for (let i = r.craft.length - 1; i >= 0; i--) {
    const c = r.craft[i];
    const [x, y] = mapPts.f(track.point(c.s, c.d, 0, mp));
    g.beginPath(); g.arc(x, y, i === 0 ? 7.5 : 5, 0, 7);
    g.fillStyle = '#' + new THREE.Color(c.color).getHexString(); g.fill();
    g.lineWidth = i === 0 ? 3 : 1.5; g.strokeStyle = i === 0 ? '#fff' : 'rgba(0,0,0,0.7)'; g.stroke();
  }
}

// --- one simulation tick ----------------------------------------------------
function tick() {
  game.simTime += DT;
  const r = game.race;
  const enter = consume('Enter') || (game.mode !== 'race' && consume('Space'));
  if (enter && game.mode !== 'race') audio.event('menu');
  const pl = r.player;
  if (game.mode === 'race' && !pl.auto && !pl.finished) readInput(pl.in);
  const wasStarted = r.started;
  r.step();
  for (const ev of r.events) handleEvent(ev);
  r.events.length = 0;
  if (game.msgT > 0) { game.msgT -= DT; if (game.msgT <= 0) E.msg.classList.remove('on', 'warn'); }

  if (game.mode === 'title') {
    if (enter) startHeat(qn('heat', 1) - 1);
  } else if (game.mode === 'race') {
    // The fly-over before the lights can be skipped.
    if (!r.started && r.countdown > 3.6) { if (enter) r.countdown = 3.6; } else if (!card.classList.contains('hidden')) { card.classList.add('hidden'); hud.classList.remove('hidden'); }
    if (r.started && !wasStarted) calibrateTilt();
    if (r.over) { game.overT += DT; if (game.overT > 3.4) finishHeat(); }
    if (consume('KeyR') && r.started && !pl.finished) { pl.d = clamp(pl.d, -6, 6); pl.psi = 0; pl.u = Math.min(Math.max(pl.u, 0), 25); pl.v = 0; pl.yaw = 0; }
    // Facing the wrong way.
    if (r.started && !pl.finished && Math.cos(pl.psi) < -0.2) { game.wrongT += DT; if (game.wrongT > 0.6) message(TOUCH ? 'WRONG WAY' : 'WRONG WAY — R TO RESET', 0.3, true); } else game.wrongT = 0;
    // Place changes.
    if (r.started && !pl.finished && r.time > 4) {
      if (game.lastPlace && pl.place < game.lastPlace && game.msgT <= 0) { message(pl.place === 1 ? 'INTO THE LEAD' : `UP TO ${ORD[pl.place - 1]}`, 1.4); audio.event('pass'); }
      game.lastPlace = pl.place;
    }
  } else if (game.mode === 'results') {
    if (enter) { if (game.heat >= HEATS.length - 1) showEnding(); else startHeat(game.heat + 1); }
  } else if (game.mode === 'ending') {
    if (enter) showTitle();
  }
  clearPressed();
  audio.setScene({ mode: game.mode, heat: game.heat, rain: env.preset.rain, final: pl.lap >= LAPS, racing: game.race.started && !game.race.player.finished });
}

function handleEvent(ev) {
  if (ev.type === 'gate') world.gateHit(ev.n);
  if (ev.type === 'wall') {
    const c = ev.craft;
    track.frame(c.s, fr);
    v1.copy(fr.pos).addScaledVector(fr.R, c.d + ev.side * 1.6).addScaledVector(fr.U, 0.9);
    sparks.burst(v1, fr.T, 10 + Math.floor(ev.hard * 26), c.u * 0.5);
  }
  if (game.mode !== 'race') return;
  const mine = ev.craft && ev.craft.isPlayer;
  if (ev.type === 'count' || ev.type === 'go') audio.event(ev.type);
  else if (mine && ['pad', 'gate', 'lap', 'finish'].includes(ev.type)) audio.event(ev.type);
  else if (mine && ev.type === 'wall') audio.event('wall', { hard: ev.hard });
  else if (ev.type === 'bump') audio.event('bump');
  if (ev.type === 'count') { E.count.textContent = ev.n; }
  else if (ev.type === 'go') { E.count.textContent = 'GO'; game.goT = 0.9; }
  else if (ev.type === 'lap' && mine) {
    message(ev.lap === LAPS ? 'FINAL LAP' : `LAP ${ev.lap}  ·  ${fmt(ev.time)}`, 2.4);
    saveBest(ev.time);
  } else if (ev.type === 'finish' && mine) { message(ORD[ev.place - 1] + ' PLACE', 3.2); saveBest(ev.craft.lastLap); }
  else if (ev.type === 'wall' && mine) camState.shake = Math.max(camState.shake, 0.2 + ev.hard * 0.6);
  else if (ev.type === 'pad' && mine) camState.kick = 1;
  else if (ev.type === 'gate' && mine) message('CHARGED', 0.8);
}
function saveBest(t) {
  if (!t || game.race.player.auto) return;
  if (!best.lap || t < best.lap) { best.lap = t; try { localStorage.setItem('stormvane.bestLap', String(t)); } catch (e) { /* private mode */ } }
}

// --- camera and rendering -----------------------------------------------------
const camState = { init: false, psi: 0, d: 0, shake: 0, kick: 0, fov: 64, orbit: 0, tv: null };
const camRand = mulberry32(31337);
const fr = makeFrame(), fr2 = makeFrame();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const basis = new THREE.Matrix4();
const HOVER = 1.05;
const ease = (x) => x * x * (3 - 2 * x);

function placeSkiff(mesh, c, t) {
  track.frame(c.s, fr);
  const cp = Math.cos(c.psi), sp = Math.sin(c.psi);
  const fwd = v1.copy(fr.T).multiplyScalar(cp).addScaledVector(fr.R, sp);
  const right = v2.copy(fr.R).multiplyScalar(cp).addScaledVector(fr.T, -sp);
  const bob = Math.sin(t * 2.3 + c.i * 1.7) * 0.06 + Math.sin(t * 5.1 + c.i) * 0.02;
  mesh.position.copy(fr.pos).addScaledVector(fr.R, c.d).addScaledVector(fr.U, HOVER + bob);
  basis.makeBasis(right, fr.U, v3.copy(fwd).negate());
  mesh.quaternion.setFromRotationMatrix(basis);
  const ud = mesh.userData;
  ud.body.rotation.z = c.roll;
  ud.body.rotation.x = clamp((c.boosting ? 0.035 : 0) - (c.in.brake ? 0.05 : 0) + c.in.throttle * 0.01, -0.1, 0.1);
  ud.shadow.position.y = -(HOVER + bob) + 0.06;
  ud.under.position.y = -(HOVER + bob) + 0.08;
  // Engine flames follow thrust.
  const pw = c.boosting ? 1.5 : 0.35 + 0.65 * c.in.throttle * clamp(c.u / 40 + 0.3, 0, 1);
  ud.pw = (ud.pw || 0) + (pw - (ud.pw || 0)) * 0.2;
  const flick = 0.9 + 0.1 * Math.sin(t * 50 + c.i * 3);
  for (let i = 0; i < ud.flames.length; i += 2) {
    ud.flames[i].scale.set(1, 1, ud.pw * 1.7 * flick);
    ud.flames[i + 1].scale.setScalar(0.55 + ud.pw * 0.5 * flick);
  }
  if (c.boosting) ud.flameMat.color.setRGB(2.6, 1.5, 0.7); else ud.flameMat.color.setRGB(0.6, 1.8, 2.6);
}

function chaseCam(c, dt, out) {
  const cs = camState;
  if (!cs.init) { cs.psi = c.psi; cs.d = c.d; cs.init = true; }
  cs.psi += (c.psi * 0.55 - cs.psi) * Math.min(1, 5 * dt);
  cs.d += (c.d - cs.d) * Math.min(1, 7 * dt);
  const sp = clamp(c.u / TUNE.vmax, 0, 1.4);
  const back = 6.9 + sp * 1.3 + (c.boosting ? 1.0 : 0);
  track.frame(c.s - back, fr2);
  track.frame(c.s, fr);
  out.pos.copy(fr2.pos).addScaledVector(fr2.R, clamp(cs.d * 0.93 - Math.sin(cs.psi) * 2.5, -9.6, 9.6)).addScaledVector(fr2.U, 2.9);
  out.tgt.copy(fr.pos).addScaledVector(fr.R, c.d + Math.sin(c.psi) * 6).addScaledVector(fr.T, 9).addScaledVector(fr.U, 1.9);
  out.up.copy(fr.U).lerp(v2.set(0, 1, 0), 0.5).normalize();
  out.fov = 58 + sp * sp * 12 + (c.boosting ? 9 : 0);
}
const camA = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), up: new THREE.Vector3(), fov: 60 };

function updateCamera(dt) {
  const r = game.race, c = r.player, cs = camState;
  const forced = Q.get('cam');
  if (game.mode === 'race' && forced !== 'orbit') {
    chaseCam(c, dt, camA);
    if (!r.started && r.countdown > 3.6 && r.intro > 0) {
      // Fly-over: start ahead of the grid looking back, sweep round to the chase position.
      const p = ease(clamp(1 - (r.countdown - 3.6) / r.intro, 0, 1));
      const ang = (1 - p) * 2.6, rad = 9 + (1 - p) * 30, h = 2.9 + (1 - p) * 13;
      track.frame(c.s, fr);
      v4.copy(fr.pos).addScaledVector(fr.R, c.d * p).addScaledVector(fr.T, -Math.cos(ang) * rad + 2 * (1 - p)).addScaledVector(fr.R, Math.sin(ang) * rad * 0.5).addScaledVector(fr.U, h);
      camera.position.lerpVectors(v4, camA.pos, p * p * p);
      camera.up.set(0, 1, 0).lerp(camA.up, p);
      v3.copy(fr.pos).addScaledVector(fr.T, 6 * (1 - p) - 2).addScaledVector(fr.U, 1.5).lerp(camA.tgt, p * p);
      camera.lookAt(v3);
      cs.fov += (lerpN(40, camA.fov, p) - cs.fov) * Math.min(1, 6 * dt);
    } else {
      camera.position.copy(camA.pos);
      camera.up.copy(camA.up);
      if (cs.shake > 0) {
        cs.shake = Math.max(0, cs.shake - dt * 1.6);
        camera.position.x += (Math.random() - 0.5) * cs.shake; camera.position.y += (Math.random() - 0.5) * cs.shake;
      }
      camera.lookAt(camA.tgt);
      cs.kick = Math.max(0, cs.kick - dt * 2.5);
      cs.fov += (camA.fov + cs.kick * 5 - cs.fov) * Math.min(1, 4 * dt);
    }
  } else if (game.mode === 'title' && forced !== 'orbit') {
    // Trackside television cameras that pick up the pack as it comes through.
    const lead = r.order ? r.order[0] : c;
    const L = track.length;
    const gap = cs.tv ? ((cs.tv.s - lead.s + L * 1.5) % L) - L * 0.5 : -999;
    if (!cs.tv || gap < -45 || gap > 400) {
      cs.tv = { s: track.wrap(lead.s + 150 + camRand() * 90), side: camRand() < 0.5 ? -1 : 1, h: 1.4 + camRand() * camRand() * 9, off: HALF_WIDTH + 1.6 + camRand() * 3 };
    }
    track.point(cs.tv.s, cs.tv.side * cs.tv.off, cs.tv.h, camera.position);
    // Stay above the ground whatever the terrain does at that spot.
    camera.position.y = Math.max(camera.position.y, world.field.heightAt(camera.position.x, camera.position.z) + 1.2);
    const follow = r.order && r.order[1] ? r.order[1] : lead;
    track.point(follow.s + 6, follow.d * 0.6, 1.2, v1);
    camera.up.set(0, 1, 0);
    camera.lookAt(v1);
    const dist = camera.position.distanceTo(v1);
    cs.fov = clamp((2 * Math.atan(11 / dist) * 180) / Math.PI, 12, 50);
    cs.init = false;
  } else {
    // Slow orbit of the player's skiff for results and ending.
    cs.orbit += dt * 0.18;
    const oa = qn('orbit', NaN);
    const ang = Number.isNaN(oa) ? cs.orbit + 2.4 : oa;
    track.frame(c.s, fr);
    const p = v1.copy(fr.pos).addScaledVector(fr.R, c.d).addScaledVector(fr.U, 1.2);
    const rad = qn('rad', 9.5);
    camera.position.copy(p).addScaledVector(fr.T, Math.cos(ang) * rad).addScaledVector(fr.R, Math.sin(ang) * rad).addScaledVector(fr.U, qn('camh', 2.3 + Math.sin(cs.orbit * 0.7) * 0.8));
    camera.up.set(0, 1, 0);
    camera.lookAt(p);
    cs.fov += (qn('fov', 44) - cs.fov) * Math.min(1, 4 * dt);
    cs.init = false;
  }
  if (forced === 'top') {
    camera.position.set(-230, 2100, 380); camera.up.set(0, 0, -1); camera.lookAt(-230, 0, 380); cs.fov = 50; scene.fog.density = 0;
  }
  camera.fov = cs.fov;
  // Results and ending: the table sits on the right, so the picture is shifted to keep the skiff clear of it.
  if ((game.mode === 'results' || game.mode === 'ending') && !forced) camera.setViewOffset(innerWidth, innerHeight, innerWidth * 0.21, 0, innerWidth, innerHeight);
  else if (camera.view) camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
const lerpN = (a, b, t) => a + (b - a) * t;

let slowN = 0;
let fpsAcc = 0, fpsN = 0, fps = 0, sunVis = 1, mapT = 0;
const noz = new THREE.Vector3();
function render(dt) {
  if (!ready) return;
  const r = game.race, t = game.simTime;
  r.craft.forEach((c, i) => placeSkiff(skiffs[i], c, t));
  world.update(t, dt);
  updateCamera(dt);
  // A rival about to pass through the lens is hidden for that moment instead of filling the screen.
  for (let i = 1; i < skiffs.length; i++) skiffs[i].visible = game.mode !== 'race' || skiffs[i].position.distanceToSquared(camera.position) > 12;
  const pp = skiffs[0].position;
  env.update(t, game.paused ? 0 : dt, camera, pp);
  // Is the player in the canyon's shadow? Fades the sun on skiffs and trackside objects.
  const target = env.preset.shadows ? world.field.sunVis(pp.x, pp.y + 1, pp.z, env.preset.sunDir) : 1;
  sunVis += (target - sunVis) * Math.min(1, 6 * dt);
  env.u.uSunVis.value = sunVis;
  r.craft.forEach((c, i) => {
    const m = skiffs[i];
    m.updateMatrixWorld(true);
    const pw = clamp((c.u - 25) / 60, 0, 1) * (c.boosting ? 1.3 : 0.75);
    for (let k = 0; k < 2; k++) {
      noz.set(k ? 1.52 : -1.52, 0.1, 2.75); m.userData.body.localToWorld(noz);
      trails.update(i * 2 + k, noz, pw, c.boosting);
    }
  });
  trails.build(camera);
  // No rain under the arch: fade it by how far inside the camera is.
  const sfC = track.wrap(game.race.player.s - 7) / track.length, [ar0, ar1] = track.sections.arch;
  const open = game.mode === 'title' ? 1 : 1 - clamp((sfC - ar0) / 0.006, 0, 1) * clamp((ar1 - sfC) / 0.006, 0, 1);
  streaks.update(game.paused ? 0 : dt, camera, env.preset, env.flash, open);
  sparks.update(game.paused ? 0 : dt);
  bolts.update(env.flash);

  if (game.mode === 'race') {
    const c = r.player;
    E.pos.textContent = c.place; E.suf.textContent = SUF[c.place - 1];
    E.lap.textContent = clamp(c.lap, 1, LAPS);
    E.time.textContent = fmt(r.player.finished ? r.player.finishTime : r.time);
    E.best.textContent = c.bestLap ? 'BEST ' + fmt(c.bestLap) : best.lap ? 'RECORD ' + fmt(best.lap) : '';
    E.speed.textContent = Math.round(Math.abs(c.u) * 3.6);
    E.fill.style.width = (c.energy * 100).toFixed(1) + '%';
    E.boost.classList.toggle('ready', c.energy > 0.3 && !c.boosting);
    E.boost.classList.toggle('burn', c.boosting);
    if (r.started && game.goT > 0) { game.goT -= dt; if (game.goT <= 0) E.count.textContent = ''; }
    mapT -= dt;
    if (mapT <= 0) { mapT = 0.05; drawMap(r); }
  }
  {
    const c = r.player, racing = game.mode === 'race' && !game.paused;
    audio.update({ speed: Math.abs(c.u), throttle: c.boosting ? 1 : c.in.throttle, boosting: c.boosting, active: racing ? 1 : game.paused ? 0 : 0.3, scrape: racing && c.scrape && c.u > 10 });
  }
  composer.render();
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    // A machine that cannot hold the frame rate gets a lower render scale, a step at a time.
    if (!TEST && !Q.has('pr') && !game.paused && document.visibilityState === 'visible') {
      slowN = fps < 47 ? slowN + 1 : 0;
      if (slowN >= 5 && renderer.getPixelRatio() > 0.75) {
        const pr = Math.max(0.7, renderer.getPixelRatio() - 0.2);
        renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(); slowN = 0;
      }
    }
  }
}

// --- main loop ---------------------------------------------------------------
let last = performance.now(), acc = 0;
function loop(now) {
  const rdt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!TEST && ready && !game.paused) {
    acc += rdt * FAST;
    let n = 0;
    while (acc >= DT && n < 40 * FAST) { tick(); acc -= DT; n++; }
    if (acc > DT) acc = 0;
  }
  render(TEST ? 1 / 60 : rdt);
  requestAnimationFrame(loop);
}

// --- start, with test shortcuts ---------------------------------------------
async function boot() {
  await loadSkiffModel();
  skiffs = PILOTS.map((p) => { const m = makeSkiff(p, env); scene.add(m); return m; });
  trails = new Trails(scene, PILOTS.length);
  resize();
  const startState = Q.get('state');
  if (startState === 'ending') {
    game.cup = [qn('pts', 27), 22, 17, 12, 7, 4];
    showEnding();
  } else if (startState === 'results') {
    startHeat(qn('heat', 1) - 1, { demo: true });
    finishHeat();
  } else if (Q.has('lap') || Q.has('s') || Q.get('go') === '1') {
    startHeat(qn('heat', 1) - 1, { lap: qn('lap', 0), s: qn('s', 0) });
  } else {
    showTitle();
  }
  if (TOUCH) document.getElementById('rotate').classList.remove('hidden');
  ready = true;
  document.getElementById('loading').classList.add('out');
  requestAnimationFrame(loop);
}
boot();

// --- test hooks ---------------------------------------------------------------
window.__sv = {
  game, track, TUNE, env, scene, camera, renderer, touch, audio,
  ready: () => ready,
  step(n = 1) { for (let i = 0; i < n; i++) tick(); },
  draw(dt = 1 / 60) { render(dt); },
  fps: () => fps,
  state() {
    const r = game.race, c = r.player;
    return {
      mode: game.mode, heat: game.heat, started: r.started, time: r.time, over: r.over, paused: game.paused,
      lap: c.lap, place: c.place, s: c.s, sf: c.s / track.length, d: c.d, psi: c.psi, u: c.u, v: c.v,
      energy: c.energy, finished: c.finished, cup: game.cup.slice(), endingPlace: game.endingPlace || 0,
      k0: track.kappaAt(c.s + 4), k1: track.kappaAt(c.s + 30), k2: track.kappaAt(c.s + 60), k3: track.kappaAt(c.s + 90),
      steer: c.in.steer, air: c.in.air, boost: c.in.boost,
    };
  },
};
