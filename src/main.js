import * as THREE from 'three';
import { buildTrack, makeFrame } from './track.js';
import { Race, DT, LAPS, HEATS, POINTS, PILOTS, TUNE, makeCourse } from './sim.js';
import { buildWorld } from './world.js';
import { makeSkiff } from './skiff.js';
import { initInput, readInput, consume, clearPressed, press, touch } from './input.js';
import { clamp, lerp } from './rng.js';

const Q = new URLSearchParams(location.search);
const qn = (k, d) => (Q.has(k) ? Number(Q.get(k)) : d);
const TEST = Q.get('test') === '1'; // time only advances through __sv.step()
const FAST = qn('fast', 1);
const SEED = qn('seed', 1234);

// --- renderer ---------------------------------------------------------------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8a93a6);
scene.fog = new THREE.Fog(0x8a93a6, 200, 1700);
const camera = new THREE.PerspectiveCamera(64, 1, 0.3, 4000);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x6a4a3a, 0.9));
const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
sun.position.set(-300, 260, -200);
scene.add(sun);

// --- world ------------------------------------------------------------------
const track = buildTrack();
const world = buildWorld(scene, track, makeCourse(track));
const skiffs = PILOTS.map((p) => { const m = makeSkiff(p.color); scene.add(m); return m; });

// --- game state ---------------------------------------------------------------
const game = {
  mode: 'title', // title | race | results | ending
  heat: 0,
  race: null,
  cup: PILOTS.map(() => 0),
  heatResults: [],
  overT: 0,
  simTime: 0,
  msgT: 0,
};
window.__game = game;
initInput();

function startHeat(i, opts = {}) {
  game.heat = i;
  game.race = new Race(track, i, SEED);
  game.mode = 'race';
  game.overT = 0;
  const r = game.race;
  if (opts.demo) { r.craft.forEach((c) => { c.auto = true; }); r.countdown = 0.01; }
  if (Q.get('auto') === '1') r.player.auto = true;
  if (opts.lap || opts.s) {
    // Jump straight into the race at a given lap and place on the lap.
    const L = track.length;
    const base = ((opts.lap || 1) - 1) * L + (opts.s || 0) * L;
    r.countdown = 0.01;
    r.craft.forEach((c, n) => {
      c.dist = base + [0, 30, 16, -16, -30, -44][n];
      c.s = track.wrap(c.dist); c.u = 70; c.lap = Math.floor(c.dist / L) + 1; c.d = n === 0 ? 0 : c.lane;
    });
  }
  showScreen(null);
  hud.classList.toggle('hidden', !!opts.demo);
  camState.init = false;
}

function finishHeat() {
  const cls = game.race.classification();
  cls.forEach((e) => { game.cup[e.craft.i] += POINTS[e.place - 1]; });
  game.heatResults.push(cls.map((e) => ({ i: e.craft.i, place: e.place, time: e.time })));
  game.mode = 'results';
  hud.classList.add('hidden');
  const rows = cls.map((e) => `<tr class="${e.craft.isPlayer ? 'me' : ''}"><td>${e.place}</td><td>${e.craft.name}</td><td class="r">${e.time ? fmt(e.time) : '—'}</td><td class="r">+${POINTS[e.place - 1]}</td></tr>`).join('');
  const last = game.heat >= HEATS.length - 1;
  showScreen(`<h2>${HEATS[game.heat].name} — RESULT</h2><table>${rows}</table><div class="go">${last ? 'ENTER — THE CUP' : 'ENTER — NEXT HEAT'}</div>`);
}

function cupOrder() {
  return PILOTS.map((p, i) => ({ i, name: p.name, pts: game.cup[i] })).sort((a, b) => b.pts - a.pts || a.i - b.i);
}

function showEnding() {
  game.mode = 'ending';
  hud.classList.add('hidden');
  const order = cupOrder();
  const place = order.findIndex((o) => o.i === 0) + 1;
  const rows = order.map((o, n) => `<tr class="${o.i === 0 ? 'me' : ''}"><td>${n + 1}</td><td>${o.name}</td><td class="r">${o.pts} pts</td></tr>`).join('');
  const line = place === 1 ? 'The Stormvane Cup is yours.' : place <= 3 ? 'On the podium. The cup goes to ' + order[0].name + '.' : 'The cup goes to ' + order[0].name + '. The storm will be back next year.';
  showScreen(`<h2>THE STORMVANE CUP</h2><p>${line}</p><table>${rows}</table><div class="go">ENTER — TITLE</div>`);
  game.endingPlace = place;
}

function showTitle() {
  game.cup = PILOTS.map(() => 0);
  game.heatResults = [];
  startHeat(0, { demo: true });
  game.mode = 'title';
  showScreen(`<h1>STORMVANE</h1><p>Three heats through Vane Canyon as the storm comes in.</p><p>W / ↑ accelerate · A D / ← → steer · SHIFT airbrake · SPACE boost</p><div class="go">PRESS ENTER</div>`);
}

// --- HUD --------------------------------------------------------------------
const hud = document.getElementById('hud');
const screen = document.getElementById('screen');
const el = (id) => document.getElementById(id);
const E = { pos: el('pos-n'), suf: el('pos-suffix'), lap: el('lap-n'), time: el('time-now'), best: el('time-best'), speed: el('speed-n'), fill: el('boost-fill'), boost: el('hud-boost'), msg: el('hud-msg'), count: el('hud-count') };
function showScreen(html) {
  if (html == null) { screen.classList.add('hidden'); screen.innerHTML = ''; } else { screen.classList.remove('hidden'); screen.innerHTML = html; }
}
function fmt(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
function message(text, secs = 2) { E.msg.textContent = text; E.msg.classList.add('on'); game.msgT = secs; }
const SUF = ['st', 'nd', 'rd', 'th', 'th', 'th'];
screen.addEventListener('click', () => press('Enter'));

// --- one simulation tick ----------------------------------------------------
function tick() {
  game.simTime += DT;
  const r = game.race;
  const enter = consume('Enter') || (game.mode !== 'race' && consume('Space'));
  if (game.mode === 'race' && !r.player.auto && !r.player.finished) readInput(r.player.in);
  r.step();
  for (const ev of r.events) handleEvent(ev);
  r.events.length = 0;
  if (game.msgT > 0) { game.msgT -= DT; if (game.msgT <= 0) E.msg.classList.remove('on'); }

  if (game.mode === 'title') {
    if (enter) startHeat(qn('heat', 1) - 1);
  } else if (game.mode === 'race') {
    if (r.over) { game.overT += DT; if (game.overT > 3.2) finishHeat(); }
    if (consume('KeyR')) { r.player.d = 0; r.player.psi = 0; r.player.u = Math.min(r.player.u, 20); r.player.v = 0; }
  } else if (game.mode === 'results') {
    if (enter) { if (game.heat >= HEATS.length - 1) showEnding(); else startHeat(game.heat + 1); }
  } else if (game.mode === 'ending') {
    if (enter) showTitle();
  }
  clearPressed();
}

function handleEvent(ev) {
  if (game.mode !== 'race') return;
  if (ev.type === 'count') { E.count.textContent = ev.n; }
  else if (ev.type === 'go') { E.count.textContent = 'GO'; game.goT = 0.9; }
  else if (ev.type === 'lap' && ev.craft.isPlayer) message(ev.lap === LAPS ? 'FINAL LAP' : `LAP ${ev.lap}`, 2.2);
  else if (ev.type === 'finish' && ev.craft.isPlayer) message(['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'][ev.place - 1] + ' PLACE', 3);
  else if (ev.type === 'wall' && ev.craft.isPlayer) camState.shake = Math.max(camState.shake, 0.25 + ev.hard * 0.6);
  else if (ev.type === 'gate' && ev.craft.isPlayer) message('CHARGED', 0.8);
}

// --- camera and rendering -----------------------------------------------------
const camState = { init: false, psi: 0, d: 0, shake: 0, fov: 64, orbit: 0 };
const fr = makeFrame(), fr2 = makeFrame();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const basis = new THREE.Matrix4();

function placeSkiff(mesh, c, t) {
  track.frame(c.s, fr);
  const cp = Math.cos(c.psi), sp = Math.sin(c.psi);
  const fwd = v1.copy(fr.T).multiplyScalar(cp).addScaledVector(fr.R, sp);
  const right = v2.copy(fr.R).multiplyScalar(cp).addScaledVector(fr.T, -sp);
  const hover = 1.15 + Math.sin(t * 2.3 + c.i * 1.7) * 0.07;
  mesh.position.copy(fr.pos).addScaledVector(fr.R, c.d).addScaledVector(fr.U, hover);
  basis.makeBasis(right, fr.U, v3.copy(fwd).negate());
  mesh.quaternion.setFromRotationMatrix(basis);
  const body = mesh.userData.body;
  body.rotation.z = c.roll;
  body.rotation.x = clamp((c.boosting ? 0.03 : 0) - (c.in.brake ? 0.05 : 0), -0.1, 0.1);
}

function updateCamera(dt) {
  const r = game.race, c = r.player, cs = camState;
  if (game.mode === 'race' && Q.get('cam') !== 'orbit') {
    if (!cs.init) { cs.psi = c.psi; cs.d = c.d; cs.init = true; }
    cs.psi += (c.psi * 0.55 - cs.psi) * Math.min(1, 5 * dt);
    cs.d += (c.d - cs.d) * Math.min(1, 7 * dt);
    const sp = clamp(c.u / TUNE.vmax, 0, 1.4);
    const back = 8.2 + sp * 1.6 + (c.boosting ? 1.2 : 0);
    track.frame(c.s - back, fr2);
    track.frame(c.s, fr);
    camera.position.copy(fr2.pos).addScaledVector(fr2.R, cs.d * 0.93 - Math.sin(cs.psi) * 2.5).addScaledVector(fr2.U, 3.3);
    const tgt = v1.copy(fr.pos).addScaledVector(fr.R, c.d + Math.sin(c.psi) * 6).addScaledVector(fr.T, 9).addScaledVector(fr.U, 1.6);
    camera.up.copy(fr.U).lerp(v2.set(0, 1, 0), 0.5).normalize();
    if (cs.shake > 0) {
      cs.shake = Math.max(0, cs.shake - dt * 1.6);
      camera.position.x += (Math.random() - 0.5) * cs.shake; camera.position.y += (Math.random() - 0.5) * cs.shake;
    }
    camera.lookAt(tgt);
    const fovT = 62 + sp * sp * 13 + (c.boosting ? 9 : 0);
    cs.fov += (fovT - cs.fov) * Math.min(1, 4 * dt);
  } else {
    // Orbit the leader for title, results and ending.
    const lead = game.mode === 'title' ? r.order ? r.order[0] : c : c;
    cs.orbit += dt * 0.25;
    track.frame(lead.s, fr);
    const p = v1.copy(fr.pos).addScaledVector(fr.R, lead.d).addScaledVector(fr.U, 1.2);
    camera.position.copy(p).addScaledVector(fr.T, Math.cos(cs.orbit) * 11).addScaledVector(fr.R, Math.sin(cs.orbit) * 11).addScaledVector(fr.U, 3.2);
    camera.up.set(0, 1, 0);
    camera.lookAt(p);
    cs.fov += (50 - cs.fov) * Math.min(1, 4 * dt);
    cs.init = false;
  }
  if (Q.get('cam') === 'top') {
    camera.position.set(-230, 2100, 380); camera.up.set(0, 0, -1); camera.lookAt(-230, 0, 380); cs.fov = 50; scene.fog.far = 1e6; scene.fog.near = 1e5;
  }
  camera.fov = cs.fov;
  camera.updateProjectionMatrix();
}

let fpsAcc = 0, fpsN = 0, fps = 0;
function render(dt) {
  const r = game.race, t = game.simTime;
  r.craft.forEach((c, i) => placeSkiff(skiffs[i], c, t));
  world.update(t, dt, { spin: 1 + game.heat * 0.6 });
  updateCamera(dt);
  if (game.mode === 'race') {
    const c = r.player;
    E.pos.textContent = c.place; E.suf.textContent = SUF[c.place - 1];
    E.lap.textContent = clamp(c.lap, 1, LAPS);
    E.time.textContent = fmt(r.time);
    E.best.textContent = c.bestLap ? 'BEST ' + fmt(c.bestLap) : '';
    E.speed.textContent = Math.round(Math.abs(c.u) * 3.6);
    E.fill.style.width = (c.energy * 100).toFixed(1) + '%';
    E.boost.classList.toggle('ready', c.energy > 0.3);
    if (r.started && game.goT > 0) { game.goT -= dt; if (game.goT <= 0) E.count.textContent = ''; }
    if (!r.started && r.countdown > 3) E.count.textContent = '';
  }
  renderer.render(scene, camera);
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
}

// --- main loop ---------------------------------------------------------------
let last = performance.now(), acc = 0;
function loop(now) {
  const rdt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!TEST) {
    acc += rdt * FAST;
    let n = 0;
    while (acc >= DT && n < 40 * FAST) { tick(); acc -= DT; n++; }
    if (acc > DT) acc = 0;
  }
  render(rdt);
  requestAnimationFrame(loop);
}

// --- start, with test shortcuts ---------------------------------------------
const startState = Q.get('state');
if (startState === 'ending') {
  game.cup = [qn('pts', 27), 22, 17, 12, 7, 4];
  startHeat(2, { demo: true });
  showEnding();
} else if (startState === 'results') {
  startHeat(qn('heat', 1) - 1, { demo: true });
  game.race.craft.forEach((c) => { c.auto = true; });
  finishHeat();
} else if (Q.has('heat') || Q.has('lap') || Q.has('s')) {
  startHeat(qn('heat', 1) - 1, { lap: qn('lap', 0), s: qn('s', 0) });
} else {
  showTitle();
}
requestAnimationFrame(loop);

// --- test hooks ---------------------------------------------------------------
window.__sv = {
  game, track, TUNE,
  step(n = 1) { for (let i = 0; i < n; i++) tick(); },
  fps: () => fps,
  state() {
    const r = game.race, c = r.player;
    return {
      mode: game.mode, heat: game.heat, started: r.started, time: r.time, over: r.over,
      lap: c.lap, place: c.place, s: c.s, sf: c.s / track.length, d: c.d, psi: c.psi, u: c.u, v: c.v,
      energy: c.energy, finished: c.finished, cup: game.cup.slice(), endingPlace: game.endingPlace || 0,
      k0: track.kappaAt(c.s + 4), k1: track.kappaAt(c.s + 30), k2: track.kappaAt(c.s + 60), k3: track.kappaAt(c.s + 90),
    };
  },
};
