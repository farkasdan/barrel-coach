// Turns tracked hands and head into surfing. No rendering, no DOM: tested in Node.
import { clamp } from './wave.js';

// One hand. Pinch to plant it in the water, pull it back to move, let go to recover.
export class Stroke {
  constructor() { this.v = [0, 0, 0]; this.last = null; this.pin = false; this.wet = false; this.pull = 0; }
  lost() { this.last = null; this.pin = false; this.wet = false; this.pull = 0; this.v = [0, 0, 0]; }
  // p: hand position, gap: thumb to index distance in metres, head: head velocity, f: paddling direction on the ground [x, z].
  // Returns 'in' when a stroke bites the water, 'out' when it ends, else null.
  update(dt, p, gap, head, f) {
    this.pin = this.pin ? gap < .038 : gap < .022;       // two thresholds, so tracking noise can't chatter
    if (this.last) {
      const raw = [0, 1, 2].map(k => (p[k] - this.last[k]) / dt - head[k]), k = 1 - Math.exp(-dt / .045);
      if (Math.hypot(...raw) < 8) for (let i = 0; i < 3; i++) this.v[i] += (raw[i] - this.v[i]) * k;
    }
    this.last = [p[0], p[1], p[2]];
    // Back toward the hip counts most; a pull that goes down on the way still counts.
    const back = -(this.v[0] * f[0] + this.v[2] * f[1]); this.pull = this.pin ? Math.max(0, back * .95 + Math.max(0, -this.v[1]) * .3) : 0;
    const was = this.wet; this.wet = this.pin && (this.wet ? this.pull > .04 : this.pull > .16);
    return this.wet && !was ? 'in' : was && !this.wet ? 'out' : null;
  }
  get speed() { return Math.hypot(...this.v); }
}
// Paddling power 0..1.3 from both hands. Builds fast, glides between strokes.
export function strokePower(power, dt, hands) {
  let sum = 0; for (const h of hands) if (h.wet) sum += Math.min(h.pull, 2.2);
  const target = clamp(sum / .62, 0, 1.3); return power + (target - power) * (1 - Math.exp(-dt / (target > power ? .22 : .75)));
}
// Standing up without leaving your seat: both hands pinched and held still for a moment. Paddling pinches move, so they never trigger it.
export class PopUp { constructor() { this.t = 0; } update(dt, a, b) { this.t = a.pin && b.pin && a.speed < .35 && b.speed < .35 ? this.t + dt : 0; return this.t > .16; } }

// Head tilt in radians, + = toward your right as you travel. right/up: the headset's own axes; travel: heading on the ground [x, z].
export function tilt(right, up, travel) {
  const roll = Math.atan2(-right[1], Math.max(.2, up[1]));
  const fx = right[2], fz = -right[0], l = Math.hypot(fx, fz) || 1;       // where the face points, level with the ground
  return roll * (fx * travel[0] + fz * travel[1]) / l;             // looking back, your right is the board's left
}
const dead = (v, d) => Math.sign(v) * Math.max(0, Math.abs(v) - d) / (1 - d);
// Steering -1..1, + = to your right. About 20 degrees of tilt is a full turn; shifting your body sideways adds to it.
export const steer = (roll, side) => clamp(dead(clamp(roll / .36, -1.2, 1.2), .09) + dead(clamp(side / .24, -1.2, 1.2), .15) * .8, -1, 1);
