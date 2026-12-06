import test from 'node:test';
import assert from 'node:assert/strict';
import { VBT_EXERCISES, vbtExercise, vbtExercisesForCamera, exerciseIdForSession } from '../data/vbtExercises.js';
import { stats, statusOf, repsNeeded, vbtProgress, sessionFromSet, oursFromRecord, adviceFor, parseVitruve, VBT_TARGET } from '../services/vbtProgress.js';
import { compareSet, parseReference } from '../services/compare.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function gauss(rand) { return Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()); }
// n paired reps: Vitruve speed v, camera v·(1 + bias) with per-rep scatter (%), ROMs with a scale error.
function session(exerciseId, n, { biasPct = 0, sdPct = 3, distPct = 0, seed = 1, at = 1, lens } = {}) {
  const rand = rng(seed);
  const reps = Array.from({ length: n }, (_, i) => {
    const ref = 0.3 + 0.8 * rand(), refRom = 50;
    const ours = ref * (1 + (biasPct + sdPct * gauss(rand)) / 100);
    return { i: i + 1, result: 'counted', oursMv: ours, refMv: ref, oursRom: refRom * (1 + distPct / 100), refRom };
  });
  return { at, exerciseId, reps, pairs: reps.map((r) => ({ ours: r.oursMv, ref: r.refMv })), ...(lens ? { lens } : {}) };
}

test('the list: unique ids, every exercise says where the Vitruve clips, camera modes are real', () => {
  const ids = VBT_EXERCISES.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  const modes = new Set(['machine', 'squat', 'bench', 'deadlift', 'shoulderPress', 'row', 'tbar', 'hipThrust', 'press', 'fly', 'dip', 'pulldown', 'pullUp', 'backExtension', 'lateral', 'curl', 'triceps', 'legExtension', 'hackSquat', 'legCurl', 'hipAbduction', 'hipAdduction', 'calfRaise']);
  for (const x of VBT_EXERCISES) {
    assert.ok(['bar', 'stack', 'sled', 'lever', 'free', 'body', 'none'].includes(x.how), x.id);
    assert.ok(x.camera === null || modes.has(x.camera), `${x.id}: ${x.camera}`);
  }
  assert.equal(VBT_EXERCISES.length, 28);
  assert.equal(vbtExercisesForCamera('squat')[0].id, 'bb-back-squat');
  assert.equal(exerciseIdForSession({ lift: 'Back squat' }), 'bb-back-squat');   // older lab sessions
  assert.equal(exerciseIdForSession({ exerciseId: 'pec-deck', lift: 'x' }), 'pec-deck');
  assert.equal(exerciseIdForSession({ lift: 'Dumbbell curl' }), null);
});

test('stats recover a planted bias, spread and scale error', () => {
  const s = session('bb-back-squat', 400, { biasPct: 2, sdPct: 3, distPct: 2.5, seed: 3 });
  const pairs = s.reps.map((r) => ({ ours: r.oursMv, ref: r.refMv, oursRom: r.oursRom, refRom: r.refRom, session: 1 }));
  const st = stats(pairs);
  assert.equal(st.n, 400);
  assert.ok(Math.abs(st.biasPct - 2) < 0.5, String(st.biasPct));
  assert.ok(Math.abs(st.sdPct - 3) < 0.4, String(st.sdPct));
  assert.ok(Math.abs(st.ciPct - 1.96 * 3 / 20) < 0.1, String(st.ciPct));
  assert.equal(st.split.distancePct, 2.5);
  // speed = distance / time: a +2% speed with +2.5% distance means time read about +0.5% long
  assert.ok(Math.abs(st.split.timingPct - 0.5) < 0.6, String(st.split.timingPct));
});

test('status: waiting, ready, collecting, needs a fix, validated, not by speed', () => {
  const ex = vbtExercise('bb-back-squat'), stack = vbtExercise('pec-deck'), none = { how: 'none' };
  const st0 = stats([]);
  assert.equal(statusOf(ex, st0), 'ready');
  assert.equal(statusOf(stack, st0), 'ready');   // the machine camera follows the stack
  assert.equal(statusOf({ how: 'stack', same: false }, st0), 'waiting');
  assert.equal(statusOf(none, st0), 'untracked');
  const run = (o) => { const s = session('bb-back-squat', o.n, o); return stats(s.reps.map((r) => ({ ours: r.oursMv, ref: r.refMv, session: 1 }))); };
  assert.equal(statusOf(ex, run({ n: 40, seed: 2 })), 'collecting');
  assert.equal(statusOf(ex, run({ n: 150, biasPct: 4, seed: 4 })), 'fixing');
  const good = run({ n: 400, biasPct: 0.3, sdPct: 3, seed: 5 });
  assert.equal(statusOf(ex, good), 'validated');
  assert.equal(statusOf(ex, run({ n: 250, biasPct: 0.3, seed: 6 })), 'collecting');   // not enough reps yet
  assert.match(adviceFor(ex, good, 'validated'), /Validated/);
});

test('reps needed grows with the spread, never below the target', () => {
  assert.equal(repsNeeded({ n: 0, sdPct: NaN }), VBT_TARGET.reps);
  assert.equal(repsNeeded({ n: 50, sdPct: 3 }), VBT_TARGET.reps);          // (1.96·3/0.5)² ≈ 139
  assert.equal(repsNeeded({ n: 50, sdPct: 6 }), Math.ceil((1.96 * 6 / 0.5) ** 2));
});

test('the dashboard totals, by exercise and lens', () => {
  const sessions = [session('bb-back-squat', 120, { seed: 7, at: 10 }), session('bb-back-squat', 30, { seed: 8, at: 20, lens: '0.5x' }), session('pec-deck', 10, { seed: 9, at: 30 }), { at: 40, lift: 'Bench press', pairs: [{ ours: 0.5, ref: 0.51 }] }];
  const { rows, totals } = vbtProgress(sessions);
  const squat = rows.find((x) => x.ex.id === 'bb-back-squat');
  assert.equal(squat.n, 150); assert.equal(squat.sessions, 2);
  assert.equal(squat.lenses['1x'].n, 120); assert.equal(squat.lenses['0.5x'].n, 30);
  assert.equal(rows.find((x) => x.ex.id === 'bb-bench').n, 1);
  assert.equal(rows.find((x) => x.ex.id === 'pec-deck').status, 'collecting');
  assert.equal(totals.reps, 161);
  assert.ok(totals.progress > 0 && totals.progress < 1);
});

test('a camera-page set and the Vitruve’s numbers become a saved session', () => {
  const record = { id: 'r1', tracker: 'plate3d-live', fps: 60, exercise: 'Back Squat', reps: [
    { n: 1, result: 'counted', velocity: 'ok', mcv: 0.61, distance: 0.49 },
    { n: 2, result: 'counted', velocity: 'ok', mcv: 0.55, distance: 0.48 },
  ] };
  const ref = parseVitruve('0.60, 48\n0.56, 48');
  assert.deepEqual(ref.map((x) => [x.mv, x.romCm]), [[0.6, 48], [0.56, 48]]);
  assert.equal(parseVitruve('0.60, 0.95')[0].pv, 0.95);   // two speeds: mean and peak
  assert.ok(parseReference('0.60, 48').length === 1);
  const c = compareSet(oursFromRecord(record), ref, { scaled: true });
  const s = sessionFromSet({ exerciseId: 'bb-back-squat', record, comparison: c, lens: '1x', at: 5 });
  assert.equal(s.reps.length, 2);
  assert.deepEqual([s.reps[0].oursRom, s.reps[0].refRom], [49, 48]);
  const st = vbtProgress([s]).rows.find((x) => x.ex.id === 'bb-back-squat');
  assert.equal(st.n, 2);
});

test('every exercise links to a real muscle action (or none where the database has no entry)', async () => {
  const { MUSCLE_ACTIONS } = await import('../../muscles/data/muscleActions.js');
  const ids = new Set(MUSCLE_ACTIONS.map((a) => a.id));
  for (const x of VBT_EXERCISES) assert.ok(x.action === null || ids.has(x.action), `${x.id}: ${x.action}`);
  assert.equal(vbtExercise('lat-pulldown').action, 'latissimus-dorsi-lower');
});

test('every machine exercise opens the machine camera; barbell lifts keep the plate page', async () => {
  const { cameraUrlFor } = await import('../data/vbtExercises.js');
  assert.equal(cameraUrlFor(vbtExercise('lat-pulldown')), 'machine-cam.html?exercise=lat-pulldown');
  assert.equal(cameraUrlFor(vbtExercise('bb-back-squat')), 'curl-lab.html?ex=squat');
  for (const x of VBT_EXERCISES) assert.ok(x.same, `${x.id} measured at the Vitruve's point`);
});

test('machine notes point at real exercises and kinds', async () => {
  const { VBT_MACHINES, MACHINE_KINDS } = await import('../data/vbtMachines.js');
  const { vbtExercise } = await import('../data/vbtExercises.js');
  for (const [id, list] of Object.entries(VBT_MACHINES)) {
    assert.ok(vbtExercise(id), id);
    for (const m of list) { assert.ok(MACHINE_KINDS[m.kind], `${id}: ${m.kind}`); assert.ok(!m.src || m.src.startsWith('https://')); }
  }
});
