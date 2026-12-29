import { LINES, MP3 } from './voice-data.js';
// All sound is synthesised: ocean wash, the approaching roar, the hollow of the tube, strokes, cues.
const clamp1 = v => Math.max(-1, Math.min(1, v));
export class Sound {
  start() {
    if (this.ctx) return this.ctx.resume();
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const b = this.buf = C.createBuffer(1, C.sampleRate * 4, C.sampleRate), d = b.getChannelData(0); let l = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; l = l * .97 + w * .03; d[i] = w * .35 + l * 3; }
    this.master = C.createGain(); this.master.gain.value = .55; this.master.connect(C.destination);
    const raw = atob(MP3), u8 = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
    C.decodeAudioData(u8.buffer, a => { this.voice = a; }, () => { });
    this.wash = this.loop('lowpass', 700, .10); this.roar = this.loop('lowpass', 220, 0); this.tube = this.loop('bandpass', 420, 0, 1.6); this.hiss = this.loop('highpass', 2600, 0);
  }
  loop(type, f, g, Q = .7) {
    const C = this.ctx, s = C.createBufferSource(), F = C.createBiquadFilter(), G = C.createGain();
    s.buffer = this.buf; s.loop = true; F.type = type; F.frequency.value = f; F.Q.value = Q; G.gain.value = g;
    s.connect(F).connect(G).connect(this.master); s.start(0, Math.random() * 3); return { F, G };
  }
  set(n, g, f) { if (!this.ctx) return; const t = this.ctx.currentTime; this[n].G.gain.setTargetAtTime(g, t, .12); if (f) this[n].F.frequency.setTargetAtTime(f, t, .12); }
  burst(f, g, len, type = 'bandpass') {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, s = C.createBufferSource(), F = C.createBiquadFilter(), G = C.createGain();
    s.buffer = this.buf; F.type = type; F.frequency.setValueAtTime(f, t); F.frequency.exponentialRampToValueAtTime(f * .4, t + len);
    G.gain.setValueAtTime(0, t); G.gain.linearRampToValueAtTime(g, t + .04); G.gain.exponentialRampToValueAtTime(.001, t + len);
    s.connect(F).connect(G).connect(this.master); s.start(t, Math.random() * 3, len + .1);
  }
  // A hand slipping into the water: a soft swish and a few small bubbles. pan -1..1, k = how hard you pull.
  paddle(pan = 0, k = .6) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, P = C.createStereoPanner(), R = Math.random; P.pan.value = clamp1(pan) * .6; P.connect(this.master); k = Math.max(.3, Math.min(1.3, k));
    const swish = (at, f0, f1, g, up, len, Q) => { const s = C.createBufferSource(), F = C.createBiquadFilter(), G = C.createGain(); s.buffer = this.buf; F.type = 'bandpass'; F.Q.value = Q; F.frequency.setValueAtTime(f0, at); F.frequency.exponentialRampToValueAtTime(f1, at + len);
      G.gain.setValueAtTime(0, at); G.gain.linearRampToValueAtTime(g * k, at + up); G.gain.exponentialRampToValueAtTime(.0008, at + len); s.connect(F).connect(G).connect(P); s.start(at, R() * 3, len + .05); };
    const v = .85 + R() * .3; swish(t, 1500 * v, 700 * v, .15, .012, .13, .8); swish(t + .03, 520 * v, 260 * v, .34, .11, .55, .9); swish(t + .06, 1900 * v, 900 * v, .07, .10, .42, .6);
    for (let i = 0; i < 4; i++) { const o = C.createOscillator(), G = C.createGain(), a = t + .05 + R() * .32, f = 320 + R() * 520; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(f * (1.5 + R() * .6), a + .05);
      G.gain.setValueAtTime(0, a); G.gain.linearRampToValueAtTime(.030 * k, a + .006); G.gain.exponentialRampToValueAtTime(.0005, a + .06); o.connect(G).connect(P); o.start(a); o.stop(a + .08); }
  }
  tone(f, len = .16, g = .16) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, o = C.createOscillator(), G = C.createGain(); o.type = 'sine'; o.frequency.value = f;
    G.gain.setValueAtTime(0, t); G.gain.linearRampToValueAtTime(g, t + .01); G.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(G).connect(this.master); o.start(t); o.stop(t + len);
  }
  get talking() { return !!this.line && this.ctx.currentTime < this.line.end; }
  // Plays a coach line. Urgent lines cut in; others wait their turn (false: ask again later). `after`: queue behind the current line.
  say(key, urgent, after = 0) {
    if (!this.voice || !LINES[key] || (this.talking && !urgent && !after)) return false;
    const C = this.ctx, v = LINES[key], n = this.turn = this.turn || {}, [t0, len, text] = v[n[key] = ((n[key] ?? -1) + 1) % v.length];
    if (!after) this.hush();
    const start = after && this.line ? Math.max(C.currentTime, this.line.end) + after : C.currentTime + .02, s = C.createBufferSource(), G = C.createGain();
    s.buffer = this.voice; G.gain.value = 2.1; s.connect(G).connect(C.destination); s.start(start, Math.max(0, t0 - .02), len + .1);
    const duck = this.master.gain; duck.setTargetAtTime(.3, start, .08); duck.setTargetAtTime(.55, start + len, .3);
    this.src = [...(this.src || []), s]; if (after && this.line) this.queued = { key, text, start, len, end: start + len }; else this.line = { key, text, start, len, end: start + len };
    return len;
  }
  hush() { if (!this.ctx) return; for (const s of this.src || []) try { s.stop(); } catch { } this.src = []; this.line = this.queued = null; this.master.gain.cancelScheduledValues(0); this.master.gain.setTargetAtTime(.55, this.ctx.currentTime, .1); }
  // The sentence being spoken right now, for on-screen captions.
  caption() {
    const l = this.line; if (!l || !this.talking) return '';
    const parts = l.text.match(/[^.!?]+[.!?]+/g) || [l.text]; let at = Math.max(0, (this.ctx.currentTime - l.start) / l.len) * l.text.length;
    for (const q of parts) if ((at -= q.length) < 0) return q.trim();
    return parts.at(-1).trim();
  }
  update(sim, wind = 0) {
    if (!sim) { this.set('wash', .10 + wind * .10, 700 + wind * 500); this.set('roar', 0); this.set('tube', 0); this.set('hiss', wind * .02); return; }
    const near = Math.exp(-Math.abs(sim.D) / 14), wv = Math.exp(-Math.abs(sim.u) / 16), cov = sim.wave.covered(sim.D);
    this.set('roar', .15 + .9 * near + .25 * wv, 180 + 260 * near); this.set('tube', cov * .8, 360 + 40 * Math.max(0, Math.min(10, sim.D))); this.set('hiss', .02 + near * .07 + (sim.phase === 'ride' ? .03 : 0) + wind * .02 * (1 - cov)); this.set('wash', (.10 + wind * .10) * (1 - cov * .6));
  }
}
