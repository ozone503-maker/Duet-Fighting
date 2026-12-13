// Rig: finds the humanoid bones in any rigged model (Meshy, Mixamo, Blender names, our stand-in),
// measures it, and poses it every frame with two-bone IK from targets given in "character space".
// Character space: origin between the feet on the floor, +Y up, +Z toward the opponent, +X = the fighter's LEFT.
// Everything starts from the model's rest pose each frame, so any T-pose or A-pose works.
import * as THREE from 'three';
import { V3 } from './util.js';

const FINGER = /thumb|index|middle|ring|pinky|little|finger|palm\d|toe|_end|end$|nub|twist|roll|helper|ik|pole|target/;
const norm = (n) => n.toLowerCase().replace(/^mixamorig\d*[:_]?/, '').replace(/^(bip\d*|def|rig|armature)[ _.:-]+/, '');
function sideOf(raw) {
  const n = norm(raw);
  if (/left/.test(n)) return 'L';
  if (/right/.test(n)) return 'R';
  if (/([._ -]l$|^l[._ -]|[._ -]l[._ -]|_l\d*$|\.l\d*$)/.test(n)) return 'L';
  if (/([._ -]r$|^r[._ -]|[._ -]r[._ -]|_r\d*$|\.r\d*$)/.test(n)) return 'R';
  return null;
}
const strip = (n) => norm(n).replace(/left|right/g, '').replace(/([._ -]|^)[lr](?=[._ -]|\d*$)/g, '$1').replace(/[^a-z0-9]/g, '');

export function findBones(root) {
  const bones = [];
  root.traverse((o) => { if (o.isBone || o.userData.isRigBone) bones.push(o); });
  const byRe = (re, side, excl) => bones.find((b) => {
    const s = strip(b.name); if (FINGER.test(norm(b.name)) && !/^hand|wrist/.test(s)) return false;
    if (excl && excl.test(s)) return false;
    return re.test(s) && (side === undefined || sideOf(b.name) === side);
  });
  const M = {};
  M.hips = byRe(/^(hips?|pelvis|root?hips|cog)$/, null) || byRe(/hips?|pelvis/);
  M.head = byRe(/^head$/) || byRe(/head/, undefined, /end|top|nub/);
  M.neck = byRe(/^neck\d*$/) || byRe(/neck/);
  // spine chain: ancestors of neck (or head) up to hips
  M.spine = [];
  let p = (M.neck || M.head)?.parent;
  while (p && p !== M.hips && M.spine.length < 6) { if (p.isBone || p.userData.isRigBone) M.spine.unshift(p); p = p.parent; }
  // drop shoulder/clavicle style bones that slipped in (they never sit on the neck chain, but be safe)
  M.spine = M.spine.filter((b) => !sideOf(b.name));
  for (const S of ['L', 'R']) {
    const up = byRe(/^(upperarm|arm|uparm|humerus)\d*$/, S) || byRe(/upperarm|uparm/, S);
    const lo = (up && up.children.find((c) => /forearm|lowerarm|elbow|loarm/.test(strip(c.name)))) || up?.children.find((c) => c.isBone || c.userData.isRigBone);
    const hand = (lo && lo.children.find((c) => /hand|wrist/.test(strip(c.name)))) || byRe(/^hand$/, S) || lo?.children.find((c) => c.isBone || c.userData.isRigBone);
    const ul = byRe(/^(upleg|upperleg|thigh|femur|hip)\d*$/, S) || byRe(/upleg|upperleg|thigh/, S);
    const ll = (ul && ul.children.find((c) => /^(leg|lowerleg|shin|calf|knee|loleg)\d*$/.test(strip(c.name)))) || ul?.children.find((c) => c.isBone || c.userData.isRigBone);
    const foot = (ll && ll.children.find((c) => /foot|ankle/.test(strip(c.name)))) || byRe(/^foot$/, S) || ll?.children.find((c) => c.isBone || c.userData.isRigBone);
    M['arm' + S] = up; M['fore' + S] = lo; M['hand' + S] = hand;
    M['thigh' + S] = ul; M['shin' + S] = ll; M['foot' + S] = foot;
  }
  const need = ['hips', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
  M.missing = need.filter((k) => !M[k]);
  M.ok = M.missing.length === 0;
  return M;
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _a = new V3(), _b = new V3(), _c = new V3(), _e = new V3(), _t = new V3(), _d = new V3(), _pp = new V3(), _u = new V3(), _w = new V3();

// Rotate a bone by a world-space rotation q (pre-multiplied in world space).
export function rotWorld(bone, q) {
  bone.parent.getWorldQuaternion(_pq);
  _q2.copy(_pq).invert().multiply(q).multiply(_pq);
  bone.quaternion.premultiply(_q2);
  bone.updateMatrixWorld(true);
}
function aimBone(bone, fromW, toW, weight = 1) {
  if (fromW.lengthSq() < 1e-10 || toW.lengthSq() < 1e-10) return;
  _q.setFromUnitVectors(_u.copy(fromW).normalize(), _w.copy(toW).normalize());
  if (weight < 1) _q.slerp(new THREE.Quaternion(), 1 - weight);
  rotWorld(bone, _q);
}
const wp = (o, out) => o.getWorldPosition(out);

export class Rig {
  // root: the character-space Object3D. It must sit at the world origin, unrotated and unscaled, when the Rig is made.
  constructor(model, bones, root) {
    this.model = model; this.B = bones; this.root = root;
    this.list = [];
    model.traverse((o) => { if (o.isBone || o.userData.isRigBone) this.list.push(o); });
    this.rest = this.list.map((b) => ({ b, q: b.quaternion.clone(), p: b.position.clone() }));
    root.updateMatrixWorld(true);
    const m = (o) => wp(o, new V3());
    const B = bones;
    this.meas = {
      head: m(B.head), hips: m(B.hips), neck: m(B.neck || B.head),
      shoulderL: m(B.armL), shoulderR: m(B.armR), hipL: m(B.thighL), hipR: m(B.thighR),
      upperArm: m(B.armL).distanceTo(m(B.foreL)), foreArm: m(B.foreL).distanceTo(m(B.handL)),
      thigh: m(B.thighL).distanceTo(m(B.shinL)), shin: m(B.shinL).distanceTo(m(B.footL)),
      footL: m(B.footL), footR: m(B.footR),
    };
    this.meas.armLen = this.meas.upperArm + this.meas.foreArm;
    this.meas.legLen = this.meas.thigh + this.meas.shin;
    this.footRestQ = { L: B.footL.getWorldQuaternion(new THREE.Quaternion()), R: B.footR.getWorldQuaternion(new THREE.Quaternion()) };
    // which local axis of the head points the way the character faces (+Z)
    this.headFwd = new V3(0, 0, 1).applyQuaternion(B.head.getWorldQuaternion(new THREE.Quaternion()).invert());
  }
  reset() { for (const r of this.rest) { r.b.quaternion.copy(r.q); r.b.position.copy(r.p); } this.model.updateMatrixWorld(true); }

  // P: pose in character space (fields listed in fighter.js).
  apply(P) {
    const B = this.B, root = this.root;
    root.updateMatrixWorld(true);
    const rootQ = root.getWorldQuaternion(new THREE.Quaternion()), rootQi = rootQ.clone().invert();
    const toW = (v) => root.localToWorld(v.clone());
    const charQ = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')).premultiply(rootQ).multiply(rootQi);
    this.reset();
    const hp = toW(_t.copy(this.meas.hips).add(P.hipsOff));
    B.hips.parent.worldToLocal(hp); B.hips.position.copy(hp); B.hips.updateMatrixWorld(true);
    rotWorld(B.hips, charQ(P.hipsRot.x, P.hipsRot.y, P.hipsRot.z));
    const n = Math.max(1, B.spine.length), cr = P.chestRot;
    for (const s of B.spine) rotWorld(s, charQ(cr.x / n, cr.y / n, cr.z / n));
    if (!B.spine.length) rotWorld(B.hips, charQ(cr.x, cr.y, cr.z));
    if (P.look) {
      wp(B.head, _a); _d.subVectors(toW(P.look), _a);
      _e.copy(this.headFwd).applyQuaternion(B.head.getWorldQuaternion(_q));
      aimBone(B.neck || B.head, _e, _d, 0.7);
    }
    if (P.headRot) rotWorld(B.head, charQ(P.headRot.x, P.headRot.y, P.headRot.z));
    for (const S of ['L', 'R']) {
      const sx = S === 'L' ? 1 : -1;
      this.ik(B['arm' + S], B['fore' + S], B['hand' + S], toW(P['hand' + S]), _pp.set(sx * 0.55, -1, -0.3 + (P['elbow' + S] || 0)).applyQuaternion(rootQ).clone());
      this.ik(B['thigh' + S], B['shin' + S], B['foot' + S], toW(P['foot' + S]), _pp.set(sx * 0.2, 0.05, 1).applyQuaternion(rootQ).clone());
      _q.copy(rootQ).multiply(this.footRestQ[S]);
      if (P['footPitch' + S]) _q.premultiply(charQ(P['footPitch' + S], 0, 0));
      const f = B['foot' + S];
      f.parent.getWorldQuaternion(_pq); f.quaternion.copy(_pq.invert().multiply(_q)); f.updateMatrixWorld(true);
    }
  }
  ik(up, lo, end, target, pole) {
    wp(up, _a); wp(lo, _b); wp(end, _c);
    const la = _a.distanceTo(_b), lb = _b.distanceTo(_c);
    _d.subVectors(target, _a); let dist = _d.length();
    dist = Math.min(Math.max(dist, Math.abs(la - lb) + 1e-3), (la + lb) * 0.999);
    _d.normalize();
    _pp.copy(pole).addScaledVector(_d, -pole.dot(_d));
    if (_pp.lengthSq() < 1e-8) _pp.set(0, -1, 0).addScaledVector(_d, -_d.y);
    _pp.normalize();
    const cosA = Math.min(1, Math.max(-1, (la * la + dist * dist - lb * lb) / (2 * la * dist)));
    _e.copy(_a).addScaledVector(_d, la * cosA).addScaledVector(_pp, la * Math.sqrt(1 - cosA * cosA));
    aimBone(up, _t.subVectors(_b, _a), _w2.subVectors(_e, _a));
    wp(lo, _b); wp(end, _c);
    _w2.copy(_a).addScaledVector(_d, dist).sub(_b);
    aimBone(lo, _t.subVectors(_c, _b), _w2);
  }
}
const _w2 = new V3();
