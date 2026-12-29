import * as THREE from 'three';
import { MODES } from './sim.js';
import { SIZES } from './wave.js';
import { LEVELS } from './coach.js';
import { SURFACES } from './chop.js';
const F = '"SF Pro Rounded", ui-rounded, system-ui, -apple-system, "Segoe UI", sans-serif';
const INK = '#0b2b36', SUN = '#ff5a2b', FOAM = '#fff6ea', SEA = '#0d6f78';

class Board2D {
  constructor(w, h, metres, order) {
    this.cv = document.createElement('canvas'); this.cv.width = w; this.cv.height = h; this.g = this.cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * h / w), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.mesh.renderOrder = order; this.mesh.visible = false; this.hits = [];
  }
  rr(x, y, w, h, r, fill) { const g = this.g; g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); }
  text(s, x, y, size, color = INK, weight = 600, align = 'left', max) { const g = this.g; g.font = `${weight} ${size}px ${F}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y, max); }
  wrap(s, x, y, size, width, color, weight = 500) {
    const g = this.g; g.font = `${weight} ${size}px ${F}`; let line = '';
    for (const w of s.split(' ')) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > width && line) { this.text(line, x, y, size, color, weight); y += size * 1.35; line = w; } else line = t; }
    this.text(line, x, y, size, color, weight); return y + size * 1.35;
  }
  button(id, label, x, y, w, h, on, primary) {
    this.rr(x, y, w, h, 22, primary ? SUN : on ? INK : '#d5e6e2');
    this.text(label, x + w / 2, y + h / 2 + (primary ? 13 : 10), primary ? 38 : 28, primary || on ? FOAM : INK, primary ? 800 : 650, 'center', w - 24);
    this.hits.push({ id, x, y, w, h });
  }
  hit(uv) { const x = uv.x * this.cv.width, y = (1 - uv.y) * this.cv.height; return this.hits.find(b => x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6)?.id; }
  begin() { this.g.clearRect(0, 0, this.cv.width, this.cv.height); this.hits = []; }
  end() { this.tex.needsUpdate = true; }
}
const HOW = {
  catch: 'A wave comes from behind your shoulder. Turn to read it, paddle at the right moment, feel it pick you up, get to your feet.',
  tube: 'You start on the wave, just ahead of the lip. Stall to let it cover you, hold your line, then drive out.',
  full: 'Everything together: read it, catch it, pull in, come out.',
};
export class Panel extends Board2D {
  constructor() { super(1200, 840, 1.55, 50); }
  menu(o, best, lv) {
    this.begin(); this.rr(0, 0, 1200, 840, 48, FOAM);
    this.text('Tube Trainer', 60, 100, 58, INK, 800);
    if (best) this.text(`Longest tube ${best.toFixed(1)} s`, 1140, 96, 28, SEA, 650, 'right');
    const row = (y, label, key, items) => { this.text(label, 60, y + 46, 28, SEA, 650); const w = (890 - 16 * (items.length - 1)) / items.length; items.forEach(([v, l], i) => this.button(`${key}:${v}`, l, 250 + i * (w + 16), y, w, 74, o[key] === v)); };
    row(136, 'Train', 'mode', Object.entries(MODES));
    this.wrap(HOW[o.mode], 250, 246, 26, 880, INK);
    row(300, 'Wave', 'size', Object.entries(SIZES).map(([k, v]) => [k, v.name]));
    row(388, 'Surface', 'surface', Object.entries(SURFACES).map(([k, v]) => [k, v.name]));
    row(476, 'Breaks', 'side', [['right', 'Right'], ['left', 'Left']]);
    row(564, 'Coaching', 'coach', [['auto', 'Fades as you learn'], ['full', 'Always full'], ['off', 'Off, real pace']]);
    if (o.xr) { if (!(o.coach === 'auto' && lv > 0)) this.text('Look at a button and pinch.', 60, 738, 24, SEA, 550); this.text('Paddle: pinch and pull. Stand: hold both pinches.', 60, 788, 24, INK, 620, 'left', 660); this.text('Steer: tilt your head and body.', 60, 820, 24, INK, 620, 'left', 660); }
    else this.text('Click or tap a button.', 60, 806, 24, SEA, 550);
    if (o.coach === 'auto') { this.text(`Now: ${LEVELS[lv]}`, 250, 672, 26, SEA, 600); if (lv > 0) this.button('reset', 'Start coaching over', 60, 704, 330, 66); }
    this.button('go', 'Paddle out', 740, 698, 400, 104, false, true); this.end();
  }
  result(r, best, win) {
    this.begin(); this.rr(0, 0, 1200, 840, 48, r.kind === 'win' ? '#ffe3b8' : FOAM);
    this.text(r.title, 60, 120, 60, INK, 800, 'left', 1080);
    let y = this.wrap(r.tip, 60, 190, 34, 1060, INK) + 14; const L = r.log, out = [];
    if (!L.skip && L.start != null) {
      out.push(['Started paddling', `${L.start.toFixed(1)} s before lift`]);
      if (L.speed != null) out.push(['Speed when it reached you', `${L.speed.toFixed(1)} m/s`]);
      if (L.popDelay != null) out.push(['Catch to feet', `${L.popDelay.toFixed(1)} s`]);
    }
    if (r.tubeT > 0) out.push(['Time in the tube', `${r.tubeT.toFixed(1)} s`], ['Deepest', `${r.maxDepth.toFixed(1)} m behind the lip`]);
    out.slice(0, 5).forEach(([a, b], i) => { this.text(a, 60, y + 40 + i * 54, 30, SEA, 550); this.text(b, 1140, y + 40 + i * 54, 32, INK, 750, 'right'); });
    y += 40 + out.length * 54;
    if (!L.skip && win && L.start != null && y < 585) {
      const X = s => 60 + 1080 * (1 - Math.min(s, 9) / 9), Y = 605;
      this.rr(60, Y, 1080, 22, 11, '#bcd6d3'); this.rr(X(win[1]), Y, X(win[0]) - X(win[1]), 22, 11, '#1c9c8a');
      this.g.beginPath(); this.g.arc(X(L.start), Y + 11, 20, 0, 7); this.g.fillStyle = SUN; this.g.fill();
      this.text('9 s before', 60, Y - 14, 22, SEA); this.text('go window', (X(win[0]) + X(win[1])) / 2, Y - 14, 22, '#14796b', 700, 'center'); this.text('wave lifts you', 1140, Y - 14, 22, SEA, 600, 'right');
    }
    this.button('menu', 'Change setup', 60, 682, 340, 100); this.button('go', 'Go again', 740, 672, 400, 110, false, true); this.end();
  }
}
export class Cue extends Board2D {
  constructor() { super(1100, 300, 1.15, 40); }
  show(text, tone, meter, caption) {
    if (caption) {
      if (caption === this.key) return; this.key = caption; this.mesh.visible = true; this.begin(); this.rr(20, 40, 1060, 190, 48, 'rgba(8,38,48,.84)');
      this.wrap(caption, 70, caption.length > 40 ? 118 : 152, 46, 970, FOAM, 650); return this.end();
    }
    const key = text + tone + (meter ? Math.round(meter.v * 150) : ''); if (key === this.key) return; this.key = key;
    this.mesh.visible = !!(text || meter); this.begin();
    if (text) {
      this.g.font = `800 74px ${F}`; const w = Math.min(1080, this.g.measureText(text).width + 90);
      this.rr(550 - w / 2, 20, w, 124, 62, tone === 'go' ? SUN : tone === 'good' ? '#0f7f72' : 'rgba(8,38,48,.78)'); this.text(text, 550, 107, 74, FOAM, 800, 'center', 1000);
    }
    if (meter) { // {v 0..1, a, b, l, r}
      this.rr(118, 170, 864, 124, 36, 'rgba(255,246,234,.82)'); this.rr(150, 196, 800, 26, 13, 'rgba(8,38,48,.72)'); this.rr(150 + 800 * meter.a, 196, 800 * (meter.b - meter.a), 26, 13, '#35d0b4');
      this.g.beginPath(); this.g.arc(150 + 800 * meter.v, 209, 24, 0, 7); this.g.fillStyle = FOAM; this.g.fill(); this.g.lineWidth = 8; this.g.strokeStyle = SUN; this.g.stroke();
      this.text(meter.l, 150, 274, 34, INK, 750); this.text(meter.r, 950, 274, 34, INK, 750, 'right');
    }
    this.end();
  }
}
