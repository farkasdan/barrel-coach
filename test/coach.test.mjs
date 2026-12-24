import test from 'node:test'; import assert from 'node:assert'; import { readFileSync } from 'node:fs';
import { cueFor, debrief, learn, level } from '../src/coach.js'; import { Sim } from '../src/sim.js'; import { pilot } from './ride.mjs';
const lines = Object.keys(JSON.parse(readFileSync(new URL('../tools/lines.json', import.meta.url)))).map(k => k.replace('!', ''));
const heard = (lv, skill, mode = 'full') => {
  const s = new Sim({ mode, seed: 3 }), said = new Set();
  while (!s.result && s.t < 60) { const i = pilot(s, skill); s.step(1 / 30, i); const c = cueFor(s, { catchLv: lv, tubeLv: lv, power: i.power || 0, win: [1.4, 4.6] }); if (c.voice) said.add(c.voice); }
  return { said, r: s.result };
};
test('the same good wave gets fewer clues at each level, and silence at the last', () => { const n = [0, 1, 2, 3].map(l => heard(l, 1).said.size); assert.ok(n[0] > n[1] && n[1] > n[2] && n[2] >= n[3], n.join()); assert.equal(n[3], 0); });
test('at the third level a mistake still gets a correction', () => assert.equal(cueFor({ phase: 'ride', mode: 'full', clip: 0, sectionT: 11, rideT: 5, D: 7, L: .5 }, { tubeLv: 2 }).voice, 'deep'));
test('success fades help, struggling brings it back', () => { let xp = 0; for (let i = 0; i < 7; i++) xp = learn(xp, true); assert.equal(level(xp), 3); for (let i = 0; i < 3; i++) xp = learn(xp, false); assert.ok(level(xp) < 3); });
test('every line the coach can use is recorded', () => {
  for (const m of ['full', 'tube', 'catch']) for (const k of [0, 1]) { const h = heard(0, k, m); for (const v of [...h.said, debrief(h.r, m)]) assert.ok(lines.includes(v), v); }
  for (const k of ['late', 'inside', 'clip', 'foam', 'high', 'low', 'outran', 'closeout']) assert.ok(lines.includes(debrief({ kind: k, log: {} }, 'full')), k);
});
test('catch mode ends once you are up', () => assert.equal(heard(0, 1, 'catch').r.title, 'You caught it'));
