// Move list and frame data (60 frames a second), plus the shared strike path that both the
// first-person arms and the opponent's skeleton follow, so a punch looks the same from either side.
import { V3, clamp, easeInOut, easeOut, bez } from './util.js';

export const LEVELS = ['high', 'body', 'low'];
export const LEVEL_COLOR = { high: 0xff4a3d, body: 0xffc23a, low: 0x41b8ff };

// startup = wind-up you can read, active = frames it can hit, recovery = frames you are open after.
export const MOVES = {
  jab: { limb: 'hand', kind: 'straight', startup: 6, active: 4, recovery: 11, dmg: 5, stun: 14, push: 0.05, twist: 0.22, lean: 0.07, name: 'Jab' },
  cross: { limb: 'hand', kind: 'straight', startup: 9, active: 4, recovery: 15, dmg: 9, stun: 18, push: 0.08, twist: 0.55, lean: 0.14, name: 'Cross' },
  hook: { limb: 'hand', kind: 'hook', startup: 11, active: 4, recovery: 17, dmg: 11, stun: 20, push: 0.06, twist: 0.7, lean: 0.09, name: 'Hook' },
  upper: { limb: 'hand', kind: 'upper', startup: 12, active: 4, recovery: 19, dmg: 13, stun: 22, push: 0.05, twist: 0.35, lean: 0.05, name: 'Uppercut' },
  kick: { limb: 'foot', kind: 'kick', startup: 14, active: 5, recovery: 20, dmg: 12, stun: 22, push: 0.16, twist: 0.3, lean: -0.12, name: 'Kick' },
};
// kicks change speed and power with height
export const KICK_LEVEL = {
  high: { startup: 17, recovery: 23, dmg: 16, stun: 26 },
  body: { startup: 14, recovery: 20, dmg: 12, stun: 22 },
  low: { startup: 11, recovery: 15, dmg: 8, stun: 16 },
};

// Signature moves: swipe down on any beam. Each fighter names one in fighters/<id>.json ("signature": "haymaker").
// base = the move whose motion it borrows; the rest overrides its numbers. level is where it lands.
export const SIGNATURES = {
  uppercut: { base: 'upper', level: 'high', name: 'Uppercut', dmg: 14, stun: 24 },
  haymaker: { base: 'hook', level: 'high', name: 'Haymaker', startup: 15, recovery: 21, dmg: 18, stun: 26, twist: 0.95, lean: 0.16 },
  'shock-uppercut': { base: 'upper', level: 'high', name: 'Shock Uppercut', startup: 13, dmg: 17, stun: 26, spark: 0x5fe8ff },
  'body-blow': { base: 'upper', level: 'body', name: 'Liver Shot', startup: 10, dmg: 13, stun: 24 },
  'axe-kick': { base: 'kick', level: 'high', name: 'Axe Kick', startup: 19, recovery: 24, dmg: 19, stun: 28, push: 0.2 },
  'leg-sweep': { base: 'kick', level: 'low', name: 'Leg Sweep', startup: 12, recovery: 18, dmg: 11, stun: 26, push: 0.1 },
};
for (const [k, sg] of Object.entries(SIGNATURES)) {
  const { base, level, ...o } = sg;
  MOVES['sig:' + k] = { ...MOVES[base], ...(base === 'kick' ? KICK_LEVEL[level] : {}), ...o, sig: true, sigLevel: level };
}
export function signatureOf(name) { return SIGNATURES[name] ? 'sig:' + name : 'sig:uppercut'; }

export function frameData(id, level, slow = 1) {
  const m = { ...MOVES[id] };
  if (id === 'kick') Object.assign(m, KICK_LEVEL[level]);
  m.startup = Math.round(m.startup * slow);
  m.total = m.startup + m.active + m.recovery;
  return m;
}
export const ZONE_MULT = { high: 1.15, body: 1.0, low: 0.85 };

// Where in the move are we? u = 0..1 along the reach from chamber to target.
export function phaseOf(atk) {
  const m = atk.m, t = atk.t;
  if (t < m.startup) return { ph: 'startup', p: t / m.startup };
  if (t < m.startup + m.active) return { ph: 'active', p: (t - m.startup) / m.active };
  return { ph: 'recovery', p: Math.min(1, (t - m.startup - m.active) / m.recovery) };
}

// Strike path in any space. g = guard point, aim = target point, out = sideways unit (toward the hand's own side),
// fwd = unit toward the opponent, up = world up. Returns the limb point and how "extended" it is (0..1).
const _c = new V3(), _ctl = new V3(), _mid = new V3(), _ext = new V3();
export function strikePoint(res, atk, g, aim, out, fwd, up) {
  const { ph, p } = phaseOf(atk);
  const k = atk.m.kind, foot = atk.m.limb === 'foot';
  // chamber: pull back and load the shot (this is the tell you read)
  _c.copy(g).addScaledVector(fwd, foot ? 0.05 : -0.07);
  if (k === 'hook') _c.addScaledVector(out, 0.1).addScaledVector(up, 0.02);
  else if (k === 'upper') _c.addScaledVector(up, -0.16).addScaledVector(out, 0.03);
  else if (foot) _c.addScaledVector(up, atk.level === 'low' ? 0.2 : 0.42);
  else _c.addScaledVector(up, -0.03);
  // control point for curved shots
  _mid.lerpVectors(_c, aim, 0.5);
  _ctl.copy(_mid);
  if (k === 'hook') _ctl.addScaledVector(out, 0.3).addScaledVector(fwd, -0.06);
  else if (k === 'upper') _ctl.addScaledVector(up, -0.22).addScaledVector(fwd, 0.05);
  else if (foot) _ctl.addScaledVector(up, atk.level === 'high' ? 0.25 : 0.08).addScaledVector(out, atk.level === 'high' ? 0.15 : 0);
  const along = (u) => (k === 'straight' ? _ext.lerpVectors(_c, aim, u) : bez(_ext, _c, _ctl, aim, u));
  let ext = 0;
  if (ph === 'startup') {
    const a = easeInOut(clamp(p / 0.7, 0, 1));
    res.lerpVectors(g, _c, a);
    if (p > 0.7) { ext = ((p - 0.7) / 0.3) * 0.35; res.copy(along(ext)); }
  } else if (ph === 'active') {
    ext = 0.35 + 0.65 * easeOut(clamp(p / 0.55, 0, 1));
    res.copy(along(ext));
  } else {
    ext = 1 - easeInOut(p);
    res.lerpVectors(g, along(1), ext);
  }
  return ext;
}
