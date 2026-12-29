import * as THREE from 'three';
import { EDGE, clamp, smooth } from './wave.js';
import { CHOP_GLSL, SURFACES, chopAt } from './chop.js';

const COLS = (() => { // offsets from the surfer, metres behind (+) / ahead (-)
  const a = [0]; let x = 0, st = 0.38;
  while (x < 120) { if (x > 14) st *= 1.11; x += st; a.push(x); }
  return Float32Array.from([...a.slice(1).reverse().map(v => -v), ...a]);
})();
const ROWS = (() => {
  const r = [];
  for (let i = 0; i < 38; i++) r.push(0.3 * i / 38);
  for (let i = 0; i < 50; i++) r.push(0.3 + 0.4 * i / 50);
  for (let i = 0; i <= 30; i++) r.push(0.7 + 0.3 * i / 30);
  return Float32Array.from(r);
})();

// Tileable noise: R height, GB slope, A foam (bubbles and holes at several scales).
function noiseTexture() {
  const N = 512, h = new Float32Array(N * N), foam = new Float32Array(N * N);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const [f, a] of [[4, .42], [8, .25], [16, .15], [32, .09], [64, .055], [128, .035]]) {
    const g = Float32Array.from({ length: f * f }, rnd), ease = v => v * v * v * (v * (v * 6 - 15) + 10);
    for (let y = 0; y < N; y++) {
      const Y = y * f / N, j = Y | 0, v = ease(Y - j), j0 = j * f, j1 = (j + 1) % f * f;
      for (let x = 0; x < N; x++) { const X = x * f / N, i = X | 0, i1 = (i + 1) % f, u = ease(X - i); h[y * N + x] += a * ((g[j0 + i] * (1 - u) + g[j0 + i1] * u) * (1 - v) + (g[j1 + i] * (1 - u) + g[j1 + i1] * u) * v); }
    }
  }
  const at = (x, y) => h[(y & N - 1) * N + (x & N - 1)];
  for (const [K, amp] of [[11, .42], [27, .33], [60, .25]]) {
    const px = Float32Array.from({ length: K * K }, rnd), py = Float32Array.from({ length: K * K }, rnd), R = N / K;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const wx = x + (at(x * 2, y * 2) - .5) * R * 1.3, wy = y + (at(x * 2 + 99, y * 2 + 37) - .5) * R * 1.3, cx = Math.floor(wx / R), cy = Math.floor(wy / R); let a = 1e9, b = 1e9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const k = ((cy + j + K) % K) * K + (cx + i + K) % K, dx = (cx + i + px[k]) * R - wx, dy = (cy + j + py[k]) * R - wy, d = dx * dx + dy * dy;
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      foam[y * N + x] += amp * (1 - clamp((Math.sqrt(b) - Math.sqrt(a)) / (R * .62)));
    }
  }
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4; d[i] = clamp((at(x, y) - .22) * 1.8) * 255; d[i + 3] = clamp(foam[y * N + x]) * 255;
    d[i + 1] = clamp(.5 + (at(x + 1, y) - at(x - 1, y)) * 7) * 255; d[i + 2] = clamp(.5 + (at(x, y + 1) - at(x, y - 1)) * 7) * 255;
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

export const SKY = /* glsl */`
uniform vec3 uSun; uniform vec3 uHorizon; uniform vec3 uZenith; uniform sampler2D uNoise;
vec3 sky(vec3 d){
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.6));
  float s = max(dot(d, uSun), 0.0);
  c += vec3(1.0, .62, .3) * (pow(s, 6.0) * .28 + pow(s, 60.0) * .5);
  return c;
}`;
export const TONE = `gl_FragColor.rgb = 1.0 - exp(-gl_FragColor.rgb * 1.35);\n#include <colorspace_fragment>`;

export class Scenery {
  constructor(scene) {
    this.scene = scene; this.sign = 1;
    const noise = noiseTexture();
    this.shared = {
      uSun: { value: new THREE.Vector3(-0.62, 0.42, -0.66).normalize() }, uNoise: { value: noise }, uTime: { value: 0 },
      uHorizon: { value: new THREE.Color('#ffd9b0') }, uZenith: { value: new THREE.Color('#2a7fc0') },
    };
    this.buildSky(); this.buildWater(); this.buildIslands(); this.buildBoard(); this.buildSpray(); this.buildTrail(); this.buildVeil(); this.setSurface('textured');
  }
  buildSky() {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.shared,
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `${SKY} varying vec3 vD; void main(){ vec3 d = normalize(vD); vec3 c = sky(d);
        vec2 p = d.xz / max(d.y + .12, .05);
        float n = texture2D(uNoise, p * .05).r * .65 + texture2D(uNoise, p * vec2(.19,.12)).r * .35;
        c = mix(c, vec3(1.25,1.08,.98), smoothstep(.48,.85,n) * smoothstep(.02,.3,d.y) * .75);
        c += vec3(9.,6.5,4.) * smoothstep(.9994,.9998,dot(d,uSun));
        gl_FragColor = vec4(c,1.); ${TONE} }`,
    })); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
  }
  buildWater() {
    this.uniforms = { ...this.shared, SGN: { value: -1 }, uChop: { value: 0 }, uSwell: { value: 1 }, uRough: { value: 1 }, uWind: { value: 0 }, uHole: { value: new THREE.Vector4() }, uBoard: { value: new THREE.Matrix4() }, uBoardV: { value: new THREE.Vector4() },
      uDeep: { value: new THREE.Color('#032a36') }, uTeal: { value: new THREE.Color('#0a5c60') }, uGlowC: { value: new THREE.Color('#4db894') } };
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */`
        ${CHOP_GLSL}
        attribute vec2 aTex; attribute vec4 aMix; uniform float SGN, uTime; varying vec3 vP, vN; varying vec2 vT; varying vec4 vM; varying float vH;
        void main(){ vec4 w = modelMatrix * vec4(position,1.0); vec3 n = normal; vM = aMix;
          #ifdef FLAT
            vT = vec2(-w.z, SGN*w.x); vM = vec4(.03,0.,0.,0.);
          #else
            vT = aTex;
          #endif
          vec3 c = chop(vT, uTime, vM.w, distance(cameraPosition.xz, w.xz));
          vec3 Td = normalize(vec3(0.,0.,-1.) + n*n.z), Ts = -SGN*cross(n, Td);
          w.xyz += n*c.x; vN = normalize(n - Td*c.y - Ts*c.z); vH = c.x; vP = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`${SKY}
        uniform float uTime, uRough, uWind; uniform vec4 uHole; uniform mat4 uBoard; uniform vec4 uBoardV; varying float vH; uniform vec3 uDeep, uTeal, uGlowC; varying vec3 vP, vN; varying vec2 vT; varying vec4 vM;
        // vM: foam, glow (thin lip), inside barrel, face height
        void main(){
          #ifdef FLAT
            if (all(lessThan(abs(vP.xz - uHole.xy), uHole.zw))) discard;   // the wave sheet covers this part
          #endif
          float dist = distance(cameraPosition, vP), t = uTime, face = vM.w;
          vec3 V = (cameraPosition - vP) / dist, N0 = normalize(vN);
          // The board sits in the water: it hides what is under it, shades the edge, and pushes ripples and foam outward.
          float sd = 9.; vec2 bdir = vec2(0.); vec3 bq = vec3(0.);
          if (uBoardV.x > .5) { bq = (uBoard*vec4(vP,1.)).xyz;
            if (dot(bq,bq) < 9.) { float bf = clamp(bq.z/1.86 + .5, 0., 1.), bw = bf < .6 ? .24*pow(max(sin(bf*2.618),0.),.75) : .24 - .155*pow((bf-.6)*2.5, 2.2);
              vec2 o = vec2(max(abs(bq.x)-bw, -.2), max(abs(bq.z)-.93, 0.)); sd = o.y > 0. ? length(max(o,0.)) : o.x; bdir = vec2(sign(bq.x), .25*sign(bq.z));
              if (sd < -.012 && abs(bq.y) < .5) discard; } }
          float near = smoothstep(1.6, .05, sd);
          // Ripples: broad texture, fine chop, and long ribs where water is drawn up the face.
          vec4 a = texture2D(uNoise, vT*.0625 + vec2(t*.006, t*.010));
          vec4 b = texture2D(uNoise, vT*.28125 - vec2(t*.021, t*.013));
          vec4 e = texture2D(uNoise, vT*1.125 + vec2(t*.05,-t*.04));
          vec4 r1 = texture2D(uNoise, vec2(vT.x*.5 + (a.r-.5)*.10, vT.y*.03125 + t*.012));
          vec4 r2 = texture2D(uNoise, vec2(vT.x*1.625 + (b.r-.5)*.08, vT.y*.0625 + t*.02));
          float fine = exp(-dist*.05), calm = mix(uRough, .16 + .30*uRough, face);
          vec2 g = ((a.gb-.5)*1.0 + (b.gb-.5)*.95 + (e.gb-.5)*.55*fine) * calm;
          g.x += ((r1.g-.5)*.95 + (r2.g-.5)*.60*fine) * face * (.72 + .25*uRough);
          float ring = sin(sd*34. - t*7. + (b.r-.5)*5.) * exp(-max(sd,0.)*3.2) * near * (.16 + .22*uBoardV.y);
          vec3 rip = near > 0. ? mat3(uBoard[0][0],uBoard[1][0],uBoard[2][0],uBoard[0][1],uBoard[1][1],uBoard[2][1],uBoard[0][2],uBoard[1][2],uBoard[2][2]) * vec3(bdir.x,0.,bdir.y) * ring : vec3(0.);
          vec3 T1 = normalize(cross(abs(N0.z) > .95 ? vec3(0.,1.,0.) : vec3(0.,0.,1.), N0)), T2 = cross(N0, T1);
          vec3 N = normalize(N0 + (T2*g.x + T1*g.y) / (1. + dist*.012) + rip);
          float nv = clamp(abs(dot(N, V)), 0., 1.), F = .02 + .98*pow(1.-nv, 5.);
          vec3 R = reflect(-V, N);
          // Light through water: thin near the lip, dense at the foot of the wall. Red is absorbed first.
          float thick = mix(2.6, .22, vM.y) * (1. + (r1.r-.5)*.9*face + (b.r-.5)*.35) / (.45 + .55*nv);
          vec3 trans = exp(-vec3(1.55,.42,.56)*max(thick,.05));
          float toward = max(dot(-V, uSun), 0.), lit = .30 + .55*max(dot(N0,-uSun),0.) + 1.1*pow(toward,4.);
          vec3 body = mix(uDeep, uTeal, clamp(face*.55 + .35*a.r*b.r + .22*vM.y, 0., 1.)) * (.70 + .35*b.r + .30*max(N.y,0.));
          body += trans * vec3(.92,1.,.90) * lit * vM.y * .85;
          body += uGlowC * face * (1.-vM.z) * .10 * (.5+r1.r);
          float open = smoothstep(.45, 1., -R.z + R.y*.10) * .8;
          vec3 wall = mix(uDeep*1.1, uTeal*1.15 + trans*.10, clamp(.5+.6*R.y,0.,1.));
          vec3 sk = sky(vec3(R.x, abs(R.y), R.z)), refl = mix(sk, mix(wall, sk*vec3(.50,.80,.86), open), vM.z);
          vec3 c = mix(body, refl, clamp(F + .035*face, 0., 1.));
          c += vec3(1.,.84,.62) * pow(max(dot(N, normalize(uSun+V)), 0.), 260.) * 3.0 * (1.-vM.z*.75);
          // Foam: patches decide where, bubbles decide the edge.
          vec2 fuv = vT + g*.10;
          float patches = texture2D(uNoise, vec2(fuv.x*.34375, fuv.y*mix(.25,.09375,face)) + .37).r;
          float cells = texture2D(uNoise, fuv*vec2(.40625, mix(.40625,.21875,face))).a, bub = texture2D(uNoise, fuv*1.375).a;
          float cap = uWind * smoothstep(.09, .24, vH + (patches-.5)*.16) * (1.-.55*face);   // wind-torn crests
          float wash = smoothstep(.02 + .20*uBoardV.y, -.01, sd) * (.42 + .75*uBoardV.y) + uBoardV.y * smoothstep(.50,.0,sd) * smoothstep(-.35,.55,bq.z) * (.30 + .55*max(0., sign(bq.x)*uBoardV.z));
          float amt = vM.x + cap*.54 + (sd < 8. ? wash : 0.), dens = amt*1.55 - .62 + .13*face*vM.z + (patches-.5)*1.15, lace = cells*.68 + bub*.32*fine + .16*(1.-fine);
          float solid = smoothstep(.80, 1.35, amt + (bub-.5)*.45 + (patches-.5)*.5);
          float f = max(smoothstep(1.02, 1.42, dens + lace), solid * (.80 + .20*smoothstep(.25,.6,bub)));
          // Foam is a heap of bubbles: lumps catch the sun, hollows go blue-grey.
          vec4 l1 = texture2D(uNoise, fuv*.6875 + .21 + t*.01), l2 = texture2D(uNoise, fuv*2.75);
          vec2 lump = (l1.gb-.5)*2.6 + (l2.gb-.5)*1.7*fine + (e.gb-.5)*.8;
          vec3 Nf = normalize(N0 + T2*lump.x + T1*lump.y);
          float fl = .02 + .62*max(dot(Nf, uSun), 0.) + .16*Nf.y + .34*bub*cells + .30*(l1.r-.35);
          vec3 foam = mix(vec3(.24,.42,.49), vec3(1.10,1.04,.96), clamp(fl,0.,1.)) * mix(1., .74, vM.z) + trans*vM.y*.25;
          c = mix(c, uTeal*1.6 + .06, clamp(f*1.6,0.,1.)*(1.-f)*.5);   // aerated water around it
          c = mix(c, foam, f*.93);
          c *= 1. - .42*smoothstep(.11, -.01, sd)*(1.-.6*f);   // contact shadow
          vec3 vd = -V; vec3 hz = sky(normalize(vec3(vd.x, .015, vd.z)));
          c = mix(c, hz, 1. - exp(-pow(dist * .0016, 1.4)));
          gl_FragColor = vec4(c, 1.); ${TONE} }`,
    });
    const nc = COLS.length, nr = ROWS.length, g = this.geo = new THREE.BufferGeometry(), idx = [];
    for (const [k, n] of [['position', 3], ['normal', 3], ['aTex', 2], ['aMix', 4]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(nc * nr * n), n).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < nc - 1; i++) for (let j = 0; j < nr - 1; j++) { const a = i * nr + j, b = a + nr; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    g.setIndex(idx);
    this.waveMesh = new THREE.Mesh(g, mat); this.waveMesh.frustumCulled = false; this.scene.add(this.waveMesh);
    const flat = mat.clone(); flat.uniforms = this.uniforms; flat.defines = { FLAT: 1 };
    const pg = new THREE.BufferGeometry(), pv = [0, 0, 0], pi = [], seg = 80; let rr = .5, rings = 0; // rings, fine near you, coarse at the horizon
    while (rr < 2600) { for (let i = 0; i < seg; i++) { const a = (i + (rings % 2) / 2) / seg * 2 * Math.PI; pv.push(Math.cos(a) * rr, 0, Math.sin(a) * rr); } rings++; rr *= 1.085; }
    for (let i = 0; i < seg; i++) pi.push(0, 1 + (i + 1) % seg, 1 + i);
    for (let r = 0; r < rings - 1; r++) for (let i = 0; i < seg; i++) { const a = 1 + r * seg + i, b = 1 + r * seg + (i + 1) % seg; pi.push(a, b, a + seg, b, b + seg, a + seg); }
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pv, 3)); pg.setAttribute('normal', new THREE.Float32BufferAttribute(pv.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); pg.setIndex(pi);
    this.sea = new THREE.Mesh(pg, flat); this.sea.frustumCulled = false; this.scene.add(this.sea);
  }
  // Rebuild the sheet around the surfer. world: X = -sign*shoreward, Z = -down-the-line
  updateWave(sim) {
    const hole = this.uniforms.uHole.value; this.waveMesh.visible = !!sim; if (!sim) { hole.set(0, 0, 0, 0); return; }
    const w = sim.wave, nc = COLS.length, nr = ROWS.length, A = this.geo.attributes, P = A.position.array, N = A.normal.array, T = A.aTex.array, M = A.aMix.array;
    const col = this._col || (this._col = {}), q = this._q || (this._q = {}), sg = this.sign;
    const Sm = sim.S - Math.floor(sim.S / 64) * 64 + EDGE, dm = sim.d - Math.floor(sim.d / 64) * 64;
    hole.set(-sg * sim.S, -sim.d, EDGE - .3, COLS[nc - 1] - .3);
    const cr = this.surf.crumble, H = w.H; let v = 0;
    for (let i = 0; i < nc; i++) {
      const x = sim.D + COLS[i], z = -(sim.d - COLS[i]);
      w.column(x, col); let arc = 0, pu = 0, py = 0;
      const wash = smooth(1, 4, x), fade = 1 - smooth(20, 60, x) * .5;
      for (let j = 0; j < nr; j++, v++) {
        const p = ROWS[j]; w.point(p, col, q);
        if (j) arc += Math.hypot(q.u - pu, q.y - py); pu = q.u; py = q.y;
        let y = q.y, uo = 0; const zw = sim.d - COLS[i];
        if (p > .56 && p < .80) { // the lip is never a clean edge
          const e = 1 - Math.abs(p - .7) / (p < .7 ? .14 : .10), r = (Math.sin(zw * 2.1) * .5 + Math.sin(zw * 4.7 + 1) * .3 + Math.sin(zw * 9.3 + sim.t * 2) * .2) * e * e * col.m * H * .045 * cr; y -= r; uo = r * .7;
        }
        let foam = .06 + .20 * col.m, glow = 0, ins = 0;
        const face = w.faceAt(p, col.sig, q.y);
        if (p > .5 && p < .86) { glow = .30 * smooth(.62, 1, q.y / H) * col.sig * (1 - col.m); foam += (cr - .3) * .30 * smooth(.80, 1.02, q.y / H) * smooth(-13, -3, x); } // light in the feathering crest; wind crumbles it early
        if (p >= .3 && p <= .7) {
          const k = (p - .3) / .4;
          glow += smooth(.35, .9, k) * col.m; ins = col.m * col.tau * (1 - col.kap);
          foam += smooth(.90, 1, k) * .8 * smooth(-3, 1, x) + smooth(.12, 0, k) * .35 * col.tau;
        } else if (p < .3) {
          const imp = w.uc + w.a * .75;                      // where the lip lands
          foam += .85 * wash * smooth(4.5, .4, Math.abs(q.u - imp)) + .5 * smooth(2, 12, x) * smooth(26, 4, q.u) * fade;
          ins = col.tau * (1 - col.kap) * smooth(imp, w.uc, q.u);
          // where the lip hits, the water jumps back up, then rolls shoreward as boiling whitewater
          const nz = .55 + .25 * Math.sin(zw * 1.7 + sim.t * 2.2) + .2 * Math.sin(zw * 4.1 - sim.t * 3.7 + q.u * 2), off = q.u - imp;
          y += H * nz * (.20 * wash * smooth(1.5, .2, Math.abs(off - .5)) + .15 * smooth(5, 12, x) * smooth(.3, 2.5, off) * smooth(17, 5, off) * (.75 + .5 * Math.sin(q.u * 1.3 - sim.t * 3 + zw * .8))) * (1 - col.kap) * fade;
        } else {
          const k = (p - .7) / .3; glow += smooth(.42, 0, k) * col.m * .8;
          foam += smooth(.10, 0, k) * .8 * smooth(-3, 1, x) + .35 * wash * smooth(.6, .3, k);
        }
        if (col.kap > 0) {
          foam = Math.max(foam, col.kap * (Math.abs(q.u - 4) < 10 ? 1.15 : .55) * fade);
          y += col.kap * (.42 * Math.sin(zw * 1.9 + q.u * 1.4 + sim.t * 5) * Math.sin(q.u * 1.1 - sim.t * 3.1 + zw * .6) + .22 * Math.sin(zw * 4.3 - sim.t * 6 + q.u * 3.1)) * smooth(9, 3, Math.abs(q.u - 2)) * fade; glow *= 1 - col.kap;
        }
        const a = v * 3, b = v * 2, c = v * 4;
        P[a] = -sg * (sim.S + q.u + uo); P[a + 1] = y; P[a + 2] = z;
        T[b] = dm - COLS[i]; T[b + 1] = Sm - arc;
        M[c] = foam; M[c + 1] = glow; M[c + 2] = ins; M[c + 3] = face;
      }
    }
    for (let i = 0; i < nc; i++) {
      const i0 = Math.max(0, i - 1) * nr, i1 = Math.min(nc - 1, i + 1) * nr;
      for (let j = 0; j < nr; j++) {
        const a = (i0 + j) * 3, b = (i1 + j) * 3, c = (i * nr + Math.max(0, j - 1)) * 3, d = (i * nr + Math.min(nr - 1, j + 1)) * 3, o = (i * nr + j) * 3;
        const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[d] - P[c], by = P[d + 1] - P[c + 1], bz = P[d + 2] - P[c + 2];
        let x = (ay * bz - az * by) * sg, y = (az * bx - ax * bz) * sg, z = (ax * by - ay * bx) * sg; const l = Math.hypot(x, y, z) || 1;
        N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l;
      }
    }
    for (const k in A) A[k].needsUpdate = true;
  }
  buildIslands() {
    this.islands = new THREE.Group();
    const mk = (r, hgt, from, to, seed, hex) => {
      const pos = [], n = 160;
      for (let i = 0; i <= n; i++) {
        const f = i / n, a = from + (to - from) * f, env = Math.pow(Math.sin(Math.PI * f), .7);
        const ridge = Math.abs(Math.sin(f * 9 + seed)) * .5 + Math.abs(Math.sin(f * 23 + seed * 2)) * .25 + Math.abs(Math.sin(f * 61 + seed)) * .08 + .25;
        pos.push(Math.sin(a) * r, -3, -Math.cos(a) * r, Math.sin(a) * r, env * ridge * hgt, -Math.cos(a) * r);
      }
      const ix = []; for (let i = 0; i < n; i++) { const k = i * 2; ix.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uC: { value: new THREE.Color(hex) }, uM: { value: new THREE.Color('#ffd9b0') } },
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        fragmentShader: `uniform vec3 uC, uM; varying vec3 vP; void main(){ gl_FragColor = vec4(mix(uM, uC, smoothstep(-20., 130., vP.y)*.85 + .1), 1.); ${TONE} }` }));
      m.frustumCulled = false; this.islands.add(m);
    };
    mk(1900, 420, -2.5, -.35, 1.3, '#5b87a6'); mk(1500, 260, -2.0, -.7, 4.1, '#2f6472'); this.scene.add(this.islands);
  }
  buildBoard() { // a 6'1" squash-tail shortboard. -z = nose
    const pos = [], ix = [], n = 72, m = 32, L = 1.86;
    const curve = (pts, f) => {
      let i = 0; while (i < pts.length - 2 && f > pts[i + 1][0]) i++;
      const P = k => pts[clamp(k, 0, pts.length - 1)], [x0, y0] = P(i - 1), [x1, y1] = P(i), [x2, y2] = P(i + 1), [x3, y3] = P(i + 2), h = x2 - x1, t = clamp((f - x1) / h), t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * (y2 - y0) / (x2 - x0) * h + (3 * t2 - 2 * t3) * y2 + (t3 - t2) * (y3 - y1) / (x3 - x1) * h;
    };
    const wide = [[0, .003], [.015, .022], [.05, .058], [.11, .103], [.2, .152], [.33, .205], [.47, .238], [.6, .240], [.74, .218], [.86, .178], [.95, .134], [.985, .112], [1, .085]];
    const thk = [[0, .003], [.05, .011], [.2, .023], [.45, .031], [.65, .030], [.85, .019], [.97, .009], [1, .005]];
    for (let i = 0; i <= n; i++) {
      const f = .5 - .5 * Math.cos(Math.PI * i / n), z = (f - .5) * L, w = curve(wide, f), th = curve(thk, f), rock = .125 * Math.pow(1 - f, 3.4) + .05 * Math.pow(f, 4);
      for (let j = 0; j < m; j++) {
        const a = j / m * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), x = Math.sign(c) * Math.pow(Math.abs(c), .72) * w; let y = Math.sign(s) * Math.pow(Math.abs(s), s > 0 ? 1.15 : .8) * th * (s > 0 ? 1 : .9);
        if (s > 0) y += .030 * smooth(.80, .845, z) * smooth(.875, .862, z) * smooth(.12, .09, Math.abs(x)) + .004 * smooth(.50, .505, z) * smooth(.875, .87, z) * smooth(.150, .146, Math.abs(x));
        pos.push(x, rock + y - .03, z);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m; ix.push(a, b, a + m, b, b + m, a + m); }
    const cap = pos.length / 3; pos.push(0, .02, L / 2 + .002); for (let j = 0; j < m; j++) ix.push(n * m + j, n * m + (j + 1) % m, cap);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
    this.cover = { value: 0 };
    this.board = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...this.shared, uCover: this.cover, uUp: { value: Math.sign(g.attributes.normal.getY(20 * m + 8)) } },
      vertexShader: `varying vec3 vL, vN, vW, vX, vZ, vLN; void main(){ vL = position; vLN = normal; mat3 M = mat3(modelMatrix); vN = normalize(M*normal); vX = M[0]; vZ = M[2]; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${SKY} uniform float uCover, uUp; varying vec3 vL, vN, vW, vX, vZ, vLN;
        float band(float a, float b, float x, float e){ return smoothstep(a-e,a+e,x)*(1.-smoothstep(b-e,b+e,x)); }
        void main(){ vec3 N = normalize(vN), V = normalize(cameraPosition - vW); if (dot(N,V) < 0.) N = -N;
          vec2 p = vL.xz; float ax = abs(p.x), e = max(fwidth(p.x) + fwidth(p.y), .0006), top = smoothstep(.05,.3,vLN.y*uUp);
          vec4 n1 = texture2D(uNoise, p*1.7), n2 = texture2D(uNoise, p*9.), n3 = texture2D(uNoise, p*3.1 + .4), n4 = texture2D(uNoise, p*5.2);
          // foam blank under glass: warm white, a little sun-yellowed
          vec3 c = mix(vec3(.90,.885,.84), vec3(.86,.80,.66), n1.r*.45);
          // airbrushed nose fading out, with a fine pinline
          float nose = p.y + ax*.35; vec3 spray = mix(vec3(.74,.10,.035), vec3(.93,.36,.07), smoothstep(-.92,-.42,nose + (n2.r-.5)*.03));
          c = mix(spray, c, smoothstep(-.60,-.34, nose + (n2.r-.5)*.05));
          c = mix(c, vec3(.06,.12,.16), band(-.325,-.319,nose,e) * .85);
          // stringer: a thin strip of wood
          float wood = 1.-smoothstep(.0018, .0018+e*1.4, ax); c = mix(c, vec3(.36,.20,.095)*(.7+.7*texture2D(uNoise, vec2(p.x*30., p.y*.8)).r), wood);
          // wax: rubbed-on bumps, thicker underfoot, scuffed off toward the rails
          float zone = band(-.44,.47,p.y,.10) * (1.-smoothstep(.10,.215,ax + (n1.r-.5)*.09)) * top;
          float bump = smoothstep(.35,.80,n4.a*.6 + n2.a*.4), wax = zone * smoothstep(.18,.55, n3.r*.55 + bump*.6);
          c = mix(c, vec3(.93,.925,.90), wax*.62); vec2 slope = (n4.gb - .5)*1.5 + (n2.gb-.5)*1.4;
          // tail pad: grooved EVA with a kick
          float pad = band(.50,.868,p.y,e) * (1.-smoothstep(.146,.146+e,ax)) * top * (1.-(1.-smoothstep(.0035,.0035+e,ax))) * (1.-band(.615,.620,p.y,e));
          float far = clamp(e*300.,0.,1.), gx = mix(.5+.5*cos(p.x*785.), .5, far);
          c = mix(c, vec3(.030,.034,.038)*(.6+.8*gx) + vec3(.45,.10,.02)*band(.60,.607,p.y+ax*.12,e)*.8, pad);
          float plug = length(p - vec2(0.,.892)); c = mix(c, vec3(.03), (1.-smoothstep(.012,.012+e,plug))*top); c = mix(c, vec3(.75), band(.0125,.015,plug,e*.7)*top);
          float matte = clamp(wax*.9 + pad, 0., 1.); vec3 X = normalize(vX), Z = normalize(vZ);
          N = normalize(N + (X*slope.x + Z*slope.y)*(wax*.42) + (X*(n1.g-.5)+Z*(n1.b-.5))*.05 - X*sin(p.x*785.)*pad*.35*(1.-far));
          // beads of water on the glass
          float drop = smoothstep(.60,.66,texture2D(uNoise, p*3.7+.13).r*.6 + n2.r*.4) * (1.-pad); N = normalize(N + (X*(n2.g-.5) + Z*(n2.b-.5))*drop*1.6);
          vec3 tube = vec3(.10,.36,.34), amb = mix(vec3(.50,.52,.56), tube*1.15, uCover*.8), key = vec3(1.05,.88,.68) * mix(1., .22, uCover);
          vec3 col = c * (amb*(.62+.38*N.y) + key*max(dot(N,uSun),0.));
          float F = .04 + .80*pow(1.-max(dot(N,V),0.),5.); vec3 R = reflect(-V,N), sk = sky(vec3(R.x,abs(R.y),R.z)), env = mix(sk, mix(tube, sk, smoothstep(.1,.8,-R.z)), uCover);
          col = mix(col, env, F*(1.-matte*.88)); col += key * pow(max(dot(N,normalize(uSun+V)),0.), mix(420.,18.,matte)) * mix(2.6,.07,matte);
          gl_FragColor = vec4(col,1.); ${TONE} }` }));
    this.board.frustumCulled = false; this.scene.add(this.board);
  }
  setCover(v) { this.cover.value += (v - this.cover.value) * .1; }
  buildSpray() {
    const n = this.nSpray = 2800, g = new THREE.BufferGeometry();
    this.sp = { p: new Float32Array(n * 3).fill(-99), v: new Float32Array(n * 3), l: new Float32Array(n * 2), i: 0 };
    g.setAttribute('position', new THREE.BufferAttribute(this.sp.p, 3)); g.setAttribute('aL', new THREE.BufferAttribute(this.sp.l, 2));
    this.uPix = { value: 500 };
    this.spray = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uPix: this.uPix },
      vertexShader: `attribute vec2 aL; uniform float uPix; varying float vA; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p;
        vA = aL.x * smoothstep(.15,.9,-p.z); gl_PointSize = clamp(aL.y*uPix*projectionMatrix[1][1]/max(-p.z,.1), 1., 90.); if (aL.x <= 0.) gl_Position = vec4(2.,2.,2.,1.); }`,
      fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord-.5); gl_FragColor = vec4(vec3(.95,.93,.9), vA*.65*smoothstep(.5,.05,r)); \n#include <colorspace_fragment>\n }` }));
    this.spray.frustumCulled = false; this.spray.renderOrder = 5; this.scene.add(this.spray);
  }
  buildTrail() { // the track the board leaves in the water, laid on the wave itself
    const n = this.nTrail = 44, g = this.trailGeo = new THREE.BufferGeometry(), ix = []; this.track = []; this.trackT = 0;
    for (const [k, c] of [['position', 3], ['aUV', 4]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 5 * c), c).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; ix.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); } g.setIndex(ix);
    this.trail = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, uniforms: this.shared,
      vertexShader: `attribute vec4 aUV; varying vec4 vU; varying vec3 vP; void main(){ vU = aUV; vP = position; vec4 p = viewMatrix*vec4(position,1.); p.xyz *= 1. - .02/max(length(p.xyz),.4); gl_Position = projectionMatrix*p; }`,
      fragmentShader: `${SKY} varying vec4 vU; varying vec3 vP; void main(){ // vU: across -1..1, metres along, age 0..1, strength
        float x = abs(vU.x), b = texture2D(uNoise, vec2(vU.x*.55, vU.y*.9)).a, n = texture2D(uNoise, vec2(vU.x*.18 + .3, vU.y*.22)).r, e = texture2D(uNoise, vec2(vU.x*.9, vU.y*1.9)).a;
        float core = smoothstep(.62,.05,x) * (1.-vU.z*.8), arms = smoothstep(.22,.0,abs(x-.80)) * .8, m = (core + arms)*vU.w*pow(1.-vU.z,1.3);
        float f = smoothstep(.62, 1.05, m*.95 + b*.38 + e*.22 + (n-.5)*.7 - .10) * smoothstep(0.,.08,m);
        gl_FragColor = vec4(mix(vec3(.42,.60,.64), vec3(1.02,.98,.92), .35 + .65*e*b + .2*n), f*.85*smoothstep(1.,.8,x)); ${TONE} }` }));
    this.trail.frustumCulled = false; this.trail.renderOrder = 2; this.trail.visible = false; this.scene.add(this.trail);
  }
  // Lays the wake. While riding, points stay fixed along the shore but are drawn up the face with the water.
  updateTrail(dt, sim, riding, speed, turn) {
    const T = this.track; if (!sim || riding !== this.trackRide) { T.length = 0; this.trackRide = riding; } this.trail.visible = !!sim && speed > .12; if (!sim) return;
    this.trackT += dt; const last = T[0], moved = last ? Math.hypot(sim.d - last.d, riding ? 0 : sim.s - last.s) : 9;
    if (moved > (riding ? .22 : .16) || !last) { T.unshift({ d: sim.d, s: sim.s, p: sim.pos.p ?? sim.p, age: 0, k: clamp(speed) * (.75 + .5 * Math.abs(turn)), m: (last?.m || 0) + (last ? Math.min(moved, 2) : 0) }); if (T.length > this.nTrail - 1) T.pop(); }
    for (const q of T) { q.age += dt; if (riding) q.p += .055 * dt * (1 + q.age * .4); }
    const w = sim.wave, P = this.trailGeo.attributes.position.array, U = this.trailGeo.attributes.aUV.array, c = this._tc || (this._tc = {}), q = this._tq || (this._tq = {}), ch = {}, sg = this.sign, life = riding ? 2.6 : 3.4, n = this.nTrail;
    const at = (d, a, o) => { const x = sim.D + sim.d - d; w.column(x, c); let u; if (riding) { w.point(clamp(a, .2, .62), c, q); o.x = -sg * (sim.S + q.u); o.y = q.y; } else { u = a - sim.S; const r = w.at(u, x, this._tr || (this._tr = {})); o.x = -sg * a; o.y = r.y; }
      const face = riding ? w.faceAt(a, c.sig, q.y) : 0, k = this.chopAt(d, -sg * o.x, face, ch); o.y += k.h; o.z = -d; return o; };
    const A = {}, head = { d: sim.d, s: sim.s, p: sim.pos.p ?? sim.p, age: 0, k: T[0]?.k || 0, m: (T[0]?.m || 0) + moved * (moved < 3 ? 1 : 0) };
    for (let i = 0; i < n; i++) { const r = i ? T[Math.min(i - 1, T.length - 1)] : head, half = .16 + r.age * (riding ? .30 : .16), age = clamp(r.age / life), dead = i > T.length ? 1 : 0;
      const nx = T[Math.min(i, T.length - 1)] || r, dx = r.d - nx.d, dy = r.s - nx.s, l = Math.hypot(dx, dy) || 1;
      for (let j = 0; j < 5; j++) { const e = (j - 2) / 2, k = i * 5 + j; if (riding) at(r.d, r.p + e * half * .12, A); else at(r.d + (l ? -dy / l : 0) * e * half, r.s + (dx / l) * e * half, A);
        P[k * 3] = A.x; P[k * 3 + 1] = A.y + .012; P[k * 3 + 2] = A.z; U[k * 4] = e; U[k * 4 + 1] = r.m; U[k * 4 + 2] = dead ? 1 : Math.max(age, (i / (n - 1)) ** 4); U[k * 4 + 3] = dead ? 0 : r.k; } }
    this.trailGeo.attributes.position.needsUpdate = this.trailGeo.attributes.aUV.needsUpdate = true;
  }
  // Water thrown by the board. o: { pos, f, r, n: board axes in the world, speed 0..1, turn -1..1 (+ = right), vel: world velocity, slap }
  boardSpray(dt, o) {
    const R = Math.random, put = (z, side, out, up, back, size, life) => { const p = this._bp || (this._bp = new THREE.Vector3()); p.copy(o.pos).addScaledVector(o.f, -z).addScaledVector(o.r, side); 
      this.drop(p.x, p.y, p.z, o.vel.x * .72 + o.r.x * out + o.n.x * up - o.f.x * back, o.vel.y * .5 + o.r.y * out + o.n.y * up - o.f.y * back, o.vel.z * .72 + o.r.z * out + o.n.z * up - o.f.z * back, size, life); };
    const many = r => { const n = r * dt; return Math.floor(n) + (R() < n % 1 ? 1 : 0); }, s = o.speed, hard = Math.abs(o.turn), sd = Math.sign(o.turn) || 1;
    // Both rails shed a thin sheet; the harder you go, the further it flies.
    for (let i = many(210 * s * s); i > 0; i--) { const e = R() < .5 ? -1 : 1; put(-.25 + R() * .8, e * (.20 + R() * .05), e * (.4 + R() * 1.3 * s), .3 + R() * .9 * s, .5 + R() * 1.5, .012 + R() * .030, .28 + R() * .28); }
    // A turn digs one rail in and throws a fan off the tail to the outside.
    for (let i = many(1100 * s * hard * hard); i > 0; i--) put(.35 + R() * .55, sd * (.10 + R() * .12) , -sd * (.8 + R() * 2.6 * hard), 1 + R() * 2.4 * hard, 1 + R() * 2.2, .016 + R() * .055, .40 + R() * .45);
    // Tail wash
    for (let i = many(130 * s); i > 0; i--) put(.88 + R() * .1, (R() - .5) * .3, (R() - .5) * .8, .3 + R() * .8, .8 + R() * 1.2, .012 + R() * .03, .25 + R() * .25);
    // The nose or belly slapping down on a bump
    if (o.slap > .05) for (let i = Math.min(70, 160 * o.slap) | 0; i > 0; i--) { const e = R() < .5 ? -1 : 1; put(-.75 + R() * .9, e * .2, e * (.5 + R() * 2 * o.slap + R()), .5 + R() * 2 * Math.min(1, o.slap * 2), -.3 + R(), .010 + R() * .03, .3 + R() * .35); }
  }
  // A hand going through the water: k = pull speed, (bx, bz) = the way it pushes water.
  handSplash(x, y, z, k, bx, bz, first) { const R = Math.random; for (let i = first ? 14 : R() < k * .8 ? 2 : 0; i > 0; i--) this.drop(x + (R() - .5) * .10, y + .01, z + (R() - .5) * .10, bx * k * (.4 + R() * .6) + (R() - .5) * .8, (first ? .7 : .35) + R() * (first ? 1.1 : .7), bz * k * (.4 + R() * .6) + (R() - .5) * .8, .008 + R() * .020, .28 + R() * .25); }
  drop(x, y, z, vx, vy, vz, size, life) {
    const s = this.sp, i = s.i; s.i = (i + 1) % this.nSpray;
    s.p.set([x, y, z], i * 3); s.v.set([vx, vy, vz], i * 3); s.l[i * 2] = life; s.l[i * 2 + 1] = size;
  }
  updateSpray(dt, sim) {
    const s = this.sp, R = () => Math.random() - .5;
    for (let i = 0; i < this.nSpray; i++) if (s.l[i * 2] > 0) {
      s.l[i * 2] -= dt * .9; s.v[i * 3 + 1] -= 6 * dt;
      for (let k = 0; k < 3; k++) s.p[i * 3 + k] += s.v[i * 3 + k] * dt;
      if (s.p[i * 3 + 1] < -.1) s.l[i * 2] = 0;
    }
    if (sim && sim.D > -30) {
      const w = sim.wave, sg = this.sign, c = {}, q = {}, near = Math.abs(sim.D) < 25;
      const put = (x, u, y, vu, vy, size, life) => this.drop(-sg * (sim.S + u), y, -(sim.d + sim.D - x) , -sg * (w.c + vu), vy, 0, size, life);
      const cnt = near ? 1 : .5, F = this.surf.feather, W = this.surf.wind;
      if (Math.random() < F) for (let i = 0; i < 4; i++) { const x = -7 + Math.random() * 11; w.column(x, c); w.point(.70 + .06 * Math.random(), c, q); if (q.y > w.H * .7) put(x, q.u + R() * .3, q.y + .05, -w.c * .55 - Math.random() * 3, 1.4 + Math.random() * 1.8, .02 + Math.random() * .05, .55 + Math.random() * .5); } // offshore breeze holds the lip up and blows mist off the back
      if (W > .5) for (let i = 0; i < 4; i++) { const x = -9 + Math.random() * 12; w.column(x, c); w.point(.68, c, q); put(x, q.u + R() * .5, q.y, 1 + Math.random() * 3, R() * 1.5, .03 + Math.random() * .08, .4 + Math.random() * .4); }
      for (let i = 0; i < 5 * cnt; i++) { const x = -1.5 + Math.random() * 4; w.column(x, c); w.point(.7, c, q); put(x, q.u + R() * .3, q.y + R() * .2, R() * 2 - 1, R() * 2 + .8, .02 + Math.random() * .05, .6 + Math.random() * .5); }
      for (let i = 0; i < 9 * cnt; i++) { const x = 2 + Math.random() * 12; put(x, w.uc + w.a * .8 + R() * 1.2, .15, R() * 3 + .8, 1.5 + Math.random() * 3.2, .05 + Math.random() * .12, .6 + Math.random() * .5); }
      for (let i = 0; i < 6 * cnt; i++) { const x = w.tubeLen + .5 + Math.random() * 3; put(x, w.uc + R() * w.a * 1.5, w.yc * Math.random() * 1.6, R() * 2, R() * 3 + 1, .08 + Math.random() * .16, .4 + Math.random() * .4); }
    }
    this.spray.geometry.attributes.position.needsUpdate = this.spray.geometry.attributes.aL.needsUpdate = true;
  }
  spit(sim) { // compressed air and mist blown out of the barrel
    const w = sim.wave; for (let i = 0; i < 420; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * .8;
      this.drop(-this.sign * (sim.S + w.uc + Math.cos(a) * r * w.a), w.yc + Math.sin(a) * r * w.b, -(sim.d + sim.D - 5 - Math.random() * 3), -this.sign * w.c, Math.random() * 2, -(w.peel + 6 + Math.random() * 9), .06 + Math.random() * .2, .6 + Math.random() * .7); }
  }
  buildVeil() { // comfort vignette + underwater fade, worn around the head
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(.3, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uV: { value: 0 }, uF: { value: 0 }, uC: { value: new THREE.Color('#0a4a58') } },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float uV, uF; uniform vec3 uC; varying vec3 vP; void main(){ float a = acos(clamp(-normalize(vP).z,-1.,1.)); float v = uV*smoothstep(.42,.80,a); gl_FragColor = vec4(uC*mix(.12,1.,uF), max(v,uF));\n#include <colorspace_fragment>\n }` }));
    this.veil.frustumCulled = false; this.veil.renderOrder = 100;
  }
  setSurface(k) { const f = this.surf = SURFACES[k], u = this.uniforms; u.uChop.value = f.chop; u.uSwell.value = f.swell; u.uRough.value = f.rough; u.uWind.value = f.wind; }
  chopAt(d, s, face, out) { return chopAt(this.surf, d, s, this.shared.uTime.value, face, out); }
  setSide(sign) { this.sign = sign; this.uniforms.SGN.value = -sign; this.shared.uSun.value.set(-0.62 * sign, 0.42, -0.66).normalize(); this.islands.scale.x = sign; }
  follow(pos) { this.sky.position.set(pos.x, 0, pos.z); this.islands.position.set(pos.x * .94, 0, pos.z * .94); this.sea.position.x = pos.x; this.sea.position.z = pos.z; }
  setTime(t) { this.shared.uTime.value = t % 1000; }
}
