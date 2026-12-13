// Small math helpers shared by every module.
import * as THREE from 'three';

export const V3 = THREE.Vector3;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeIn = (t) => t * t * t;
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const chance = (p) => Math.random() < p;

// Weighted pick: items [{w, ...}] or [[w, value]].
export function weighted(items) {
  let tot = 0;
  for (const it of items) tot += Math.max(0, it[0]);
  let r = Math.random() * tot;
  for (const it of items) { r -= Math.max(0, it[0]); if (r <= 0) return it[1]; }
  return items[items.length - 1][1];
}

// Critically damped spring with a half-life (seconds). Exact, so it never explodes at any frame rate.
const LN2x2 = 4 * 0.69314718056;
export function damp(x, v, goal, halflife, dt) {
  const y = LN2x2 / (halflife + 1e-5) / 2;
  const j0 = x - goal, j1 = v + j0 * y, e = Math.exp(-y * dt);
  return [e * (j0 + j1 * dt) + goal, e * (v - j1 * y * dt)];
}
export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; }
  step(goal, hl, dt) { [this.x, this.v] = damp(this.x, this.v, goal, hl, dt); return this.x; }
  kick(v) { this.v += v; }
  set(x) { this.x = x; this.v = 0; }
}
export class Spring3 {
  constructor(v = new V3()) { this.x = v.clone(); this.v = new V3(); }
  step(goal, hl, dt) {
    [this.x.x, this.v.x] = damp(this.x.x, this.v.x, goal.x, hl, dt);
    [this.x.y, this.v.y] = damp(this.x.y, this.v.y, goal.y, hl, dt);
    [this.x.z, this.v.z] = damp(this.x.z, this.v.z, goal.z, hl, dt);
    return this.x;
  }
  set(p) { this.x.copy(p); this.v.set(0, 0, 0); }
}

// Quadratic bezier on vectors.
export function bez(out, a, c, b, t) {
  const u = 1 - t;
  return out.set(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, u * u * a.z + 2 * u * t * c.z + t * t * b.z);
}

// Closest distance between segments p1-q1 and p2-q2 (Ericson). Returns [dist, pointOnFirst].
const _d1 = new V3(), _d2 = new V3(), _r = new V3(), _c1 = new V3(), _c2 = new V3();
export function segSegDist(p1, q1, p2, q2, outPoint) {
  _d1.subVectors(q1, p1); _d2.subVectors(q2, p2); _r.subVectors(p1, p2);
  const a = _d1.dot(_d1), e = _d2.dot(_d2), f = _d2.dot(_r);
  let s, t;
  if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
  else if (a <= 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = _d1.dot(_r);
    if (e <= 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = _d1.dot(_d2), den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  _c1.copy(p1).addScaledVector(_d1, s); _c2.copy(p2).addScaledVector(_d2, t);
  if (outPoint) outPoint.lerpVectors(_c1, _c2, 0.5);
  return _c1.distanceTo(_c2);
}

export const $ = (id) => document.getElementById(id);
export const isTouch = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
export const qs = new URLSearchParams(location.search);
