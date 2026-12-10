// The prediction log (spec §54): append-only, deduplicated, bounded with an explicit count, and read back by the
// evaluations. Simulated data for tests only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendPredictions, compactRecord, logMeta, findPredictions, LOG_META_KEY } from '../services/store.js';
import { PREDICTION_LOG_KEY, loggedPredictions } from '../services/history.js';
import { resultRecord, decide } from '../services/engine.js';
import { describeUncertainty } from '../services/uncertainty.js';
import { evaluateTargetLoads } from '../services/validation.js';
import { strengthTrend } from '../services/progression.js';
import { modelById } from '../data/models.js';

const memory = (initial = {}, { quota = Infinity } = {}) => {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { if (v.length > quota) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
};
const record = (modelId, { value = 100, lower = 90, upper = 110, at = 1000, version = null, details = null, setId = 's1', key = '["k"]' } = {}) => {
  const model = { ...modelById(modelId), ...(version ? { version } : {}) };
  const result = { status: 'available', value, lower, upper, gates: [] };
  const decision = decide(model, result, { personal: { passed: true, reasons: [] }, experimental: true });
  return resultRecord({ model, type: model.type, value, lower, upper, units: 'kg', set: { setId, sessionId: 'w1', userId: 'u', exercise: { registryId: 'squat' } }, key,
    decision, uncertainty: describeUncertainty(result), generatedAt: at, details });
};

test('only estimates with a value are appended, once per id, and stored records are never edited', () => {
  const s = memory();
  const a = record('e1rm-individual-lv'), calc = record('velocity-loss');
  const first = appendPredictions(s, [a, calc]);
  assert.deepEqual([first.added, first.skipped], [1, 1]);
  const stored = s.data[PREDICTION_LOG_KEY];
  const again = appendPredictions(s, [{ ...a, value: 999 }]);
  assert.deepEqual([again.added, again.duplicates], [0, 1]);
  assert.equal(s.data[PREDICTION_LOG_KEY], stored, 'a repeat with the same id changes nothing');
  assert.equal(loggedPredictions(s)[0].value, 100);
  assert.deepEqual(Object.keys(compactRecord(a)).filter((k) => !(k in loggedPredictions(s)[0])), []);
});

test('Historical predictions retain their original model version', () => {
  const s = memory();
  appendPredictions(s, [record('e1rm-individual-lv', { at: 1000 })]);
  appendPredictions(s, [record('e1rm-individual-lv', { at: 2000, version: '1.1.0' })]);
  const log = findPredictions(s, { type: 'e1rm' });
  assert.deepEqual(log.map((r) => r.modelVersion), ['1.0.0', '1.1.0']);
  assert.notEqual(log[0].id, log[1].id);
});

test('past the cap the oldest records are removed and counted, never silently', () => {
  const s = memory();
  const many = [1, 2, 3, 4, 5].map((i) => record('e1rm-individual-lv', { value: 100 + i, lower: 90, upper: 120, at: i * 1000 }));
  const r = appendPredictions(s, many, { cap: 3, now: 9000 });
  assert.deepEqual([r.added, r.dropped, r.size], [5, 2, 3]);
  assert.deepEqual(loggedPredictions(s).map((x) => x.at), [3000, 4000, 5000]);
  assert.deepEqual(logMeta(s), { dropped: 2, lastDroppedAt: 9000, oldestKeptAt: 3000 });
  assert.ok(LOG_META_KEY.startsWith('arete_'), 'synced with the account like the log');
});

test('a full storage quota leaves the log as it was and reports the error', () => {
  const s = memory({}, { quota: 10 });
  const r = appendPredictions(s, [record('e1rm-individual-lv')]);
  assert.equal(r.added, 0);
  assert.equal(r.error, 'QuotaExceededError');
  assert.equal(s.getItem(PREDICTION_LOG_KEY), null);
});

test('logged records feed the evaluations: target loads and the estimated-strength trend', () => {
  const s = memory();
  const target = record('target-load-velocity', { value: 71, lower: 68, upper: 74, at: 1000, key: 'KEY', details: { targetVelocity: 0.9, suggestedLoadKg: 70, predictedVelocity: { estimate: 0.9, lower: 0.85, upper: 0.95 } } });
  const e1rm = record('e1rm-individual-lv', { at: 2000, key: 'KEY', details: { calibratedAt: 500 } });
  appendPredictions(s, [target, e1rm]);
  const ev = evaluateTargetLoads([], loggedPredictions(s));
  assert.equal(ev.unmatched.length, 1, 'read as a target-load prediction (no set matched it yet)');
  assert.equal(ev.unmatched[0].predictionId, target.id);
  const trend = strengthTrend(loggedPredictions(s), []);
  assert.deepEqual(trend.estimates.map((x) => [x.value, x.calibrationAt, x.modelVersion]), [[100, 500, '1.0.0']]);
});
