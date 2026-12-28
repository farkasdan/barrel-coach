import * as THREE from 'three';
import { Sim, idealWindow } from './sim.js';
import { clamp, lerp, smooth } from './wave.js';
import { Scenery } from './render.js';
import { Sound } from './audio.js';
import { Panel, Cue } from './ui.js';
import { Wildlife } from './wildlife.js';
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
camera.add(world.veil); scene.add(panel.mesh, cue.mesh);
world.setSurface(opt.surface);
const resize = () => { if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 92 : 78; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------- state
let readyLen = 5, saidT = -9, state = 'attract', stateT = 0, sim = null, win = null, now = 0;
const head = { p: new V3(0, 1.2, 0), yaw: 0 }, neutral = { x: 0, z: 0, yaw: 0, y: 1.2 };
let stance = 'seated', heading = 0, veilV = 0, fadeF = 0, popup = false, power = 0, stroke = 0, lastSay = '', headPopped = false;
const keys = {}, look = { yaw: 0, pitch: 0 }, touch = { x: 0, y: 0, on: false };
const hands = { left: { w: new V3(), ok: false, drag: 0 }, right: { w: new V3(), ok: false, drag: 0 } }, pinch = { left: -9, right: -9 };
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
  if (shownLevel() === 0 && !briefed[kind]) { const len = sound.say('brief_' + kind, true); if (len) { readyLen = Math.max(5, len + 2.5); briefed[kind] = 1; save(); } }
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
const pairPinch = side => { pinch[side] = now; if (Math.abs(pinch.left - pinch.right) < .6) { popup = true; } };
const ray = new THREE.Raycaster(), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), UP = new V3(0, 1, 0);
const rayPanel = () => { panel.mesh.updateWorldMatrix(true, false); const h = ray.intersectObject(panel.mesh)[0]; if (h) press(panel.hit(h.uv)); };
let lastSelect = -9;
function onSelect(e) {
  if (panel.mesh.visible) {
    if (now - lastSelect < .25) return;
    const pose = e.frame.getPose(e.inputSource.targetRaySpace, renderer.xr.getReferenceSpace()); if (!pose) return;
    lastSelect = now; tmpM.fromArray(pose.transform.matrix).premultiply(rig.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(tmpM); ray.ray.direction.set(0, 0, -1).transformDirection(tmpM); rayPanel();
  } else if (e.inputSource.handedness !== 'none') pairPinch(e.inputSource.handedness);
}
const JOINTS = 25, handMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#17333c' }), JOINTS * 2);
const boneMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), new THREE.MeshBasicMaterial({ color: '#1d424c' }), JOINTS * 2);
for (const m of [handMesh, boneMesh]) { m.frustumCulled = false; m.visible = false; rig.add(m); }
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), jp = Array.from({ length: JOINTS }, () => new V3()), sc = new V3(), mid = new V3(), dir = new V3();
function readHands(frame, dt) {
  const space = renderer.xr.getReferenceSpace(), session = renderer.xr.getSession(), seen = {};
  for (const src of session.inputSources) {
    const side = src.handedness; if (!src.hand || !hands[side] || seen[side]) continue;
    const H = hands[side], off = side === 'left' ? 0 : JOINTS; let i = 0, ok = true;
    for (const j of src.hand.values()) {
      const p = frame.getJointPose?.(j, space); if (!p) { ok = false; break; }
      jp[i].copy(p.transform.position); const r = p.radius || .008;
      handMesh.setMatrixAt(off + i, tmpM.compose(jp[i], tmpQ.identity(), sc.setScalar(r * 1.05)));
      const root = i === 0 || i === 1 || i === 5 || i === 10 || i === 15 || i === 20, a = root ? jp[0] : jp[i - 1];
      if (i) { dir.subVectors(jp[i], a); const l = dir.length(); boneMesh.setMatrixAt(off + i, l > .001 ? tmpM.compose(mid.addVectors(a, jp[i]).multiplyScalar(.5), tmpQ.setFromUnitVectors(UP, dir.divideScalar(l)), sc.set(r * .95, l, r * .95)) : ZERO); }
      else boneMesh.setMatrixAt(off, ZERO);
      i++;
    }
    if (!ok) continue; seen[side] = true;
    if (H.ok) { H.v = H.v || new V3(); H.v.subVectors(jp[0], H.w).divideScalar(Math.max(dt, .005)); if (H.v.length() > 8) H.v.set(0, 0, 0); }
    H.w.copy(jp[0]); H.palm = (H.palm || new V3()).copy(jp[11]);
    if (jp[4].distanceTo(jp[9]) < .017) { if (!H.pin) pairPinch(side); H.pin = true; } else H.pin = false;
    H.ok = true;
  }
  for (const side of ['left', 'right']) if (!seen[side]) { hands[side].ok = false; const o = side === 'left' ? 0 : JOINTS; for (let i = 0; i < JOINTS; i++) { handMesh.setMatrixAt(o + i, ZERO); boneMesh.setMatrixAt(o + i, ZERO); } }
  handMesh.visible = boneMesh.visible = true; handMesh.instanceMatrix.needsUpdate = boneMesh.instanceMatrix.needsUpdate = true;
}
const hw = new V3(), fwdL = new V3(), prevHead = new V3();
function strokePower(dt) { // real paddling: how fast each hand is pulled from ahead of you to your hip
  fwdL.set(-Math.sin(neutral.yaw), 0, -Math.cos(neutral.yaw)); let sum = 0;
  const hv = mid.subVectors(head.p, prevHead).divideScalar(Math.max(dt, .005)).dot(fwdL);
  for (const side of ['left', 'right']) {
    const H = hands[side]; if (!H.ok || !H.v || H.w.y > head.p.y - .05) continue;
    const back = -(H.v.dot(fwdL) - hv); if (back > .15) { sum += Math.min(back, 2.2); splash(H.w, back); if (!H.pull) { H.pull = true; sound.burst(900, .22, .5); } } else if (back < -.1) H.pull = false;
  }
  const target = clamp(sum / .75, 0, 1.3); power += (target - power) * (1 - Math.exp(-dt / (target > power ? .3 : .75)));
}
function splash(local, k) { hw.copy(local).applyMatrix4(rig.matrixWorld); if (Math.random() < .5 * k) world.drop(hw.x, Math.min(hw.y, sim.pos.y + .1), hw.z, (Math.random() - .5), .6 + Math.random(), (Math.random() - .5), .015 + Math.random() * .03, .5); }
function tapStroke() { stroke = Math.min(stroke + .62, 1.25); sound.burst(900, .2, .45); }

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
    head.p.copy(pose.transform.position); tmpQ.copy(pose.transform.orientation); dir.set(0, 0, -1).applyQuaternion(tmpQ);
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
        strokePower(dt); lean = clamp(dead(lx * sg / .20, .15), -1, 1); fwd = clamp(dead(-lz / .20, .2), -1, 1);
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
  rig.position.set(bx - sg * leanN - qv.x, camY + chopEye + yOff, bz - qv.z); rig.updateMatrixWorld(true);

  world.board.visible = !!sim || state === 'ready';
  if (world.board.visible) {
    const nx = sim ? sim.pos.nu : 0, ny = sim ? sim.pos.ny : 1; n3.set(-sg * nx, Math.max(ny, .15), 0).normalize(); n3.x += sg * ch.hs * .7; n3.z += ch.hd * .7; n3.normalize();
    f3.set(-sg * Math.sin(heading), 0, -Math.cos(heading)); f3.addScaledVector(n3, -f3.dot(n3)).normalize(); r3.crossVectors(f3, n3);
    bm.makeBasis(r3, n3, f3.clone().negate()); boardQ.setFromRotationMatrix(bm); world.board.quaternion.slerp(boardQ, Math.min(1, dt * 12));
    const prone = !(sim && (sim.phase === 'ride' || sim.wasRide)); pronE += ((prone ? 1 : 0) - pronE) * Math.min(1, dt * 5);
    world.board.position.set(bx - sg * nx * ch.h, camY + ny * ch.h + .05, bz).addScaledVector(f3, lerp(.22, -.12, pronE));
  }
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
const chopNow = {}; let chopEye = 0, yOff = 0, camY = 0, leanN = 0, pronE = 1;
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
    session.addEventListener('selectstart', onSelect);
    session.addEventListener('end', () => { opt.xr = false; handMesh.visible = boneMesh.visible = false; panel.mesh.visible = cue.mesh.visible = false; sim = null; neutral.x = neutral.z = neutral.yaw = 0; neutral.y = 1.2; heading = 0; rig.rotation.y = 0; go('attract'); document.body.classList.remove('in'); b.disabled = false; setTimeout(resize, 50); });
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
window.__tube = { get s() { return { state, sim, stance, power, best, opt, neutral, head, heading, panel, rig, xp, wild, cue, sound, lean, fwd, handDrag, win, hands }; }, press, frame, stop: () => renderer.setAnimationLoop(null), tapStroke, pop: () => { popup = true; }, camera, renderer, look, keys };
