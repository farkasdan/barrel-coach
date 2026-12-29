import * as THREE from 'three';
import { Sim, idealWindow } from './sim.js';
import { clamp, lerp, smooth } from './wave.js';
import { Scenery } from './render.js';
import { Sound } from './audio.js';
import { Panel, Cue } from './ui.js';
import { Wildlife } from './wildlife.js';
import { Body, Hands } from './body.js';
import { PopUp, Stroke, steer, strokePower, tilt as headTilt } from './paddle.js';
import { cueFor, debrief, learn, level } from './coach.js';

const $ = id => document.getElementById(id), V3 = THREE.Vector3;
const store = { get() { try { return JSON.parse(localStorage.getItem('tube') || '{}'); } catch { return {}; } }, set(v) { try { localStorage.setItem('tube', JSON.stringify(v)); } catch { } } };
const saved = store.get();
const opt = { mode: 'full', size: 'medium', side: 'right', coach: 'auto', surface: 'textured', ...saved.opt, xr: false }; let best = saved.best || 0;
if (opt.coach === 'on') opt.coach = 'auto';
let xp = { catch: 0, tube: 0, ...saved.xp }, briefed = saved.briefed || {};
const lvl = k => opt.coach === 'full' ? 0 : opt.coach === 'off' ? 3 : level(xp[k]);
const shownLevel = () => opt.mode === 'full' ? Math.min(lvl('catch'), lvl('tube')) : lvl(opt.mode);
const save = () => store.set({ opt, best, xp, briefed });

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(78, 1, .05, 5000), rig = new THREE.Group();
rig.add(camera); scene.add(rig);
const world = new Scenery(scene), sound = new Sound(), panel = new Panel(), cue = new Cue(), wild = new Wildlife(scene, world, sound);
const handArt = new Hands(rig, world.shared), body = new Body(world.board, world.shared);
camera.add(world.veil); scene.add(panel.mesh, cue.mesh);
world.setSurface(opt.surface);
const resize = () => { if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 92 : 78; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------- state
let readyLen = 5, saidT = -9, state = 'attract', stateT = 0, sim = null, win = null, now = 0;
const head = { p: new V3(0, 1.2, 0), yaw: 0, right: [1, 0, 0], up: [0, 1, 0] }, neutral = { x: 0, z: 0, yaw: 0, y: 1.2, roll: 0 };
let stance = 'seated', heading = 0, veilV = 0, fadeF = 0, popup = false, power = 0, stroke = 0, lastSay = '', headPopped = false;
const keys = {}, look = { yaw: 0, pitch: 0 }, touch = { x: 0, y: 0, on: false };
const mkHand = () => ({ w: new V3(), palm: new V3(), ok: false, sel: false, k: new Stroke() }), hands = { left: mkHand(), right: mkHand() }, popUp = new PopUp();
const go = s => { state = s; stateT = 0; };

function recentre() { neutral.x = head.p.x; neutral.z = head.p.z; neutral.y = head.p.y; neutral.yaw = head.yaw; }
function openPanel(draw) {
  draw(); recentre(); panel.mesh.visible = true; cue.show('', '', null); cue.mesh.visible = false;
}
function menu() { sound.hush(); sim = null; heading = 0; go('menu'); openPanel(() => panel.menu(opt, best, shownLevel())); }
function ready() {
  panel.mesh.visible = false; sim = null; power = 0; popup = false; headPopped = false; lastSay = ''; look.yaw = look.pitch = 0; heading = opt.mode === 'tube' ? 0 : PADDLE; go('ready');
  world.setSide(opt.side === 'right' ? 1 : -1); win = opt.mode === 'tube' ? null : idealWindow(opt.size, opt.coach !== 'off');
  sound.hush(); readyLen = 5; const kind = `${opt.mode === 'tube' ? 'tube_' : ''}${opt.xr ? 'xr' : 'flat'}`;
  const seen = opt.xr ? kind + '2' : kind; // '2': the pinch-and-pull controls
  if ((shownLevel() === 0 || (opt.xr && shownLevel() < 3)) && !briefed[seen]) { const len = sound.say('brief_' + kind, true); if (len) { readyLen = Math.max(5, len + 2.5); briefed[seen] = 1; save(); } }
  wild.reset(); if (win) win = [Math.max(win[0], 1.4), Math.min(win[1], 4.6)];
}
const PADDLE = 1.0; // radians between down-the-line and the paddling direction: an angled take-off
function launch() {
  recentre(); stance = opt.xr ? (neutral.y < .95 ? 'lying' : neutral.y < 1.32 ? 'seated' : 'standing') : 'seated';
  sim = new Sim({ mode: opt.mode, size: opt.size, coach: opt.coach !== 'off', surface: opt.surface }); heading = opt.mode === 'tube' ? 0 : PADDLE; go('surf');
}
function press(id) {
  if (!id) return; sound.start(); sound.tone(660, .08, .1);
  if (id === 'go') return ready(); if (id === 'menu') return menu();
  if (id === 'reset') { xp = { catch: 0, tube: 0 }; briefed = {}; save(); return panel.menu(opt, best, shownLevel()); }
  const [k, v] = id.split(':'); opt[k] = v; world.setSurface(opt.surface); save(); panel.menu(opt, best, shownLevel());
}

// ---------------------------------------------------------------- coaching
const URGENT = new Set(['paddle', 'dig', 'up', 'stall', 'deep', 'high', 'bottom', 'crouch', 'exit']);
function coach() {
  const s = sim, c = cueFor(s, { catchLv: lvl('catch'), tubeLv: lvl('tube'), xr: opt.xr, lying: stance === 'lying', power, win });
  let m = null;
  if (c.meter === 'wave' && win) m = { v: clamp(1 - s.lift / 11), a: 1 - win[1] / 11, b: 1 - win[0] / 11, l: 'wave coming', r: 'lifts you' };
  if (c.meter === 'depth') m = { v: 1 - clamp((s.D + 6) / 16), a: 1 - (6.3 + 6) / 16, b: 1 - (1.6 + 6) / 16, l: 'foam ball', r: 'open face' };
  cue.show(c.text, c.tone, m); if (!c.voice) return;
  const urgent = URGENT.has(c.voice), again = urgent && now - saidT > 4.5;
  if ((c.voice !== lastSay || again) && sound.say(c.voice, urgent && now - saidT > .8)) { lastSay = c.voice; saidT = now; }
}
// After each wave: one spoken note, then adjust how much help the next one gets.
function review(r) {
  const before = shownLevel(), caught = r.log.popD != null;
  if (opt.coach === 'auto') {
    if (opt.mode !== 'tube') xp.catch = learn(xp.catch, caught);
    if (opt.mode === 'tube' || (opt.mode === 'full' && caught)) xp.tube = learn(xp.tube, r.kind === 'win');
  }
  const after = shownLevel(); save(); if (opt.coach === 'off' || (before === 3 && after === 3)) return;
  sound.say(debrief(r, opt.mode), true); if (after !== before) sound.say(after < before ? 'back' : ['', 'less', 'fixonly', 'quiet'][after], false, .5);
}

// ---------------------------------------------------------------- input: hands, pinch, screen
const ray = new THREE.Raycaster(), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), UP = new V3(0, 1, 0);
const rayPanel = () => { panel.mesh.updateWorldMatrix(true, false); const h = ray.intersectObject(panel.mesh)[0]; if (h) press(panel.hit(h.uv)); };
let lastSelect = -9;
function onSelect(e) {
  if (panel.mesh.visible) {
    if (now - lastSelect < .25) return;
    const pose = e.frame.getPose(e.inputSource.targetRaySpace, renderer.xr.getReferenceSpace()); if (!pose) return;
    lastSelect = now; tmpM.fromArray(pose.transform.matrix).premultiply(rig.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(tmpM); ray.ray.direction.set(0, 0, -1).transformDirection(tmpM); rayPanel();
  } else if (hands[e.inputSource.handedness]) hands[e.inputSource.handedness].sel = true;
}
const onRelease = e => { const H = hands[e.inputSource.handedness]; if (H) H.sel = false; };
const jp = Array.from({ length: 25 }, () => new V3()), mid = new V3(), dir = new V3(), hw = new V3(), fwdL = new V3(), prevHead = new V3(), headV = [0, 0, 0];
function readHands(frame, dt) {
  const space = renderer.xr.getReferenceSpace(), session = renderer.xr.getSession(), seen = {}, loose = {};
  fwdL.set(-Math.sin(neutral.yaw), 0, -Math.cos(neutral.yaw)); headV[0] = (head.p.x - prevHead.x) / dt; headV[1] = (head.p.y - prevHead.y) / dt; headV[2] = (head.p.z - prevHead.z) / dt;
  const move = (side, gap) => { const H = hands[side], p = H.w, e = H.k.update(dt, [p.x, p.y, p.z], gap, headV, [fwdL.x, fwdL.z]); H.ok = seen[side] = true; if (state === 'surf' && sim && sim.phase !== 'ride') paddleFx(side, H, e); };
  for (const src of session.inputSources) {
    const side = src.handedness; if (!hands[side]) continue; if (!src.hand) { if (src.gripSpace) loose[side] = src; continue; } if (seen[side]) continue;
    let i = 0, ok = true; const H = hands[side];
    for (const j of src.hand.values()) { const p = frame.getJointPose?.(j, space); if (!p) { ok = false; break; } jp[i].copy(p.transform.position); handArt.joint(side, i, p.transform, dt); i++; }
    if (!ok) continue; H.w.copy(jp[0]); H.palm.copy(jp[11]); move(side, H.sel ? 0 : jp[4].distanceTo(jp[9])); handArt.show(side, true);
  }
  // No joint tracking? A held pinch still reports where the hand is, which is all a stroke needs.
  for (const side in loose) if (!seen[side]) { const p = frame.getPose(loose[side].gripSpace, space); if (p) { hands[side].w.copy(p.transform.position); hands[side].palm.copy(hands[side].w); move(side, hands[side].sel ? 0 : 1); } }
  for (const side in hands) { if (!seen[side]) { hands[side].ok = false; hands[side].k.lost(); } if (!seen[side] || loose[side] && !handArt.side[side].m.visible) handArt.show(side, false); }
  if (popUp.update(dt, hands.left.k, hands.right.k) && sim?.phase === 'caught') popup = true;
}
function paddleFx(side, H, e) { // where the hand is, water moves: a soft splash as it bites, a trickle while it pulls
  if (!H.k.wet) return; hw.copy(H.w).applyMatrix4(rig.matrixWorld); const sg = side === 'left' ? -1 : 1, ry = rig.rotation.y + neutral.yaw, bx = Math.sin(ry), bz = Math.cos(ry);
  world.handSplash(hw.x, waterAt(hw.x, hw.z), hw.z, H.k.pull, bx, bz, e === 'in'); if (e === 'in') { sound.paddle(sg, .45 + H.k.pull * .5); dip = Math.min(1, .4 + H.k.pull * .4); dipSide = sg; }
}
const waterAt = (x, z) => { const sg = opt.side === 'right' ? 1 : -1, u = -x * sg - sim.S; return sim.wave.at(u, sim.D + sim.d + z, wq).y + world.chopAt(-z, -sg * x, 0, cq).h; }, wq = {}, cq = {};
function tapStroke() { stroke = Math.min(stroke + .62, 1.25); tapSide = -tapSide; sound.paddle(tapSide, .7); dip = .7; dipSide = tapSide; if (sim && state === 'surf') { const y = rig.rotation.y; hw.set(tapSide * .42, 0, -.35).applyAxisAngle(UP, y); const x = rig.position.x + hw.x, z = rig.position.z + hw.z; world.handSplash(x, waterAt(x, z), z, 1, Math.sin(y), Math.cos(y), true); } }
let tapSide = 1, dip = 0, dipSide = 1, bob = 0, bobV = 0, rollB = 0, lastVy = 0, lastL = 0, turnB = 0, carve = 0;

addEventListener('keydown', e => {
  if (state === 'attract') return; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return; keys[e.code] = true;
  if (e.code === 'Space' && state === 'surf') tapStroke();
  if (e.code === 'Enter') { if (state === 'surf') popup = true; else if (panel.mesh.visible) press('go'); }
  if (e.code === 'Escape' && state !== 'menu') menu();
});
addEventListener('keyup', e => { keys[e.code] = false; });
const cvs = renderer.domElement; cvs.style.touchAction = 'none'; let dn = null;
cvs.addEventListener('pointerdown', e => { dn = { x: e.clientX, y: e.clientY, yaw: look.yaw, pitch: look.pitch, moved: false }; try { cvs.setPointerCapture(e.pointerId); } catch { } });
cvs.addEventListener('pointermove', e => {
  if (!dn) return; const dx = e.clientX - dn.x, dy = e.clientY - dn.y; if (Math.hypot(dx, dy) > 8) dn.moved = true; if (!dn.moved) return;
  if (sim?.phase === 'ride' && e.pointerType === 'touch') { touch.x = clamp(dx / 90, -1, 1); touch.y = clamp(-dy / 90, -1, 1); }
  else if (!panel.mesh.visible) { look.yaw = clamp(dn.yaw + dx * .006, -2.8, 2.8); look.pitch = clamp(dn.pitch + dy * .005, -1.2, 1.2); }
});
cvs.addEventListener('pointerup', e => {
  if (dn && !dn.moved) {
    if (panel.mesh.visible) { ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera); rayPanel(); }
    else if (sim?.phase === 'caught') popup = true; else if (state === 'surf') tapStroke();
  }
  dn = null; touch.x = touch.y = 0;
});

// ---------------------------------------------------------------- frame
const qv = new V3(), n3 = new V3(), f3 = new V3(), r3 = new V3(), bm = new THREE.Matrix4(), boardQ = new THREE.Quaternion(), e3 = new THREE.Euler();
const attractPilot = s => { const left = s.sectionT - s.rideT, c = (s.D - (left < 3 ? 2 : 4.4)) * .45 + (s.curlV - s.vd) * .9; return { fwd: clamp(c, -1, 1), drag: clamp(-c * .6, 0, .8), lean: clamp((.42 - s.L) * 5, -1, 1), headY: 1, headU: .4 }; };
let last = 0, lean = 0, fwd = 0, crouch = 0, handDrag = 0, dbgTimer = 0;

function frame(ms, xf) {
  const dt = Math.min(.05, Math.max(.001, (ms - last) / 1000)); last = ms; now = ms / 1000; stateT += dt;
  const inXR = renderer.xr.isPresenting && xf; prevHead.copy(head.p);
  if (inXR) {
    const pose = xf.getViewerPose(renderer.xr.getReferenceSpace()); if (!pose) { renderer.render(scene, camera); return; }
    head.p.copy(pose.transform.position); tmpQ.copy(pose.transform.orientation); dir.set(1, 0, 0).applyQuaternion(tmpQ).toArray(head.right); dir.set(0, 1, 0).applyQuaternion(tmpQ).toArray(head.up); dir.set(0, 0, -1).applyQuaternion(tmpQ);
    if (Math.abs(dir.y) < .97) head.yaw = Math.atan2(-dir.x, -dir.z);
    readHands(xf, dt);
    if (state === 'enter') menu();
  } else {
    crouch += ((keys.KeyC || keys.ShiftLeft ? 1 : 0) - crouch) * Math.min(1, dt * 8);
    head.p.set(0, 1.2 - crouch * .4, 0); head.yaw = 0;
    let ly = look.yaw; if (keys.KeyQ) ly = 2.4 * (opt.side === 'right' ? -1 : 1);
    look.s = lerp(look.s || 0, ly, Math.min(1, dt * 9)); e3.set(look.pitch, look.s, 0, 'YXZ'); camera.position.copy(head.p); camera.quaternion.setFromEuler(e3);
  }
  const sg = opt.side === 'right' ? 1 : -1; world.setTime(now); if (sim) sim.clock = now % 1000;

  // --- state machine
  if (state === 'attract' && (!sim || sim.result)) { sim = new Sim({ mode: 'tube', size: 'medium', coach: true }); sim.sectionT = 1e6; world.setSide(1); wild.reset(); }
  if (state === 'ready') {
    const left = Math.ceil(readyLen - stateT), cap = sound.caption();
    if (cap) cue.show('', '', null, cap);
    else cue.show(readyLen - stateT > 2.4 ? (opt.mode === 'tube' ? 'Get in your stance' : opt.xr ? 'Lie down or lean forward' : 'Space to paddle') : `Set in ${Math.max(1, left)}`, '', null);
    for (const k of [1, 2]) if (Math.abs(readyLen - k - stateT) < dt / 2) sound.tone(520);
    if (stateT >= readyLen) { sound.tone(780, .3); launch(); }
  }
  let input = {};
  if (state === 'surf' || (state === 'attract' && sim)) {
    if (state === 'attract') input = attractPilot(sim);
    else {
      const ry = rig.rotation.y, dx = head.p.x - neutral.x, dz = head.p.z - neutral.z; // lean, turned into the direction of travel
      const lx = dx * Math.cos(ry) + dz * Math.sin(ry), lz = -dx * Math.sin(ry) + dz * Math.cos(ry);
      const dead = (v, d) => Math.sign(v) * Math.max(0, Math.abs(v) - d) / (1 - d);
      if (inXR) {
        power = strokePower(power, dt, [hands.left.k, hands.right.k]);
        // Tilt your head and body the way you would lean a board. The first moment after standing sets what 'upright' means for you.
        const ro = headTilt(head.right, head.up, [-Math.sin(neutral.yaw), -Math.cos(neutral.yaw)]); if (sim.phase !== 'ride') neutral.roll = 0; else if (sim.rideT < 1.2) neutral.roll += (clamp(ro, -.2, .2) - neutral.roll) * (1 - Math.exp(-dt * 3));
        lean += (steer(ro - neutral.roll, lx) * sg - lean) * (1 - Math.exp(-dt / .07)); fwd = clamp(dead(-lz / .20, .2), -1, 1);
        if (sim.phase === 'caught' && stance === 'lying' && head.p.y > neutral.y + .32) popup = true;
        let dr = 0; for (const side of ['left', 'right']) { const H = hands[side]; if (!H.ok || !H.palm || sim.phase !== 'ride') continue;
          hw.copy(H.palm).applyMatrix4(rig.matrixWorld); const hu = -hw.x * sg - sim.S;
          // Reaching an arm out to the wall stalls you, even on the open face where the water is still a little further away.
          const reach = (H.palm.x - head.p.x) * Math.cos(ry) + (H.palm.z - head.p.z) * Math.sin(ry); if (H.palm.y > head.p.y + .25) continue;
          const srf = sim.wave.at(hu, sim.D), wet = hu < sim.pos.u - .15 && srf.y > hw.y - .02;
          dr = Math.max(dr, clamp((reach * sg - .42) / .22) * .8, wet ? clamp(.4 + (srf.y - hw.y) * .8) : 0);
          if (wet && Math.random() < .7) world.drop(hw.x, hw.y, hw.z, sg * -.5, 1 + Math.random(), 2 + Math.random() * 2, .02 + Math.random() * .04, .5); }
        handDrag += (dr - handDrag) * Math.min(1, dt * 8);
      } else {
        stroke = Math.max(0, stroke - dt * 1.05); power += (Math.min(1, stroke * 1.25) - power) * Math.min(1, dt * 4);
        const L = keys.ArrowLeft || keys.KeyA ? 1 : 0, R = keys.ArrowRight || keys.KeyD ? 1 : 0, U = keys.ArrowUp || keys.KeyW ? 1 : 0, S = keys.ArrowDown || keys.KeyS ? 1 : 0;
        lean += (clamp((R - L) * sg + touch.x * sg, -1, 1) - lean) * Math.min(1, dt * 7); fwd += (clamp(U + Math.max(0, touch.y), 0, 1) - fwd) * Math.min(1, dt * 7); handDrag += (clamp(S * .7 + Math.max(0, -touch.y) * .8) - handDrag) * Math.min(1, dt * 7);
      }
      const top = eyeY() + .1; input = { power, popup, lean, fwd, drag: handDrag, headU: -lx * sg + sim.pos.nu * .3 * eyeY(), headY: top }; popup = false;
    }
    sim.step(dt, input);
    for (const e of sim.events.splice(0)) if (state === 'surf') onEvent(e);
    if (state === 'surf' && sim.result && stateT > .1) { go('end'); if (sim.tubeT > best && sim.result.kind === 'win') { best = sim.tubeT; } save(); }
  } else if (state === 'end') {
    sim.step(dt, {}); const out = sim.result.kind === 'win' || sim.result.kind === 'miss' ? 1.6 : .9;
    if (stateT > out + .5) { const r = sim.result, w = win; sim = null; heading = 0; go('menu'); openPanel(() => panel.result(r, best, w)); review(r); }
  }
  if (state === 'surf' && sim) {
    if (sim.phase === 'ride' && stateT > .1) { // settle the neutral stance during the drop, then steer relative to it
      const k = 1 - Math.exp(-dt * 4 * (1 - smooth(.7, 1.5, sim.rideT))); neutral.x += (head.p.x - neutral.x) * k; neutral.z += (head.p.z - neutral.z) * k;
      if (stance === 'standing' || stance === 'lying') neutral.y = head.p.y;
    }
    coach();
  } else if (state !== 'ready') cue.mesh.visible = false;

  // --- place the surfer
  const oldH = heading; if (sim && (sim.phase === 'ride' || sim.wasRide)) heading += (0 - heading) * (1 - Math.exp(-dt * 2.6));
  else if (state === 'menu' || state === 'enter') heading = 0;
  rig.rotation.y = heading * sg - neutral.yaw;
  const by = sim ? sim.pos.y : 0, bx = sim ? -sg * (sim.S + sim.pos.u) : 0, bz = sim ? -sim.d : 0;
  // Chop: the board rides every bump; your legs (or the prone body) soak most of it up before it reaches your eyes.
  const riding = sim && sim.phase === 'ride', ch = world.chopAt(-bz, -sg * bx, sim ? sim.wave.faceAt(sim.pos.p, sim.wave.column(sim.D, {}).sig, sim.pos.y) : 0, chopNow);
  chopEye += ((panel.mesh.visible ? 0 : ch.h) - chopEye) * (1 - Math.exp(-dt * (riding ? 1.6 : 4)));
  yOff += (offset() - yOff) * (state === 'surf' && sim.phase === 'ride' ? 1 - Math.exp(-dt * 4) : 1);
  const tilt = sim && sim.phase === 'ride' ? sim.pos.nu * .3 * eyeY() : 0; leanN += (tilt - leanN) * Math.min(1, dt * 4);
  // The camera follows the water through a soft spring so small bumps don't shake your head.
  camY += (by - camY) * (1 - Math.exp(-dt * 14)); if (Math.abs(by - camY) > 1.2) camY = by;
  qv.set(neutral.x, 0, neutral.z).applyAxisAngle(UP, rig.rotation.y);
  rig.position.set(bx - sg * leanN - qv.x, camY + chopEye + bob * .5 * pronE + yOff, bz - qv.z); rig.updateMatrixWorld(true);

  world.board.visible = !!sim || state === 'ready'; const B = world.uniforms.uBoardV.value; B.x = world.board.visible ? 1 : 0;
  if (world.board.visible) {
    const nx = sim ? sim.pos.nu : 0, ny = sim ? sim.pos.ny : 1, prone = !(sim && (sim.phase === 'ride' || sim.wasRide)); pronE += ((prone ? 1 : 0) - pronE) * Math.min(1, dt * 5);
    // It floats: a soft spring that strokes, bumps and your weight keep disturbing.
    const vy = (ch.h - lastVy) / dt; lastVy = ch.h; const slap = clamp(-(vy) * .5 - .25, 0, 1) * (sim ? 1 : 0); dip *= Math.exp(-dt * 3.2);
    bobV += (-bob * 46 - bobV * 5.5 - dip * .55 - clamp(vy, -1, 1) * .5) * dt; bob = clamp(bob + bobV * dt, -.05, .05); const idle = pronE * (Math.sin(now * 1.35) * .010 + Math.sin(now * .83 + 1) * .007);
    // Banking and turning follow your steering; paddling rocks it from side to side.
    const vL = sim && riding ? clamp((sim.L - lastL) / dt, -1.2, 1.2) : 0; lastL = sim ? sim.L : 0; turnB += (vL - turnB) * Math.min(1, dt * 5); carve += ((riding ? lean : 0) - carve) * Math.min(1, dt * 7);
    rollB += ((prone ? dipSide * dip * .10 + Math.sin(now * .9) * .022 : carve * sg * .30) - rollB) * Math.min(1, dt * 7);
    n3.set(-sg * nx, Math.max(ny, .15), 0).normalize(); n3.x += sg * ch.hs * .7; n3.z += ch.hd * .7; n3.normalize();
    f3.set(-sg * Math.sin(heading), 0, -Math.cos(heading)); f3.addScaledVector(n3, -f3.dot(n3)).normalize(); r3.crossVectors(f3, n3);
    f3.addScaledVector(r3, sg * clamp(turnB * .55, -.35, .35)).addScaledVector(n3, (prone ? bobV * .10 + .012 : .03) + clamp(fwd < 0 ? -fwd : -fwd * .5, -.4, 1) * .06 * (prone ? 0 : 1)).normalize(); n3.addScaledVector(r3, rollB); n3.addScaledVector(f3, -n3.dot(f3)).normalize(); r3.crossVectors(f3, n3);
    bm.makeBasis(r3, n3, f3.clone().negate()); boardQ.setFromRotationMatrix(bm); world.board.quaternion.slerp(boardQ, Math.min(1, dt * 12));
    const lift = .026 + bob + idle; world.board.position.set(bx - sg * nx * (ch.h + lift), camY + ny * (ch.h + lift), bz).addScaledVector(f3, lerp(.22, -.12, pronE)); world.board.updateMatrixWorld(true);
    // Everything the board does to the water comes from how it is moving through it.
    const flow = !sim ? 0 : riding ? clamp(sim.vd / 9) : clamp(Math.hypot(sim.v, sim.vd) / 5), turn = riding ? clamp(carve * sg * .75 + turnB * sg * .8, -1, 1) : 0;
    world.uniforms.uBoard.value.copy(world.board.matrixWorld).invert(); B.y = flow; B.z = turn; B.w = pronE;
    world.updateTrail(dt, sim && state !== 'end' ? sim : null, !!riding, flow, turn);
    if (sim && state !== 'end') { spr.pos.copy(world.board.position); spr.f.copy(f3); spr.r.copy(r3); spr.n.copy(n3); spr.speed = riding ? flow : flow * .9; spr.turn = turn; spr.slap = slap * (.3 + flow); spr.vel.set(riding ? -sg * sim.wave.c : -sg * sim.v, 0, -sim.vd); world.boardSpray(dt, spr);
      if (Math.abs(turn) > .55 && now - carveT > .7) { carveT = now; sound.burst(1100, .10 * Math.abs(turn), .6); } if (slap > .3 && now - slapT > .4) { slapT = now; sound.burst(420, .16 * slap, .3); } }
    if (inXR || state !== 'attract') { qv.set(neutral.x + head.p.x - neutral.x, head.p.y, head.p.z).applyMatrix4(rig.matrixWorld); world.board.worldToLocal(qv); }
    else qv.set(0, 1.1, .2);
    body.g.visible = state !== 'attract'; body.cover = sim ? sim.wave.covered(sim.D) * .8 : 0; if (body.g.visible) body.update(pronE, qv, now, power, carve);
  } else world.updateTrail(dt, null);
  handArt.mat.uniforms.uCover.value = body.cover || 0;
  if (state === 'end' && sim && sim.result.kind !== 'win' && sim.result.kind !== 'miss') fadeF += (1 - fadeF) * Math.min(1, dt * 5);
  else if (state === 'end' && stateT > 1.4) fadeF += (1 - fadeF) * Math.min(1, dt * 6); else fadeF *= Math.exp(-dt * 3.5);
  const turning = clamp(Math.abs(heading - oldH) / dt * .7) * (inXR ? 1 : 0); veilV += (turning - veilV) * Math.min(1, dt * 6);
  const vu = world.veil.material.uniforms; vu.uV.value = veilV; vu.uF.value = Math.min(1, fadeF * 1.05); world.veil.visible = veilV > .01 || fadeF > .01;

  // --- floating UI, placed in the direction you face
  const ui = rig.rotation.y + neutral.yaw; f3.set(-Math.sin(ui), 0, -Math.cos(ui));
  const base = qv.set(rig.position.x, 0, rig.position.z).add(r3.set(neutral.x, 0, neutral.z).applyAxisAngle(UP, rig.rotation.y)), ey = camY + chopEye + yOff + neutral.y;
  const far = inXR ? 1.55 : Math.max(1.12, 1.18 / Math.max(.2, camera.aspect));
  panel.mesh.position.copy(base).addScaledVector(f3, far); panel.mesh.position.y = ey; panel.mesh.rotation.y = ui;
  const cf = inXR ? 2.2 : Math.max(1.05, .95 / camera.aspect); cue.mesh.position.copy(base).addScaledVector(f3, cf); cue.mesh.position.y = camY + yOff + head.p.y + (inXR ? .55 : cf * Math.tan(camera.fov * Math.PI / 360) * .66); cue.mesh.rotation.y = ui; cue.mesh.scale.setScalar(inXR ? 1.5 : 1);

  world.updateWave(sim); world.updateSpray(dt, sim); world.follow(rig.position); world.setCover(sim ? sim.wave.covered(sim.D) : 0); wild.update(dt, now, qv.set(bx, 0, bz), sim); if (sim && state !== 'attract') sound.update(sim, world.surf.wind); else if (state !== 'attract') sound.update(null, world.surf.wind);
  const layer = inXR && renderer.xr.getSession()?.renderState.baseLayer; world.uPix.value = (layer ? layer.framebufferHeight : innerHeight * renderer.getPixelRatio()) / 2;
  renderer.render(scene, camera);
}
const chopNow = {}, spr = { pos: new V3(), f: new V3(), r: new V3(), n: new V3(), vel: new V3() }; let carveT = 0, slapT = 0;
let chopEye = 0, yOff = 0, camY = 0, leanN = 0, pronE = 1;
function offset() {
  if (state === 'attract') return -.18;
  if (!sim) return state === 'ready' && opt.mode !== 'tube' && !opt.xr ? .45 - 1.2 : state === 'ready' ? 0 : 1.15 - neutral.y;
  if (sim.phase === 'ride' || sim.wasRide) return stance === 'seated' ? 1.12 - neutral.y : 0;
  return .45 - neutral.y;
}
const eyeY = () => Math.max(.3, head.p.y + yOff);
function onEvent(e) {
  if (e === 'caught') { sound.tone(880, .3, .22); sound.burst(500, .4, .9); }
  if (e === 'popup') { sound.tone(1100, .2, .16); sound.burst(300, .4, .5); }
  if (e === 'tube') sound.burst(260, .7, 1.2); if (e === 'ending') sound.tone(990, .4, .2);
  if (e === 'spit') { world.spit(sim); sound.burst(1500, 1, 1.6, 'highpass'); } if (e === 'wipe') sound.burst(sim.result.kind === 'miss' ? 400 : 180, 1.1, 1.8, 'lowpass');
}

// ---------------------------------------------------------------- entering
async function enterXR() {
  sound.start(); const b = $('xr'); b.disabled = true;
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
    session.addEventListener('selectstart', onSelect); session.addEventListener('selectend', onRelease);
    session.addEventListener('end', () => { opt.xr = false; for (const k in hands) { handArt.show(k, false); hands[k].sel = false; hands[k].k.lost(); } panel.mesh.visible = cue.mesh.visible = false; sim = null; neutral.x = neutral.z = neutral.yaw = 0; neutral.y = 1.2; heading = 0; rig.rotation.y = 0; go('attract'); document.body.classList.remove('in'); b.disabled = false; setTimeout(resize, 50); });
    renderer.xr.setFoveation(1); await renderer.xr.setSession(session);
    opt.xr = true; sim = null; go('enter'); document.body.classList.add('in');
  } catch (err) { b.disabled = false; $('note').textContent = `Couldn't start the immersive view (${err.message || err.name}). Reload the page in Safari on Vision Pro and allow hand tracking when asked.`; }
}
$('xr').onclick = enterXR;
$('flat').onclick = () => { sound.start(); document.body.classList.add('in'); $('keys').hidden = false; menu(); setTimeout(() => $('keys').hidden = true, 14000); };
(async () => {
  let ok = false; try { ok = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { }
  $('xr').hidden = !ok; $('flat').classList.toggle('main', !ok); if (!ok) $('note').textContent = self !== top
    ? 'This is the on-screen preview. The immersive version needs the page opened directly in Safari on Vision Pro.' : 'For the immersive version, open this page in Safari on your Vision Pro.';
})();
renderer.setAnimationLoop(frame);
window.__tube = { get s() { return { state, sim, stance, power, best, opt, neutral, head, heading, panel, rig, xp, wild, cue, sound, lean, fwd, handDrag, win, hands, world, body, handArt }; }, press, frame, stop: () => renderer.setAnimationLoop(null), tapStroke, pop: () => { popup = true; }, camera, renderer, look, keys };
