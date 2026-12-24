import test from 'node:test'; import assert from 'node:assert';
import { Sim, idealWindow } from '../src/sim.js'; import { SIZES } from '../src/wave.js'; import { pilot } from './ride.mjs';
const paddle = (size, coach, start, power) => { const s = new Sim({ mode: 'catch', size, coach, lead: 14 }); while (!s.result && s.phase === 'wait' && s.t < 40) s.step(1 / 60, { power: s.lift <= start ? power : 0 }); return s.result?.kind ?? s.phase; };
for (const size in SIZES) for (const coach of [true, false]) {
  const n = `${size} ${coach ? 'coached' : 'real pace'}: `;
  test(n + 'good timing catches it', () => assert.equal(paddle(size, coach, 2.5, .95), 'caught'));
  test(n + 'no paddling, weak paddling and far too early all fail', () => { assert.equal(paddle(size, coach, -1, 0), 'miss'); assert.notEqual(paddle(size, coach, 2.5, .3), 'caught'); assert.notEqual(paddle(size, coach, 9, .95), 'caught'); });
  test(n + 'never standing up ends the ride', () => { const s = new Sim({ size, coach }); while (!s.result && s.t < 40) s.step(1 / 60, { power: s.lift < 2.5 ? .95 : 0 }); assert.equal(s.result.kind, 'late'); });
  test(n + 'skill makes the barrel, doing nothing does not', () => { for (const k of [0, 1]) { const s = new Sim({ size, coach, seed: 3 }); while (!s.result && s.t < 60) s.step(1 / 60, pilot(s, k)); k ? assert.equal(s.result.kind, 'win') : assert.notEqual(s.result.kind, 'win'); } });
  test(n + 'there is a start window', () => { const w = idealWindow(size, coach); assert.ok(w && w[1] - w[0] >= 1.2, String(w)); });
}
test('standing tall in a small tube gets clipped; stalling forever meets the foam ball', () => {
  const run = i => { const s = new Sim({ mode: 'tube', size: 'small', seed: 3 }); while (!s.result && s.t < 60) s.step(1 / 60, i(s)); return s.result.kind; };
  assert.equal(run(s => ({ ...pilot(s, 1), headY: 1.9 })), 'clip'); assert.equal(run(s => ({ drag: .8, headY: 1, headU: .3 })), 'foam');
});
