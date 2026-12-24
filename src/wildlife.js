// Dolphins that leap now and then, and a line of pelicans cruising past.
import * as THREE from 'three';
import { SKY, TONE } from './render.js';
import { clamp } from './wave.js';

class Mesher {
  constructor() { this.p = []; this.c = []; this.w = []; this.i = []; }
  v(x, y, z, c, w = 0) { this.p.push(x, y, z); this.c.push(...c); this.w.push(w); return this.p.length / 3 - 1; }
  // rings: [z, halfWidth, halfHeight, yOffset, topColour, bellyColour]
  loft(rings, m = 18, sub = 4) {
    const at = (k, j) => [k - 1, k, k + 1, k + 2].map(q => rings[clamp(q, 0, rings.length - 1)][j]);
    const cr = ([a, b, c, d], t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const base = this.p.length / 3; let n = 0;
    for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < sub + (k === rings.length - 2 ? 1 : 0); s++, n++) {
      const t = s / sub, z = cr(at(k, 0), t), rx = Math.max(.002, cr(at(k, 1), t)), ry = Math.max(.002, cr(at(k, 2), t)), yo = cr(at(k, 3), t), A = rings[k], B = rings[k + 1];
      for (let j = 0; j < m; j++) {
        const a = j / m * 6.2832, sy = Math.sin(a), f = clamp((sy + .45) / .5), mix = q => A[q].map((v, i) => v + (B[q][i] - v) * t), top = mix(4), bel = mix(5);
        this.v(Math.cos(a) * rx, yo + sy * ry, z, top.map((q, i) => bel[i] + (q - bel[i]) * f));
      }
    }
    for (let k = 0; k < n - 1; k++) for (let j = 0; j < m; j++) { const a = base + k * m + j, b = base + k * m + (j + 1) % m; this.i.push(a, b, a + m, b, b + m, a + m); }
  }
  // a thin fin or wing: f(s,t) -> [x, y, z, colour, weight]
  sheet(f, ns, nt) {
    const b = this.p.length / 3;
    for (let i = 0; i <= ns; i++) for (let j = 0; j <= nt; j++) { const [x, y, z, c, w] = f(i / ns, j / nt); this.v(x, y, z, c, w); }
    for (let i = 0; i < ns; i++) for (let j = 0; j < nt; j++) { const a = b + i * (nt + 1) + j; this.i.push(a, a + 1, a + nt + 1, a + 1, a + nt + 2, a + nt + 1); }
  }
  geo() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(this.w, 1)); g.setIndex(this.i); g.computeVertexNormals(); return g;
  }
}
const hex = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

function dolphinGeo() {
  const M = new Mesher(), T = hex('#46545f'), S = hex('#3c4852'), B = hex('#d3d6d4');
  M.loft([[-1.22, .012, .010, -.03, T, B], [-1.16, .034, .026, -.03, T, B], [-1.03, .046, .040, -.02, T, B], [-.96, .085, .095, .01, T, B], [-.84, .145, .165, .02, T, B], [-.60, .195, .215, .01, S, B],
    [-.25, .225, .245, 0, S, B], [.10, .200, .225, .01, S, B], [.45, .135, .165, .02, S, B], [.78, .068, .100, .03, T, T], [1.02, .032, .050, .03, T, T], [1.14, .012, .014, .03, T, T]], 20, 4);
  M.sheet((s, t) => { const c = .36 * (1 - s) ** .8, z = -.06 + s * .33 + s * s * .12 + (t - .3) * c; return [0, .20 + s * .27, z, T, 0]; }, 7, 5);
  for (const k of [-1, 1]) {
    M.sheet((s, t) => { const c = .19 * (1 - s) ** .6 + .01; return [k * (.15 + s * .24), -.10 - s * .17, -.62 + s * .22 + (t - .3) * c, S, 0]; }, 6, 4);
    M.sheet((s, t) => { const c = .20 * (1 - s) ** .7 + .012; return [k * s * .33, .03, 1.02 + s * .20 + s * s * .05 + (t - .4) * c, S, 0]; }, 7, 4);
  }
  return M.geo();
}
function pelicanGeo() {
  const M = new Mesher(), bill = hex('#b98f5c'), pouch = hex('#7d6a4d'), head = hex('#efe6cf'), nape = hex('#6d4a36'), body = hex('#6c665f'), under = hex('#4c443e'), dark = hex('#241f1d'), cov = hex('#a39b90');
  M.loft([[-.74, .008, .006, -.055, hex('#c96a3c'), bill], [-.68, .016, .012, -.05, bill, bill], [-.45, .022, .034, -.045, bill, pouch], [-.28, .030, .050, -.03, bill, pouch], [-.21, .055, .062, .01, head, head],
    [-.12, .058, .070, .02, head, nape], [-.02, .090, .115, -.02, nape, under], [.14, .125, .130, -.02, body, under], [.34, .105, .100, -.005, body, under], [.50, .060, .042, .01, body, under], [.66, .075, .008, .015, dark, dark]], 14, 3);
  for (const k of [-1, 1]) M.sheet((s, t) => {
    const chord = .30 * (1 - .45 * s) * (s > .93 ? 1 - (s - .93) * 9 : 1), finger = s > .68 && t > .75 ? (Math.sin(s * 120) > 0 ? -.05 : .03) : 0;
    const lead = -.02 - .15 * Math.sin(Math.min(1, s * 2.2) * Math.PI / 2) + Math.max(0, s - .42) * .40, c = t > .62 || s > .62 ? dark : t < .35 ? body : cov;
    return [k * (.06 + s * 1.02), .06 + Math.sin(t * Math.PI) * .022 * (1 - s), lead + t * chord + finger, c, k * s];
  }, 26, 6);
  return M.geo();
}

const skin = (shared, vertex, wet) => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: { ...shared, uA: { value: 0 }, uB: { value: 0 }, uFl: { value: 0 } },
  vertexShader: `attribute vec3 aC; attribute float aW; uniform float uA, uB, uFl; varying vec3 vC, vN, vW, vL;
    void main(){ vec3 p = position, n = normal; ${vertex}
      vL = position; vC = aC; vN = normalize(mat3(modelMatrix)*n); vec4 w = modelMatrix*vec4(p,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `${SKY} varying vec3 vC, vN, vW, vL;
    void main(){ vec3 V = normalize(cameraPosition - vW), N = normalize(vN); if (dot(N,V) < 0.) N = -N;
      vec3 c = vC * (.58 + .28*N.y + .95*max(dot(N,uSun),0.)); c += vC * vec3(.05,.16,.17) * max(-N.y,0.);
      ${wet ? `float e = length(vec2(vL.z+.86, (vL.y-.015)*1.2)); c *= smoothstep(.012,.024,e);
      c = mix(c, sky(reflect(-V,N)), .05 + .55*pow(1.-max(dot(N,V),0.),4.)); c += vec3(1.,.85,.65)*pow(max(dot(N,normalize(uSun+V)),0.),70.)*.9;` : ''}
      float d = distance(cameraPosition, vW); vec3 v = -V; c = mix(c, sky(normalize(vec3(v.x,max(v.y,.015),v.z))), 1.-exp(-pow(d*.0022,1.3)));
      gl_FragColor = vec4(c,1.); ${TONE} }`,
});
const BEND = `p.y -= uB*p.z*p.z*.32; float tw = max(p.z,0.); p.y += sin(uA)*tw*tw*.16; n = normalize(n + vec3(0.,0.,1.)*n.y*(.64*uB*p.z));`;
const FLAP = `float s = abs(aW), sg = sign(aW); if (s > 0.) { float b = (uFl*sin(uA - s*1.1) + .10)*s*(.55+.6*s), len = p.x*sg; p.y += len*b - .10*s*s; p.x -= sg*len*b*b*.4; n = normalize(n - vec3(sg*b*1.4,0.,0.)); }`;
const R = (a, b) => a + Math.random() * (b - a), EUL = new THREE.Euler(0, 0, 0, 'YXZ');

export class Wildlife {
  constructor(scene, world, sound) {
    this.world = world; this.sound = sound; this.next = 5; const dg = dolphinGeo(), pg = pelicanGeo();
    const add = (g, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; scene.add(o); return o; };
    this.dolphins = Array.from({ length: 3 }, () => { const m = add(dg, skin(world.shared, BEND, true)); m.visible = false; return { m, t: -99 }; });
    this.birds = Array.from({ length: 6 }, (_, i) => ({ m: add(pg, skin(world.shared, FLAP, false)), i }));
    this.flock = null;
  }
  reset() { this.flock = null; for (const d of this.dolphins) { d.t = -99; d.m.visible = false; } this.next = R(3.5, 6); }
  leap(at, sim) { // `at` = the surfer, in world coordinates
    const sg = this.world.sign, riding = sim && sim.phase === 'ride', vx = -sg * (sim ? (riding ? sim.wave.c : 2.4) : 1.2), vz = -(riding ? sim.wave.peel * .55 : 3.4);
    const x = at.x - sg * R(8, 13), z = at.z - R(10, 16) - (riding ? 9 : 0), n = Math.random() < .6 ? 3 : 2;
    this.dolphins.forEach((d, i) => { if (i < n) Object.assign(d, { t: -i * R(.28, .5), hops: 2, x: x - sg * i * R(1.1, 1.9), z: z + i * R(.8, 2.2), vx, vz, vy: R(5.0, 6.1), size: R(.92, 1.08), out: false }); });
  }
  update(dt, now, at, sim) {
    this.next -= dt; if (this.next <= 0) { this.leap(at, sim); this.next = R(12, 22); }
    const G = 9.8, y0 = -1.15;
    for (const d of this.dolphins) {
      if (d.t < -50) continue; d.t += dt; if (d.t < 0) continue;
      const air = 2 * d.vy / G, y = y0 + d.vy * d.t - .5 * G * d.t * d.t, vy = d.vy - G * d.t; d.x += d.vx * dt; d.z += d.vz * dt;
      if (y > -.1 !== d.out && d.t < air) {
        d.out = y > -.1; this.sound.burst(1100, .07, .6);
        for (let i = 0; i < 34; i++) this.world.drop(d.x + R(-.4, .4), .05, d.z + R(-.6, .6), d.vx * .4 + R(-1, 1), R(.8, d.out ? 3 : 4), d.vz * .4 + R(-1, 1), R(.03, .10), R(.5, .95));
      }
      if (d.t >= air) { d.m.visible = false; if (--d.hops > 0) { d.t = -R(.7, 1.1); d.x += d.vx * .8; d.z += d.vz * .8; } else d.t = -99; continue; }
      d.m.visible = y > y0 + .15; d.m.position.set(d.x, y, d.z); d.m.scale.setScalar(d.size);
      EUL.set(Math.atan2(vy, Math.hypot(d.vx, d.vz) + 2.2), Math.atan2(-d.vx, -d.vz), 0); d.m.quaternion.setFromEuler(EUL);
      const u = d.m.material.uniforms; u.uB.value = .55 - .25 * Math.abs(vy) / d.vy; u.uA.value = d.t * 9;
    }
    // Pelicans: a loose line that glides, then ripples through a few wingbeats one after another.
    const sg = this.world.sign; let f = this.flock;
    if (!f || f.z < at.z - 230 || f.z > at.z + 120 || Math.abs(f.x - at.x) > 320)
      f = this.flock = { x: at.x - sg * R(16, 34), z: at.z + (f ? R(25, 60) : -R(12, 22)), y: R(6.5, 11), vx: -sg * R(.3, 2.2), vz: -R(8.5, 10.5) };
    f.x += f.vx * dt; f.z += f.vz * dt; const yaw = Math.atan2(-f.vx, -f.vz);
    for (const { m, i } of this.birds) {
      const ph = now * .23 - i * .11, cyc = ph - Math.floor(ph), beat = clamp(Math.min(cyc / .06, (.45 - cyc) / .08)), u = m.material.uniforms;
      m.position.set(f.x + sg * i * 1.35 + Math.sin(now * .5 + i) * .25, f.y + Math.sin(now * .7 - i * .55) * .45, f.z + i * 2.5 + Math.sin(now * .37 + i * 2) * .3);
      EUL.set(.03 * beat, yaw, Math.sin(now * .6 - i * .5) * .10); m.quaternion.setFromEuler(EUL);
      u.uFl.value += (beat * .62 - u.uFl.value) * Math.min(1, dt * 5); u.uA.value = now * 11.5 - i * .9;
    }
  }
}
