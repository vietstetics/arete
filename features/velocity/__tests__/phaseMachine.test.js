import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhaseMachine, createPhaseTracker, phaseAngle } from '../services/phaseMachine.js';
import { profileFor } from '../services/trackingProfile.js';

const FPS = 30;
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;
/** Angle frames: segments [secs, from, to] (to undefined = hold). */
function series(segs) {
  const out = []; let t0 = 0;
  for (const [d, a, b = a] of segs) { for (let n = Math.ceil(t0 * FPS - 1e-9); n / FPS < t0 + d - 1e-9; n++) out.push({ t: n / FPS, a: ease(a, b, (n / FPS - t0) / d) }); t0 += d; }
  return out;
}
const run = (profile, frames, opts) => { const m = createPhaseMachine(profile, opts); const states = new Set(); for (const f of frames) states.add(m.push(f.t, f.a).state); return { ...m.summary(), states }; };
const curl = profileFor('Hammer Curl'), push = profileFor('Tricep Pushdown'), bench = profileFor('Bench Press');

test('curl: the elbow closing is the lift; five reps count five, with every phase seen', () => {
  const segs = [[1, 170]]; for (let i = 0; i < 5; i++) segs.push([0.9, 170, 50], [0.2, 50], [1.2, 50, 170], [0.4, 170]);
  const r = run(curl, series(segs));
  assert.equal(r.counted, 5);
  for (const s of ['setup', 'ready', 'concentric', 'concentric-complete', 'eccentric']) assert.ok(r.states.has(s), s);
});

test('pushdown: the same angles the other way round; the elbow opening is the lift', () => {
  const segs = [[1, 60]]; for (let i = 0; i < 4; i++) segs.push([0.8, 60, 170], [0.2, 170], [1.1, 170, 60], [0.3, 60]);
  assert.equal(run(push, series(segs)).counted, 4);
});

test('a fast lowering, or a bounce at the bottom, never counts as a rep', () => {
  const segs = [[1, 170]];
  for (let i = 0; i < 3; i++) segs.push([0.9, 170, 50], [0.1, 50, 170], [0.08, 170, 164], [0.08, 164, 170], [0.4, 170]);
  assert.equal(run(curl, series(segs)).counted, 3);
});

test('bench starts at the top with the lowering; deadlift-style starts with the lift: both count every press', () => {
  // Bench: elbow open at lockout (170) → lower (70) → press. The first movement is the eccentric.
  const b = [[0.8, 170]]; for (let i = 0; i < 5; i++) b.push([1.2, 170, 70], [0.2, 70], [0.8, 70, 170], [0.3, 170]);
  b.push([0.6, 170]); // the bar held at lockout at the end of the set: the last press is complete
  const rb = run(bench, series(b));
  assert.equal(rb.counted, 5);
  assert.ok(rb.states.has('eccentric'));
  // Starting straight into the lift on the first frame still counts rep 1.
  const c = []; for (let i = 0; i < 3; i++) c.push([0.7, 170, 50], [1, 50, 170]);
  assert.equal(run(curl, series(c)).counted, 3);
});

test('a rep well short of the standard is partial, not counted; a pause at the top is a pause, not a rep', () => {
  const segs = [[1, 170], [0.9, 170, 50], [1, 50, 170], [0.6, 170, 120], [0.6, 120, 170], [0.9, 170, 50], [1, 50], [1, 50, 170], [0.5, 170]];
  const r = run(curl, series(segs));
  assert.equal(r.counted, 2); assert.equal(r.partial, 1);
  assert.ok(r.states.has('pause'));
});

test('losing the joint mid-rep interrupts that rep (not counted); the next full rep counts', () => {
  const f = series([[1, 170], [0.9, 170, 50], [1, 50, 170], [0.9, 170, 50], [1, 50, 170], [0.9, 170, 50], [1, 50, 170]]);
  // Lost from 3.0 to 3.5 s: in the middle of rep 2's lift (2.9–3.8 s).
  const lost = f.map((x) => (x.t > 3.0 && x.t < 3.5 ? { ...x, a: NaN } : x));
  const r = run(curl, lost);
  assert.ok(r.states.has('interrupted'));
  assert.equal(r.counted, 2);
});

// Elbow at a given angle, the arm in the plane of the body, then the whole body rotated (lying, inclined).
function arm(elbowDeg, tilt) {
  const W = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const rot = ([x, y, z]) => [x, y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
  const put = (i, p) => { const [x, y, z] = rot(p); W[i] = { x, y, z }; };
  const a = (Math.PI * elbowDeg) / 180;
  for (const [s, e, w, dx] of [[11, 13, 15, -0.2], [12, 14, 16, 0.2]]) { put(s, [dx, -0.5, 0]); put(e, [dx, -0.2, 0]); put(w, [dx, -0.2 - 0.27 * Math.cos(a), 0.27 * Math.sin(a)]); }
  return W;
}
test('standing, lying or inclined: the elbow angle reads the same (no screen direction)', () => {
  for (const tilt of [0, Math.PI / 2, Math.PI / 6, -Math.PI / 4]) assert.ok(Math.abs(phaseAngle(curl, arm(90, tilt), 'L') - 90) < 1e-6, String(tilt));
});

test('alternating dumbbell curls: each arm has its own machine and its own count', () => {
  const tr = createPhaseTracker(curl);
  assert.deepEqual(tr.sides, ['L', 'R']);
  let t = 0;
  for (let rep = 0; rep < 6; rep++) {
    const moving = rep % 2 ? 'R' : 'L';
    for (const [d, a, b] of [[0.9, 170, 50], [1.1, 50, 170]]) for (let k = 0; k < d * FPS; k++, t += 1 / FPS) {
      const v = ease(a, b, k / (d * FPS)); const W = arm(170, 0); const Wm = arm(v, 0);
      for (const i of moving === 'L' ? [11, 13, 15] : [12, 14, 16]) W[i] = Wm[i];
      tr.push(t, W);
    }
  }
  const s = tr.summary().sides;
  assert.equal(s.L.counted, 3); assert.equal(s.R.counted, 3);
  assert.equal(tr.summary().repCount, 'per-side');
  assert.equal(tr.summary().counted, 6, 'alternating: one rep each');
  // A barbell curl is one implement: one machine for both arms.
  assert.deepEqual(createPhaseTracker(profileFor('Barbell Curl')).sides, ['M']);
});
