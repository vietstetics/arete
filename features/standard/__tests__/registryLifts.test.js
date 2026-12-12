// The registry-led lift trackers (lateralRaiseWrist, pullUpShoulders, hackSquatShoulders): the same
// movement and reps as their originals, speed read at the point the exercise tracking registry names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiftSession } from '../services/liftSession.js';
import { LIFTS } from '../services/liftTrackers.js';
import { demoLiftPose, DEMO_RANGE } from '../services/liftDemo.js';
import { concentricVelocity } from '../services/velocity.js';

const FPS = 30;
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

/** Six full reps of both limbs (1 s up, 1.3 s down), in the lift's own demo range. */
function frames(lift) {
  const [start, finish] = DEMO_RANGE[lift], out = [];
  const segs = [[1.5, () => start]];
  for (let i = 0; i < 6; i++) segs.push([1, (k) => ease(start, finish, k)], [0.25, () => finish], [1.3, (k) => ease(finish, start, k)], [0.6, () => start]);
  segs.push([1.2, () => start]);
  let t0 = 0;
  for (const [d, f] of segs) { for (let n = Math.ceil(t0 * FPS); n / FPS < t0 + d; n++) out.push({ t: n / FPS, v: f((n / FPS - t0) / d) }); t0 += d; }
  return out;
}
/** flip(f, k): 'hide' for a frame with nobody found, true for one the model turns upside down (arms and shoulders
 * dropped down the body, as it does from behind at a pull-up's dead hang), with full confidence. k: how many
 * frames in a row have been at the start position. */
function run(lift, seed = 1, { flip = null } = {}) {
  const s = createLiftSession(lift), r = rng(seed);
  let k = 0;
  for (const f of frames(lift)) {
    k = f.v === DEMO_RANGE[lift][0] ? k + 1 : 0;
    const how = flip ? flip(f, k) : false;
    if (how === 'hide') { s.push(f.t, [], [], 1280, 720, null); continue; }
    const { pose, world } = demoLiftPose(lift, f.v);
    if (how) for (const [i, dy] of [[11, 0.3], [12, 0.3], [13, 0.45], [14, 0.45], [15, 0.6], [16, 0.6]]) pose[i].y += dy;
    for (const q of pose) { q.x += (r() - 0.5) * 0.004; q.y += (r() - 0.5) * 0.004; }
    s.push(f.t, [pose], [world], 1280, 720, null);
  }
  const counted = s.reps.filter((x) => x.result === 'counted');
  const dist = counted.map((x) => concentricVelocity(s.traceOf(x), x.startT - 0.15, x.topT + 0.15)?.range).filter(Number.isFinite);
  return { counted: counted.length, dist: dist.reduce((a, b) => a + b, 0) / dist.length, unit: LIFTS[lift].unit };
}

for (const [lift, original] of [['lateralRaiseWrist', 'lateralRaise'], ['pullUpShoulders', 'pullUp'], ['hackSquatShoulders', 'hackSquat']]) {
  test(`${lift}: counts the same reps as ${original}, with a speed`, () => {
    const a = run(lift), b = run(original);
    assert.equal(a.counted, b.counted, `${lift} ${a.counted} vs ${original} ${b.counted}`);
    assert.ok(a.counted >= 5, `${lift}: ${a.counted} counted`);
    assert.ok(a.dist > 0, `${lift}: travel ${a.dist}`);
    assert.equal(LIFTS[lift].end === LIFTS[original].end, false, 'measures another point');
  });
}

test('the hand travels a longer arc than the elbow on a lateral raise', () => {
  const wrist = run('lateralRaiseWrist'), elbow = run('lateralRaise');
  // Travel in metres per metre of height: body units × unit share.
  assert.ok(wrist.dist * wrist.unit > 1.3 * elbow.dist * elbow.unit, `wrist ${wrist.dist * wrist.unit} vs elbow ${elbow.dist * elbow.unit}`);
});

test('pull-up: shoulders and hips rise together (rigid body), so their travel agrees', () => {
  // In metres per metre of height (the shoulders are read in arm lengths, the hips in torso lengths).
  const sh = run('pullUpShoulders'), hp = run('pullUp');
  assert.ok(Math.abs(sh.dist * sh.unit - hp.dist * hp.unit) / (hp.dist * hp.unit) < 0.1, `shoulders ${sh.dist * sh.unit} vs hips ${hp.dist * hp.unit}`);
});

test('pull-up: frames the model turns upside down at the hang are skipped, not read as the body dropping', () => {
  // At every hang after the first two seconds: the body unseen for 0.57 s, then back upside down for two frames
  // (Dec 2026 Vitruve sets: after a gap the first reading was taken on trust, so a flipped one became the
  // reference, and the right readings after it were rejected as jumps: reps lost, short or unclear).
  const flip = (f, k) => f.t > 2 && k >= 1 && (k <= 17 ? 'hide' : k <= 19);
  for (const lift of ['pullUpShoulders', 'pullUp']) {
    const clean = run(lift), flipped = run(lift, 1, { flip });
    assert.equal(flipped.counted, clean.counted, `${lift}: ${flipped.counted} counted vs ${clean.counted}`);
    assert.ok(Math.abs(flipped.dist - clean.dist) / clean.dist < 0.05, `${lift}: travel ${flipped.dist} vs ${clean.dist}`);
  }
});
