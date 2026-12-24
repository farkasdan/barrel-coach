// All sound is synthesised: ocean wash, the approaching roar, the hollow of the tube, strokes, cues.
export class Sound {
  start() {
    if (this.ctx) return this.ctx.resume();
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const b = this.buf = C.createBuffer(1, C.sampleRate * 4, C.sampleRate), d = b.getChannelData(0); let l = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; l = l * .97 + w * .03; d[i] = w * .35 + l * 3; }
    this.master = C.createGain(); this.master.gain.value = .55; this.master.connect(C.destination);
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
  tone(f, len = .16, g = .16) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, o = C.createOscillator(), G = C.createGain(); o.type = 'sine'; o.frequency.value = f;
    G.gain.setValueAtTime(0, t); G.gain.linearRampToValueAtTime(g, t + .01); G.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(G).connect(this.master); o.start(t); o.stop(t + len);
  }
  say(text) { try { const s = window.speechSynthesis; if (!s) return; s.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.2; u.lang = 'en-US'; s.speak(u); } catch { } }
  update(sim) {
    if (!sim) { this.set('wash', .10); this.set('roar', 0); this.set('tube', 0); this.set('hiss', 0); return; }
    const near = Math.exp(-Math.abs(sim.D) / 14), wv = Math.exp(-Math.abs(sim.u) / 16), cov = sim.wave.covered(sim.D);
    this.set('roar', .15 + .9 * near + .25 * wv, 180 + 260 * near); this.set('tube', cov * .8, 360 + 40 * Math.max(0, Math.min(10, sim.D))); this.set('hiss', .02 + near * .07 + (sim.phase === 'ride' ? .03 : 0)); this.set('wash', .10 * (1 - cov * .6));
  }
}
