// Decides what the coach says, and how much. Guidance fades as you succeed and returns if you struggle.
//   0 talks you through everything   1 key moments only   2 speaks up only when something is off   3 quiet
export const LEVELS = ['Talking you through everything', 'Key moments only', 'Only when something is off', 'Quiet. You have got this'];
export const level = xp => xp < 2 ? 0 : xp < 4 ? 1 : xp < 7 ? 2 : 3;
export const learn = (xp, ok) => ok ? Math.min(9, xp + 1) : Math.max(0, xp - (xp >= 4 ? 1 : .5));

// c: { catchLv, tubeLv, xr, lying, power, win } -> { text, tone, voice, meter }
export function cueFor(s, c) {
  const none = { text: '', tone: '' };
  const upTo = (max, lv, text, tone, voice) => lv <= max ? { text, tone, voice } : null; // still given at levels 0..max
  if (s.phase === 'wait') {
    const lv = c.catchLv, hi = c.win ? c.win[1] : 4, idle = c.power < .45;
    let q;
    if (s.lift > hi + 4) q = upTo(0, lv, 'Look back at the wave', '', 'look');
    else if (s.lift > Math.min(hi, 3.8)) q = upTo(0, lv, 'Wait for it', '', 'wait');
    else if (s.lift > .3) q = idle ? upTo(s.lift < 2 ? 2 : 1, lv, c.xr ? 'Paddle! Pinch and pull' : 'Paddle!', 'go', 'paddle') : upTo(0, lv, 'Long strokes', 'good', 'long');
    else q = upTo(idle ? 2 : 1, lv, 'Dig! Two more!', 'go', 'dig');
    return { ...(q || none), meter: lv <= 1 ? 'wave' : null };
  }
  if (s.phase === 'caught') return upTo(s.t - s.log.caughtT > .9 ? 2 : 1, c.catchLv, !c.xr ? 'Up! Press Enter' : c.lying ? 'Up! Get to your feet' : 'Up! Pinch both hands', 'go', 'up') || none;
  if (s.phase === 'ride') {
    if (s.mode === 'catch') return upTo(0, c.catchLv, 'Stay low', '', 'low') || none;
    const lv = c.tubeLv, left = s.sectionT - s.rideT; let q;
    if (s.clip > .15) q = upTo(2, lv, 'Crouch!', 'go', 'crouch');
    else if (left < 3) q = upTo(s.D > 2.5 ? 2 : 1, lv, 'Drive for the exit!', 'go', 'exit');
    else if (s.rideT < 1.1) q = upTo(0, lv, 'Stay low', '', 'low');
    else if (s.D > 6.3) q = upTo(2, lv, c.xr ? 'Too deep. Lean forward' : 'Too deep. Speed up', 'go', 'deep');
    else if (s.L > .85) q = upTo(2, lv, c.xr ? 'Too high. Tilt off the wall' : 'Too high. Steer off the wall', 'go', 'high');
    else if (s.L < .08) q = upTo(2, lv, c.xr ? 'Too low. Tilt to the wall' : 'Too low. Steer to the wall', 'go', 'bottom');
    else if (s.D < .8) q = upTo(s.D < -4 && s.rideT > 3 ? 2 : 1, lv, c.xr ? 'Stall: reach for the wall' : 'Stall: hold S', 'go', 'stall');
    else if (s.D < 1.6) q = upTo(0, lv, 'Here it comes', 'good', 'coming');
    else q = upTo(0, lv, 'Hold it there', 'good', 'hold');
    return { ...(q || none), meter: lv <= 1 ? 'depth' : null };
  }
  return none;
}
export function debrief(r, mode) {
  const L = r.log;
  if (r.kind === 'miss') return L.start == null ? 'r_nostart' : L.speed < 1.55 ? (L.start < 1.6 ? 'r_late' : 'r_weak') : 'r_eased';
  if (r.kind === 'late') return 'r_feet';
  if (r.kind === 'win') return mode === 'catch' ? 'r_caught' : r.tubeT > 5 ? 'r_huge' : 'r_win';
  return 'r_' + r.kind;
}
