// Boot, title screen, rounds and the fixed 60 Hz game loop.
import * as THREE from 'three';
import { $, qs, clamp, lerp, easeInOut, V3 } from './util.js';
import { Stage } from './stage.js';
import { Combatant, Fight, FPS } from './combat.js';
import { PlayerView } from './player.js';
import { FighterView } from './fighter.js';
import { Input } from './input.js';
import { CPU, DIFF } from './cpu.js';
import { Hud } from './hud.js';
import { LEVEL_COLOR, MOVES, signatureOf } from './moves.js';
import { sfx, unlock, buzz } from './audio.js';

const LOG = qs.has('log'), FAST = +(qs.get('fast') || 1);
const STEP = 1 / FPS, ROUND_TIME = 60, P_START = 0.56, O_START = -0.54;
const STANDIN = { id: 'sparring-bot', name: 'Sparring Bot', faction: 'Brobots', signature: 'haymaker' };

const stage = new Stage($('c'));
const player = new Combatant('YOU', true), opp = new Combatant('', false);
player.sig = signatureOf(qs.get('sig') || 'uppercut'); opp.sig = signatureOf(STANDIN.signature);
const fight = new Fight(player, opp);
player.view = new PlayerView(stage.scene, stage.camera);
opp.view = new FighterView(stage.scene);
const input = new Input($('beams'));
const hud = new Hud();
const G = { mode: 'boot', modeT: 0, round: 1, time: ROUND_TIME, diff: qs.get('diff') || 'normal', entry: null, roster: [STANDIN], cpu: null, autoP: null, scale: 1, warnAtk: null, combo: 0, comboT: 0, buffer: [] };
if (LOG) window.__dbg = { input, G, player, opp };
window.G = G; // handy in the console

// ---------- roster ----------
async function loadRoster() {
  try {
    const r = await fetch('fighters/roster.json', { cache: 'no-cache' });
    const j = await r.json();
    const list = (j.fighters || []).filter((f) => f && f.id);
    if (!list.some((f) => !f.file)) list.unshift(STANDIN);
    G.roster = list;
  } catch { G.roster = [STANDIN]; }
}
function setStatus(t) { $('loadmsg').textContent = t; }
async function useFighter(entry) {
  G.entry = entry;
  setStatus('Loading ' + entry.name + '…');
  $('loading').classList.remove('hide');
  let ok = true;
  try { await opp.view.load(entry, (p) => setStatus(`Loading ${entry.name}… ${Math.round(p * 100)}%`)); }
  catch (err) {
    ok = false;
    console.warn('[fighter] could not load', entry.file, err);
    await opp.view.load(STANDIN);
    toast(`${entry.name}'s model didn't load, so the stand-in is fighting.`);
  }
  if (opp.view.fallback) { ok = false; toast(`${entry.name}'s file has no skeleton I can find, so the stand-in is fighting.`); }
  opp.name = ok ? entry.name : STANDIN.name;
  opp.sig = signatureOf(ok ? entry.signature : STANDIN.signature);
  $('loading').classList.add('hide');
}
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 4200); }

// ---------- title ----------
function renderTitle() {
  const cards = $('cards');
  cards.innerHTML = '';
  for (const f of G.roster) {
    const b = document.createElement('button');
    b.className = 'card' + (G.entry && G.entry.id === f.id ? ' on' : '');
    const nm = document.createElement('b'); nm.textContent = f.name;
    const fac = document.createElement('small'); fac.textContent = f.faction || 'Brobots';
    b.append(nm, fac);
    b.onclick = async () => { unlock(); if (G.entry?.id !== f.id) { await useFighter(f); renderTitle(); } };
    cards.append(b);
  }
  document.querySelectorAll('#diff button').forEach((b) => { b.classList.toggle('on', b.dataset.d === G.diff); b.onclick = () => { G.diff = b.dataset.d; renderTitle(); }; });
}
$('go').onclick = () => { unlock(); G.touched = true; startMatch(); };
$('again').onclick = () => { unlock(); startMatch(); };
$('menu').onclick = () => { $('end').classList.add('hide'); toTitle(); };
$('howbtn').onclick = () => $('how').classList.toggle('hide');
$('pause').onclick = () => { if (G.mode === 'fight' || G.mode === 'intro') { $('end').classList.add('hide'); toTitle(); } };

function toTitle() {
  G.mode = 'title'; G.modeT = 0; input.enabled = false; input.clear();
  hud.show(false); hud.hide(); $('title').classList.remove('hide'); $('beams').classList.add('hide');
  player.reset(P_START); opp.reset(O_START); opp.state = 'idle'; opp.view.resetPose(); player.view.resetPose();
  renderTitle();
}
function startMatch() {
  $('title').classList.add('hide'); $('end').classList.add('hide');
  G.cpu = new CPU(opp, player, fight, G.diff);
  if (qs.has('demo')) { G.autoP = new CPU(player, opp, fight, 'normal'); player.dmgScale = 1; }
  player.wins = 0; opp.wins = 0; G.round = 1;
  hud.setNames('YOU', opp.name.toUpperCase());
  hud.show(true); $('beams').classList.remove('hide');
  startRound();
}
function startRound() {
  player.reset(P_START); opp.reset(O_START);
  opp.dmgScale = DIFF[G.diff].dmg;
  player.view.resetPose(); opp.view.resetPose();
  fight.events.length = 0; fight.hitstop = 0;
  G.time = ROUND_TIME; G.mode = 'intro'; G.modeT = 0; G.scale = 1; G.buffer = [];
  input.enabled = true; input.clear();
  hud.say('ROUND ' + G.round, G.round === 1 ? opp.name : '', 1500);
}

// ---------- player actions ----------
function playerControl() {
  const g = input.guardState();
  if (player.state !== 'attack') { player.guard = g.level; player.fullGuard = g.full; }
  player.moveIntent = (G.dashT > 0 ? 1.6 : input.moveIntent());
  if (G.dashT > 0) G.dashT--;
  player.view.cock = input.cock; player.view.cockLevel = input.cockLevel;
  for (const e of input.events.splice(0)) { if (LOG) console.log(`[ev] f${fight.frame} input ${e.type} ${e.id || ''} ${e.side || ''} ${e.level || e.kind || ''}`); G.buffer.push({ e, f: fight.frame }); }
  G.buffer = G.buffer.filter((b) => fight.frame - b.f < 12);
  if (!G.buffer.length) return;
  // chain into the next strike once this one has landed or been blocked
  const a = player.atk;
  if (player.state === 'attack' && a && a.result && a.t >= a.m.startup + a.m.active + 1 && ['punch', 'kick', 'sig'].includes(G.buffer[0].e.type)) { player.state = 'idle'; player.atk = null; }
  if (!player.canAct()) return;
  const { e } = G.buffer.shift();
  if (e.type === 'punch') player.startAttack(e.id, e.side, e.level);
  else if (e.type === 'kick') player.startAttack('kick', e.side, e.level);
  else if (e.type === 'sig') player.startAttack(player.sig, e.side, MOVES[player.sig].sigLevel);
  else if (e.type === 'dodge') player.startDodge(e.kind);
  else if (e.type === 'dash') G.dashT = 10;
}

// ---------- events → feel ----------
function handleEvents() {
  for (const e of fight.events.splice(0)) {
    G.cpu?.observe(e); G.autoP?.observe(e);
    if (LOG && e.type !== 'swing') console.log(`[ev] f${e.frame} ${e.type} by ${e.who.name || 'cpu'} ${e.atk ? e.atk.id + '/' + e.atk.level : ''} ${e.zone || ''} ${e.dmg ? e.dmg.toFixed(1) : ''} hp ${player.hp.toFixed(0)}-${opp.hp.toFixed(0)}`);
    if (e.type === 'swing') {
      sfx.swing(e.atk.m.dmg >= 11);
      if (e.who === opp && DIFF[G.diff].warn) { input.warn(e.atk.level); G.warnAtk = e.atk; }
    } else if (e.type === 'hit') {
      const toYou = e.target === player;
      stage.burst(e.point, e.atk?.m.spark || (toYou ? 0xff5a3a : LEVEL_COLOR[e.zone]), e.heavy ? 40 : 24, e.heavy ? 1.4 : 1);
      if (toYou && e.atk?.m.sig) hud.popText(e.atk.m.name.toUpperCase(), 'red');
      sfx.hit(e.heavy, e.zone);
      e.target.view.react(e);
      if (toYou) { stage.fx.hurt = Math.min(1, stage.fx.hurt + (e.heavy ? 0.9 : 0.5)); if (G.touched) buzz(e.heavy ? 60 : 30); G.combo = 0; }
      else {
        stage.fx.hit = e.heavy ? 1 : 0.5;
        G.combo = G.comboT > 0 ? G.combo + 1 : 1; G.comboT = 1.1;
        if (e.atk?.m.sig) hud.popText(e.atk.m.name.toUpperCase(), 'gold');
        else if (e.counter) hud.popText('COUNTER', 'red');
        else if (G.combo > 1) hud.popText(G.combo + ' HITS');
        else if (e.zone === 'high' && e.heavy) hud.popText('CLEAN', 'gold');
      }
    } else if (e.type === 'block') {
      stage.burst(e.point, 0x7fd8ff, 10, 0.6); sfx.block(); e.target.view.react(e);
      if (e.target === opp) hud.popText('BLOCKED', 'dim');
    } else if (e.type === 'ko') {
      sfx.ko(); G.mode = 'ko'; G.modeT = 0; G.scale = 0.25; input.enabled = false; input.clear();
      hud.say('K.O.', '', 0);
    }
  }
  if (G.warnAtk && (opp.atk !== G.warnAtk || G.warnAtk.t >= G.warnAtk.m.startup + G.warnAtk.m.active)) { input.warn(null); G.warnAtk = null; }
}

function endRound(winner) {
  if (winner) winner.wins++;
  G.mode = 'roundEnd'; G.modeT = 0; input.enabled = false; input.clear(); input.warn(null);
  if (winner) winner.state = 'win';
  if (player.wins >= 2 || opp.wins >= 2) {
    setTimeout(() => {
      const you = player.wins >= 2;
      $('endTxt').textContent = you ? 'YOU WIN' : opp.name.toUpperCase() + ' WINS';
      $('endSub').textContent = `${player.wins} to ${opp.wins} on ${G.diff}`;
      $('end').classList.remove('hide'); hud.hide(); G.mode = 'end';
    }, 2400);
  } else setTimeout(() => { G.round++; startRound(); }, 2600);
}

// ---------- one simulation step ----------
function simStep() {
  input.update();
  G.modeT += STEP;
  if (G.mode === 'intro' && G.modeT > (G.round === 1 ? 2.4 : 1.6)) { G.mode = 'fight'; G.modeT = 0; hud.say('FIGHT', '', 700); sfx.bell(1); }
  if (G.mode === 'fight') {
    if (G.autoP) G.autoP.update(STEP); else playerControl();
    G.cpu.update(STEP);
    G.time -= STEP;
    if (G.comboT > 0) G.comboT -= STEP;
    if (G.time <= 0) { hud.say('TIME', '', 1500); sfx.bell(3); endRound(player.hp > opp.hp ? player : opp.hp > player.hp ? opp : null); }
  } else { player.moveIntent = 0; opp.moveIntent = 0; }
  const live = fight.tick(STEP);
  if (live || G.mode !== 'fight') {
    const ctx = { camPos: player.view.eyeWorld() };
    player.view.update(player, opp, STEP);
    opp.view.update(opp, player, STEP, ctx);
    if (G.mode === 'fight') fight.hits();
  }
  handleEvents();
  if (G.mode === 'ko' && G.modeT > 0.5) { G.scale = 1; const w = player.alive ? player : opp; endRound(w); }
}

// ---------- camera moves outside the fight ----------
const _look = new V3();
function attractCamera(t) {
  const cam = stage.camera, head = opp.view.headWorld ? opp.view.headWorld() : new V3(0, 1.6, 0);
  const a = 0.35 + Math.sin(t * 0.12) * 0.9, r = 2.6;
  const world = new V3(Math.sin(a) * r, 1.35 + Math.sin(t * 0.2) * 0.15, opp.z + Math.cos(a) * r);
  cam.position.copy(player.view.body.worldToLocal(world));
  cam.lookAt(_look.copy(head).add(new V3(0, -0.35, 0)));
  cam.updateMatrixWorld(true);
}
function introCamera(k) {
  // sweep from a side view into your eyes
  const cam = stage.camera, endP = cam.position.clone(), endQ = cam.quaternion.clone();
  const head = opp.view.headWorld();
  const start = player.view.body.worldToLocal(new V3(1.8, 1.25, opp.z + 1.4));
  const tmp = new THREE.Object3D(); player.view.body.add(tmp); tmp.position.copy(start); tmp.lookAt(head.clone().add(new V3(0, -0.3, 0)));
  const e = easeInOut(clamp(k, 0, 1));
  cam.position.lerpVectors(start, endP, e); cam.quaternion.slerpQuaternions(tmp.quaternion, endQ, e);
  player.view.body.remove(tmp);
}

// ---------- loop ----------
let last = performance.now(), acc = 0, titleT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (G.mode === 'boot') { stage.render(dt); return; }
  acc += dt * G.scale * FAST;
  let n = 0;
  while (acc >= STEP && n++ < 5 * FAST) { simStep(); acc -= STEP; }
  if (n >= 5 * FAST) acc = 0;
  const attract = G.mode === 'title' || G.mode === 'end';
  player.view.showArms(!attract && !(G.mode === 'intro' && G.round === 1 && G.modeT < 1.6));
  if (attract) { titleT += dt; attractCamera(titleT); }
  else if (G.mode === 'intro' && G.round === 1) introCamera(G.modeT / 2.0);
  stage.update(dt);
  stage.render(dt);
  hud.update(player, opp, G.time, dt);
  if (dbg) dbg.textContent = `${Math.round(1 / Math.max(dt, 1e-3))}fps dpr${stage.dpr.toFixed(2)} gap ${fight.gap().toFixed(2)} | you ${player.state} ${player.guard || ''} ${player.atk ? player.atk.id + ':' + player.atk.t : ''} | cpu ${opp.state} ${opp.guard || ''} ${opp.atk ? opp.atk.id + ':' + opp.atk.level + ':' + opp.atk.t : ''}`;
}
const dbg = qs.has('debug') ? $('dbg') : null;
if (dbg) dbg.classList.remove('hide');

(async function boot() {
  await loadRoster();
  const want = qs.get('fighter');
  let entry = G.roster.find((f) => f.id === want);
  // a fighter pushed before the roster updated: try fighters/<id>.glb directly
  if (!entry && want && /^[a-z0-9-]+$/.test(want)) { entry = { id: want, name: want, faction: 'Brobots', file: want + '.glb' }; G.roster.push(entry); }
  entry = entry || G.roster.find((f) => f.file) || G.roster[0];
  await useFighter(entry);
  player.reset(P_START); opp.reset(O_START);
  G.mode = 'title';
  renderTitle();
  $('title').classList.remove('hide');
  requestAnimationFrame(frame);
  if (qs.has('autostart') || qs.has('demo')) startMatch();
})();
