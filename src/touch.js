// Phone controls, designed for two thumbs in landscape.
//  Tilt mode:  the phone is the steering wheel; left thumb = airbrake, right thumb = boost.
//  Touch mode: left thumb slides left/right anywhere on the left half to steer;
//              right thumb: lower half = boost, upper half = airbrake.
// The skiff accelerates by itself in both.
import { touch } from './input.js';
import { clamp } from './rng.js';

const el = (id) => document.getElementById(id);
export const isTouch = () => matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).get('touch') === '1';

let tiltRaw = 0, tiltZero = 0, gotTilt = false;
function onOrient(e) {
  if (e.gamma == null || e.beta == null) return;
  gotTilt = true;
  const a = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  tiltRaw = a === 90 ? e.beta : a === 270 || a === -90 ? -e.beta : a === 180 ? -e.gamma : e.gamma;
  let x = clamp((tiltRaw - tiltZero) / 22, -1, 1);
  const s = Math.sign(x); x = Math.abs(x);
  x = x < 0.05 ? 0 : (x - 0.05) / 0.95;
  touch.tiltSteer = s * Math.pow(x, 1.25);
}

// Must be called from a tap. Resolves true if tilt events are arriving.
export async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission();
    }
  } catch (e) { /* refused or unsupported: no events will arrive and touch steering is used */ }
  addEventListener('deviceorientation', onOrient);
  await new Promise((res) => setTimeout(res, 500));
  touch.tilt = gotTilt;
  return gotTilt;
}
export function setTilt(on) { touch.tilt = on && gotTilt; refresh(); return touch.tilt; }
export function tiltAvailable() { return gotTilt; }
export function calibrateTilt() { tiltZero = tiltRaw; }

function refresh() {
  const root = el('touch');
  root.classList.toggle('tilt', touch.tilt);
  el('t-left').firstElementChild.textContent = touch.tilt ? 'AIRBRAKE' : '◀  STEER  ▶';
  el('t-right').firstElementChild.textContent = 'BOOST';
  el('t-right-top').firstElementChild.textContent = 'AIRBRAKE';
}

export function initTouch() {
  const root = el('touch'), knob = el('t-knob');
  const ptrs = new Map(); // pointerId -> { zone, x0 }
  const apply = () => {
    let steer = 0, air = 0, boost = 0;
    for (const p of ptrs.values()) {
      if (p.zone === 'steer') steer = clamp((p.x - p.x0) / Math.max(60, innerWidth * 0.09), -1, 1);
      else if (p.zone === 'air') air = 1;
      else if (p.zone === 'boost') boost = 1;
    }
    touch.steer = steer; touch.air = air; touch.boost = boost;
    el('t-left').classList.toggle('on', touch.tilt ? !!air : steer !== 0);
    el('t-right').classList.toggle('on', !!boost);
    el('t-right-top').classList.toggle('on', !!air && !touch.tilt);
  };
  const zoneAt = (x, y) => {
    const left = x < innerWidth / 2;
    if (touch.tilt) return left ? 'air' : 'boost';
    if (left) return 'steer';
    return y > innerHeight / 2 ? 'boost' : 'air';
  };
  root.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const zone = zoneAt(e.clientX, e.clientY);
    ptrs.set(e.pointerId, { zone, x0: e.clientX, x: e.clientX });
    if (zone === 'steer') { knob.style.display = 'block'; knob.style.left = e.clientX + 'px'; knob.style.top = e.clientY + 'px'; }
    try { root.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointers cannot be captured */ }
    apply();
  });
  root.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    p.x = e.clientX;
    if (p.zone === 'steer') {
      // Let the anchor follow a thumb that has slid far, so reversing is always quick.
      const lim = Math.max(60, innerWidth * 0.09);
      if (p.x - p.x0 > lim) p.x0 = p.x - lim; else if (p.x - p.x0 < -lim) p.x0 = p.x + lim;
      knob.style.left = p.x + 'px';
    }
    apply();
  });
  const up = (e) => {
    const p = ptrs.get(e.pointerId);
    if (p && p.zone === 'steer') knob.style.display = 'none';
    ptrs.delete(e.pointerId); apply();
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  refresh();
  return { clear() { ptrs.clear(); knob.style.display = 'none'; apply(); }, refresh };
}
