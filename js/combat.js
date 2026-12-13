// Combat rules: who is doing what, frame by frame, and what happens when a fist or foot actually touches a body.
// Hits are physical: the striking limb's real path is swept against the defender's body volumes each frame,
// so range, slips and ducks decide hits. Blocking is by level: a guard at the level of the body part that
// gets touched stops it.
import { V3, clamp, segSegDist } from './util.js';
import { frameData, phaseOf, ZONE_MULT } from './moves.js';

export const FPS = 60;
export const MIN_GAP = 0.66, RING = 2.4;

export class Combatant {
  constructor(name, isPlayer) {
    this.name = name; this.isPlayer = isPlayer;
    this.fwd = isPlayer ? -1 : 1; // which way along Z is "toward the other fighter"
    this.reset(0);
    this.wins = 0;
  }
  reset(z) {
    this.hp = 100; this.shownHp = 100; this.state = 'idle'; this.st = 0; this.atk = null; this.stun = 0;
    this.guard = null; this.fullGuard = false; this.dodge = null; this.z = z; this.vz = 0; this.moveIntent = 0;
    this.dmgScale = 1; this.speed = 1.55; this.koT = 0; this.queue = [];
  }
  get alive() { return this.hp > 0; }
  canAct() { return this.state === 'idle' && !this.dodge; }
  canBlock() { return (this.state === 'idle' || this.state === 'blockstun') && !this.dodge; }
  attacking() { return this.state === 'attack'; }
  startAttack(id, side, level, slow = 1) {
    if (!this.canAct()) return false;
    const m = frameData(id, level, slow);
    this.atk = { id, m, side, level, t: 0, done: false, lockAt: Math.floor(m.startup * 0.62), aim: null, prevTip: null, result: null };
    this.state = 'attack'; this.st = 0; this.guard = null;
    return true;
  }
  startDodge(kind) {
    if (!this.canAct()) return false;
    this.dodge = { kind, t: 0, dur: kind === 'duck' ? 22 : 18 };
    return true;
  }
}

export class Fight {
  constructor(p, o) { this.p = p; this.o = o; this.hitstop = 0; this.events = []; this.frame = 0; this.slowmo = 0; }
  emit(e) { e.frame = this.frame; this.events.push(e); }

  // logic tick: timers and movement. Views pose after this, then hits() runs on the new poses.
  tick(dt) {
    this.frame++;
    if (this.hitstop > 0) { this.hitstop--; return false; }
    for (const c of [this.p, this.o]) {
      c.st++;
      if (c.state === 'attack') {
        const a = c.atk; a.t++;
        if (a.t === 1) this.emit({ type: 'swing', who: c, atk: a });
        if (a.t >= a.m.total) {
          if (!a.result) this.emit({ type: 'whiff', who: c, atk: a });
          c.state = 'idle'; c.atk = null; c.st = 0;
        }
      } else if (c.state === 'hitstun' || c.state === 'blockstun') {
        if (--c.stun <= 0) { c.state = 'idle'; c.st = 0; }
      }
      if (c.dodge && ++c.dodge.t >= c.dodge.dur) c.dodge = null;
      // footwork
      const busy = c.state === 'attack' ? 0.25 : c.state === 'idle' ? 1 : 0;
      const want = c.moveIntent * c.speed * busy * (c.dodge ? 0.3 : 1);
      c.vz += (want - c.vz) * Math.min(1, dt * 12);
      c.z += c.vz * c.fwd * dt;
    }
    // keep the fighters apart and inside the ring
    const p = this.p, o = this.o;
    p.z = clamp(p.z, -RING + MIN_GAP, RING); o.z = clamp(o.z, -RING, RING - MIN_GAP);
    const gap = p.z - o.z;
    if (gap < MIN_GAP) { const fix = (MIN_GAP - gap) / 2; p.z += fix; o.z -= fix; }
    return true;
  }
  gap() { return this.p.z - this.o.z; }

  // sweep every active strike against the other fighter's body
  hits() {
    for (const [a, d] of [[this.p, this.o], [this.o, this.p]]) {
      const atk = a.atk;
      if (!atk || atk.done) continue;
      const tip = a.view.tip(atk).clone();
      const { ph } = phaseOf(atk);
      if (ph !== 'active') { atk.prevTip = tip; continue; }
      const from = atk.prevTip || tip, r = atk.m.limb === 'foot' ? 0.075 : 0.06;
      const point = new V3();
      let best = null;
      for (const vol of d.view.hurt()) {
        const dist = segSegDist(from, tip, vol.a, vol.b, point);
        // touching several parts at once: the one it was thrown at wins, then the closest
        const score = dist - vol.r - (vol.zone === atk.level ? 0.5 : 0);
        if (dist < r + vol.r && (!best || score < best.d)) best = { d: score, zone: vol.zone, point: point.clone() };
      }
      atk.prevTip = tip;
      if (best) this.resolve(a, d, best.zone, best.point);
    }
  }

  resolve(a, d, zone, point) {
    const atk = a.atk, m = atk.m;
    atk.done = true;
    const counter = d.state === 'attack' && phaseOf(d.atk).ph === 'startup';
    if (d.guard === zone && d.canBlock()) {
      const chip = m.dmg * (m.limb === 'foot' ? 0.22 : 0.1) * (d.fullGuard ? 0.5 : 1);
      d.hp = Math.max(1, d.hp - chip);
      d.state = 'blockstun'; d.stun = 7 + Math.round(m.dmg * 0.6); d.st = 0;
      d.z -= d.fwd * m.push * 0.6; a.z -= a.fwd * 0.03;
      atk.result = 'block';
      this.hitstop = 3;
      this.emit({ type: 'block', who: a, target: d, atk, zone, point });
      return;
    }
    const dmg = m.dmg * ZONE_MULT[zone] * (counter ? 1.3 : 1) * a.dmgScale;
    d.hp = Math.max(0, d.hp - dmg);
    if (d.atk) d.atk = null;
    d.dodge = null; d.guard = null;
    d.state = 'hitstun'; d.stun = m.stun + (counter ? 8 : 0) + (zone === 'high' ? 2 : 0); d.st = 0;
    d.z -= d.fwd * m.push; d.vz = 0;
    atk.result = 'hit';
    const heavy = m.dmg >= 11 || counter;
    this.hitstop = d.hp <= 0 ? 14 : heavy ? 7 : 4;
    this.emit({ type: 'hit', who: a, target: d, atk, zone, point, dmg, counter, heavy });
    if (d.hp <= 0) { d.state = 'ko'; d.st = 0; d.stun = 0; this.emit({ type: 'ko', who: a, target: d, point }); }
  }
}
