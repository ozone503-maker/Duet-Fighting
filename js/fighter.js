// The opponent you see: a rigged 3D fighter (a dropped-in .glb or the stand-in), posed every frame
// from its combat state with springs and IK, so every move blends smoothly into the next.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { V3, Spring, Spring3, clamp, lerp, easeOut, easeInOut } from './util.js';
import { findBones, Rig } from './rig.js';
import { buildStandin } from './standin.js';
import { strikePoint, LEVEL_COLOR } from './moves.js';

const loader = new GLTFLoader();

export async function loadModel(entry, onProgress) {
  if (!entry.file) return { model: buildStandin(entry.colors), builtin: true };
  const gltf = await loader.loadAsync('fighters/' + entry.file, (e) => onProgress && e.total && onProgress(e.loaded / e.total));
  const model = gltf.scene || gltf.scenes[0];
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m) { m.envMapIntensity = 1.0; if (m.map) m.map.anisotropy = 4; }
    }
  });
  return { model, builtin: false };
}

// Scale to height, stand on the floor, centre, and face +Z (detected from which side the left arm is on).
function normalize(model, entry, holder) {
  holder.add(model);
  const fit = () => {
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    return box;
  };
  if (entry.rotateY) model.rotation.y += THREE.MathUtils.degToRad(entry.rotateY);
  let box = fit();
  const h = box.max.y - box.min.y || 1;
  model.scale.multiplyScalar((entry.height || 1.85) / h);
  box = fit();
  const c = box.getCenter(new V3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
  holder.updateMatrixWorld(true);
}

const _v = new V3(), _w = new V3(), _q = new THREE.Quaternion();
const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);

export class FighterView {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); // character space
    this.holder = new THREE.Group(); this.root.add(this.holder);
    scene.add(this.root);
    this.time = Math.random() * 10;
    // limb glow used as the attack tell
    this.tell = new THREE.PointLight(0xffffff, 0, 1.2, 2);
    scene.add(this.tell);
  }
  async load(entry, onProgress) {
    this.holder.clear();
    this.root.position.set(0, 0, 0); this.root.rotation.set(0, 0, 0); this.root.updateMatrixWorld(true);
    let { model, builtin } = await loadModel(entry, onProgress);
    normalize(model, entry, this.holder);
    let B = findBones(model);
    if (!B.ok) {
      console.warn('[fighter] no humanoid skeleton found in', entry.file, 'missing:', B.missing.join(', '), '- using the stand-in');
      this.holder.clear(); model = buildStandin(); builtin = true; normalize(model, {}, this.holder); B = findBones(model); this.fallback = true;
    }
    // facing: a character facing +Z has its left arm on +X
    const la = B.armL.getWorldPosition(new V3()), ra = B.armR.getWorldPosition(new V3());
    if (la.x < ra.x) { model.rotation.y += Math.PI; normalize(model, { height: entry.height }, this.holder); }
    this.model = model; this.builtin = builtin; this.B = B;
    this.rig = new Rig(model, B, this.root);
    this.setup();
    return this;
  }
  setup() {
    const M = this.rig.meas, k = M.head.y / 1.62;
    this.k = k;
    const headC = M.head.y + 0.1 * k, sh = (M.shoulderL.y + M.shoulderR.y) / 2, hip = M.hips.y;
    const chest = lerp(hip, sh, 0.68), fy = (M.footL.y + M.footR.y) / 2;
    this.dim = { headC, sh, hip, chest, fy };
    const g = (x, y, z) => new V3(x * k, y, z * k);
    this.guards = {
      high: { L: g(0.08, headC - 0.09 * k, 0.3), R: g(-0.1, headC - 0.11 * k, 0.22) },
      body: { L: g(0.12, chest - 0.02 * k, 0.26), R: g(-0.12, chest - 0.05 * k, 0.2) },
      low: { L: g(0.14, hip + 0.18 * k, 0.27), R: g(-0.13, hip + 0.22 * k, 0.21) },
      open: { L: g(0.14, sh - 0.03 * k, 0.33), R: g(-0.13, sh + 0.01 * k, 0.21) },
    };
    this.stance = { L: g(0.14, fy, 0.14), R: g(-0.16, fy, -0.2) };
    // pose springs
    this.s = {
      handL: new Spring3(this.guards.open.L), handR: new Spring3(this.guards.open.R),
      footL: new Spring3(this.stance.L), footR: new Spring3(this.stance.R),
      hips: new Spring3(), hipsRot: new Spring3(), chestRot: new Spring3(),
    };
    this.r = { pitch: new Spring(), yaw: new Spring(), roll: new Spring(), push: new Spring(), headYaw: new Spring() };
    this.P = { hipsOff: new V3(), hipsRot: new V3(), chestRot: new V3(), handL: new V3(), handR: new V3(), footL: new V3(), footR: new V3(), look: new V3(), headRot: new V3(), footPitchL: 0, footPitchR: 0 };
    this.koFall = new Spring(); this.walkPh = 0; this.ko = 0;
  }

  // hit reaction impulses
  react(e) {
    const s = e.atk.side === 'L' ? 1 : -1, big = e.heavy ? 1.5 : 1;
    if (e.type === 'block') { this.r.push.kick(-0.9); this.r.pitch.kick(-1.5); return; }
    if (e.zone === 'high') {
      this.r.pitch.kick(-7 * big);
      if (e.atk.m.kind === 'hook') this.r.headYaw.kick(s * 9 * big), this.r.yaw.kick(s * 3);
      else if (e.atk.m.kind === 'upper') this.r.pitch.kick(-6);
      else this.r.headYaw.kick(s * 3);
    } else {
      this.r.pitch.kick(6 * big); this.r.roll.kick(s * 2);
    }
    this.r.push.kick(-1.6 * big);
  }

  // where the player's camera is, in this fighter's character space
  update(c, foe, dt, ctx) {
    this.time += dt;
    const P = this.P, G = this.guards, D = this.dim, k = this.k, s = this.s, t = this.time;
    // root: stand on our z, face the player
    const camW = ctx.camPos;
    this.root.position.set(ctx.x || 0, 0, c.z);
    const yaw = Math.atan2(camW.x - this.root.position.x, camW.z - c.z);
    this.root.rotation.set(0, yaw * 0.85, 0);
    if (c.state === 'ko' || this.ko > 0) {
      this.ko = Math.min(1, this.ko + dt * 1.6);
      this.root.rotation.x = -1.48 * easeOut(this.ko) + Math.sin(this.ko * 10) * 0.04 * (1 - this.ko);
      this.root.position.z -= 0.35 * easeOut(this.ko);
    }
    this.root.updateMatrixWorld(true);
    const look = this.root.worldToLocal(_v.copy(camW));

    // ---- targets ----
    const moving = Math.abs(c.vz) > 0.15;
    this.walkPh += dt * (moving ? 9 : 0);
    const bounce = Math.sin(t * 2 * Math.PI * 1.55) * 0.012 * k;
    const hipsT = new V3(Math.sin(t * 0.9) * 0.02 * k, -0.06 * k + bounce, 0.02 * k);
    const hipsR = new V3(0, -0.32, Math.sin(t * 0.9) * 0.02);
    const chestR = new V3(0.06, 0.12, -Math.sin(t * 0.9) * 0.03);
    let gk = c.guard || 'open';
    if (c.state === 'hitstun') gk = c.st < 6 ? 'open' : 'body';
    const hand = { L: G[gk].L.clone(), R: G[gk].R.clone() };
    const foot = { L: this.stance.L.clone(), R: this.stance.R.clone() };
    if (moving) { const w = Math.sin(this.walkPh) * 0.05 * k; foot.L.z += w; foot.R.z -= w; foot.L.y += Math.max(0, Math.sin(this.walkPh)) * 0.03; foot.R.y += Math.max(0, -Math.sin(this.walkPh)) * 0.03; }
    let footPitch = { L: 0, R: 0 }, hl = 0.07, fhl = 0.06;

    if (c.dodge) {
      const d = c.dodge, a = Math.sin(Math.PI * clamp(d.t / d.dur, 0, 1));
      if (d.kind === 'duck') { hipsT.y -= 0.3 * k * a; chestR.x += 0.35 * a; hipsT.z += 0.05 * a; hand.L.copy(G.high.L); hand.R.copy(G.high.R); hand.L.y -= 0.25 * k * a; hand.R.y -= 0.25 * k * a; }
      else { const sd = d.kind === 'slipL' ? 1 : -1; hipsT.x += sd * 0.2 * k * a; chestR.z -= sd * 0.32 * a; hipsT.y -= 0.06 * a; }
    }
    let tellLvl = null, tellPos = null;
    if (c.state === 'attack' && c.atk) {
      const atk = c.atk, sd = atk.side, sx = sd === 'L' ? 1 : -1;
      // aim: track the target until the lock frame, then commit
      if (!atk.aimLocal || atk.t <= atk.lockAt) {
        const w = foe.view.aimPoint(atk.level, atk.m.limb);
        atk.aimLocal = this.root.worldToLocal(w.clone());
      }
      const aim = atk.aimLocal.clone();
      if (atk.m.limb === 'hand') {
        const g = hand[sd].clone();
        const res = new V3(), ext = strikePoint(res, atk, g, aim, new V3(sx, 0, 0), Z, Y);
        hand[sd].copy(res);
        // the other hand covers the chin
        const o = sd === 'L' ? 'R' : 'L'; hand[o].copy(G.high[o]);
        chestR.y += (sd === 'R' ? 1 : -0.5) * atk.m.twist * ext;
        hipsR.y += (sd === 'R' ? 0.6 : -0.2) * atk.m.twist * ext;
        hipsT.z += atk.m.lean * ext * k;
        if (atk.level !== 'high') { chestR.x += 0.2 * ext; hipsT.y -= 0.07 * k * ext; }
        if (atk.m.kind === 'upper') hipsT.y -= 0.06 * k * (1 - ext);
        if (atk.m.kind === 'hook') chestR.z += sx * 0.12 * ext;
        hl = 0.022;
        tellPos = hand[sd];
      } else {
        const g = foot[sd].clone();
        const res = new V3(), ext = strikePoint(res, atk, g, aim, new V3(sx, 0, 0), Z, Y);
        foot[sd].copy(res);
        chestR.x -= (atk.level === 'high' ? 0.35 : 0.18) * ext;
        hipsR.y += sx * -0.5 * ext;
        hipsT.z += 0.12 * k * ext; hipsT.x -= sx * 0.06 * k * ext;
        footPitch[sd] = -0.6 * ext;
        hand.L.copy(G.high.L); hand.R.copy(G.high.R);
        fhl = 0.025;
        tellPos = foot[sd];
      }
      if (atk.t < atk.m.startup + atk.m.active) tellLvl = atk.level;
    }
    if (c.state === 'win') {
      const wv = Math.sin(t * 6) * 0.04;
      hand.L.set(0.25 * k, D.headC + 0.45 * k + wv, 0.05); hand.R.set(-0.25 * k, D.headC + 0.45 * k - wv, 0.05);
      chestR.x -= 0.15;
    }
    if (this.ko > 0) {
      const a = easeOut(this.ko);
      hand.L.lerp(new V3(0.55 * k, D.sh - 0.1, -0.15), a); hand.R.lerp(new V3(-0.55 * k, D.sh - 0.05, -0.1), a);
      foot.L.lerp(new V3(0.22 * k, D.fy + 0.05, 0.25), a); foot.R.lerp(new V3(-0.2 * k, D.fy, 0.05), a);
    }
    // reactions
    const rp = this.r.pitch.step(0, 0.11, dt), ry = this.r.yaw.step(0, 0.12, dt), rr = this.r.roll.step(0, 0.12, dt);
    const push = this.r.push.step(0, 0.1, dt), hy = this.r.headYaw.step(0, 0.1, dt);
    chestR.x += rp * 0.06; chestR.y += ry * 0.05; chestR.z += rr * 0.05; hipsT.z += push * 0.05;

    // ---- springs → pose ----
    P.handL.copy(s.handL.step(hand.L, hl, dt)); P.handR.copy(s.handR.step(hand.R, hl, dt));
    P.footL.copy(s.footL.step(foot.L, fhl, dt)); P.footR.copy(s.footR.step(foot.R, fhl, dt));
    P.hipsOff.copy(s.hips.step(hipsT, 0.06, dt));
    P.hipsRot.copy(s.hipsRot.step(hipsR, 0.07, dt));
    P.chestRot.copy(s.chestRot.step(chestR, 0.06, dt));
    P.footPitchL = footPitch.L; P.footPitchR = footPitch.R;
    P.look = this.ko > 0.2 ? null : look;
    P.headRot.set(rp * 0.04, hy * 0.06, 0);
    this.rig.apply(P);

    // attack tell: glow on the limb, coloured by level
    if (tellLvl && tellPos) {
      this.tell.color.setHex(LEVEL_COLOR[tellLvl]);
      this.tell.intensity = lerp(this.tell.intensity, 2.2, 0.4);
      this.tell.position.copy(this.tip(c.atk));
    } else this.tell.intensity *= 0.8;
    this.tellLevel = tellLvl;
  }

  // world-space point of the striking fist/foot
  tip(atk) {
    const B = this.B, S = atk.side;
    if (atk.m.limb === 'hand') {
      const h = B['hand' + S].getWorldPosition(new V3()), f = B['fore' + S].getWorldPosition(_w);
      return h.addScaledVector(_v.subVectors(h, f).normalize(), 0.06 * this.k);
    }
    const f = B['foot' + S].getWorldPosition(new V3());
    return f.add(_v.set(0, -0.02, 0.07 * this.k).applyQuaternion(this.root.getWorldQuaternion(_q)));
  }
  // body volumes: capsules {a, b, r, zone}
  hurt() {
    const B = this.B, k = this.k, w = (o) => o.getWorldPosition(new V3());
    const head = w(B.head).add(new V3(0, 0.09 * k, 0));
    const neck = w(B.neck || B.head).add(new V3(0, -0.09 * k, 0)), hips = w(B.hips).add(new V3(0, 0.05 * k, 0));
    const mid = neck.clone().lerp(hips, 0.5);
    return [
      { a: head, b: head, r: 0.12 * k, zone: 'high' },
      { a: neck, b: mid, r: 0.15 * k, zone: 'body' },
      { a: mid, b: hips, r: 0.15 * k, zone: 'low' },
      { a: w(B.thighL), b: w(B.shinL), r: 0.08 * k, zone: 'low' },
      { a: w(B.thighR), b: w(B.shinR), r: 0.08 * k, zone: 'low' },
    ];
  }
  // where an attack at this level should aim, in world space
  aimPoint(level, limb) {
    const B = this.B, k = this.k, w = (o) => o.getWorldPosition(new V3());
    const fwd = _v.set(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(_q)).clone();
    if (level === 'high') return w(B.head).add(new V3(0, 0.08 * k, 0)).addScaledVector(fwd, 0.04 * k);
    const neck = w(B.neck || B.head), hips = w(B.hips);
    if (level === 'body') return neck.lerp(hips, 0.32).addScaledVector(fwd, 0.1 * k);
    if (limb === 'foot') return w(B.thighL).lerp(w(B.shinL), 0.55).addScaledVector(fwd, 0.04 * k);
    return neck.lerp(hips, 0.78).addScaledVector(fwd, 0.1 * k);
  }
  headWorld() { return this.B.head.getWorldPosition(new V3()).add(new V3(0, 0.09 * this.k, 0)); }
  // reach check for the AI: can this limb reach that world point from here?
  reach(limb) { const M = this.rig.meas; return limb === 'hand' ? M.armLen * 1.0 + 0.18 * this.k : M.legLen * 1.0 + 0.16 * this.k; }
  limbBase(limb, side) { const B = this.B; return (limb === 'hand' ? B['arm' + side] : B['thigh' + side]).getWorldPosition(new V3()); }
  resetPose() { this.ko = 0; this.root.rotation.set(0, 0, 0); for (const sp of Object.values(this.r)) sp.set(0); }
}
