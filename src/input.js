// Keyboard, gamepad and touch, merged into one set of axes the simulation reads.
import { clamp } from './rng.js';

const keys = new Set();
const pressed = new Set(); // edge-triggered, cleared by consume()
export const touch = { active: false, steer: 0, air: 0, boost: 0, tilt: false, tiltSteer: 0 };

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Enter', 'KeyR']);

export function initInput() {
  addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (!keys.has(e.code)) pressed.add(e.code);
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
}

export function consume(code) {
  if (pressed.has(code)) { pressed.delete(code); return true; }
  return false;
}
export function clearPressed() { pressed.clear(); }
export function press(code) { pressed.add(code); }

let padConfirmWas = false;
export function readInput(out) {
  const k = (c) => (keys.has(c) ? 1 : 0);
  let steer = (k('ArrowRight') | k('KeyD')) - (k('ArrowLeft') | k('KeyA'));
  let throttle = k('ArrowUp') | k('KeyW');
  let brake = k('ArrowDown') | k('KeyS');
  let air = k('ShiftLeft') | k('ShiftRight');
  let boost = k('Space');

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p || !p.connected) continue;
    const ax = p.axes[0] || 0;
    if (Math.abs(ax) > 0.12) steer = clamp(steer + Math.sign(ax) * Math.pow(Math.abs(ax), 1.4), -1, 1);
    const b = (n) => (p.buttons[n] ? p.buttons[n].value : 0);
    throttle = Math.max(throttle, b(7), b(0) > 0.5 && false ? 1 : 0);
    brake = Math.max(brake, b(6));
    air = Math.max(air, b(5) > 0.5 || b(4) > 0.5 || b(1) > 0.5 ? 1 : 0);
    boost = Math.max(boost, b(0) > 0.5 || b(2) > 0.5 ? 1 : 0);
    if (b(14) > 0.5) steer = -1;
    if (b(15) > 0.5) steer = 1;
    const confirm = b(0) > 0.5 || b(9) > 0.5;
    if (confirm && !padConfirmWas) pressed.add('Enter');
    padConfirmWas = confirm;
    break;
  }

  if (touch.active) {
    throttle = touch.air ? 0 : 1; // the skiff drives itself on a phone
    steer = clamp(steer + (touch.tilt ? touch.tiltSteer : touch.steer), -1, 1);
    air = Math.max(air, touch.air);
    boost = Math.max(boost, touch.boost);
  }
  out.steer = steer; out.throttle = throttle; out.brake = brake; out.air = air; out.boost = boost;
  return out;
}
