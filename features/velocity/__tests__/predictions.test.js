// The pages' prediction entry point is a thin adapter over ARETE Predict (features/predict/services/engine.js).
// The science is tested in features/predict/__tests__; these tests hold the adapter to the pages' contract.
// Simulated data for tests only, never a baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_VERSION, predictionProfile, profileKey, strengthProfileKey, predictionsForSet, pageShape, EPLEY_RETIRED } from '../services/predictions.js';
import { ENGINE_VERSION } from '../../predict/services/engine.js';
import { PREDICTION_LOG_KEY, loggedPredictions } from '../../predict/services/history.js';
import { syntheticRecords } from '../../../scripts/predict/synthetic.mjs';

const { records } = syntheticRecords({ seed: 3 });
const last = records.at(-1), history = records.slice(0, -1);
const FIELDS = ['status', 'estimate', 'range', 'reason', 'category'];
const memory = () => { const data = {}; return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = String(v); } }; };

test('profile identity separates people, exact equipment, endpoint, measurement source, lens and convention', () => {
  const base = { userId: 'u', exerciseId: 'squat', equipmentKey: 'bar', source: 'plate', units: 'm/s', metric: 'mean-concentric-velocity', rirEndpoint: 'technical' };
  const key = (over) => profileKey(predictionProfile({ ...base, ...over }));
  assert.ok(key({}));
  for (const over of [{ userId: 'v' }, { equipmentKey: 'other-bar' }, { rirEndpoint: 'momentary' }, { source: 'pose' }, { units: 'relative' }, { lens: '0.5x' }]) assert.notEqual(key(over), key({}), JSON.stringify(over));
  assert.equal(key({ rirEndpoint: null }), null, 'no endpoint, no RIR profile');
  assert.ok(strengthProfileKey(predictionProfile({ ...base, rirEndpoint: null })), 'strength profiles need no endpoint');
});

test('every field the logger and camera pages read is present', () => {
  const p = predictionsForSet(last, history, { experimental: false });
  assert.equal(p.version, MODEL_VERSION);
  assert.equal(p.engineVersion, ENGINE_VERSION);
  for (const k of ['rir', 'rpe', 'oneRm', 'repetitionOneRm', 'velocity1RM', 'repetition1RM']) for (const f of FIELDS) assert.ok(f in p[k], `${k}.${f}`);
  assert.ok(Array.isArray(p.records) && p.records.length > 0, 'the §54 records come back when no storage is given');
});

test('estimates read available only when Predict shows them: experimental setting on and the person’s evaluation passed', () => {
  const off = predictionsForSet(last, history, { experimental: false });
  for (const k of ['rir', 'rpe', 'oneRm', 'rtf', 'relativeIntensity']) {
    assert.equal(off[k].status, 'unavailable', k);
    assert.equal(off[k].estimate, null, k);
    assert.match(off[k].reason, /Experimental predictions are off/, k);
  }
  assert.equal(off.velocityLoss.status, 'available', 'measured analytics are not experimental');
  assert.equal(off.velocityLoss.category, 'CALCULATED');
  const on = predictionsForSet(last, history, { experimental: true });
  for (const k of ['rir', 'oneRm']) {
    assert.equal(on[k].status, 'available', `${k}: ${on[k].reason}`);
    assert.equal(on[k].category, 'EXPERIMENTAL');
  }
  assert.ok(Number.isInteger(on.rir.estimate) && on.rir.range.every(Number.isInteger) && on.rir.range[0] >= 0, 'RIR in whole repetitions, never below zero');
  const cold = predictionsForSet(last, [], { experimental: true });
  for (const k of ['rir', 'rpe', 'oneRm']) assert.equal(cold[k].status, 'unavailable', `${k}: no history, no estimate`);
});

test('Epley is research only in Predict and never shown, whatever the set says', () => {
  const manual = { id: 'manual', at: 1, loadKg: 100, completedReps: 5, reportedEffort: { enteredAs: 'rir', rir: 1 }, epleySupported: true, reps: [] };
  const p = predictionsForSet(manual, [], { experimental: true, epleySupported: true });
  assert.equal(p.repetitionOneRm.status, 'unavailable');
  assert.equal(p.repetitionOneRm.reason, EPLEY_RETIRED);
  assert.equal(p.repetition1RM, p.repetitionOneRm);
  for (const k of ['rir', 'rpe', 'oneRm']) assert.equal(p[k].status, 'unavailable');
});

test('the record is never modified, and the current set, its session and later sets never influence it', () => {
  const target = records.find((r) => r.failureEndpoint && r.at > records[records.length / 2 | 0].at);
  const before = structuredClone(target);
  const earlier = records.filter((r) => r.at < target.at && r.sessionId !== target.sessionId);
  const now = Date.UTC(2026, 3, 1);
  const a = predictionsForSet(target, earlier, { experimental: true, now }), b = predictionsForSet(target, records, { experimental: true, now });
  for (const k of ['rir', 'rpe', 'oneRm', 'rtf']) assert.deepEqual(a[k], b[k], k);
  assert.deepEqual(target, before);
});

test('with storage, computed estimates go to the prediction log instead of the result', () => {
  const storage = memory();
  const p = predictionsForSet(last, history, { experimental: false, storage });
  assert.equal(p.records, undefined, 'not stored inside the workout');
  assert.ok(p.logged.added > 0);
  const log = loggedPredictions(storage);
  assert.equal(log.length, p.logged.added);
  assert.ok(log.every((r) => r.eligibility === 'available' && r.modelVersion && r.engineVersion === ENGINE_VERSION));
  assert.ok(log.some((r) => r.category === 'UNAVAILABLE'), 'hidden estimates are kept for evaluation too');
  const again = predictionsForSet(last, history, { experimental: false, storage, now: Date.now() + 5 });
  assert.equal(again.logged.added, 0, 'the same estimates are not logged twice');
  assert.ok(storage.data[PREDICTION_LOG_KEY]);
});

test('pageShape: unavailable items carry their headline and reasons, never a number', () => {
  const p = pageShape({ shown: false, label: 'Estimated RIR', modelId: 'rir-individual-linear', category: 'UNAVAILABLE', headline: 'RIR prediction requires personal calibration.',
    reasons: [{ code: 'personal-calibration-required', message: 'Personal calibration required.', detail: 'Needs confirmed failure sets.' }] });
  assert.deepEqual([p.status, p.estimate, p.range], ['unavailable', null, null]);
  assert.match(p.reason, /^RIR prediction requires personal calibration\. Needs confirmed failure sets\.$/);
});
