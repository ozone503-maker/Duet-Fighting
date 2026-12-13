// Four light beams. Inner two are your hands, outer two are your legs.
// Where your thumb lands on a beam picks the level: top = high, middle = body, bottom = low.
//   Inner beam: tap = straight punch, swipe outward = hook, swipe up = uppercut, hold = guard (slide to move the guard).
//   Outer beam: tap = kick, hold and drag up/down = step in/out, flick sideways = slip, flick down = duck.
// Keyboard for desk testing: 1 2 3 pick level; J/K punch L/R; U/I kick L/R; H/L hook; N/M uppercut;
//   Space hold = guard; W/S step; A/D slip; X duck.
import { $, clamp } from './util.js';

const TAP_MS = 190, HOLD_MS = 170, SWIPE_PX = 34, FLICK_MS = 260;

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
    const st = { id, ...z, x0: x, y0: y, x, y, t0: performance.now(), fired: false, mode: 'tap', level: this.levelAt(y) };
    this.touches.set(id, st);
    if (z.limb === 'hand') { this.cock[z.side] = 1; this.cockLevel[z.side] = st.level; }
    this.paint();
  }
  moveT(id, x, y) {
    const st = this.touches.get(id); if (!st) return;
    st.x = x; st.y = y;
    const dx = x - st.x0, dy = y - st.y0, dist = Math.hypot(dx, dy), age = performance.now() - st.t0;
    const outward = st.side === 'L' ? -dx : dx;
    if (st.limb === 'hand') {
      if (st.mode === 'guard') { const lv = this.levelAt(y); if (lv !== this.guard[st.side]) { this.guard[st.side] = lv; this.paint(); } return; }
      if (!st.fired && dist > SWIPE_PX && age < 320) {
        if (-dy > Math.abs(dx) * 0.9) this.fire(st, { type: 'punch', id: 'upper', side: st.side, level: st.level });
        else if (outward > Math.abs(dy) * 0.6) this.fire(st, { type: 'punch', id: 'hook', side: st.side, level: st.level });
      }
    } else if (st.mode === 'slide' || (!st.fired && Math.abs(dy) > 18 && age > 120)) {
      st.mode = 'slide';
      this.move = clamp(-dy / 70, -1, 1);
    }
  }
  up(id, x, y, cancel) {
    const st = this.touches.get(id); if (!st) return;
    this.touches.delete(id);
    const dx = x - st.x0, dy = y - st.y0, dist = Math.hypot(dx, dy), dur = performance.now() - st.t0;
    if (st.limb === 'hand') {
      this.cock[st.side] = 0;
      if (st.mode === 'guard') this.guard[st.side] = null;
      else if (!cancel && !st.fired && dur < TAP_MS + 140 && dist < SWIPE_PX) this.fire(st, { type: 'punch', id: st.side === 'L' ? 'jab' : 'cross', side: st.side, level: st.level });
    } else {
      if (st.mode === 'slide') this.move = 0;
      else if (!cancel && dur < FLICK_MS && dist > 36) {
        if (Math.abs(dx) > Math.abs(dy)) this.events.push({ type: 'dodge', kind: dx < 0 ? 'slipL' : 'slipR' });
        else if (dy > 0) this.events.push({ type: 'dodge', kind: 'duck' });
        else this.events.push({ type: 'dash' });
      } else if (!cancel && dur < TAP_MS + 120 && dist < 22) this.events.push({ type: 'kick', side: st.side, level: st.level });
    }
    this.paint();
  }
  fire(st, ev) { st.fired = true; this.cock[st.side] = 0; this.events.push(ev); this.flash(st.beam, ev.level); }
  // called every frame: promote held inner-beam touches to guard
  update() {
    const now = performance.now();
    for (const st of this.touches.values()) {
      if (st.limb === 'hand' && st.mode === 'tap' && !st.fired && now - st.t0 > HOLD_MS && Math.hypot(st.x - st.x0, st.y - st.y0) < SWIPE_PX) {
        st.mode = 'guard'; this.cock[st.side] = 0; this.guard[st.side] = this.levelAt(st.y); this.paint();
      }
    }
  }
  key(e, down) {
    if (!this.enabled || e.repeat) return;
    const k = e.key.toLowerCase();
    if (down && '123'.includes(k)) { this.kbLevel = ['high', 'body', 'low'][+k - 1]; return; }
    const L = this.kbLevel;
    const map = { j: ['punch', 'jab', 'L'], k: ['punch', 'cross', 'R'], h: ['punch', 'hook', 'L'], l: ['punch', 'hook', 'R'], n: ['punch', 'upper', 'L'], m: ['punch', 'upper', 'R'] };
    if (down && map[k]) { const [type, id, side] = map[k]; this.events.push({ type, id, side, level: L }); return; }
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
    const lit = [new Set(), new Set(), new Set(), new Set()];
    for (const st of this.touches.values()) lit[st.beam].add(st.mode === 'guard' ? this.guard[st.side] : st.mode === 'slide' ? 'slide' : st.level);
    this.beams.forEach((b, i) => {
      b.classList.toggle('on', lit[i].size > 0);
      b.classList.toggle('slide', lit[i].has('slide'));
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
