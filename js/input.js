// Four light beams, each one a slider. Inner two are your hands, outer two are your legs.
//   Slide up and let go: a short slide, a medium slide and a long slide each throw a different strike.
//     Hands: short = jab (head), medium = cross to the body, long = hook (head). A tap counts as short.
//     Legs:  short = low kick, medium = body kick, long = head kick.
//   Swipe down on any beam: your fighter's signature move (uppercut unless the fighter has its own).
//   Hold a hand beam still = guard; your thumb's height picks the guard (top head, middle body, bottom legs).
//   Hold a leg beam still, then drag up or down = step in or back. Flick sideways on any beam = slip.
// Keyboard for desk testing: 1 2 3 pick level; J/K punch L/R; U/I kick L/R; H/L hook; G signature;
//   Space hold = guard; W/S step; A/D slip; X duck.
import { $, clamp } from './util.js';

const TAP_MS = 330, HOLD_MS = 220, START_PX = 14, DOWN_PX = 38, FLICK_MS = 260;
const TIER2 = 0.09, TIER3 = 0.2; // slide length as a share of the screen height
const HAND = [['jab', 'high'], ['cross', 'body'], ['hook', 'high']];
const FOOT = [['kick', 'low'], ['kick', 'body'], ['kick', 'high']];
const TIER_SEGS = [['low'], ['low', 'body'], ['low', 'body', 'high']];

export class Input {
  constructor(el) {
    this.el = el;
    this.events = [];
    this.guard = { L: null, R: null };
    this.move = 0; this.keyMove = 0;
    this.touches = new Map();
    this.enabled = false;
    this.cock = { L: 0, R: 0 }; this.cockLevel = { L: 'body', R: 'body' };
    this.kbLevel = 'high'; this.kbGuard = false;
    this.beams = [...el.querySelectorAll('.beam')];
    const opt = { passive: false };
    el.addEventListener('touchstart', (e) => this.tev(e, 'down'), opt);
    el.addEventListener('touchmove', (e) => this.tev(e, 'move'), opt);
    el.addEventListener('touchend', (e) => this.tev(e, 'up'), opt);
    el.addEventListener('touchcancel', (e) => this.tev(e, 'cancel'), opt);
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { this.down('m', e.clientX, e.clientY); } });
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && this.touches.has('m')) this.moveT('m', e.clientX, e.clientY); });
    addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && this.touches.has('m')) this.up('m', e.clientX, e.clientY); });
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => document.hidden && this.clear());
  }
  clear() { this.touches.clear(); this.guard.L = this.guard.R = null; this.move = 0; this.keyMove = 0; this.kbGuard = false; this.cock.L = this.cock.R = 0; this.paint(); }
  tev(e, kind) {
    if (!this.enabled) return;
    e.preventDefault();
    for (const t of e.changedTouches) {
      const id = 't' + t.identifier;
      if (kind === 'down') this.down(id, t.clientX, t.clientY);
      else if (kind === 'move') this.moveT(id, t.clientX, t.clientY);
      else this.up(id, t.clientX, t.clientY, kind === 'cancel');
    }
  }
  zoneAt(x) {
    const r = this.el.getBoundingClientRect(), f = (x - r.left) / r.width;
    if (f < 0.2) return { beam: 0, limb: 'foot', side: 'L' };
    if (f < 0.5) return { beam: 1, limb: 'hand', side: 'L' };
    if (f < 0.8) return { beam: 2, limb: 'hand', side: 'R' };
    return { beam: 3, limb: 'foot', side: 'R' };
  }
  levelAt(y) {
    const r = this.el.getBoundingClientRect(), f = (y - r.top) / r.height;
    const top = 0.3, span = (1 - top) / 3;
    return f < top + span ? 'high' : f < top + 2 * span ? 'body' : 'low';
  }
  down(id, x, y) {
    if (!this.enabled) return;
    const z = this.zoneAt(x);
    const st = { id, ...z, x0: x, y0: y, x, y, t0: performance.now(), fired: false, mode: 'pending', tier: 0 };
    this.touches.set(id, st);
    if (z.limb === 'hand') { this.cock[z.side] = 1; this.cockLevel[z.side] = 'high'; }
    this.paint();
  }
  tierOf(up) { const h = innerHeight; return up > h * TIER3 ? 3 : up > h * TIER2 ? 2 : 1; }
  moveT(id, x, y) {
    const st = this.touches.get(id); if (!st) return;
    st.x = x; st.y = y;
    const dx = x - st.x0, dy = y - st.y0;
    if (st.mode === 'guard') { const lv = this.levelAt(y); if (lv !== this.guard[st.side]) { this.guard[st.side] = lv; this.paint(); } return; }
    if (st.mode === 'step') { this.move = clamp(-dy / 70, -1, 1); return; }
    if (st.fired) return;
    if (dy > DOWN_PX && dy > Math.abs(dx) * 1.2) { this.fire(st, { type: 'sig', side: st.side, level: 'high' }); return; }
    if (-dy > START_PX && -dy > Math.abs(dx)) st.mode = 'slide';
    if (st.mode === 'slide') {
      const t = this.tierOf(Math.max(0, -dy));
      if (t !== st.tier) { st.tier = t; if (st.limb === 'hand') this.cockLevel[st.side] = HAND[t - 1][1]; this.paint(); }
    }
  }
  up(id, x, y, cancel) {
    const st = this.touches.get(id); if (!st) return;
    this.touches.delete(id);
    const dx = x - st.x0, dy = y - st.y0, dist = Math.hypot(dx, dy), dur = performance.now() - st.t0;
    if (st.limb === 'hand') this.cock[st.side] = 0;
    if (st.mode === 'guard') this.guard[st.side] = null;
    else if (st.mode === 'step') this.move = 0;
    else if (!cancel && !st.fired) {
      if (dur < FLICK_MS && Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.3) this.events.push({ type: 'dodge', kind: dx < 0 ? 'slipL' : 'slipR' });
      else if (st.mode === 'slide' || (dur < TAP_MS && dist < 24)) {
        const t = st.mode === 'slide' ? this.tierOf(Math.max(0, -dy)) : 1;
        const [mid, lv] = (st.limb === 'hand' ? HAND : FOOT)[t - 1];
        this.fire(st, mid === 'kick' ? { type: 'kick', side: st.side, level: lv, tier: t } : { type: 'punch', id: mid, side: st.side, level: lv, tier: t });
      }
    }
    this.paint();
  }
  fire(st, ev) { st.fired = true; this.cock[st.side] = 0; this.events.push(ev); this.flash(st.beam, ev.level); }
  // called every frame: a touch held still becomes a guard (hands) or the step slider (legs)
  update() {
    const now = performance.now();
    for (const st of this.touches.values()) {
      if (st.mode !== 'pending' || st.fired || now - st.t0 < HOLD_MS || Math.hypot(st.x - st.x0, st.y - st.y0) > START_PX) continue;
      if (st.limb === 'hand') { st.mode = 'guard'; this.cock[st.side] = 0; this.guard[st.side] = this.levelAt(st.y); }
      else { st.mode = 'step'; st.y0 = st.y; }
      this.paint();
    }
  }
  key(e, down) {
    if (!this.enabled || e.repeat) return;
    const k = e.key.toLowerCase();
    if (down && '123'.includes(k)) { this.kbLevel = ['high', 'body', 'low'][+k - 1]; return; }
    const L = this.kbLevel;
    const map = { j: ['punch', 'jab', 'L'], k: ['punch', 'cross', 'R'], h: ['punch', 'hook', 'L'], l: ['punch', 'hook', 'R'], n: ['punch', 'upper', 'L'], m: ['punch', 'upper', 'R'] };
    if (down && map[k]) { const [type, id, side] = map[k]; this.events.push({ type, id, side, level: L }); return; }
    if (down && k === 'g') { this.events.push({ type: 'sig', side: 'R', level: 'high' }); return; }
    if (down && k === 'u') this.events.push({ type: 'kick', side: 'L', level: L });
    if (down && k === 'i') this.events.push({ type: 'kick', side: 'R', level: L });
    if (down && k === 'a') this.events.push({ type: 'dodge', kind: 'slipL' });
    if (down && k === 'd') this.events.push({ type: 'dodge', kind: 'slipR' });
    if (down && k === 'x') this.events.push({ type: 'dodge', kind: 'duck' });
    if (k === ' ') { this.kbGuard = down; e.preventDefault(); }
    if (k === 'w') this.keyMove = down ? 1 : (this.keyMove === 1 ? 0 : this.keyMove);
    if (k === 's') this.keyMove = down ? -1 : (this.keyMove === -1 ? 0 : this.keyMove);
  }
  // player's guard level right now (null = not guarding), and whether both hands are up
  guardState() {
    if (this.kbGuard) return { level: this.kbLevel, full: true };
    const g = this.guard.L || this.guard.R;
    return { level: g, full: !!(this.guard.L && this.guard.R) };
  }
  moveIntent() { return this.keyMove || this.move; }
  // beam visuals
  paint() {
    const lit = [new Set(), new Set(), new Set(), new Set()], cls = ['', '', '', ''];
    for (const st of this.touches.values()) {
      if (st.mode === 'guard') lit[st.beam].add(this.guard[st.side]);
      else if (st.mode === 'step') cls[st.beam] = 'slide';
      else if (st.mode === 'slide') { TIER_SEGS[st.tier - 1]?.forEach((l) => lit[st.beam].add(l)); cls[st.beam] = 'meter'; }
      else lit[st.beam].add('');
    }
    this.beams.forEach((b, i) => {
      b.classList.toggle('on', lit[i].size > 0 || !!cls[i]);
      b.classList.toggle('slide', cls[i] === 'slide');
      b.classList.toggle('meter', cls[i] === 'meter');
      b.querySelectorAll('.seg').forEach((s) => s.classList.toggle('on', lit[i].has(s.dataset.l)));
    });
  }
  flash(beam, level) {
    const s = this.beams[beam]?.querySelector(`.seg[data-l="${level}"]`); if (!s) return;
    s.classList.remove('fire'); void s.offsetWidth; s.classList.add('fire');
  }
  // incoming-attack hint on your hand beams (assist on easy/normal)
  warn(level) {
    for (const i of [1, 2]) this.beams[i].querySelectorAll('.seg').forEach((s) => s.classList.toggle('warn', s.dataset.l === level));
  }
}
