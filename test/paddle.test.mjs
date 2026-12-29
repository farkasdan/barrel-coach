import test from 'node:test'; import assert from 'node:assert/strict';
import { PopUp, Stroke, steer, strokePower, tilt } from '../src/paddle.js';
const F = [0, -1], still = [0, 0, 0], dt = 1 / 90;
// alternate hands: forward for .45 of each cycle, back for .55; pinched while pulling unless told otherwise
function paddle(sec, { pinch = c => c < .55, reach = .55, rate = .9, noise = 0 } = {}) {
  const h = [new Stroke(), new Stroke()], pop = new PopUp(); let p = 0, bites = 0, popped = false, peak = 0;
  for (let t = 0; t < sec; t += dt) {
    h.forEach((k, i) => { const c = (t * rate + i * .5) % 1, x = c < .55 ? c / .55 : 1 - (c - .55) / .45; if (k.update(dt, [i * .4 + noise * Math.sin(t * 700), 1, -.5 + x * reach], pinch(c) ? .01 : .06, still, F) === 'in') bites++; });
    popped ||= pop.update(dt, ...h); p = strokePower(p, dt, h); peak = Math.max(peak, p);
  }
  return { p, bites, popped, peak };
}
test('pinch and pull paddles hard enough to catch a wave', () => { const r = paddle(3); assert.ok(r.p > .7, String(r.p)); assert.ok(r.bites >= 5 && r.bites <= 7, String(r.bites)); });
test('shorter seated pulls still count', () => assert.ok(paddle(3, { reach: .38 }).p > .5));
test('waving without a pinch does nothing', () => { const r = paddle(3, { pinch: () => false }); assert.equal(r.peak, 0); assert.equal(r.bites, 0); });
test('pushing forward while pinched does nothing', () => assert.ok(paddle(3, { pinch: c => c > .62 && c < .95 }).peak < .15));
test('tracking noise does not chatter', () => assert.ok(paddle(3, { noise: .0008 }).bites <= 8));
test('paddling, even fast or with both pinches held, never stands you up', () => { for (const rate of [.7, .9, 1.4]) assert.equal(paddle(4, { rate }).popped, false); });
test('holding both pinches still stands you up', () => { const a = new Stroke(), b = new Stroke(), p = new PopUp(); let up = false, t = 0; while (!up && t < 1) { a.update(dt, [0, 1, 0], .01, still, F); b.update(dt, [.4, 1, 0], .01, still, F); up = p.update(dt, a, b); t += dt; } assert.ok(up && t < .3, String(t)); });
// head axes for yaw (left +) and roll (right ear down +)
const head = (yaw, roll) => { const c = Math.cos(yaw), s = Math.sin(yaw), R = Math.cos(roll), r = Math.sin(roll); return [[c * R, -r, -s * R], [c * r, R, -s * r]]; };
test('tilting right steers right, left steers left', () => { assert.ok(Math.abs(tilt(...head(0, .3), F) - .3) < 1e-6); assert.ok(tilt(...head(0, -.3), F) < -.29); });
test('looking back does not flip your steering', () => assert.ok(tilt(...head(Math.PI, -.3), F) > .29));
test('looking sideways does not steer', () => assert.ok(Math.abs(tilt(...head(Math.PI / 2, .3), F)) < 1e-6));
test('a small wobble is ignored, 20 degrees is a full turn, body lean adds', () => { assert.equal(steer(.02, 0), 0); assert.ok(steer(.36, 0) > .98); assert.equal(steer(0, .02), 0); assert.ok(steer(.12, .1) > steer(.12, 0)); });
