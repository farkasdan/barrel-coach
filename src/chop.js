// Surface conditions. The bumps are real displaced water: the same sum of waves moves the sea, the wave face and the board.
export const SURFACES = {
  glassy:   { name: 'Buttery smooth', chop: 0,    swell: .8, rough: .10, wind: 0,   bump: 0,   crumble: .35, feather: 1 },
  textured: { name: 'Light texture',  chop: .55,  swell: 1,  rough: .80, wind: .12, bump: .3,  crumble: .9,  feather: .4 },
  choppy:   { name: 'Onshore choppy', chop: 1.75, swell: 1.25, rough: 1.3, wind: 1, bump: 1,   crumble: 1.9, feather: 0 },
};
// [cycles down the line, cycles toward shore] per 64 m (whole numbers, so the pattern tiles), height in metres
const T = [[0, 2, .085], [1, 3, .055], [3, 9, .055], [-5, 12, .045], [8, 14, .035], [-13, 19, .022], [17, 26, .014], [-9, 33, .012]];
const NSWELL = 2, Q = 2 * Math.PI / 1000, MEAN = 1.394, SHARP = 1.2;
export const WAVES = T.map(([n, m, a], i) => { const kx = n * Math.PI / 32, kz = m * Math.PI / 32; return { kx, kz, a, w: Math.round(Math.sqrt(9.8 * Math.hypot(kx, kz)) / Q) * Q, ph: i * 1.7, swell: i < NSWELL }; });

// Height and slope at (d down the line, s shoreward). `face` 0 on open water .. 1 on the wave face.
export function chopAt(surf, d, s, t, face, out = {}) {
  let h = 0, hd = 0, hs = 0;
  for (const W of WAVES) {
    const f = W.kx * d + W.kz * s - W.w * t + W.ph, a = W.a * (W.swell ? surf.swell * (1 - face) : surf.chop * (1 - .40 * face)); if (!a) continue;
    const e = W.swell ? 0 : Math.exp(SHARP * Math.sin(f)) / 1.9, g = W.swell ? a * Math.cos(f) : a * SHARP * Math.cos(f) * e;
    h += W.swell ? a * Math.sin(f) : a * (e - MEAN / 1.9); hd += g * W.kx; hs += g * W.kz;
  }
  out.h = h; out.hd = hd; out.hs = hs; return out;
}
const n = v => v.toFixed(6);
export const CHOP_GLSL = `uniform float uChop, uSwell;
vec3 chop(vec2 q, float t, float face, float dist){ vec3 r = vec3(0.); float f, e, a, g; float nearS = exp(-dist*.006), nearC = exp(-dist*.022);
${WAVES.map(W => `f = ${n(W.kx)}*q.x + ${n(W.kz)}*q.y - ${n(W.w)}*t + ${n(W.ph)}; ` + (W.swell
  ? `a = ${n(W.a)}*uSwell*(1.-face)*nearS; g = a*cos(f); r += vec3(a*sin(f), g*${n(W.kx)}, g*${n(W.kz)});`
  : `a = ${n(W.a)}*uChop*(1.-.40*face)*nearC; e = exp(${SHARP}*sin(f))/1.9; g = a*${SHARP}*cos(f)*e; r += vec3(a*(e-${n(MEAN / 1.9)}), g*${n(W.kx)}, g*${n(W.kz)});`)).join('\n')}
return r; }`;
