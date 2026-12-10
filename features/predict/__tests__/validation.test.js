// Stage 6 (spec §49–§52, §60–§61, §68): partitions, leakage, final-test protection, outcome evaluations, coverage and
// the machine-readable report. Synthetic sets for tests only, never a baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import {
  sessionFolds, rowsIn, partitionParticipants, leakageCheck, liveInputs, recordFinalLook, clusterBootstrap, seededRandom, predictionAgreement,
  evaluateTargetLoads, replayLoadPrescriptions, trendCheck, evaluateReadiness, evaluateRecovery, summariseRepetitions, predictionCoverage,
  validationReport, consumerModels, coverageCheck, conformalScale,
} from '../services/validation.js';
import { repetitionModels, predictSetRepetitions } from '../services/repetitions.js';
import { calibrationPoints, calibrationSessions, fitProfile, targetVelocityLoad } from '../services/strength.js';
import { setRecord, lvVelocity, T0 } from './fixtures.js';

const DAY = 864e5;
const CAL = { protocol: 'load-velocity', rested: true, version: 1 };
const NOISE = [0.02, -0.02, -0.02, 0.02];
const adapt = (records) => records.map((r) => adaptSet(r));
const close = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const calibration = (session, { loads = [40, 60, 80, 100], noise = NOISE } = {}) => loads.map((L, i) => {
  const v = lvVelocity(L, { noise: noise[i % noise.length] });
  return setRecord([v, +(v - 0.03).toFixed(4)], { loadKg: L, session, setNumber: i + 1, predictCalibration: CAL });
});
const N_AT = { 70: 10, 80: 7, 90: 4 };
const speeds = (N, { floor = 0.25, step = 0.06, jitter = [] } = {}) => Array.from({ length: N }, (_, i) => +(floor + step * (N - 1 - i) + (jitter[i] ?? 0)).toFixed(4));
const failureSet = (loadKg, session, setNumber, opts = {}) => setRecord(speeds(opts.N ?? N_AT[loadKg], opts), { loadKg, session, setNumber, failure: true });
const sessionSets = (session, opts) => [70, 80, 90].map((L, i) => failureSet(L, session, i + 1, opts));

test('session folds: selection steps fit only on earlier sessions; the latest session is the final test', () => {
  const rows = [3, 0, 2, 1, 0].map((s, i) => ({ sessionId: `w-${s}`, at: T0 + s * DAY + i }));
  const f = sessionFolds(rows);
  assert.deepEqual(f.sessions, ['w-0', 'w-1', 'w-2', 'w-3']);
  assert.deepEqual(f.final, { train: ['w-0', 'w-1', 'w-2'], test: ['w-3'] });
  assert.deepEqual(f.selection, [{ train: ['w-0'], test: 'w-1' }, { train: ['w-0', 'w-1'], test: 'w-2' }]);
  for (const step of [...f.selection, { train: f.final.train, test: f.final.test }]) {
    const check = leakageCheck(rowsIn(rows, step.train), rowsIn(rows, step.test), { groups: { session: (r) => r.sessionId }, temporal: true });
    assert.ok(check.ok, JSON.stringify(check.problems));
  }
  const one = sessionFolds(rows.filter((r) => r.sessionId === 'w-0'));
  assert.equal(one.final, null);
  assert.equal(one.reasons[0].code, 'insufficient-history');
});

test('leakage: repetitions of one set, shared sessions and future training rows are caught', () => {
  const train = [{ sessionId: 'a', setId: 's1', at: 1 }, { sessionId: 'b', setId: 's2', at: 2 }];
  const test2 = [{ sessionId: 'c', setId: 's2', at: 3 }];
  const r = leakageCheck(train, test2, { groups: { set: (x) => x.setId, session: (x) => x.sessionId } });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, [{ kind: 'set', shared: ['s2'] }], 'a set split across partitions leaks its repetitions');
  const late = leakageCheck([{ sessionId: 'z', at: 10 }], [{ sessionId: 'y', at: 5 }], { groups: { session: (x) => x.sessionId }, temporal: true });
  assert.equal(late.problems[0].kind, 'time');
});

test('population partitions group by participant with a fixed hash and need explicit fractions', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({ userId: `P${i % 12}`, v: i }));
  assert.throws(() => partitionParticipants(rows), /fractions/);
  const fractions = { development: 0.6, selection: 0.2, final: 0.2 };
  const a = partitionParticipants(rows, { fractions }), b = partitionParticipants(rows, { fractions });
  assert.deepEqual(a.participants, b.participants, 'deterministic');
  for (const part of ['development', 'selection', 'final']) {
    for (const r of a[part]) assert.equal(a.participants[r.userId], part, 'every row of a participant sits in their one partition');
  }
  assert.ok(leakageCheck(a.development, a.final, { groups: { participant: (r) => r.userId } }).ok);
});

test('live inputs drop future repetitions and every outcome; predictions are identical with or without them', () => {
  const sets = adapt([...sessionSets(0), ...sessionSets(1), ...sessionSets(2, { jitter: [0.01, -0.01] })]);
  const entry = repetitionModels(sets).models[0];
  const live = adaptSet(failureSet(80, 3, 1));
  for (let i = 1; i <= live.reps.length; i++) {
    const view = liveInputs(live, i);
    assert.equal(view.reps.length, i);
    assert.equal(view.failure.confirmed, false);
    assert.equal(view.reported.rir, null);
    const a = predictSetRepetitions(entry, live, i), b = predictSetRepetitions(entry, view, i);
    assert.deepEqual([a.rir.value, a.rir.lower, a.rir.upper, a.rtf.value], [b.rir.value, b.rir.lower, b.rir.upper, b.rtf.value], `rep ${i}`);
  }
});

test('final-test data cannot influence model fitting or selection', () => {
  const base = [...sessionSets(0), ...sessionSets(1), ...sessionSets(2, { jitter: [0.01, -0.01, 0.02] })];
  const altered = [...sessionSets(0), ...sessionSets(1), ...[70, 80, 90].map((L, i) => failureSet(L, 2, i + 1, { floor: 0.5, step: 0.11 }))];
  const a = repetitionModels(adapt(base)).models[0], b = repetitionModels(adapt(altered)).models[0];
  assert.equal(a.finalTestSession, 'w-2');
  assert.deepEqual(a.trainedOnSessions, ['w-0', 'w-1']);
  assert.deepEqual(a.models.linear.fit.coefficients, b.models.linear.fit.coefficients, 'the deployed model never saw the final session');
  assert.deepEqual(a.selection, b.selection, 'the choice uses the selection sessions only');
  assert.notDeepEqual(a.evaluation['rir-linear'].final.overall.mae, b.evaluation['rir-linear'].final.overall.mae, 'only the final result changes');
  const s = summariseRepetitions(adapt(base)).entries[0];
  assert.ok(s.sealed.includes('rir-quadratic') && !s.sealed.includes(s.rir.modelId), 'other candidates’ final results stay sealed');
  assert.equal('rir-quadratic' in s, false);
});

test('final-test ledger: repeat looks by one model stay independent; a second model spends the test', () => {
  const look = { family: 'rir', modelId: 'rir-individual-linear', key: 'k', finalSessions: ['w-9'], modelVersion: '1.0.0', fingerprint: 'aaaa' };
  let r = recordFinalLook([], look);
  assert.equal(r.entry.independent, true);
  r = recordFinalLook(r.ledger, look);
  assert.equal(r.entry.independent, true);
  assert.equal(r.entry.repeat, true);
  const switched = recordFinalLook(r.ledger, { ...look, modelId: 'rir-from-rtf', fingerprint: 'cccc' });
  assert.equal(switched.entry.independent, false, 'every RIR candidate shares the setup’s one final test');
  r = recordFinalLook(r.ledger, { ...look, modelId: 'rir-individual-quadratic', fingerprint: 'bbbb' });
  assert.equal(r.entry.independent, false, 'linear and quadratic candidates share one final test');
  assert.match(r.entry.note, /selection result/);
  r = recordFinalLook(r.ledger, look);
  assert.equal(r.entry.independent, false, 'once spent, it stays spent');
  assert.equal(recordFinalLook(r.ledger, { ...look, finalSessions: ['w-10'] }).entry.independent, true, 'a new final session is a new test');
});

test('cluster bootstrap resamples whole clusters, is reproducible, and refuses a single cluster', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ c: i % 6, predicted: i % 6, actual: 0 }));
  const stat = (rs) => rs.reduce((s, r) => s + Math.abs(r.predicted - r.actual), 0) / rs.length;
  const a = clusterBootstrap(rows, { clusterOf: (r) => r.c, statistic: stat, iterations: 500, seed: 7 });
  const b = clusterBootstrap(rows, { clusterOf: (r) => r.c, statistic: stat, iterations: 500, seed: 7 });
  assert.deepEqual(a, b);
  assert.equal(a.clusters, 6);
  close(a.estimate, 2.5);
  assert.ok(a.lower <= a.estimate && a.estimate <= a.upper);
  assert.equal(clusterBootstrap(rows.map((r) => ({ ...r, c: 0 })), { clusterOf: (r) => r.c, statistic: stat }), null);
  const rand = seededRandom(3), first = [rand(), rand()];
  const again = seededRandom(3);
  assert.deepEqual(first, [again(), again()]);
  const ag = predictionAgreement([{ predicted: 1, actual: 0.9 }, { predicted: 2, actual: 2.2 }, { predicted: 3, actual: 3 }]);
  close(ag.bias, (0.1 - 0.2 + 0) / 3, 1e-12);
});

test('target loads: logged prescriptions are judged by the velocity achieved at the suggested load later that session', () => {
  const cal = adapt(calibration(0));
  const profile = fitProfile(calibrationSessions(calibrationPoints(cal).points)[0]);
  const at = T0 + 3 * DAY;
  const pred = { id: 'p1', ...targetVelocityLoad(profile, 0.9, { incrementKg: 2.5 }), at, sessionId: 'w-1' };
  assert.equal(pred.suggestedLoadKg, 70);
  const achieved = setRecord([0.86, 0.88, 0.84], { loadKg: 70, session: 1, setNumber: 2 });
  const other = setRecord([0.5], { loadKg: 100, session: 1, setNumber: 3 });
  const r = evaluateTargetLoads(adapt([...calibration(0), achieved, other]), [pred, { ...pred, id: 'p2', sessionId: 'w-5' }]);
  assert.equal(r.rows.length, 1);
  assert.equal(r.unmatched.length, 1);
  const row = r.rows[0];
  close(row.achieved, 0.88, 1e-12, 'fastest of the first three valid repetitions');
  close(row.errorVsTarget, 0.88 - 0.9, 1e-12);
  close(row.predictedAtLoad, profile.a + profile.b * 70, 1e-9);
  close(r.prescription.bias, 0.9 - 0.88, 1e-12, 'positive bias = slower than the target');
  assert.equal(r.model.intervals, 1);
});

test('replayed prescriptions use the latest earlier profile, skip calibration sets and loads outside its range', () => {
  const later = [setRecord([0.95, 0.9], { loadKg: 70, session: 1, setNumber: 1 }), setRecord([0.7], { loadKg: 70, session: 1, setNumber: 2 }),
    setRecord([0.3], { loadKg: 150, session: 1, setNumber: 3 })];
  const r = replayLoadPrescriptions(adapt([...calibration(0), ...calibration(2), ...later]));
  assert.equal(r.rows.length, 1, 'one first set at 70 kg; the second 70 kg set is fatigued and skipped; calibration sets are never replayed');
  assert.equal(r.outsideRange, 1);
  close(r.rows[0].actual, 0.95);
  assert.ok(r.rows[0].lower < r.rows[0].predicted && r.rows[0].predicted < r.rows[0].upper);
});

test('readiness: reliability from repeated sessions, a trend check, and walk-forward classification', () => {
  const stable = [0.81, 0.79, 0.8, 0.82, 0.8, 0.79];
  const sets = adapt(stable.map((v, s) => setRecord([v, v - 0.02], { loadKg: 60, session: s, setNumber: 1 })));
  const r = evaluateReadiness(sets);
  assert.equal(r.groups.length, 1);
  const g = r.groups[0];
  assert.equal(g.sessions, 6);
  const d = stable.slice(1).map((v, i) => v - stable[i]), md = d.reduce((s, x) => s + x, 0) / d.length;
  const te = Math.sqrt(d.reduce((s, x) => s + (x - md) ** 2, 0) / (d.length - 1)) / Math.SQRT2;
  close(g.typicalError, te, 1e-12);
  close(g.sdc95, 1.96 * Math.SQRT2 * te, 1e-12);
  assert.equal(g.trend.flagged, false);
  assert.equal(r.replays.length, 5, 'every session after the first is judged from earlier sessions only');
  assert.equal(r.classifications.insufficient, 2, 'sessions 2 and 3 have fewer than three earlier sessions');
  const rising = trendCheck([0.7, 0.72, 0.74, 0.761, 0.779, 0.8]);
  assert.equal(rising.flagged, true, 'a steady climb is a trend, not usual variation');
  assert.equal(trendCheck([0.7, 0.71]), null);
});

test('recovery: observations are collected, no prediction is evaluated', () => {
  const sets = adapt([setRecord([0.8, 0.75], { loadKg: 80, session: 0, setNumber: 1 }), setRecord([0.76, 0.7], { loadKg: 80, session: 0, setNumber: 2, restSec: 120 })]);
  const r = evaluateRecovery(sets);
  assert.equal(r.status, 'unsupported');
  assert.equal(r.observations, 1);
  assert.equal(r.withRest, 1);
  assert.equal(r.reasons[0].code, 'unsupported-model');
});

test('coverage: every set is counted, with the reasons the rest could not be used', () => {
  const sets = adapt([...calibration(0), setRecord([0.5], { loadKg: 80, predictCalibration: { ...CAL, rested: false } }),
    setRecord([0.6], { loadKg: 80, maximalIntent: false }), failureSet(80, 0, 6)]);
  const c = predictionCoverage(sets);
  assert.equal(c.sets, 7);
  assert.equal(c.loadVelocity.labelled, 5);
  assert.equal(c.loadVelocity.used, 4);
  assert.equal(c.loadVelocity.reasons['outside-calibration'], 1);
  assert.equal(c.repetitions.confirmedFailureSets, 1);
  assert.equal(c.speedComparisons.reasons['intent-required'], 1);
});

test('the report is machine-readable, pseudonymised, records final looks and never releases a model', () => {
  const records = [...calibration(0), ...calibration(1), ...sessionSets(2), ...sessionSets(3), ...sessionSets(4, { jitter: [0.01, -0.02] })];
  const { report, ledger } = validationReport({ sets: adapt(records), source: 'unit test', synthetic: true, generatedAt: T0 });
  const text = JSON.stringify(report);
  assert.ok(!text.includes('lifter@example.test'), 'no person identifier leaves the dataset');
  assert.ok(text.includes('person-1'));
  assert.match(report.warning, /SYNTHETIC/);
  assert.ok(report.release.every((r) => r.decision !== 'release-eligible'));
  assert.ok(report.release.some((r) => r.modelId === 'rest-duration' && r.decision === 'unsupported'));
  assert.equal(ledger.length, 1);
  assert.equal(report.evaluations.repetitions.entries[0].finalLook.independent, true);
  const again = validationReport({ sets: adapt(records), ledger, generatedAt: T0 + 1 });
  assert.equal(again.report.evaluations.repetitions.entries[0].finalLook.looks, 2);
  assert.equal(again.report.evaluations.repetitions.entries[0].finalLook.independent, true, 'the same model looking again keeps the test independent');
  assert.ok(report.coverage.loadVelocity.used === 8);
  assert.deepEqual(consumerModels().filter((id) => /rir|rtf|e1rm|target|readiness|rest/.test(id)), [], 'no prediction model is consumer-facing before review');
});

test('interval coverage: exact binomial check against the stated level, and a split-conformal widening factor', () => {
  const row = (actual, covered) => ({ predicted: 0, actual, lower: covered ? -1 : 0.5, upper: covered ? 1 : 0.6 });
  const all = coverageCheck(Array.from({ length: 20 }, () => row(0.2, true)));
  assert.equal(all.observed, 1); close(all.pLower, 1, 1e-12); assert.equal(all.undercovers, false);
  const some = coverageCheck(Array.from({ length: 20 }, (_, i) => row(0.2, i < 12)));
  let fact = [1]; for (let i = 1; i <= 20; i++) fact.push(fact[i - 1] * i);
  let p = 0; for (let k = 0; k <= 12; k++) p += fact[20] / (fact[k] * fact[20 - k]) * 0.95 ** k * 0.05 ** (20 - k);
  close(some.pLower, p, 1e-15, 'P(X ≤ 12), X ~ Binomial(20, 0.95)');
  assert.equal(some.undercovers, true);
  assert.equal(coverageCheck([{ predicted: 1, actual: 1 }]), null, 'rows without intervals are not coverage evidence');
  const scored = (scores) => scores.map((sc) => ({ predicted: 0, actual: sc * 0.1, lower: -0.1, upper: 0.1 }));
  const few = conformalScale(scored(Array.from({ length: 18 }, (_, i) => i / 10)));
  assert.equal(few.available, false); assert.equal(few.needed, 19);
  const scores = Array.from({ length: 19 }, (_, i) => 0.5 + i * 0.1);
  const c = conformalScale(scored(scores));
  assert.equal(c.available, true);
  close(c.factor, scores[18], 1e-12, 'rank ⌈20 × 0.95⌉ = 19: the largest of 19 scores');
  assert.equal(conformalScale(scored(Array.from({ length: 40 }, () => 0.2))).factor, 1, 'data may widen an interval, never narrow it');
});
