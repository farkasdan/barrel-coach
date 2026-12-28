import { SURFACES, chopAt } from './chop.js';
// Surfer + wave timeline. No rendering, no DOM: tested in Node, driven by hands/keys in the app.
import { Wave, clamp, lerp, smooth, SIZES } from './wave.js';
const G = 9.81;
export const K = { g: 0.6, d: -6.5 };
export const MODES = { catch: 'Catch the wave', tube: 'Hold the tube', full: 'Full ride' };

// input: { power 0..1, popup bool, lean -1..1 (+ = up the wall), fwd -1..1, drag 0..1, headU, headY (above board) }
export class Sim {
  constructor({ mode = 'full', size = 'medium', coach = true, surface = 'textured', seed = Math.random() * 1000, lead = 15 } = {}) {
    this.mode = mode; this.coach = coach; this.seed = seed;
    const w = this.wave = new Wave(SIZES[size]);
    this.surface = SURFACES[surface]; this.clock = 0;   // clock: set by the app so the bumps you feel are the ones you see
    this.t = 0; this.events = [];
    this.s = 0; this.v = 0; this.d = 0;      // surfer: shoreward, shoreward speed, down the line
    this.vd = 0; this.stamina = 1; this.power = 0;
    this.S = -lead * w.c;                    // crest position
    this.D = K.d - w.peel * lead;           // surfer's distance behind the curl (negative = ahead)
    this.L = 0.45; this.p = 0.35;            // line on the wall 0 (trough) .. 1 (too high)
    this.phase = 'wait';                     // wait -> caught -> ride -> done
    this.sectionT = coach ? 11 : 15; this.rideT = 0; this.tubeT = 0; this.maxDepth = 0;
    this.clip = 0; this.foam = 0; this.low = 0; this.high = 0; this.log = {};
    this.result = null; this.curlV = w.peel; this.spat = false;
    if (mode === 'tube') {
      this.S = 0; this.D = -2.2; this.s = 1.5; this.v = w.c; this.vd = w.peel;
      this.phase = 'ride'; this.log.skip = true;
    }
    this.place();
  }
  get u() { return this.s - this.S; }
  get lift() { return Math.max(0, (this.u - this.wave.wfNow) / this.wave.c); } // seconds until the face reaches you
  emit(e) { this.events.push(e); }
  finish(kind, title, tip) {
    if (this.result) return;
    this.phase = 'done'; this.result = { kind, title, tip, tubeT: this.tubeT, maxDepth: this.maxDepth, log: this.log };
    this.emit(kind === 'win' ? 'win' : 'wipe');
  }
  place() {
    const w = this.wave;
    w.t = this.t; w.grow = this.phase === 'wait' ? smooth(-75, -12, this.S) : 1;
    w.wfNow = 7 * w.H / 3;
    this.pos = this.phase === 'ride' || (this.phase === 'done' && this.wasRide)
      ? w.atP(this.p, this.D, this.pos) : w.at(this.u, this.D, this.pos);
  }
  step(dt, i) {
    if (this.phase === 'done') { this.t += dt; this.S += this.wave.c * dt; this.s += this.wave.c * dt * (this.wasRide ? 1 : 0.4); this.D += this.curlV * dt; return; }
    const n = Math.max(1, Math.ceil(dt / 0.012));
    for (let k = 0; k < n && !this.result; k++) this.sub(dt / n, i);
    this.place();
  }
  sub(dt, i) {
    const w = this.wave; this.t += dt; this.clock += dt; w.t = this.t;
    this.S += w.c * dt;
    if (this.phase === 'ride') this.ride(dt, i); else this.paddle(dt, i);
  }
  paddle(dt, i) {
    const w = this.wave, L = this.log;
    this.place(); const q = this.pos, u = this.u;
    const P = clamp(i.power || 0, 0, 1.1);
    this.stamina = clamp(this.stamina + (P > 0.15 ? -0.055 * P : 0.09) * dt, 0.35, 1);
    this.power = P * (0.3 + 0.7 * smooth(0.3, 0.75, this.stamina));
    if (P > 0.3 && L.start == null) { L.start = this.lift; L.startT = this.t; }
    if (this.lift <= 0 && L.speed == null) { L.speed = this.v; L.power = P; }
    const water = 0.2 * w.c * clamp(q.y / w.H);                   // orbital push under the crest
    const rel = this.v - water;
    const drag = rel > 0 ? lerp(0.27, 0.05, smooth(2, 4, rel)) : 0.27; // board planes once it is moving
    const g = -G * q.slope / (1 + q.slope * q.slope) * (this.coach ? K.g : K.g - 0.03);
    this.v += (1.15 * this.power - drag * rel * Math.abs(rel) + g) * dt;
    if (this.phase === 'wait') {
      this.vd = 0.35 * this.v;
      if (this.v > w.c * 0.97 && u > 0 && q.slope < -0.3) {
        this.phase = 'caught'; L.caughtD = this.D; L.caughtT = this.t; this.emit('caught');
      } else if (u < -1.2 && this.D < 2) {
        const why = L.start == null ? ['The wave rolled under you', 'Start paddling before it reaches you, so you already have speed when it lifts the tail.']
          : L.speed < 1.55 ? ['Not enough speed', L.start < 1.6 ? `You started ${L.start.toFixed(1)} s before it lifted you. Go earlier.` : 'Good timing, but pull harder: long strokes, all the way back to the hip.']
          : ['It slipped under you', 'You eased off as it lifted you. Two hardest strokes come when the tail rises.'];
        this.finish('miss', ...why);
      }
    } else {
      this.v = w.c + clamp((0.32 * w.H - u) * 1.1, -1.5, 1.5);   // the face carries you, just below the crest
      this.vd += (w.peel * 0.72 - this.vd) * dt * 1.2;
    }
    this.s += this.v * dt; this.d += this.vd * dt;
    // The peak shifts with where you wait, so starting early costs position, but forgivingly.
    this.D += (w.peel * (this.phase === 'wait' ? 1 - (this.coach ? 0.8 : 0.6) * clamp(this.v, 0, 2.2) / w.c : 1) - this.vd) * dt;
    if (this.phase === 'caught' && i.popup) {
      L.popD = this.D; L.popDelay = this.t - L.caughtT; this.phase = 'ride'; this.wasRide = true;
      this.p = this.pos.p; this.vd = Math.max(this.vd, w.peel * 0.7); this.emit('popup'); return;
    }
    if (this.D > 1.2 && u > -4 && u < w.uc + w.a * 1.6) {
      if (this.phase === 'caught') this.finish('late', 'Too slow to your feet', 'You had the wave. Get up the moment the board starts to slide on its own.');
      else this.finish('inside', 'The lip landed on you', L.start != null && L.start > 4.5
        ? `You started ${L.start.toFixed(1)} s early and drifted too far inside. Hold your spot, then go.` : 'You were too far inside when it broke. Wait longer before you go.');
    }
  }
  ride(dt, i) {
    const w = this.wave, a = this.coach ? 1 : 0;
    this.rideT += dt; this.wasRide = true;
    if (this.mode === 'catch' && this.rideT > 2.4) return this.finish('win', 'You caught it', 'That is the timing. Do it a few more times, then try the full ride.');
    const bump = this.surface.bump, c = bump ? chopAt(this.surface, this.d, this.s, this.clock, 0.7, this._ch || (this._ch = {})) : null;
    const T = this.rideT, k = this.seed, left = this.sectionT - T;
    // The curl runs at an uneven speed: this is what you are matching.
    const gust = Math.sin(T * 0.9 + k) * 0.6 + Math.sin(T * 1.7 + k * 2.3) * 0.4;
    this.curlV = w.peel * (1 + (a ? 0.045 : 0.10) * (1 + 0.35 * bump) * gust * smooth(1, 3, T));
    if (left < 3) { w.tubeLen = 9 - 3 * smooth(3, 0, left); if (!this.warned) { this.warned = true; this.emit('ending'); } }
    const lean = clamp(i.lean || 0, -1, 1), fwd = clamp(i.fwd || 0, -1, 1), drag = clamp(i.drag || 0);
    const old = this.L;
    const drift = 0.05 + 0.05 * Math.sin(T * 1.3 + k * 1.7);       // water drawing up the wall
    this.L += (drift * (1 - 0.5 * a) + lean * 0.5 - a * 0.35 * (this.L - 0.45) * (1 - Math.abs(lean))) * dt;
    if (c) this.L += clamp(c.hs * 1.6, -0.5, 0.5) * bump * (a ? 0.6 : 1) * dt; // chop knocks you off your line
    const pump = clamp((old - this.L) / dt, 0, 0.5) * 1.6;          // dropping down the wall = speed
    const settled = smooth(0.3, 1.8, T);
    const vT = w.peel * lerp(1, 1.0, settled) + 0.15 + 1.5 * fwd + pump - 2.8 * drag - 0.12 * Math.max(0, this.D - 5) - (c ? clamp(c.hd * 2.5, -0.5, 0.7) * bump : 0);
    this.vd += (vT - this.vd) * dt * 1.0;
    this.D += (this.curlV - this.vd) * dt; this.d += this.vd * dt;
    this.v = w.c; const pT = 0.26 + 0.2 * this.L;
    this.p += (pT - this.p) * (1 - Math.exp(-dt * lerp(2.2, 9, settled)));
    this.place(); this.s = this.S + this.pos.u;

    const cov = w.covered(this.D);
    if (cov > 0.5) {
      if (!this.tubeT) this.emit('tube');
      this.tubeT += dt; this.maxDepth = Math.max(this.maxDepth, this.D);
    }
    // Head against the ceiling
    const hu = this.pos.u + (i.headU || 0), hy = this.pos.y + (i.headY || 1.2);
    this.headIn = w.ellipse(hu, hy);
    this.clip = cov > 0.4 && this.headIn > 0.97 && hy > w.yc ? this.clip + dt : Math.max(0, this.clip - dt * 2);
    if (this.clip > (a ? 0.9 : 0.4)) return this.finish('clip', 'The lip caught your head', 'Stay compressed: knees bent, chest low, eyes on the exit.');
    this.foam = this.D > w.tubeLen - 0.5 ? this.foam + dt : 0;
    if (this.foam > (a ? 0.8 : 0.45)) return this.finish('foam', 'The foam ball got you', 'Too deep. Lean forward or drop down the wall for speed before it reaches your tail.');
    this.high = this.L > 1.02 ? this.high + dt : 0; this.low = this.L < -0.05 ? this.low + dt : 0;
    if (this.high > 0.35) return this.finish('high', 'Sucked up and over', 'You climbed too high. Lean away from the wall sooner to hold the middle line.');
    if (this.low > 0.6 && cov > 0.4) return this.finish('low', 'Too low in the trough', 'The lip lands down there. Lean into the wall to climb back to the middle.');
    this.L = clamp(this.L, -0.15, 1.1);
    if (this.D < -13) return this.finish('outran', 'You outran the barrel', 'Stall: drag your hand in the wall or shift your weight back and let the curl catch up.');
    if (left <= 0) {
      if (this.D > 1.6) this.finish('closeout', 'It shut down on you', 'When you hear "exit", lean forward early and drive for the light.');
      else if (this.tubeT < 0.6) this.finish('outran', 'Clean ride, no barrel', 'You stayed ahead of the lip. Stall after the drop so it can throw over you.');
      else { this.emit('spit'); this.finish('win', this.tubeT > 5 ? 'Spat out. Huge tube.' : 'You made it out', this.tubeT > 5 ? 'Next step: turn coaching off, or go up a size.' : 'Now sit deeper for longer: stall a touch after the drop.'); }
    }
  }
}

// Best window (seconds before lift) to start paddling, found by surfing the wave many times.
export function idealWindow(size, coach) {
  const good = [];
  for (let st = 0.4; st <= 9; st += 0.4) {
    const s = new Sim({ mode: 'catch', size, coach, lead: 14 });
    while (!s.result && s.phase === 'wait' && s.t < 25) s.step(1 / 30, { power: s.log.start != null || s.lift <= st ? 0.95 : 0 });
    if (s.phase === 'caught' && s.D < -1.5) good.push(st);
  }
  return good.length ? [good[0], good[good.length - 1]] : null;
}
