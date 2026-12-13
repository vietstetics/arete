import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectedFromRecord, buildRows, fillInOrder, parseReadings, summary, comparability, emptyAnnotations,
  buildCalibrationSet, saveCalibrationSet, listCalibrationSets, nextCode, saveSetup, loadSetup, lastExerciseId, CALIBRATION_KEY,
  calibrationPlan, calibrationUrl, cameraKind, refreshCalibrationSets,
} from '../services/calibration.js';
import { VALIDATION_KEY } from '../services/vbtProgress.js';
import { buildLiveSetRecord } from '../services/record.js';
import { vbtExercise, VBT_EXERCISES } from '../data/vbtExercises.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const record = (mcvs, extra = {}) => ({
  id: 'rec-1', units: 'm/s', measurementVersion: 'own-concentric-v2', version: 2, tracker: { source: 'machine' }, fps: 30, code: 'CAL-1211-1',
  reps: mcvs.map((m, i) => ({ n: i + 1, result: m == null ? 'unclear' : 'counted', velocity: m == null ? 'none' : 'ok', tStart: 10 + i * 3, tEnd: 11 + i * 3, mcv: m, why: m == null ? 'too short' : '' })),
  ...extra,
});
const stack = vbtExercise('lat-pulldown'), squat = vbtExercise('bb-back-squat');

test('body speed, stored timing and the video review use the same concentric window', () => {
  const live = buildLiveSetRecord({ scaled: true, velocityScale: 0.5, reps: [
    { result: 'counted', isStandard: true, startT: 2, vel: { start: 3.2, end: 3.8, mv: 1, dist: 0.6, dur: 0.6 } },
  ] });
  const [r] = detectedFromRecord(live, { clipT0: 1 }).detected;
  assert.deepEqual([r.tStart, r.tEnd, r.videoT, r.mcv], [3.2, 3.8, 2.2, 0.5]);
});

test('bad views, rejected speeds and wrong measurement points stay reviewable but cannot calibrate', () => {
  const rec = record([0.6, 1, 1.2, 0.8]);
  rec.reps[1].cameraView = { score: 0.3, ok: false };
  rec.reps[2].measurementQuality = { class: 'rejected' };
  rec.reps[3].measurementQuality = { class: 'unsupported' };
  const ann = { vitruve: [0.6, 0.5, 0.4, 0.3] };
  const rows = buildRows(detectedFromRecord(rec).detected, ann);
  assert.deepEqual(rows.map(r => r.status), ['valid', 'bad-view', 'bad-speed', 'bad-speed']);
  assert.equal(rows[1].arete, 1);
  assert.equal(summary(rows).actual, 4);
  assert.equal(summary(rows).matched, 1);
  assert.equal(summary(rows).maeMs, 0);
  rec.trackingProfile = { matches: false };
  assert.equal(summary(buildRows(detectedFromRecord(rec).detected, ann)).matched, 0);
});

test('detected reps are a frozen copy of what ARETE counted, timed in video seconds', () => {
  const { detected, uncounted } = detectedFromRecord(record([0.6, null, 0.5]), { clipT0: 9.5 });
  assert.deepEqual(detected.map((d) => [d.idx, d.n, d.mcv, d.videoT]), [[0, 1, 0.6, 0.5], [1, 3, 0.5, 6.5]]);
  assert.equal(uncounted.length, 1); assert.equal(uncounted[0].why, 'too short');
  // Speed that isn't in m/s is never shown as m/s.
  assert.equal(detectedFromRecord(record([0.6], { units: 'relative' })).detected[0].mcv, null);
});

test('difference is ARETE minus Vitruve and error % is against the Vitruve; missing and zero readings are handled', () => {
  const { detected } = detectedFromRecord(record([0.6, 0.5, 0.4, 0.3]));
  const ann = { vitruve: { 0: '0.5', 1: '', 2: '0' }, falseReps: {}, missed: [] };
  const rows = buildRows(detected, ann);
  assert.equal(rows[0].diff, 0.1); assert.equal(rows[0].errPct, 20); assert.equal(rows[0].status, 'valid');
  assert.equal(rows[1].status, 'needs-vitruve'); assert.equal(rows[1].diff, null);
  assert.equal(rows[2].status, 'bad-reference'); assert.equal(rows[2].errPct, null);
  assert.equal(rows[3].status, 'needs-vitruve');
});

test('a false rep keeps its time and speed, drops out of the numbering and the metrics, and can be undone', () => {
  const { detected } = detectedFromRecord(record([0.6, 0.9, 0.5]));
  const ann = { vitruve: { 0: 0.58, 1: 0.2, 2: 0.52 }, falseReps: { 1: { reason: 'jitter' } }, missed: [] };
  const rows = buildRows(detected, ann);
  assert.equal(rows[1].isFalse, true); assert.equal(rows[1].arete, 0.9); assert.equal(rows[1].videoT, 13); assert.equal(rows[1].actualN, null);
  assert.deepEqual(rows.map((r) => r.actualN), [1, null, 2]);
  const s = summary(rows);
  assert.equal(s.falseReps, 1); assert.equal(s.matched, 2); assert.equal(s.precision, 0.667); assert.equal(s.recall, 1);
  assert.equal(s.maeMs, 0.02);
  delete ann.falseReps[1];
  assert.equal(summary(buildRows(detected, ann)).matched, 3);
});

test('a missed rep is a false negative with no ARETE speed, and later readings stay on their reps', () => {
  const { detected } = detectedFromRecord(record([0.6, 0.5]));
  let ann = emptyAnnotations();
  ann.missed.push({ id: 'm1', afterDetected: 1, vitruve: 0.55, videoT: 12.2 });
  let rows = buildRows(detected, ann);
  assert.deepEqual(rows.map((r) => [r.kind, r.actualN]), [['detected', 1], ['missed', 2], ['detected', 3]]);
  assert.equal(rows[1].arete, null); assert.equal(rows[1].status, 'missed');
  // Readings in the Vitruve's order: 1st → detected 0, 2nd → the missed rep, 3rd → detected 1.
  ann = fillInOrder(rows, [0.61, 0.56, 0.49], ann);
  rows = buildRows(detected, ann);
  assert.deepEqual(rows.map((r) => r.vitruve), [0.61, 0.56, 0.49]);
  const s = summary(rows);
  assert.equal(s.actual, 3); assert.equal(s.missedReps, 1); assert.equal(s.recall, 0.667); assert.equal(s.precision, 1); assert.equal(s.matched, 2);
  // Flagging a rep afterwards never moves a typed reading to another rep.
  ann.falseReps[0] = { reason: null };
  rows = buildRows(detected, ann);
  assert.equal(rows[2].vitruve, 0.49); assert.equal(rows[1].vitruve, 0.56);
});

test('fillInOrder skips false reps', () => {
  const { detected } = detectedFromRecord(record([0.6, 0.9, 0.5]));
  const ann = { vitruve: {}, falseReps: { 1: { reason: null } }, missed: [] };
  const next = fillInOrder(buildRows(detected, ann), [0.58, 0.51], ann);
  assert.deepEqual(next.vitruve, { 0: 0.58, 2: 0.51 });
  assert.equal(ann.vitruve[0], undefined, 'the input is not mutated');
});

test('summary: MAE, MAPE, RMSE and signed bias from valid reps only', () => {
  const { detected } = detectedFromRecord(record([0.6, 0.4, 0.5]));
  const s = summary(buildRows(detected, { vitruve: { 0: 0.5, 1: 0.5, 2: '' }, falseReps: {}, missed: [] }));
  assert.equal(s.matched, 2); assert.equal(s.maeMs, 0.1); assert.equal(s.biasMs, 0); assert.equal(s.rmseMs, 0.1); assert.equal(s.mapePct, 20);
  const none = summary([]);
  assert.equal(none.maeMs, null); assert.equal(none.precision, null); assert.equal(none.recall, null);
});

test('parseReadings accepts lines, commas, spaces and decimal commas', () => {
  assert.deepEqual(parseReadings('0.62,0.58,0.55'), [0.62, 0.58, 0.55]);
  assert.deepEqual(parseReadings('0.62\n0,58  0.55;0.5'), [0.62, 0.58, 0.55, 0.5]);
  assert.deepEqual(parseReadings(''), []);
});

test('every exercise is measured where its tracking profile says: no taps, no body-part choice', () => {
  for (const x of VBT_EXERCISES) {
    const { plan, why } = calibrationPlan(x);
    if (plan) { assert.equal(plan.page, 'curl-lab.html', x.id); assert.ok(plan.speed, x.id); } else assert.ok(why, x.id);
  }
  assert.equal(calibrationPlan(stack).plan.measured, 'wrist');
  assert.equal(calibrationPlan(vbtExercise('leg-extension')).plan.measured, 'ankle');
  assert.equal(calibrationPlan(vbtExercise('seated-leg-curl')).plan.measured, 'ankle', 'registry name differs from the Vitruve list');
  assert.equal(calibrationPlan(squat).plan.measured, 'plate');
  assert.equal(cameraKind(squat), 'plate'); assert.equal(cameraKind(stack), 'body'); assert.equal(cameraKind(vbtExercise('cable-crunch')), null);
  const u = new URL(calibrationUrl(stack, { code: 'CAL-1211-1', weightKg: 50, clipKey: 'k1' }), 'http://x/');
  assert.equal(u.pathname, '/curl-lab.html');
  assert.deepEqual(['ex', 'measured', 'exerciseName', 'calib', 'code', 'vbt', 'loadKg', 'clip'].map((k) => u.searchParams.get(k)), ['pulldown', 'wrist', 'Lat pulldown', '1', 'CAL-1211-1', 'lat-pulldown', '50', 'k1']);
  assert.equal(u.searchParams.get('speed'), null);
  assert.ok(VBT_EXERCISES.filter((x) => calibrationPlan(x).plan).length >= 20);
});

test('comparability: the pulley never converts anything; the plate page needs the Vitruve on the bar', () => {
  assert.equal(comparability(stack, { attachment: 'handle', pulley: '4:1' }).ok, true, 'the hands and the handle move together');
  assert.equal(comparability(stack, { attachment: 'stack', pulley: '1:1' }).ok, true);
  assert.equal(comparability(stack, { attachment: 'stack', pulley: '2:1' }).ok, true, 'the pulley is stored, never a reason to drop reps');
  assert.equal(comparability(stack, { attachment: 'stack', pulley: 'unknown' }).ok, true);
  assert.equal(comparability(squat, { attachment: 'bar' }).ok, true);
  const off = comparability(squat, { attachment: 'belt' });
  assert.equal(off.ok, false); assert.match(off.why, /No conversion/);
  const { detected } = detectedFromRecord(record([0.6]));
  assert.equal(buildRows(detected, { vitruve: { 0: 0.5 }, falseReps: {}, missed: [] }, { comparable: false })[0].status, 'not-comparable');
});

test('a saved set carries everything needed later, and its valid pairs reach Speed accuracy once', () => {
  const store = mem(), rec = record([0.6, 0.9, 0.5]);
  const { detected, uncounted } = detectedFromRecord(rec, { clipT0: 0 });
  const ann = { vitruve: { 0: 0.58, 2: 0.52 }, falseReps: { 1: { reason: 'jitter' } }, missed: [{ id: 'm1', afterDetected: 3, vitruve: 0.45, videoT: 20 }] };
  const setup = { exerciseId: stack.id, weightKg: 50, pulley: '2:1', attachment: 'handle', notes: 'new cable' };
  const set = buildCalibrationSet({ setup, ex: stack, record: rec, raw: { id: rec.id, clipKey: 'CAL-1211-1-1', clipT0: 0, page: 'machine', source: 'file' }, detected, uncounted, annotations: ann, now: 1000 });
  for (const k of ['exerciseId', 'weightKg', 'pulley', 'attachment', 'notes', 'code', 'recordId', 'clipKey', 'algorithm', 'detected', 'annotations', 'rows', 'summary']) assert.ok(set[k] != null, k);
  assert.equal(set.pulley, '2:1'); assert.equal(set.algorithm.measurementVersion, 'own-concentric-v2');
  assert.equal(set.summary.actual, 3); assert.equal(set.summary.falseReps, 1); assert.equal(set.summary.missedReps, 1);
  assert.ok(saveCalibrationSet(store, set));
  assert.equal(listCalibrationSets(store).length, 1);
  let sessions = JSON.parse(store.getItem(VALIDATION_KEY));
  assert.equal(sessions.length, 1); assert.deepEqual(sessions[0].reps, [{ oursMv: 0.6, refMv: 0.58 }, { oursMv: 0.5, refMv: 0.52 }]);

  // Editing: the original ARETE output stays exactly as first saved, the revision counts up, nothing duplicates.
  const ann2 = { ...ann, falseReps: {} };
  const edited = buildCalibrationSet({ previous: set, setup: { ...setup, weightKg: 55 }, ex: stack, record: null, raw: {}, detected: [], uncounted: [], annotations: ann2, now: 2000 });
  assert.equal(edited.id, set.id); assert.equal(edited.revision, 2); assert.equal(edited.createdAt, 1000);
  assert.deepEqual(edited.detected, set.detected); assert.deepEqual(edited.algorithm, set.algorithm); assert.equal(edited.clipKey, set.clipKey); assert.equal(edited.recordId, set.recordId);
  assert.equal(edited.weightKg, 55);
  saveCalibrationSet(store, edited);
  assert.equal(listCalibrationSets(store).length, 1);
  sessions = JSON.parse(store.getItem(VALIDATION_KEY));
  assert.equal(sessions.length, 1); assert.equal(sessions[0].reps.length, 2, 'rep 2 has no Vitruve reading so it is not a pair');
  assert.ok(store.getItem(CALIBRATION_KEY).startsWith('['));
});

test('setup is remembered per exercise; codes count up through the day', () => {
  const store = mem();
  saveSetup(store, { exerciseId: 'lat-pulldown', weightKg: 50, pulley: '2:1', attachment: 'handle', notes: 'x' });
  assert.deepEqual(loadSetup(store, 'lat-pulldown'), { weightKg: 50, pulley: '2:1', attachment: 'handle', notes: 'x' });
  assert.equal(lastExerciseId(store), 'lat-pulldown');
  const day = new Date(2026, 11, 11, 10).getTime();
  assert.equal(nextCode(store, day), 'CAL-1211-1'); assert.equal(nextCode(store, day), 'CAL-1211-2');
  assert.equal(nextCode(store, new Date(2026, 11, 12, 10).getTime()), 'CAL-1212-1');
});

test('sets saved under the old pulley rule are recomputed and reach Speed accuracy, nothing else changes', () => {
  const store = mem(), rec = record([0.46, 0.41]);
  const { detected, uncounted } = detectedFromRecord(rec);
  const set = buildCalibrationSet({ setup: { exerciseId: stack.id, weightKg: 50, pulley: '2:1', attachment: 'stack' }, ex: stack, record: rec, raw: {}, detected, uncounted, annotations: { vitruve: { 0: 0.52, 1: 0.55 }, falseReps: {}, missed: [] }, now: 1000 });
  // As the phone saved it before: not comparable, no pairs.
  const old = { ...set, comparable: false, rows: set.rows.map((r) => ({ ...r, status: 'not-comparable', diff: null, errPct: null })), summary: { ...set.summary, matched: 0 } };
  store.setItem(CALIBRATION_KEY, JSON.stringify([old]));
  assert.equal(refreshCalibrationSets(store), 1);
  const now = listCalibrationSets(store)[0];
  assert.equal(now.comparable, true); assert.equal(now.summary.matched, 2); assert.equal(now.revision, old.revision);
  assert.deepEqual(now.detected, old.detected); assert.deepEqual(now.annotations, old.annotations);
  assert.equal(JSON.parse(store.getItem(VALIDATION_KEY))[0].reps.length, 2);
  assert.equal(refreshCalibrationSets(store), 0, 'nothing to do the second time');
});

test('camera provenance: the chosen spot, the phone and the recorded fps are kept on the set; the spot is remembered per exercise without the phone', async () => {
  const { buildCalibrationSet, cameraOf, saveSetup, loadSetup } = await import('../services/calibration.js');
  const { vbtExercise } = await import('../data/vbtExercises.js');
  const ex = vbtExercise('lat-pulldown');
  const setup = { exerciseId: ex.id, weightKg: 60, pulley: '2:1', attachment: 'stack', notes: '', camera: { yaw: 90, height: 'level', distance: 'normal', orientation: 'portrait', device: 'Test phone' } };
  const set = buildCalibrationSet({ setup, ex, record: { id: 'r1', fps: 30, reps: [], units: 'm/s' }, detected: [], uncounted: [], annotations: { vitruve: {}, falseReps: {}, missed: [] } });
  assert.deepEqual(set.camera, { yaw: 90, height: 'level', distance: 'normal', orientation: 'portrait', device: 'Test phone', fps: 30 });
  assert.equal(cameraOf({}, null).yaw, null, 'not recorded stays null, never a guess');
  const edited = buildCalibrationSet({ previous: set, setup: { ...setup, camera: { yaw: 45 } }, ex, record: null, detected: [], uncounted: [], annotations: set.annotations });
  assert.equal(edited.camera.yaw, 45); assert.equal(edited.camera.device, 'Test phone'); assert.equal(edited.camera.fps, 30);
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  saveSetup(storage, setup);
  assert.deepEqual(loadSetup(storage, ex.id).camera, { yaw: 90, height: 'level', distance: 'normal', orientation: 'portrait' });
});

test('movements ARETE saw but didn’t count sit in time order and can be given a Vitruve reading as reps it missed', () => {
  const { detected, uncounted } = detectedFromRecord(record([0.6, null, 0.5, null]));
  assert.deepEqual(uncounted.map((u) => u.uidx), [0, 1]);
  let ann = emptyAnnotations();
  let rows = buildRows(detected, ann, { uncounted });
  assert.deepEqual(rows.map((r) => [r.kind, r.status, r.actualN]), [['detected', 'needs-vitruve', 1], ['uncounted', 'not-counted', null], ['detected', 'needs-vitruve', 2], ['uncounted', 'not-counted', null]]);
  assert.equal(summary(rows).recall, 1, 'an unmarked movement is not a rep');
  ann = { ...ann, uncountedReps: { 0: { vitruve: '0.55' } } };
  rows = buildRows(detected, ann, { uncounted });
  assert.deepEqual(rows.map((r) => [r.kind, r.status, r.actualN, r.vitruve]), [['detected', 'needs-vitruve', 1, null], ['uncounted', 'missed', 2, 0.55], ['detected', 'needs-vitruve', 3, null], ['uncounted', 'not-counted', null, null]]);
  const s = summary(rows);
  assert.equal(s.missedReps, 1); assert.equal(s.actual, 3); assert.equal(s.recall, 0.667); assert.equal(s.matched, 0);
  // Sets saved before this keep working: no uncountedReps, no uidx.
  const old = buildRows(detected, { vitruve: {}, falseReps: {}, missed: [] }, { uncounted: uncounted.map(({ uidx, ...u }) => u) });
  assert.deepEqual(old.map((r) => r.key), ['d:0', 'u:0', 'd:1', 'u:1']);
});

test('pasting fills marked uncounted movements in order and keeps readings beyond the last row as missed reps', () => {
  const { detected, uncounted } = detectedFromRecord(record([0.6, null, 0.5]));
  const ann0 = { ...emptyAnnotations(), uncountedReps: { 0: { vitruve: null } } };
  const ann = fillInOrder(buildRows(detected, ann0, { uncounted }), [0.61, 0.4, 0.52, 0.45, 0.3], ann0, { now: 1000 });
  assert.deepEqual(ann.vitruve, { 0: 0.61, 1: 0.52 }); assert.equal(ann.uncountedReps[0].vitruve, 0.4);
  assert.deepEqual(ann.missed.map((m) => [m.afterDetected, m.vitruve]), [[2, 0.45], [2, 0.3]]);
  const rows = buildRows(detected, ann, { uncounted });
  assert.deepEqual(rows.map((r) => r.vitruve), [0.61, 0.4, 0.52, 0.45, 0.3]);
  assert.equal(summary(rows).actual, 5);
  const set = buildCalibrationSet({ setup: { exerciseId: 'lat-pulldown', pulley: '1:1', attachment: 'handle' }, ex: stack, record: record([0.6, null, 0.5]), detected, uncounted, annotations: ann, now: 5 });
  assert.equal(set.summary.missedReps, 3); assert.equal(set.rows[1].kind, 'uncounted'); assert.equal(set.rows[1].vitruve, 0.4);
});

test('calibration: a dip filmed from behind, in front or at a diagonal is read by the shoulders; side-on by the elbows', () => {
  const dip = vbtExercise('dip');
  assert.equal(calibrationPlan(dip).plan.ex, 'dip', 'no spot chosen: the registry default');
  for (const yaw of [90, 270]) assert.equal(calibrationPlan(dip, { yaw }).plan.ex, 'dip', `side-on ${yaw}°`);
  for (const yaw of [0, 45, 135, 180, 225, 315]) assert.equal(calibrationPlan(dip, { yaw }).plan.ex, 'dipShoulders', `${yaw}°`);
  const u = new URL(calibrationUrl(dip, { code: 'CAL-1213-1', yaw: 180 }), 'http://x/');
  assert.deepEqual([u.searchParams.get('ex'), u.searchParams.get('measured')], ['dipShoulders', 'shoulderMid']);
  assert.equal(calibrationPlan(vbtExercise('pull-up'), { yaw: 180 }).plan.ex, 'pullUpShoulders', 'other exercises keep their setup');
});
