// The surfer you can see: your tracked hands, and your legs on the board.
import * as THREE from 'three';
import { HANDS } from './hand-data.js';
import { SKY, TONE } from './render.js';
import { clamp, lerp, smooth } from './wave.js';
const V = THREE.Vector3, bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;

// Soft wet skin: wrapped sunlight, a warm edge where light passes through, a quiet sheen. aC: 0 skin, 1 shorts, 2 vest; aF: fade.
const skin = (shared, extra = {}) => new THREE.ShaderMaterial({ transparent: true, uniforms: { ...shared, uCover: { value: 0 } }, ...extra,
  vertexShader: `#include <common>\n#include <skinning_pars_vertex>
    attribute float aC, aF; varying vec3 vN, vW, vL; varying float vC, vF;
    void main(){ vec3 transformed = position, objectNormal = normal; vL = position; vC = aC; vF = aF;
      #ifdef USE_SKINNING
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <skinning_vertex>
      #endif
      vec4 w = modelMatrix*vec4(transformed,1.); vW = w.xyz; vN = mat3(modelMatrix)*objectNormal; gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `${SKY} uniform float uCover; varying vec3 vN, vW, vL; varying float vC, vF;
    void main(){ vec3 V = cameraPosition - vW; float d = length(V); V /= d; vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
      float cloth = smoothstep(.45,.55,vC), vest = smoothstep(1.45,1.55,vC);
      vec4 n = texture2D(uNoise, vL.xz*3. + vL.y*2.); N = normalize(N + vec3(n.g-.5, 0., n.b-.5)*mix(.05,.5,cloth));
      vec3 base = mix(vec3(.64,.36,.235)*(.95+.1*n.r), mix(vec3(.022,.085,.115), vec3(.018,.030,.038), vest), cloth);
      float nl = dot(N,uSun), sunlit = 1.-uCover*.8, wrap = clamp((nl+.45)/1.45,0.,1.);
      vec3 light = vec3(1.25,1.02,.80)*wrap*wrap*sunlit + mix(vec3(.16,.27,.30), vec3(.46,.55,.62), .5+.5*N.y);
      light += (1.-cloth)*vec3(.34,.13,.04)*(.6+.4*wrap);   // skin glows a little from within, so shade never turns it grey
      vec3 c = base*light; c += (1.-cloth)*vec3(.20,.055,.03)*smoothstep(.0,.35,wrap)*smoothstep(.75,.3,wrap)*sunlit;
      float f = .03 + .5*pow(1.-max(dot(N,V),0.),4.); c += sky(reflect(-V,N))*f*mix(.35,.12,cloth);
      c += vec3(1.,.86,.68)*pow(max(dot(N,normalize(uSun+V)),0.), 42.)*.16*sunlit*(1.-cloth*.7);
      gl_FragColor = vec4(c, vF * smoothstep(.16,.34,d + (1.-step(.001,uCover*0.+vF))));
      if (gl_FragColor.a < .02) discard; ${TONE} }` });

export class Hands {
  constructor(parent, shared) {
    this.side = {}; this.mat = skin(shared);
    for (const side of ['left', 'right']) {
      const D = HANDS[side], p = Float32Array.from(new Int16Array(bytes(D.p)), x => x / 2e5), g = new THREE.BufferGeometry(), n = p.length / 3;
      const inv = Array.from({ length: 25 }, (_, i) => new THREE.Matrix4().fromArray(D.inv, i * 16)), fade = new Float32Array(n), v = new V();
      for (let i = 0; i < n; i++) { v.fromArray(p, i * 3).applyMatrix4(inv[0]); fade[i] = 1 - smooth(-.040, .010, v.z); } // melts away at the wrist rather than ending in a stump
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(D.n)), 3, true));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(bytes(D.j)), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(bytes(D.w)), 4, true));
      g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(n), 1)); g.setAttribute('aF', new THREE.BufferAttribute(fade, 1)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(D.i)), 1));
      const bones = inv.map(() => new THREE.Bone()), m = new THREE.SkinnedMesh(g, this.mat); for (const b of bones) parent.add(b);
      m.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4()); m.normalizeSkinWeights(); m.frustumCulled = false; m.visible = false; m.renderOrder = 7; parent.add(m); this.side[side] = { m, bones, fresh: true };
    }
  }
  joint(side, i, t, dt) { // a light filter takes the tremble out of tracking without adding visible lag
    const S = this.side[side], b = S.bones[i], k = S.fresh ? 1 : 1 - Math.exp(-dt / .012); b.position.lerp(t.position, k); b.quaternion.slerp(jq.copy(t.orientation), k);
  }
  show(side, on) { const S = this.side[side]; S.m.visible = on; S.fresh = !on; }
}

const jq = new THREE.Quaternion(), RINGS = 30, SEG = 22, X = new V(), Y = new V(), Z = new V();
const key = (t, k) => { let i = 0; while (i < k.length - 2 && t > k[i + 1][0]) i++; const [a, x] = k[i], [b, y] = k[i + 1]; return lerp(x, y, smooth(a, b, t)); };
// Leg radius from hip (0) to knee (.5) to ankle (1)
const LEG = [[0, .084], [.2, .080], [.42, .061], [.5, .058], [.58, .054], [.70, .060], [.86, .040], [.95, .035], [1, .038]], HEM = .40;

function footGeo() { // heel at the origin's back, toes toward +z, sole at y = 0
  const pos = [], c = [], ix = [], n = 22, m = 20;
  const ring = (z, x, y, w, h, flat) => { for (let j = 0; j < m; j++) { const a = j / m * 2 * Math.PI, s = Math.sin(a); pos.push(x + Math.cos(a) * w, y + (s < 0 ? s * flat : s) * h, z); c.push(0); } };
  const join = (o, k) => { for (let i = 0; i < k - 1; i++) for (let j = 0; j < m; j++) { const a = o + i * m + j, b = o + i * m + (j + 1) % m; ix.push(a, b, a + m, b, b + m, a + m); } };
  for (let i = 0; i < n; i++) { const f = i / (n - 1), end = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(f * 2 - 1), 5))), w = key(f, [[0, .028], [.2, .033], [.45, .034], [.8, .048], [1, .046]]) * end, h = key(f, [[0, .036], [.22, .046], [.5, .036], [.8, .019], [1, .013]]) * Math.max(.02, end); ring(-.062 + f * .205, .004 * Math.sin(f * 3), h * .82, w + .0005, h, .82); }
  join(0, n);
  [[-.034, .040, .0135, .0], [-.010, .036, .0098, .004], [.010, .031, .0092, .002], [.027, .025, .0086, -.005], [.042, .019, .0082, -.013]].forEach(([x, len, r, z0]) => { // big toe to little toe
    const o = pos.length / 3; for (let i = 0; i < 9; i++) { const f = i / 8, e = f > .6 ? Math.sqrt(Math.max(0, 1 - ((f - .6) / .4) ** 2)) : 1; ring(.125 + z0 + f * len, x, r * .86 + .002 * Math.sin(f * 3), r * e + .0003, r * .95 * e + .0003, .86); } join(o, 9); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(c, 1)); g.setAttribute('aF', new THREE.Float32BufferAttribute(c.map(() => 1), 1)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
// A tube through a list of points with an elliptical section; used for legs and torso.
class Tube {
  constructor(parent, mat, rings, color) {
    const g = this.g = new THREE.BufferGeometry(), ix = [], n = rings * SEG; this.rings = rings;
    this.P = new Float32Array(n * 3); g.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage));
    const c = new Float32Array(n), f = new Float32Array(n).fill(1); for (let i = 0; i < n; i++) c[i] = color((i / SEG | 0) / (rings - 1)); g.setAttribute('aC', new THREE.BufferAttribute(c, 1)); g.setAttribute('aF', new THREE.BufferAttribute(f, 1));
    for (let i = 0; i < rings - 1; i++) for (let j = 0; j < SEG; j++) { const a = i * SEG + j, b = i * SEG + (j + 1) % SEG; ix.push(a, a + SEG, b, b, a + SEG, b + SEG); }
    g.setIndex(ix); this.m = new THREE.Mesh(g, mat); this.m.frustumCulled = false; this.m.renderOrder = 3; parent.add(this.m);
  }
  // at(t, out) -> centre; size(t) -> [across, front/back, shift toward `out`]; front: which way the front of the limb faces
  shape(at, size, front) {
    const a = this._a || (this._a = new V()), b = this._b || (this._b = new V()), c = this._c || (this._c = new V());
    for (let i = 0, k = 0; i < this.rings; i++) {
      const t = i / (this.rings - 1); at(t, c); at(Math.max(0, t - .03), a); at(Math.min(1, t + .03), b); Y.subVectors(b, a).normalize();
      Z.copy(front).addScaledVector(Y, -front.dot(Y)).normalize(); X.crossVectors(Y, Z); const [w, d, off] = size(t); c.addScaledVector(Z, off);
      for (let j = 0; j < SEG; j++, k += 3) { const q = j / SEG * 2 * Math.PI, u = Math.cos(q) * w, v = Math.sin(q) * d; this.P[k] = c.x + X.x * u + Z.x * v; this.P[k + 1] = c.y + X.y * u + Z.y * v; this.P[k + 2] = c.z + X.z * u + Z.z * v; }
    }
    this.g.attributes.position.needsUpdate = true; this.g.computeVertexNormals();
  }
}
const mix3 = (a, b, k) => new V().lerpVectors(a, b, k);
export class Body { // lives on the board, so it tips and bobs with it. Board space: -z nose, +y up, deck at about y = 0
  constructor(board, shared) {
    this.g = new THREE.Group(); board.add(this.g); this.mat = skin(shared, { side: THREE.DoubleSide }); const foot = footGeo();
    this.legs = [-1, 1].map(s => { const tube = new Tube(this.g, this.mat, RINGS, t => t < HEM ? 1 : 0), f = new THREE.Mesh(foot, this.mat); f.scale.x = s; f.frustumCulled = false; f.renderOrder = 3; this.g.add(f); return { s, tube, f }; });
    this.torso = new Tube(this.g, this.mat, 30, t => t < .74 ? 1 : 2); this.kick = 0;
  }
  // prone 1 lying .. 0 standing; eye: your eyes in board space; t: time; kick: paddling effort
  update(prone, eye, t, kick, lean) {
    this.mat.uniforms.uCover.value = this.cover || 0;
    // Standing: regular foot, sideways on, hips under your head and knees soaking up whatever height is left.
    const hipY = clamp(eye.y - .66, .34, .80), hipS = new V(clamp(eye.x * .5, -.12, .12) - .06 - (.80 - hipY) * .42, hipY, clamp(eye.z, .02, .40));
    const hipP = new V(0, .125, .50), hip = mix3(hipS, hipP, prone); hip.y += .18 * Math.sin(Math.PI * prone) * (1 - prone);
    for (const L of this.legs) {
      const s = L.s, fl = Math.sin(t * 5.5 + (s > 0 ? Math.PI : 0)) * .022 * kick, idle = Math.sin(t * 1.1 + s) * .004;
      const h = mix3(new V(.01, 0, s * .080).add(hipS), new V(s * .088, .105, .56), prone); h.y += hip.y - lerp(hipS.y, hipP.y, prone);
      const aS = new V(.0, .085, s < 0 ? -.17 : .54), aP = new V(s * (.085 + .012), .105 + fl + idle, 1.38);
      const kP = new V(s * .092, .062, .965), up = .43, lo = .43;
      // two-bone reach for the standing leg, knee toward the toes and slightly in
      const dV = new V().subVectors(aS, h), l = Math.min(dV.length(), up + lo - .004), dir = dV.clone().normalize(), a = (up * up - lo * lo + l * l) / (2 * l), r = Math.sqrt(Math.max(0, up * up - a * a));
      const pole = new V(1, .15, s * .30); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const kS = h.clone().addScaledVector(dir, a).addScaledVector(pole, r), k = mix3(kS, kP, prone), an = mix3(aS, aP, prone), p0 = h, front = mix3(pole, new V(0, -1, 0), prone).normalize();
      const q1 = mix3(h, k, .5), q2 = mix3(k, an, .5);
      // straight bones with a rounded knee
      L.tube.shape((q, o) => { const b = .11; if (q < .5 - b) return o.lerpVectors(p0, k, q * 2); if (q > .5 + b) return o.lerpVectors(k, an, q * 2 - 1);
        const w = (q - .5 + b) / (2 * b), A = q1.clone().lerpVectors(p0, k, 1 - 2 * b), B = q2.clone().lerpVectors(k, an, 2 * b); return o.set(0, 0, 0).addScaledVector(A, (1 - w) * (1 - w)).addScaledVector(k, 2 * w * (1 - w)).addScaledVector(B, w * w); },
        q => { const r = key(q, LEG), cloth = q < HEM ? .008 + .012 * smooth(.05, HEM, q) : 0, calf = Math.exp(-(((q - .70) / .10) ** 2)); const e = q < .07 ? Math.sqrt(Math.max(.0004, 1 - (1 - q / .07) ** 2)) : 1; return [(r + cloth) * e, (r * (1 + .10 * calf) + cloth) * e, -.014 * calf + .006 * Math.exp(-(((q - .5) / .06) ** 2))]; }, front);
      const qS = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V(0, 0, -1), new V(0, 1, 0), new V(1, 0, 0))), tw = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), s < 0 ? .42 : .06); qS.premultiply(tw);
      const qP = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V(-1, 0, 0), new V(0, -.95, .312), new V(0, .312, .95).multiplyScalar(1))).multiply(new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), .62));
      L.f.quaternion.slerpQuaternions(qS, qP, prone); L.f.position.copy(an).add(new V(0, -.062, 0).applyQuaternion(L.f.quaternion)); L.f.scale.x = s < 0 ? 1 : -1;
    }
    // Only the hips and the small of the back: the rest of you is out of your own sight, and would hide your legs.
    const tail = mix3(hipS.clone().add(new V(.02, -.10, 0)), new V(0, .095, .66), prone), waist = mix3(hipS.clone().add(new V(.03, .15, -.01)), new V(0, .030, .30), prone), mid = mix3(hipS.clone().add(new V(-.02, .03, 0)), new V(0, .125, .44), prone), fr = mix3(new V(1, 0, 0), new V(0, -1, 0), prone).normalize();
    this.torso.shape((q, o) => o.set(0, 0, 0).addScaledVector(tail, (1 - q) * (1 - q)).addScaledVector(mid, 2 * q * (1 - q)).addScaledVector(waist, q * q),
      q => { const e = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(q * 2 - 1), 2))), w = key(q, [[0, .150], [.35, .160], [.75, .130], [1, .135]]) * e; return [w + .001, key(q, [[0, .095], [.35, .100], [.75, .075], [1, .055]]) * e + .001, 0]; }, fr);
  }
}
