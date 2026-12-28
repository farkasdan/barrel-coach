// The breaking wave, as one continuous sheet.
//
// Wave frame:  u = metres shoreward of the crest,  y = up,
//              x = metres BEHIND the curl (x<0: open shoulder ahead, x>0: inside the barrel).
// A cross-section is walked by p in 0..1:
//   0.0-0.3 flat water in front -> trough | 0.3-0.7 up the wall, over the ceiling, to the lip tip
//   0.7-1.0 back along the top of the lip, over the crest and down the back.
export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const sech2 = v => { if (v > 12 || v < -12) return 0; const c = 1 / Math.cosh(v); return c * c; };
const DEG = Math.PI / 180;

export const SIZES = {
  small:  { name: 'Head high',        H: 2.5, c: 5.4, peel: 5.8 },
  medium: { name: 'Overhead',         H: 3.1, c: 6.0, peel: 6.6 },
  large:  { name: 'Double overhead',  H: 4.0, c: 6.8, peel: 7.6 },
};
export const EDGE = 60;

export class Wave {
  constructor(size) {
    Object.assign(this, size);
    this.a = 0.56 * this.H; this.b = 0.47 * this.H;
    this.uc = 0.6 * this.a; this.yc = 0.435 * this.H; // the trough is sucked below sea level
    this.grow = 1;       // 0 deep-water swell .. 1 standing up on the reef
    this.tubeLen = 9;    // how far behind the curl the barrel stays open
    this.t = 0;
  }
  // Quantities that depend only on x; computed once per mesh column.
  column(x, o = {}) {
    const { H } = this;
    o.x = x;
    o.sig = smooth(-34, -9, x);
    o.m = smooth(-9, -1.5, x);                  // swell -> hollow
    o.tau = clamp((x + 2) / 5);                 // lip throw: 0 at x=-2, lands at x=3
    o.kap = smooth(this.tubeLen, this.tubeLen + 6, x); // collapsed to whitewater
    o.amp = H * (0.32 + 0.43 * this.grow + 0.25 * o.sig);
    o.wf = lerp(5.2, 2.35, o.sig) * H / 3;
    o.wb = 2.3 * H;
    o.end = lerp(115, -55, o.tau * (2 - o.tau) * 0.4 + o.tau * 0.6) * DEG;
    // No two metres of the barrel are alike: it breathes, and the lip line wanders.
    const br = Math.sin(x * 0.55 + this.t * 1.4) * 0.6 + Math.sin(x * 1.27 - this.t * 0.9 + 2) * 0.4;
    o.a = this.a * (1 + 0.05 * br); o.b = this.b * (1 + 0.025 * Math.sin(x * 0.8 + this.t * 1.1 + 1));
    o.lift = o.b - this.b; o.amp *= 1 - 0.45 * smooth(-42, -95, x);  // the shoulder tapers into the channel
    return o;
  }
  point(p, c, out) {
    const { H, uc, yc } = this;
    let uA, yA, uB, yB, uC, yC;
    const uF = c.wf * 3;
    if (p < 0.3) {
      const k = 1 - p / 0.3, k2 = k * k;
      uA = uF + (EDGE - uF) * k2; yA = c.amp * sech2(uA / c.wf);
      uB = uc + (EDGE - uc) * k2; yB = (yc - this.b) * (1 - smooth(0, 0.35, k));
      uC = 4 + (EDGE - 4) * k2; yC = 0.5 * H * sech2(uC / 3);
    } else if (p < 0.7) {
      const k = (p - 0.3) / 0.4;
      uA = uF * (1 - k); yA = c.amp * sech2(uA / c.wf);
      const f = 270 * DEG + (c.end - 270 * DEG) * k;
      uB = uc + c.a * Math.cos(f); yB = yc + c.lift + c.b * Math.sin(f);
      uC = 4 * (1 - k); yC = 0.5 * H * sech2(uC / 3);
    } else {
      const k = (p - 0.7) / 0.3;
      const uk = -EDGE * k * k; uA = uk; yA = c.amp * sech2(uA / c.wb);
      const top = 118 * DEG, K = 0.42;
      const thick = 0.13 * H;
      if (k < K) {                             // top of the lip, tip -> crest
        const j = k / K, f = c.end + (top - c.end) * j, th = thick * Math.sqrt(j);
        uB = uc + (c.a + th) * Math.cos(f); yB = yc + c.lift + (c.b + th) * Math.sin(f);
      } else {                                 // down the back
        const j = (k - K) / (1 - K);
        const u0 = uc + (c.a + thick) * Math.cos(top), y0 = yc + c.lift + (c.b + thick) * Math.sin(top);
        uB = u0 + (-EDGE - u0) * j * j; yB = y0 * sech2((uB - u0) / c.wb);
      }
      uC = uk; yC = 0.5 * H * sech2(uC / 6);
    }
    let u = lerp(uA, uB, c.m), y = lerp(yA, yB, c.m);
    if (c.kap > 0) { u = lerp(u, uC, c.kap); y = lerp(y, yC, c.kap); }
    // the smaller wave of the set, out in front
    if (u > 15) y += 0.3 * H * sech2((u - 38) / 5.5) * this.grow;
    out.u = u; out.y = y;
    return out;
  }
  // Lowest-in-the-sheet surface crossing at u: the water a surfer at u is on.
  at(u, x, out = {}) {
    const c = this.column(x, this._c || (this._c = {})), q = this._q || (this._q = {});
    let pu = 1e9, pp = 0;
    const N = 64;
    for (let i = 0; i <= N; i++) {
      const p = i / N; this.point(p, c, q);
      if (q.u <= u && pu > u) {
        let lo = pp, hi = p;
        for (let j = 0; j < 14; j++) { const mid = (lo + hi) / 2; this.point(mid, c, q); if (q.u <= u) hi = mid; else lo = mid; }
        return this.atP((lo + hi) / 2, x, out);
      }
      pu = q.u; pp = p;
    }
    return this.atP(1, x, out);
  }
  // Point, slope and air-side normal at sheet parameter p.
  atP(p, x, out = {}) {
    const c = this.column(x, this._c2 || (this._c2 = {})), q = {}, e = 0.004;
    this.point(clamp(p - e), c, q); const u0 = q.u, y0 = q.y;
    this.point(clamp(p + e), c, q); const du = q.u - u0, dy = q.y - y0, l = Math.hypot(du, dy) || 1;
    this.point(p, c, q);
    out.p = p; out.u = q.u; out.y = q.y;
    out.nu = dy / l; out.ny = -du / l;          // air is on the left walking offshore
    out.slope = du ? dy / du : 0;
    return out;
  }
  // How much a point on the sheet is 'wave face' (ribbed, taut) rather than open water.
  faceAt(p, sig, y) { return clamp((p - .29) / .04) * clamp((.86 - p) / .1) * (.6 + .4 * sig) * clamp(y / this.H * 2 + .3); }
  // 0 at the centre of the barrel, 1 at the water. Only meaningful where the lip is over you.
  ellipse(u, y) { return Math.hypot((u - this.uc) / this.a, (y - this.yc) / this.b); }
  covered(x) { return smooth(0.6, 2.4, x) * (1 - smooth(this.tubeLen, this.tubeLen + 3, x)); }
}
