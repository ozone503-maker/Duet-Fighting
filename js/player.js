// You: a first-person camera with your own two gauntlets (and a leg for kicks), all on springs.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { V3, Spring, Spring3, clamp, lerp } from './util.js';
import { strikePoint, LEVEL_COLOR } from './moves.js';

export const EYE = 1.66;
const SX = { L: -1, R: 1 }; // camera space: your left hand is on -X

function gauntlet(side) {
  const sx = SX[side];
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a640, metalness: 1, roughness: 0.22 });
  const gun = new THREE.MeshStandardMaterial({ color: 0x252a31, metalness: 0.85, roughness: 0.35 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x06161a, emissive: 0x35f2ff, emissiveIntensity: 2.4 });
  const fist = new THREE.Group();
  const add = (g, geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  add(fist, new RoundedBoxGeometry(0.095, 0.085, 0.1, 3, 0.03), gold, 0, 0, 0);
  add(fist, new RoundedBoxGeometry(0.1, 0.03, 0.02, 2, 0.01), gun, 0, 0.012, -0.052); // knuckle plate
  add(fist, new RoundedBoxGeometry(0.03, 0.06, 0.07, 2, 0.012), gold, -sx * 0.05, -0.01, -0.01); // thumb
  const knuckleGlow = add(fist, new RoundedBoxGeometry(0.08, 0.012, 0.012, 1, 0.004), glowMat, 0, 0.03, -0.055);
  const fore = new THREE.Group();
  const fm = add(fore, new RoundedBoxGeometry(0.09, 1, 0.085, 3, 0.03), gun, 0, 0.5, 0);
  add(fore, new RoundedBoxGeometry(0.095, 0.5, 0.02, 2, 0.008), gold, 0, 0.62, 0.042);
  add(fore, new RoundedBoxGeometry(0.02, 0.4, 0.02, 1, 0.006), glowMat, sx * 0.044, 0.55, 0);
  fm.scale.set(1, 1, 1);
  return { fist, fore, glowMat, knuckleGlow };
}

const _v = new V3(), _w = new V3(), _q = new THREE.Quaternion();
const UPv = new V3(0, 1, 0);

export class PlayerView {
  constructor(scene, camera) {
    this.camera = camera; this.scene = scene;
    this.body = new THREE.Group(); scene.add(this.body);
    this.body.add(camera);
    this.arms = { L: gauntlet('L'), R: gauntlet('R') };
    for (const S of ['L', 'R']) { camera.add(this.arms[S].fist); camera.add(this.arms[S].fore); }
    // kick leg
    const legMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, metalness: 0.8, roughness: 0.35 });
    const boot = new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.7 });
    this.leg = new THREE.Group();
    const shin = new THREE.Mesh(new RoundedBoxGeometry(0.13, 1, 0.13, 3, 0.04), legMat); shin.position.y = 0.5; this.leg.add(shin);
    this.foot = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.09, 0.26, 3, 0.035), boot);
    camera.add(this.leg); camera.add(this.foot);
    // guard spots in screen terms (x, y from -1..1, depth in metres) so the fists frame any phone shape
    this.gscr = {
      open: { L: [-0.56, -0.66, 0.5], R: [0.58, -0.72, 0.48] },
      high: { L: [-0.44, -0.34, 0.42], R: [0.46, -0.38, 0.41] },
      body: { L: [-0.44, -0.6, 0.44], R: [0.46, -0.64, 0.43] },
      low: { L: [-0.48, -0.9, 0.47], R: [0.5, -0.94, 0.46] },
      elbow: { L: [-1.15, -1.5, 0.32], R: [1.15, -1.5, 0.32] },
    };
    this.guards = {}; this.layout();
    this.s = { L: new Spring3(this.guards.open.L), R: new Spring3(this.guards.open.R), foot: new Spring3(new V3(0.15, -1.5, -0.1)) };
    this.cam = { x: new Spring(), y: new Spring(), z: new Spring(), roll: new Spring(), pitch: new Spring(), yaw: new Spring() };
    this.shake = { x: new Spring(), y: new Spring(), r: new Spring() };
    this.cock = { L: 0, R: 0 }; this.cockLevel = { L: 'body', R: 'body' };
    this.time = 0; this.ko = 0; this.eye = EYE;
    this.kickSide = 'R';
  }
  layout() {
    const c = this.camera, ty = Math.tan(THREE.MathUtils.degToRad(c.fov / 2)), tx = ty * c.aspect;
    this._fov = c.fov; this._asp = c.aspect;
    for (const [k, v] of Object.entries(this.gscr)) this.guards[k] = { L: new V3(v.L[0] * v.L[2] * tx, v.L[1] * v.L[2] * ty, -v.L[2]), R: new V3(v.R[0] * v.R[2] * tx, v.R[1] * v.R[2] * ty, -v.R[2]) };
  }
  react(e) {
    const s = e.atk.side === 'L' ? 1 : -1; // the CPU's left hand comes from your right
    if (e.type === 'block') { this.shake.x.kick(s * 0.4); this.shake.y.kick(-0.3); return; }
    const big = e.heavy ? 1.6 : 1;
    this.shake.x.kick(s * 1.6 * big); this.shake.y.kick((e.zone === 'high' ? 1.2 : -1) * big); this.shake.r.kick(s * 2.2 * big);
    this.cam.pitch.kick(e.zone === 'high' ? 2.5 * big : -2 * big);
  }
  update(c, foe, dt, input) {
    this.time += dt;
    if (this.camera.fov !== this._fov || this.camera.aspect !== this._asp) this.layout();
    const t = this.time, cam = this.camera, G = this.guards;
    this.body.position.set(0, 0, c.z);
    // camera offsets: dodge, bob, lean
    let cx = 0, cy = Math.sin(t * 2 * Math.PI * 1.5) * 0.006, cz = 0, roll = 0, pitch = -0.15;
    if (c.dodge) {
      const d = c.dodge, a = Math.sin(Math.PI * clamp(d.t / d.dur, 0, 1));
      if (d.kind === 'duck') { cy -= 0.34 * a; pitch += 0.12 * a; }
      else { const sd = d.kind === 'slipL' ? -1 : 1; cx += sd * 0.3 * a; roll -= sd * 0.2 * a; cy -= 0.04 * a; }
    }
    const hand = { L: (c.guard ? G[c.guard] : G.open).L.clone(), R: (c.guard ? G[c.guard] : G.open).R.clone() };
    if (c.state === 'hitstun') { hand.L.y -= 0.05; hand.R.y -= 0.05; }
    // touch-down "cock": the fist loads before you let go
    for (const S of ['L', 'R']) if (this.cock[S] > 0 && c.state !== 'attack') { const lv = G[this.cockLevel[S]][S]; hand[S].lerp(lv, 0.6).z += 0.05 * this.cock[S]; }
    let footT = new V3(0.15, -1.6, -0.05), fhl = 0.06, hl = 0.05, glowL = 0, glowR = 0;
    this.lastTell = null;
    if (c.state === 'attack' && c.atk) {
      const atk = c.atk, S = atk.side, sx = SX[S];
      cam.updateMatrixWorld(true);
      if (!atk.aimLocal || atk.t <= atk.lockAt) atk.aimLocal = cam.worldToLocal(foe.view.aimPoint(atk.level, atk.m.limb).clone());
      const aim = atk.aimLocal.clone();
      const fwd = new V3(0, 0, -1), out = new V3(sx, 0, 0), up = new V3(0, 1, 0);
      if (atk.m.limb === 'hand') {
        // reach limit from the shoulder
        const sh = new V3(sx * 0.19, -0.19, 0.02), reach = 0.8;
        if (aim.distanceTo(sh) > reach) aim.sub(sh).setLength(reach).add(sh);
        const res = new V3(), ext = strikePoint(res, atk, hand[S].clone(), aim, out, fwd, up);
        hand[S].copy(res);
        const o = S === 'L' ? 'R' : 'L'; hand[o].copy(G.high[o]);
        cz -= atk.m.lean * ext; roll += -sx * atk.m.twist * 0.05 * ext;
        if (atk.level !== 'high') { cy -= 0.06 * ext; pitch += 0.05 * ext; }
        hl = 0.018;
        if (S === 'L') glowL = ext; else glowR = ext;
      } else {
        const hip = new V3(sx * 0.12, -0.85, 0.05), reach = 1.08;
        if (aim.distanceTo(hip) > reach) aim.sub(hip).setLength(reach).add(hip);
        const g = new V3(sx * 0.15, -1.45, -0.15);
        const res = new V3(); strikePoint(res, atk, g, aim, out, fwd, up);
        footT = res; fhl = 0.022; this.kickSide = S;
        cy += 0.03; cz += 0.04; pitch -= 0.03;
        hand.L.copy(G.high.L); hand.R.copy(G.high.R);
      }
    }
    if (c.state === 'ko' || this.ko > 0) { this.ko = Math.min(1, this.ko + dt * 1.2); cy -= 1.2 * this.ko; roll += 0.9 * this.ko; pitch += 0.4 * this.ko; hand.L.y -= 0.4 * this.ko; hand.R.y -= 0.4 * this.ko; }
    if (c.state === 'win') { hand.L.set(-0.2, 0.15 + Math.sin(t * 6) * 0.03, -0.35); hand.R.set(0.2, 0.15 - Math.sin(t * 6) * 0.03, -0.35); }
    // springs
    const sk = this.shake;
    const shx = sk.x.step(0, 0.06, dt), shy = sk.y.step(0, 0.06, dt), shr = sk.r.step(0, 0.08, dt);
    const C = this.cam;
    cam.position.set(C.x.step(cx, 0.07, dt) + shx * 0.012, this.eye + C.y.step(cy, 0.08, dt) + shy * 0.01, C.z.step(cz, 0.06, dt));
    cam.rotation.set(C.pitch.step(pitch, 0.1, dt), 0, C.roll.step(roll, 0.09, dt) + shr * 0.01, 'YXZ');
    // gauntlets
    for (const S of ['L', 'R']) {
      const p = this.s[S].step(hand[S], hl, dt), arm = this.arms[S], sx = SX[S];
      arm.fist.position.copy(p);
      // fist faces where it's going
      const dir = _v.set(-sx * 0.15, 0.12, -1).normalize();
      arm.fist.quaternion.setFromUnitVectors(new V3(0, 0, -1), dir);
      const elbow = G.elbow[S];
      const d = _w.subVectors(p, elbow); const len = d.length();
      arm.fore.position.copy(elbow);
      arm.fore.quaternion.setFromUnitVectors(UPv, d.normalize());
      arm.fore.scale.set(1, Math.max(0.05, len - 0.04), 1);
      const glow = S === 'L' ? glowL : glowR;
      arm.glowMat.emissiveIntensity = 2.4 + glow * 6;
    }
    // kick leg
    const fp = this.s.foot.step(footT, fhl, dt);
    const sx = SX[this.kickSide];
    this.foot.position.copy(fp);
    const knee = new V3(sx * 0.14, -1.05, 0.15), dd = _w.subVectors(fp, knee), ln = dd.length();
    this.leg.position.copy(knee); this.leg.quaternion.setFromUnitVectors(UPv, dd.normalize()); this.leg.scale.set(1, ln, 1);
    this.foot.quaternion.setFromUnitVectors(new V3(0, 0, -1), dd.clone().normalize().lerp(new V3(0, 0, -1), 0.5).normalize());
    cam.updateMatrixWorld(true);
  }
  tip(atk) {
    this.camera.updateMatrixWorld(true);
    if (atk.m.limb === 'hand') return this.arms[atk.side].fist.getWorldPosition(new V3());
    return this.foot.getWorldPosition(new V3());
  }
  eyeWorld() { return this.camera.getWorldPosition(new V3()); }
  hurt() {
    const e = this.eyeWorld(), x = e.x, z = e.z;
    const top = Math.max(e.y - 0.32, 0.95), mid = Math.max(e.y - 0.6, 0.9), bot = Math.max(e.y - 0.9, 0.85);
    return [
      { a: e, b: e, r: 0.13, zone: 'high' },
      { a: new V3(x, top, z), b: new V3(x, mid, z), r: 0.16, zone: 'body' },
      { a: new V3(x, mid, z), b: new V3(x, bot, z), r: 0.15, zone: 'low' },
      { a: new V3(this.body.position.x, 0.82, this.body.position.z), b: new V3(this.body.position.x, 0.2, this.body.position.z), r: 0.14, zone: 'low' },
    ];
  }
  aimPoint(level, limb) {
    const e = this.eyeWorld();
    if (level === 'high') return e.clone().add(new V3(0, -0.02, 0));
    if (level === 'body') return e.clone().add(new V3(0, -0.45, 0.02));
    if (limb === 'foot') return new V3(this.body.position.x + 0.06, 0.55, this.body.position.z - 0.02);
    return e.clone().add(new V3(0, -0.74, 0.02));
  }
  headWorld() { return this.eyeWorld(); }
  // used when the CPU drives you (demo mode)
  limbBase(limb, side) { this.camera.updateMatrixWorld(true); return this.camera.localToWorld(limb === 'hand' ? new V3(SX[side] * 0.19, -0.19, 0.02) : new V3(SX[side] * 0.12, -0.85, 0.05)); }
  reach(limb) { return limb === 'hand' ? 0.8 + 0.12 : 1.08 + 0.1; }
  showArms(v) { for (const S of ['L', 'R']) { this.arms[S].fist.visible = v; this.arms[S].fore.visible = v; } this.leg.visible = v; this.foot.visible = v; }
  resetPose() { this.ko = 0; for (const sp of [...Object.values(this.cam), ...Object.values(this.shake)]) sp.set(0); }
}
