// The CPU fighter. It only knows what it has "seen" (your moves reach it after a human reaction delay),
// it reads your habits, keeps its distance like a boxer, throws real combinations, punishes whiffs,
// mixes levels against your guard, and changes mood as the fight swings.
import { clamp, chance, rand, pick, weighted } from './util.js';
import { frameData, phaseOf, MOVES } from './moves.js';

export const DIFF = {
  easy: { react: 24, jit: 10, block: 0.4, dodge: 0.12, aggr: 0.4, punish: 0.25, combo: 0.35, read: 0.25, slow: 1.5, dmg: 0.75, warn: true },
  normal: { react: 16, jit: 7, block: 0.62, dodge: 0.22, aggr: 0.62, punish: 0.55, combo: 0.6, read: 0.5, slow: 1.28, dmg: 1, warn: true },
  hard: { react: 11, jit: 5, block: 0.8, dodge: 0.33, aggr: 0.85, punish: 0.85, combo: 0.85, read: 0.75, slow: 1.12, dmg: 1.1, warn: false },
};
const LV = ['high', 'body', 'low'];
// combinations: [move, level, side]
const COMBOS = [
  { w: 5, seq: [['jab', 'high', 'L']] },
  { w: 4, seq: [['jab', 'high', 'L'], ['cross', 'high', 'R']] },
  { w: 3, seq: [['jab', 'high', 'L'], ['jab', 'high', 'L'], ['cross', 'high', 'R']] },
  { w: 3, seq: [['jab', 'high', 'L'], ['hook', 'body', 'L']] },
  { w: 3, seq: [['jab', 'body', 'L'], ['cross', 'high', 'R']] },
  { w: 2, seq: [['cross', 'high', 'R'], ['hook', 'high', 'L'], ['upper', 'high', 'R']] },
  { w: 2, seq: [['jab', 'high', 'L'], ['cross', 'body', 'R'], ['hook', 'high', 'L']] },
  { w: 2, seq: [['kick', 'low', 'L']] },
  { w: 2, seq: [['jab', 'high', 'L'], ['kick', 'low', 'L']] },
  { w: 1.5, seq: [['kick', 'body', 'R']] },
  { w: 0.8, seq: [['kick', 'high', 'R']] },
  { w: 1.5, seq: [['hook', 'body', 'L'], ['hook', 'high', 'L']] },
  { w: 1, seq: [['upper', 'low', 'R'], ['hook', 'high', 'L']] },
];

export class CPU {
  constructor(me, foe, fight, level = 'normal') {
    this.me = me; this.foe = foe; this.fight = fight; this.d = DIFF[level];
    me.dmgScale = this.d.dmg;
    this.plan = []; this.next = rand(40, 90); this.want = 0.95; this.wantT = 0;
    this.seen = []; this.threat = null; this.guardHold = 0; this.idleGuard = null; this.idleGuardT = 0;
    this.habit = { high: 1, body: 1, low: 1 }; this.mood = 0; this.backoff = 0; this.rhythm = rand(0, 6);
    this.foeGuardSeen = null; this.foeGuardT = 0; this.feint = 0;
  }
  // events from the fight (only the player's moves matter for perception)
  observe(e) {
    const D = this.d, f = this.fight.frame;
    if (e.who === this.foe && e.type === 'swing') {
      this.seen.push({ at: f + D.react + Math.round(rand(0, D.jit)), atk: e.atk });
      this.habit[e.atk.level] += 1;
      for (const k of LV) this.habit[k] *= 0.94;
    }
    if (e.type === 'hit' && e.target === this.me) { this.mood -= e.heavy ? 0.35 : 0.15; if (e.heavy && chance(0.55)) this.backoff = rand(30, 60); this.plan = []; }
    if (e.type === 'hit' && e.who === this.me) this.mood += 0.12;
    if (e.type === 'block' && e.who === this.foe) this.mood -= 0.04;
    this.mood = clamp(this.mood, -1, 1);
  }
  predicted() { let best = 'high'; for (const k of LV) if (this.habit[k] > this.habit[best]) best = k; return best; }
  inReach(id, level, side) {
    const v = this.me.view, limb = MOVES[id].limb;
    const base = v.limbBase(limb, side), aim = this.foe.view.aimPoint(level, limb);
    // a strike lands when the fist or foot touches the body's surface, so allow for the target's thickness
    return base.distanceTo(aim) < v.reach(limb) * (id === 'jab' ? 1.0 : 0.97) + (limb === 'foot' ? 0.16 : MOVES[id].kind === 'straight' ? 0.14 : 0.1);
  }
  start(step) {
    const [id, level, side] = step;
    const ok = this.me.startAttack(id, side, level, this.d.slow);
    if (ok) this.me.guard = null;
    return ok;
  }

  update(dt) {
    const me = this.me, foe = this.foe, D = this.d, f = this.fight.frame;
    if (!me.alive || me.state === 'ko' || me.state === 'win') { me.moveIntent = 0; return; }
    // perception: what of the player's actions have reached our "eyes" by now
    let fresh = null;
    while (this.seen.length && this.seen[0].at <= f) fresh = this.seen.shift();
    if (fresh && foe.atk === fresh.atk && !fresh.atk.done) this.threat = fresh.atk;
    if (this.threat && (foe.atk !== this.threat || this.threat.done)) this.threat = null;
    // what guard is the player holding (also seen late)
    if (f % 6 === 0) { this.foeGuardT++; if (this.foeGuardT * 6 >= D.react) { this.foeGuardSeen = foe.guard; this.foeGuardT = 0; } }
    if (this.guardHold > 0 && --this.guardHold === 0 && !this.threat) me.guard = this.idleGuard;
    if (this.backoff > 0) this.backoff--;

    // continue a combination
    if (me.state === 'attack' && me.atk) {
      const a = me.atk, m = a.m;
      if (this.feint && a.t >= this.feint) { me.state = 'idle'; me.atk = null; this.feint = 0; this.start(pick([['hook', 'body', 'L'], ['cross', 'body', 'R'], ['kick', 'low', 'L']])); return; }
      if (this.plan.length && a.t >= m.startup + m.active + 1) {
        if (a.cpuGo === undefined) { a.cpuGo = a.result ? chance(D.combo + 0.15) : chance(D.combo * 0.4); a.cpuDelay = Math.round(rand(0, 5)); }
        if (!a.cpuGo) { this.plan = []; me.moveIntent = 0; return; }
        if (a.t >= m.startup + m.active + 1 + a.cpuDelay) { me.state = 'idle'; me.atk = null; this.start(this.plan.shift()); }
      }
      me.moveIntent = 0;
      return;
    }
    if (!me.canAct()) { me.moveIntent = me.state === 'blockstun' ? -0.3 : 0; return; }

    // defence: a threat we've seen and haven't answered
    if (this.threat && !this.threat.cpuAnswered) {
      const t = this.threat; t.cpuAnswered = true;
      const rem = t.m.startup - t.t, lvl = t.level;
      const counterOk = rem > frameData('jab', 'high', D.slow).startup + 2 && this.inReach('jab', 'high', 'L');
      const fear = this.mood < -0.3 ? 0.15 : 0;
      const choice = weighted([
        [D.block + fear, 'block'], [D.dodge, 'dodge'],
        [counterOk ? D.aggr * 0.35 : 0, 'counter'],
        [t.m.limb === 'foot' ? 0.3 : 0.05, 'back'],
        [Math.max(0.05, 1 - D.block - D.dodge), 'none'],
      ]);
      if (choice === 'block') {
        const right = chance(clamp(0.7 + D.read * 0.3, 0, 0.98));
        me.guard = right ? lvl : pick(LV.filter((l) => l !== lvl));
        me.fullGuard = chance(0.5);
        this.guardHold = rem + t.m.active + 8;
      } else if (choice === 'dodge') {
        me.startDodge(lvl === 'high' ? (t.m.kind === 'straight' ? pick(['slipL', 'slipR', 'duck']) : 'duck') : pick(['slipL', 'slipR']));
      } else if (choice === 'counter') {
        this.plan = chance(0.5) ? [['cross', 'high', 'R']] : [];
        this.start(['jab', 'high', 'L']);
      } else if (choice === 'back') { this.backoff = 22; }
      return;
    }

    // punish: the player is stuck in recovery (we saw them whiff or get blocked)
    const fa = foe.atk;
    if (fa && phaseOf(fa).ph === 'recovery' && (fa.result === 'block' || !fa.result) && !fa.cpuPunish) {
      fa.cpuPunish = true;
      const left = fa.m.total - fa.t;
      if (left > 8 && chance(D.punish)) {
        const opts = [[['cross', 'high', 'R'], ['hook', 'high', 'L']], [['hook', 'body', 'L'], ['upper', 'high', 'R']], [['jab', 'high', 'L'], ['cross', 'high', 'R']]];
        const pl = pick(opts).slice();
        if (this.inReach(pl[0][0], pl[0][1], pl[0][2])) { this.start(pl.shift()); this.plan = pl; return; }
        me.moveIntent = 1; return;
      }
    }

    // neutral: footwork and choosing when to throw
    const gap = this.fight.gap();
    if (--this.wantT <= 0) { this.want = rand(0.86, 1.18) - this.mood * 0.08; this.wantT = rand(40, 110); }
    const want = this.backoff > 0 ? 1.45 : this.plan.length ? 0.75 : this.want;
    let mv = clamp((gap - want) * 3.2, -1, 1);
    mv += Math.sin(f * 0.05 + this.rhythm) * 0.35; // in-and-out rhythm
    if (Math.abs(gap - want) < 0.06 && chance(0.6)) mv *= 0.3;
    me.moveIntent = clamp(mv, -1, 1);

    // idle guard: sometimes up at the level you like to hit, sometimes loose
    if (--this.idleGuardT <= 0 && !this.guardHold) {
      this.idleGuard = chance(0.35 + D.read * 0.35 - Math.max(0, this.mood) * 0.2) ? (chance(D.read) ? this.predicted() : pick(LV.slice(0, 2))) : null;
      if (this.backoff > 0) this.idleGuard = 'high';
      me.guard = this.idleGuard; me.fullGuard = chance(0.4);
      this.idleGuardT = rand(30, 90);
    }

    if (this.backoff > 0) return;
    this.next -= 1 + Math.max(0, this.mood) * 0.8 + (foe.hp < 35 ? 0.5 : 0);
    if (this.next > 0 && !this.plan.length) return;
    if (!this.plan.length) {
      // mix levels against the guard we see
      const g = this.foeGuardSeen;
      const pool = COMBOS.map((c) => {
        let w = c.w;
        const firstLv = c.seq[0][1];
        if (g && firstLv === g) w *= 0.25;
        if (g && firstLv !== g) w *= 1.6;
        return [w, c.seq];
      });
      // the signature move: rarer, but more when the foe is hurt or open
      if (me.sig) { const sg = MOVES[me.sig]; pool.push([2.6 + (foe.hp < 40 ? 1.5 : 0) + (g && g !== sg.sigLevel ? 0.6 : 0), [[me.sig, sg.sigLevel, 'R']]]); }
      this.plan = weighted(pool).map((s) => s.slice());
    }
    const first = this.plan[0];
    if (this.inReach(...first)) {
      this.plan.shift();
      if (this.start(first)) {
        if (chance(D.read * 0.12) && first[0] === 'jab') this.feint = 3; // fake the jab, go elsewhere
        this.next = rand(50, 120) * (1.2 - D.aggr * 0.6) * (this.mood < -0.4 ? 1.5 : 1);
      }
    } else {
      me.moveIntent = 1; // step in to land it
      if (gap < 0.7) this.plan = []; // already as close as the ring allows
    }
  }
}
