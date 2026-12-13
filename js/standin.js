// The stand-in fighter: a sparring BroBot built in code from armour plates hung on a real skeleton.
// It uses Mixamo-style bone names (the same family Meshy's auto-rig uses), so it exercises the exact
// rig path a dropped-in .glb fighter takes. Free to use: we made it here.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function buildStandin(colors = {}) {
  const paint = new THREE.MeshPhysicalMaterial({ color: colors.paint || 0xd2461c, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 });
  const gun = new THREE.MeshStandardMaterial({ color: 0x2a2e35, metalness: 0.9, roughness: 0.38 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc4cad3, metalness: 1, roughness: 0.16 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a63c, metalness: 1, roughness: 0.24 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.1, roughness: 0.8 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x0b2a2e, emissive: colors.glow || 0x35f2ff, emissiveIntensity: 1.8, roughness: 0.4 });

  const root = new THREE.Group(); root.name = 'SparringBot';
  const bone = (name, parent, x, y, z) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); (parent || root).add(b); return b; };
  const hips = bone('Hips', null, 0, 1.0, 0);
  const sp = bone('Spine', hips, 0, 0.1, 0), sp1 = bone('Spine1', sp, 0, 0.15, 0), sp2 = bone('Spine2', sp1, 0, 0.15, 0);
  const neck = bone('Neck', sp2, 0, 0.17, 0), head = bone('Head', neck, 0, 0.1, 0);
  const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  const RB = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, r);
  const cap = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 14);
  const sph = (r) => new THREE.SphereGeometry(r, 20, 14);

  // pelvis, belly, chest
  add(hips, RB(0.32, 0.16, 0.2, 0.05), gun, 0, 0.0, 0);
  add(hips, RB(0.34, 0.05, 0.22, 0.02), paint, 0, 0.07, 0);
  add(sp, cap(0.1, 0.06), chrome, 0, 0.06, 0, 0, 0, Math.PI / 2);
  add(sp1, RB(0.28, 0.14, 0.19, 0.05), gun, 0, 0.06, 0);
  add(sp2, RB(0.4, 0.26, 0.25, 0.07), paint, 0, 0.04, 0.005);
  add(sp2, RB(0.22, 0.12, 0.04, 0.02), gun, 0, 0.06, 0.125);
  add(sp2, new THREE.CylinderGeometry(0.045, 0.045, 0.02, 24), glow, 0, 0.06, 0.15, Math.PI / 2);
  add(sp2, RB(0.3, 0.2, 0.06, 0.03), gun, 0, 0.03, -0.13); // backpack
  add(neck, new THREE.CylinderGeometry(0.045, 0.055, 0.12, 16), chrome, 0, 0.04, 0);
  // head: helmet, visor, jaw, antenna
  add(head, RB(0.22, 0.24, 0.24, 0.07), paint, 0, 0.12, 0);
  add(head, RB(0.19, 0.06, 0.03, 0.015), glow, 0, 0.14, 0.118);
  add(head, RB(0.16, 0.07, 0.12, 0.03), gun, 0, 0.03, 0.05);
  add(head, new THREE.CylinderGeometry(0.008, 0.012, 0.1, 8), chrome, 0.07, 0.28, -0.02);
  add(head, sph(0.016), glow, 0.07, 0.33, -0.02);

  for (const [S, sx] of [['Left', 1], ['Right', -1]]) {
    const sh = bone(S + 'Shoulder', sp2, sx * 0.07, 0.12, 0);
    const arm = bone(S + 'Arm', sh, sx * 0.12, 0, 0), fore = bone(S + 'ForeArm', arm, sx * 0.29, 0, 0), hand = bone(S + 'Hand', fore, sx * 0.27, 0, 0);
    add(sh, RB(0.16, 0.11, 0.17, 0.05), paint, sx * 0.13, 0.04, 0);
    add(arm, cap(0.05, 0.18), gun, sx * 0.145, 0, 0, 0, 0, Math.PI / 2);
    add(arm, sph(0.055), chrome, 0, 0, 0);
    add(fore, sph(0.05), glow, 0, 0, 0).scale.set(1, 0.6, 1);
    add(fore, RB(0.24, 0.1, 0.1, 0.035), paint, sx * 0.135, 0, 0);
    add(fore, RB(0.14, 0.03, 0.105, 0.012), gun, sx * 0.13, 0.05, 0);
    add(hand, RB(0.11, 0.1, 0.09, 0.035), gold, sx * 0.055, 0, 0);
    add(hand, RB(0.03, 0.09, 0.08, 0.012), gold, sx * 0.115, -0.005, 0.0);
    const leg = bone(S + 'UpLeg', hips, sx * 0.1, -0.05, 0), shin = bone(S + 'Leg', leg, 0, -0.44, 0), foot = bone(S + 'Foot', shin, 0, -0.43, 0);
    bone(S + 'ToeBase', foot, 0, -0.04, 0.12);
    add(leg, cap(0.075, 0.26), gun, 0, -0.21, 0);
    add(leg, RB(0.13, 0.2, 0.14, 0.04), paint, 0, -0.17, 0.03);
    add(shin, sph(0.065), chrome, 0, 0, 0);
    add(shin, RB(0.12, 0.34, 0.13, 0.04), paint, 0, -0.2, 0.01);
    add(shin, RB(0.06, 0.12, 0.02, 0.01), glow, 0, -0.13, 0.075);
    add(foot, RB(0.13, 0.08, 0.27, 0.035), rubber, 0, -0.035, 0.05);
    add(foot, RB(0.135, 0.03, 0.2, 0.012), gun, 0, 0.01, 0.03);
  }
  root.updateMatrixWorld(true);
  return root;
}
