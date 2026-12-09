import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraPlanFor, cameraAvailable, savedChoice, saveChoice, samePoint } from '../services/cameraPlan.js';
import { prepareWorkoutTracking } from '../services/workout.js';
import { coverageRows } from '../services/trackingCoverage.js';
import { recordProfile } from '../services/trackingCoverage.js';
import { loggerExerciseNames } from '../../../scripts/lib/logger-exercises.mjs';

test('the registry decides the setup and the point: the 14 old mismatches', () => {
  const at = (n, v) => cameraPlanFor(n, { variant: v });
  assert.deepEqual([at('Pull-Up').ex, at('Pull-Up').measured, at('Pull-Up').speed], ['pullUpShoulders', 'shoulderMid', true]);
  assert.deepEqual([at('Hack Squat').ex, at('Hack Squat').measured], ['hackSquatShoulders', 'shoulderMid']);
  assert.equal(at('Pendulum Squat').ex, 'hackSquatShoulders');
  assert.equal(at('Dumbbell Lateral Raise').ex, 'lateralWrist');
  assert.equal(at('Lateral Raise', 'elbow-pads').ex, 'lateral');
  assert.deepEqual([at('Leg Press', 'footplate').measured, at('Leg Press', 'seat').measured], ['ankle', 'hipMid']);
  assert.equal(at('Smith Machine Squat', 'plates').ex, 'squat');
  assert.equal(at('Machine Dip', 'handles').ex, 'triceps');
  for (const n of ['Seated Calf Raise', 'Cable Hip Abduction', 'Romanian Deadlift']) {
    const p = cameraPlanFor(n, { useDefault: true });
    assert.equal(p.page, null, n); assert.ok(p.why.length > 10, n);
  }
});

test('squat, bench and deadlift barbell variants go to the plate; dumbbells never do', () => {
  assert.deepEqual([cameraPlanFor('Bench Press').ex, cameraPlanFor('Bench Press').measured], ['bench', 'plate']);
  assert.equal(cameraPlanFor('Incline Bench', { variant: 'barbell' }).measured, 'plate');
  const db = cameraPlanFor('Deadlift', { variant: 'dumbbell' });
  assert.deepEqual([db.ex, db.hand, db.measured, db.speed], ['deadlift', true, 'wrist', true]);
});

test('a setup reading another point counts reps with speed off, and says why', () => {
  const p = cameraPlanFor('Pec Deck', { variant: 'pads' });
  assert.equal(p.page, 'curl-lab.html'); assert.equal(p.speed, false);
  assert.match(p.why, /forearm pad contact/);
  assert.equal(cameraPlanFor('Pec Deck', { variant: 'grips' }).speed, true);
});

test('variants must be chosen before recording; the choice is remembered per exercise', () => {
  assert.equal(cameraPlanFor('Incline Bench').ready, false);
  const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(savedChoice(store, 'Incline Bench'), null);
  saveChoice(store, 'Incline Bench', { variant: 'dumbbell' });
  assert.equal(savedChoice(store, 'incline bench').variant, 'dumbbell');
});

test('the logger opens the setup page, then the camera with the plan in the URL', () => {
  const w = { id: 'w1', exercises: [{ id: 'e1', name: 'Incline Bench', sets: [{ id: 's1', weight: 60 }] }, { id: 'e2', name: 'Pec Deck', sets: [{ id: 's2' }] }, { id: 'e3', name: 'Zottman Curl', sets: [{ id: 's3' }] }, { id: 'e4', name: 'Seated Calf Raise', sets: [{ id: 's4' }] }] };
  const ask = new URL(prepareWorkoutTracking(w, 'e1', 's1'), 'http://x/');
  assert.equal(ask.pathname, '/camera-setup.html'); assert.equal(ask.searchParams.get('profile'), 'incline-bench'); assert.equal(ask.searchParams.get('ex'), null);
  assert.equal(ask.searchParams.get('loadKg'), '60');
  const go = new URL(prepareWorkoutTracking(w, 'e1', 's1', { choice: { variant: 'barbell' } }), 'http://x/');
  assert.equal(go.pathname, '/curl-lab.html'); assert.equal(go.searchParams.get('ex'), 'bench'); assert.equal(go.searchParams.get('measured'), 'plate'); assert.equal(go.searchParams.get('speed'), null);
  const off = new URL(prepareWorkoutTracking(w, 'e2', 's2', { choice: { variant: 'pads' } }), 'http://x/');
  assert.equal(off.searchParams.get('speed'), 'off'); assert.ok(off.searchParams.get('why'));
  // Custom names outside the registry keep the old name match (a Zottman curl is still a curl).
  assert.equal(new URL(prepareWorkoutTracking(w, 'e3', 's3'), 'http://x/').searchParams.get('ex'), 'curl');
  assert.throws(() => prepareWorkoutTracking(w, 'e4', 's4'), /seated calf raise/i);
  assert.equal(cameraAvailable({ name: 'Seated Calf Raise' }), false);
  assert.equal(cameraAvailable({ name: 'Incline Bench' }), true);
  assert.equal(cameraAvailable({ name: 'Zottman Curl' }), true);
});

test('records say what was measured; the plate lost means not this exercise\'s speed', () => {
  assert.deepEqual([recordProfile('Bench Press', { measured: 'plate' }).matches, recordProfile('Bench Press', { measured: 'wrist' }).matches], [true, false]);
  const r = recordProfile('Pec Deck', { variant: 'pads' });
  assert.equal(r.variant, 'pads'); assert.equal(r.matches, false);
  assert.equal(samePoint('wristMid', 'wrist'), true); assert.equal(samePoint('forearmContact', 'wrist'), false);
});

test('coverage: every logger exercise and variant has a plan; none measures speed at the wrong point', () => {
  const rows = coverageRows(loggerExerciseNames());
  assert.equal(rows.filter((r) => r.status === 'no-profile').length, 0);
  for (const r of rows.filter((x) => x.status === 'speed')) assert.ok(samePoint(r.target, r.measured), `${r.name}/${r.variant}: ${r.target} vs ${r.measured}`);
});
