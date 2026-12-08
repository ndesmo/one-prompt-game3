// Weather and impact effects: rain and dust streaks around the camera, wall sparks,
// lightning bolts.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';

// --- streaks: rain when wet, dust motes when dry -----------------------------------
// Each streak is a line segment living in a box that follows the camera; its length and
// slant come from the rain's fall plus the camera's own velocity, so speed shows.
export class Streaks {
  constructor(scene, count = 5000) {
    const rand = mulberry32(808);
    const seed = new Float32Array(count * 2 * 3), end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = rand(), y = rand(), z = rand();
      for (let k = 0; k < 2; k++) { seed.set([x, y, z], (i * 2 + k) * 3); end[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.u = {
      uCam: { value: new THREE.Vector3() }, uOff: { value: new THREE.Vector3() }, uRel: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(56, 30, 56) }, uLen: { value: 0.03 }, uCol: { value: new THREE.Color(1, 1, 1) }, uAlpha: { value: 0.5 },
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform vec3 uCam, uOff, uRel, uBox; uniform float uLen; attribute float aEnd; varying float vA;
void main(){ vec3 p = mod(position * uBox + uOff, uBox) - uBox * 0.5; p += uCam;
  p -= uRel * uLen * aEnd;
  vec4 mv = viewMatrix * vec4(p, 1.0); vA = (1.0 - aEnd * 0.8) * smoothstep(0.8, 3.0, -mv.z) * (1.0 - smoothstep(14.0, 30.0, -mv.z));
  gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; uniform float uAlpha; varying float vA;
void main(){ gl_FragColor = vec4(uCol * uAlpha * vA, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new THREE.LineSegments(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
    this.off = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.fall = new THREE.Vector3();
    this.has = false;
  }
  update(dt, camera, preset, flash, open = 1) {
    const u = this.u;
    if (!this.has) { this.prev.copy(camera.position); this.has = true; }
    if (dt > 0) {
      this.vel.subVectors(camera.position, this.prev).multiplyScalar(1 / dt);
      if (this.vel.length() > 400) this.vel.set(0, 0, 0); // camera cut
    }
    this.prev.copy(camera.position);
    const rain = preset.rain;
    if (rain > 0) this.fall.set(-7, -34, 4); else this.fall.set(-1.2, -0.3, 0.6);
    // Streak positions advance with the rain; the box wraps around the camera.
    this.off.addScaledVector(this.fall, dt);
    u.uOff.value.copy(this.off).sub(camera.position);
    u.uCam.value.copy(camera.position);
    u.uRel.value.copy(this.fall).addScaledVector(this.vel, rain > 0 ? -0.4 : -1);
    u.uLen.value = rain > 0 ? 0.026 : 0.004;
    const speed = this.vel.length();
    if (rain > 0) {
      u.uAlpha.value = (0.26 * rain * (1 - preset.night * 0.5) + flash * 0.8) * open;
      u.uCol.value.setRGB(0.75, 0.82, 0.95).multiplyScalar(1 - preset.night * 0.45);
      this.mesh.geometry.setDrawRange(0, Math.min(10000, Math.floor(5200 * rain)));
    } else {
      u.uAlpha.value = 0.05 * Math.min(1, Math.max(0, (speed - 30) / 60));
      u.uCol.value.setRGB(1.0, 0.8, 0.6);
      this.mesh.geometry.setDrawRange(0, 900);
    }
  }
}

// --- sparks from scraping the rails -----------------------------------------------------
export class Sparks {
  constructor(scene, max = 240) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 2 * 3); this.c = new Float32Array(max * 2 * 3);
    this.v = new Float32Array(max * 3); this.life = new Float32Array(max); this.pos = new Float32Array(max * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    this.mesh = new THREE.LineSegments(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.next = 0;
  }
  burst(pos, dir, count, speed) {
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % this.max;
      this.pos[i * 3] = pos.x; this.pos[i * 3 + 1] = pos.y; this.pos[i * 3 + 2] = pos.z;
      this.v[i * 3] = dir.x * speed * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 9;
      this.v[i * 3 + 1] = Math.random() * 7 + 1;
      this.v[i * 3 + 2] = dir.z * speed * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 9;
      this.life[i] = 0.25 + Math.random() * 0.45;
    }
  }
  update(dt) {
    const { p, c, v, life, pos } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { p.fill(0, i * 6, i * 6 + 6); continue; }
      life[i] -= dt;
      v[i * 3 + 1] -= 22 * dt;
      for (let k = 0; k < 3; k++) pos[i * 3 + k] += v[i * 3 + k] * dt;
      const f = Math.max(0, life[i] * 3);
      for (let k = 0; k < 3; k++) { p[i * 6 + k] = pos[i * 3 + k]; p[i * 6 + 3 + k] = pos[i * 3 + k] - v[i * 3 + k] * 0.035; }
      c[i * 6] = 3.2 * f; c[i * 6 + 1] = 1.8 * f; c[i * 6 + 2] = 0.6 * f; c[i * 6 + 3] = 1.4 * f; c[i * 6 + 4] = 0.5 * f; c[i * 6 + 5] = 0.1 * f;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

// --- lightning bolts ------------------------------------------------------------------
export class Bolts {
  constructor(scene) {
    this.N = 3; this.SEG = 22;
    this.geo = new THREE.BufferGeometry();
    this.arr = new Float32Array(this.N * this.SEG * 4 * 3 * 2);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.arr, 3));
    this.mat = new THREE.LineBasicMaterial({ color: new THREE.Color(6, 7, 10), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.mesh = new THREE.LineSegments(this.geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
    this.rand = mulberry32(9090);
  }
  // Strike from the cloud base down to `target`.
  strike(target) {
    const r = this.rand, a = this.arr;
    let w = 0;
    const seg = (ax, ay, az, bx, by, bz) => { a[w++] = ax; a[w++] = ay; a[w++] = az; a[w++] = bx; a[w++] = by; a[w++] = bz; };
    const top = new THREE.Vector3(target.x + (r() - 0.5) * 260, target.y + 520, target.z + (r() - 0.5) * 260);
    for (let n = 0; n < this.N; n++) {
      let px = top.x, py = top.y, pz = top.z;
      const branch = n > 0;
      const endT = branch ? 0.35 + r() * 0.4 : 1;
      const dx = branch ? (r() - 0.5) * 300 : 0, dz = branch ? (r() - 0.5) * 300 : 0;
      for (let i = 1; i <= this.SEG; i++) {
        const t = (i / this.SEG) * endT;
        const j = 30 * (1 - t * 0.6);
        const nx = top.x + (target.x - top.x) * t + (r() - 0.5) * j + dx * t * t;
        const ny = top.y + (target.y - top.y) * t;
        const nz = top.z + (target.z - top.z) * t + (r() - 0.5) * j + dz * t * t;
        seg(px, py, pz, nx, ny, nz);
        seg(px + 0.8, py, pz + 0.6, nx + 0.8, ny, nz + 0.6); // extra strands for thickness
        if (!branch) { seg(px - 0.8, py, pz - 0.6, nx - 0.8, ny, nz - 0.6); seg(px + 0.4, py + 0.8, pz - 0.8, nx + 0.4, ny + 0.8, nz - 0.8); }
        else { seg(px, py, pz, px, py, pz); seg(px, py, pz, px, py, pz); }
        px = nx; py = ny; pz = nz;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
  }
  update(flash) {
    this.mesh.visible = flash > 0.05;
    this.mat.opacity = Math.min(1, flash * 1.5);
  }
}
