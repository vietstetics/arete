import test from 'node:test';
import assert from 'node:assert/strict';
import { demoLiftPose } from '../services/liftDemo.js';
import { createLiftSession } from '../services/liftSession.js';
import { repConcentric } from '../services/velocity.js';
import { pressView } from '../services/pressGeometry.js';
import { VIEW_MIN } from '../services/liftTrackers.js';

// Exercise the live session, including its initial choice between palm
// size and arm reach. Yaw is measured from the side of the lifter.
function replay(yaw, pitch, depth = 1, crop = false) {
  const session = createLiftSession('press');
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
  for (let i = 0; i < 145; i++) {
    const t = i / 30, phase = Math.min(1, Math.max(0, t - 1.1), Math.max(0, 3.5 - t));
    const { world } = demoLiftPose('press', 23 + 19 * Math.cos(Math.PI * phase));
    const rotated = world.map(p => {
      const x = p.x * Math.cos(a) + p.z * Math.sin(a);
      const z = p.z * Math.cos(a) - p.x * Math.sin(a);
      return { x, y: p.y * Math.cos(b) - z * Math.sin(b), z: p.y * Math.sin(b) + z * Math.cos(b) };
    });
    const image = rotated.map(p => ({ x: .5 + p.x / (2.6 + p.z), y: .6 + p.y / (2.6 + p.z), visibility: .95 }));
    if (crop && t > 1.6 && t < 2) image[15].x = image[16].x = 1.15;
    const hands = [15, 16].map(j => Array.from({ length: 21 }, (_, k) =>
      ({ x: image[j].x + (k % 5) * .004, y: image[j].y + Math.floor(k / 5) * .004 })));
    session.push(t, [image], [rotated.map(p => ({ ...p, z: p.z * depth }))], 900, 900, hands);
  }
  assert.equal(session.summary().counted, 1);
  const rep = session.reps.find(r => r.result === 'counted');
  const v = repConcentric(session.traceOf(rep), rep, session.reps);
  assert.ok(v);
  return { mode: session.tracker.mode, speed: v.mv * session.tracker.unit * 1.75, view: session.viewCheck(rep, v) };
}

test('45° chest presses retain the side-on speed at high and low tripod positions', () => {
  const ref = replay(0, 0);
  assert.ok(ref.view.ok && ref.speed > 0);
  for (const [yaw, pitch, depth] of [[45, 0, 1], [-45, 23, 1], [45, -20, .5], [-45, 20, .5]]) {
    const result = replay(yaw, pitch, depth);
    assert.equal(result.mode, 'joints');
    assert.ok(result.view.ok && result.view.score >= VIEW_MIN, JSON.stringify(result));
    assert.ok(Math.abs(result.speed - ref.speed) < .01, JSON.stringify({ ref, result }));
  }
});

test('a working wrist that leaves the image invalidates the press speed', () => {
  assert.equal(replay(45, 0, 1, true).view.reason, 'cropped');
});

test('shoulder jitter alone cannot reject a visible stroke or certify an invisible one', () => {
  const trace = Array.from({ length: 21 }, (_, i) => ({
    t: i / 20, press: { x: i / 50, y: 0, dx: i / 100, dy: 0, upper: [.09, 0], fore: [.07, .01] },
  }));
  const view = { ok: false, score: .76, reason: 'angle' };
  const check = frames => pressView(frames, 0, 1, view, VIEW_MIN).ok;
  assert.ok(check(trace));
  assert.equal(check(trace.map(q => ({ ...q, press: { ...q.press, x: 0 } }))), false);
  assert.equal(check(trace.map(q => ({ ...q, press: { ...q.press, dx: -q.press.dx } }))), false);
  assert.equal(check(trace.filter(q => q.t < .4 || q.t > .7)), false);
  assert.equal(check(trace.map(q => ({ ...q, press: null }))), false);
  const oblique = { ...view, score: .55 };
  const unstable = trace.map(q => ({ ...q, press: { ...q.press, fore: [.07 + q.t * .12, .01] } }));
  assert.equal(pressView(unstable, 0, 1, oblique, VIEW_MIN).reason, 'unstable');
  assert.equal(pressView(trace, 0, 1, { ...oblique, reason: 'missing' }, VIEW_MIN).ok, false);
});
