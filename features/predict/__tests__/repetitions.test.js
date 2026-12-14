// Stage 4 (spec §66): confirmed-failure labels, live RTF and RIR models, RTF-derived and velocity-loss RIR, model
// selection, walk-forward evaluation and the RPE equivalent. Synthetic sets for tests only, never a baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import {
  failureLabels, reportedLabels, liveFeatures, fitRir, fitRtf, predictRir, predictRtf, predictRirFromRtf, predictRirFromVelocityLoss,
  repetitionModels, predictSetRepetitions, selectRirModel, intervalsDisagree, rirDisplay, PROVISIONAL_RIR_MAE,
} from '../services/repetitions.js';
import { rpeEquivalent, scaleRowForRir, RPE_LABEL } from '../services/rpe.js';
import { setRecord } from './fixtures.js';

const close = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
// One person: speed falls 0.06 m/s per repetition and the last successful repetition moves at about 0.25 m/s.
const N_AT = { 70: 10, 80: 7, 90: 4 };
const speeds = (N, { floor = 0.25, step = 0.06, jitter = [] } = {}) => Array.from({ length: N }, (_, i) => +(floor + step * (N - 1 - i) + (jitter[i] ?? 0)).toFixed(4));
function failureSet(loadKg, session, setNumber, opts = {}) {
  const N = opts.N ?? N_AT[loadKg];
  return setRecord(speeds(N, opts), { loadKg, session, setNumber, failure: true, ...opts.record });
}
const sessionSets = (session, opts) => [70, 80, 90].map((L, i) => failureSet(L, session, i + 1, opts));
const adapt = (records) => records.map((r) => adaptSet(r));

test('labels: N − i from confirmed failure sets only; a failed attempt is not a repetition; endpoints never mix', () => {
  const ok = failureSet(80, 0, 1);
  const unconfirmed = setRecord(speeds(7), { loadKg: 80, setNumber: 2 }); // no verified endpoint
  const assisted = { ...failureSet(80, 0, 3), assisted: true };
  const voluntary = { ...failureSet(80, 0, 4), endedVoluntarily: true };
  const broken = setRecord(speeds(7), { loadKg: 80, setNumber: 5, failure: true, results: ['counted', 'short', 'counted', 'counted', 'counted', 'counted', 'counted'] });
  const attempt = setRecord([...speeds(7), 0.12], { loadKg: 80, setNumber: 6, failure: true, results: [...Array(7).fill('counted'), 'short'] });
  const momentary = failureSet(80, 0, 7); momentary.failureEndpoint = { verified: true, type: 'momentary', at: momentary.at };
  const { sets, skipped } = failureLabels(adapt([ok, unconfirmed, assisted, voluntary, broken, attempt, momentary]));
  assert.deepEqual(sets.map((s) => s.setId), [ok.id, attempt.id, momentary.id]);
  assert.deepEqual(sets[0].reps.map((r) => r.rir), [6, 5, 4, 3, 2, 1, 0]);
  assert.equal(sets[1].N, 7, 'the failed eighth attempt is not counted');
  assert.equal(skipped.length, 3, 'assisted, voluntary and broken sets are skipped with reasons');
  assert.ok(skipped.every((s) => s.reasons.length));
  assert.notEqual(sets[0].modelKey, sets[2].modelKey, 'technical and momentary failure are separate models');
  assert.equal(sets[2].priorSetsInSession, 6, 'the six earlier non-warm-up sets of the session are its fatigue context');
  assert.equal(sets[0].priorSetsInSession, 0);
  const reported = reportedLabels(adapt([setRecord(speeds(7), { loadKg: 80, reportedEffort: { rir: 2, rpe: null, enteredAs: 'rir' } })]));
  assert.equal(reported[0].strength, 'weaker (subjective)');
  assert.equal(failureLabels(adapt([setRecord(speeds(7), { loadKg: 80, reportedEffort: { rir: 2, rpe: null, enteredAs: 'rir' } })])).sets.length, 0, 'a reported RIR never becomes an exact label');
});

test('live features use only repetitions up to i; later repetitions never change an earlier prediction', () => {
  const full = adaptSet(setRecord([0.6, 0.66, 0.55, 0.4], { loadKg: 80 }));
  const partial = adaptSet(setRecord([0.6, 0.66], { loadKg: 80 }));
  assert.deepEqual(liveFeatures(full, 2), liveFeatures(partial, 2));
  assert.deepEqual(liveFeatures(full, 1), { i: 1, completed: 1, current: 0.6, first: 0.6, fastestSoFar: 0.6 });
  assert.equal(liveFeatures(full, 3).fastestSoFar, 0.66, 'fastest so far, not the eventual fastest');
  const train = failureLabels(adapt([...sessionSets(0), ...sessionSets(1)])).sets;
  const rir = fitRir(train, 1), rtf = fitRtf(train, { k: 2 });
  const fullSet = adaptSet(failureSet(80, 2, 1)), cut = adaptSet(setRecord(speeds(7).slice(0, 3), { loadKg: 80, session: 2 }));
  assert.deepEqual(predictRir(rir, fullSet, 3).value, predictRir(rir, cut, 3).value);
  assert.deepEqual(predictRtf(rtf, fullSet, 2).value, predictRtf(rtf, cut, 2).value);
});

test('RIR linear and quadratic fits: exact recovery, monotonic check, calibrated domain', () => {
  const train = failureLabels(adapt([...sessionSets(0), ...sessionSets(1)])).sets;
  const lin = fitRir(train, 1);
  assert.equal(lin.status, 'available');
  close(lin.fit.coefficients.b, 1 / 0.06, 1e-6, 'slope'); close(lin.fit.coefficients.a, -0.25 / 0.06, 1e-6, 'intercept');
  const quad = fitRir(train, 2);
  assert.equal(quad.status, 'available'); close(quad.fit.coefficients.c, 0, 1e-6, 'no curvature in linear data');
  assert.deepEqual(lin.domain.load, [70, 90]);
  const set = adaptSet(failureSet(80, 2, 1));
  const p = predictRir(lin, set, 5);
  close(p.value, 2, 1e-9, 'repetition 5 of 7 leaves 2'); assert.equal(p.category, 'PREDICTED');
  assert.equal(predictRir(lin, adaptSet(setRecord([0.95], { loadKg: 80 })), 1).status, 'unavailable', 'speed outside the calibrated speeds');
  assert.equal(predictRir(lin, adaptSet(setRecord([0.5], { loadKg: 100 })), 1).status, 'unavailable', 'weight outside the calibrated weights');
  // Implausible: RIR falling as speed rises.
  const backwards = train.map((s) => ({ ...s, reps: s.reps.map((r) => ({ ...r, rir: s.N - 1 - r.rir })) }));
  assert.equal(fitRir(backwards, 1).status, 'unavailable');
});

test('RTF from the first repetition and from the fastest so far (fitted on sets that reached that repetition)', () => {
  const train = failureLabels(adapt([...sessionSets(0), ...sessionSets(1)])).sets;
  const first = fitRtf(train);
  close(first.fit.coefficients.b, 1 / 0.06, 1e-6); close(first.fit.coefficients.a, 1 - 0.25 / 0.06, 1e-6);
  const k5 = fitRtf(train, { k: 5 });
  assert.equal(k5.sets, 4, 'only sets that reached repetition 5 (the 70 and 80 kg sets)');
  const set = adaptSet(failureSet(80, 2, 1));
  const r = predictRtf(first, set, 1);
  close(r.value, 7, 1e-9); close(r.remaining, 6, 1e-9); assert.equal(r.completed, 1); assert.equal(r.inconsistent, false);
  assert.deepEqual(r.applicableLoadRange, [70, 90]);
  const rf = predictRirFromRtf(first, set, 3);
  close(rf.value, 7 - 3, 1e-9);
  if (rf.lower != null) close(rf.upper - rf.lower, r.upper - r.lower, 1e-9, 'the RTF interval carries over');
  // A set that keeps going past the prediction: flagged as an inconsistency, never clamped.
  const longer = adaptSet(setRecord([0.43, 0.42, 0.41, 0.40, 0.39, 0.38, 0.37], { loadKg: 90, session: 2 }));
  const inc = predictRtf(first, longer, 6);
  assert.equal(inc.status, 'available'); assert.equal(inc.inconsistent, true);
  close(inc.value, 4, 1e-9, 'raw value kept for evaluation'); close(inc.remaining, -2, 1e-9);
  assert.equal(inc.gates[0].code, 'outside-calibration'); assert.match(inc.explanation, /does not describe this set/);
  assert.equal(predictRtf(first, adaptSet(setRecord([0.95, 0.9], { loadKg: 80 })), 1).status, 'unavailable', 'first speed outside the calibrated speeds');
});

test('velocity-loss RIR stays research-only: no function, no number; invalid fractions refused', () => {
  assert.equal(predictRirFromVelocityLoss({ vlPct: 30, completed: 6 }).status, 'unavailable');
  assert.equal(predictRirFromVelocityLoss({ vlPct: 30, completed: 6 }).reasons[0].code, 'research-only');
  for (const p of [0, -0.2, 1.5, NaN]) assert.equal(predictRirFromVelocityLoss({ vlPct: 30, completed: 6, f: () => p }).status, 'unavailable', `p = ${p}`);
  assert.equal(predictRirFromVelocityLoss({ vlPct: 0, completed: 6, f: () => 0.5 }).status, 'unavailable', 'no loss, no fraction');
  const research = predictRirFromVelocityLoss({ vlPct: 30, completed: 6, f: () => 0.75 });
  assert.equal(research.value, 2); assert.equal(research.gates[0].code, 'research-only');
});

test('selection: linear unless it misses the target and the quadratic meets it; disagreement withholds', () => {
  assert.deepEqual(selectRirModel({}), { direct: 'rir-linear', choice: 'rir-linear' }, 'no selection data: the simpler model');
  assert.equal(selectRirModel({ linear: 0.95, quadratic: 0.9 }).direct, 'rir-linear', 'never chosen for a lower error alone');
  assert.equal(selectRirModel({ linear: 1.4, quadratic: 1.0 }).direct, 'rir-quadratic');
  assert.equal(selectRirModel({ linear: 2.6, quadratic: 2.2 }).direct, 'rir-linear');
  assert.equal(selectRirModel({ linear: 1.5, fromRtf: 1.1 }).choice, 'rir-from-rtf');
  assert.equal(selectRirModel({ linear: 1.1, fromRtf: 1.5 }).choice, 'rir-linear');
  const p = (lower, upper) => ({ status: 'available', lower, upper });
  assert.equal(intervalsDisagree(p(0, 2), p(3, 5)), true); assert.equal(intervalsDisagree(p(0, 3), p(2, 5)), false);
  assert.equal(intervalsDisagree(p(0, 2), { status: 'available', lower: null, upper: null }), false);
  assert.equal(PROVISIONAL_RIR_MAE, 1);
});

test('walk-forward: middle sessions select, the latest is the final test, and the model shown never saw it', () => {
  const jit = [0.01, -0.01, 0.015, -0.005, 0.01, -0.015, 0.005, -0.01, 0.01, -0.005];
  const records = [...sessionSets(0, { jitter: jit }), ...sessionSets(1, { jitter: jit.map((x) => -x) }), ...sessionSets(2, { jitter: jit })];
  const { models } = repetitionModels(adapt(records));
  assert.equal(models.length, 1);
  const e = models[0];
  assert.equal(e.sessions, 3); assert.deepEqual(e.trainedOnSessions, ['w-0', 'w-1']); assert.equal(e.finalTestSession, 'w-2');
  assert.ok(e.rows['rir-linear'].some((r) => r.phase === 'selection' && r.sessionId === 'w-1'));
  assert.ok(e.rows['rir-linear'].filter((r) => r.phase === 'final').every((r) => r.sessionId === 'w-2'));
  assert.equal(e.gates.rir, 'passed');
  const train = failureLabels(adapt(records.filter((r) => r.sessionId !== 'w-2'))).sets;
  assert.deepEqual(e.models.linear.fit.coefficients, fitRir(train, 1).fit.coefficients, 'deployed model = fitted without the final test session');
  // Changing the final session's speeds changes its evaluation, never the fitted model (spec §60).
  const changed = repetitionModels(adapt([...records.slice(0, 6), ...sessionSets(2, { floor: 0.35 })])).models[0];
  assert.deepEqual(changed.models.linear.fit.coefficients, e.models.linear.fit.coefficients);
  assert.ok(changed.evaluation['rir-linear'].final.overall.mae > e.evaluation['rir-linear'].final.overall.mae);
  const fin = e.evaluation['rir-linear'].final;
  for (const k of ['byLoad', 'bySetNumber', 'byProximity', 'byFatigue']) assert.ok(Object.keys(fin[k]).length > 0, k);
  assert.ok('overestimates' in fin.overall && 'withinOne' in fin.overall && 'exact' in fin.overall);
  assert.match(e.gates.rtfTargetNote, /ARETE choice/);
  const one = repetitionModels(adapt(sessionSets(0))).models[0];
  assert.equal(one.gates.rir, 'needs a later session'); assert.equal(one.finalTestSession, null);
});

test('live set predictions: RIR range, alternative model, and RTF from the fastest so far after repetition 2', () => {
  const records = [...sessionSets(0), ...sessionSets(1)];
  const entry = repetitionModels(adapt(records)).models[0];
  const set = adaptSet(failureSet(80, 2, 1));
  const out = predictSetRepetitions(entry, set, 4);
  assert.equal(out.rir.status, 'available'); close(out.rir.value, 3, 1e-9);
  assert.ok(out.rir.alternative, 'the other model is kept beside it');
  assert.equal(out.rtf.modelId, 'rtf-individual-fastest');
  assert.equal(predictSetRepetitions(entry, set, 1).rtf.modelId, 'rtf-individual-first');
  assert.equal(predictSetRepetitions(null, set, 1).rir.status, 'unavailable');
  assert.deepEqual(rirDisplay({ estimate: 1.2, lower: -0.4, upper: 2.6 }), { lower: 0, upper: 3, central: 1, floored: true });
  assert.match(out.rir.explanation, /never a reason to continue/);
});

test('RPE equivalent: the verified scale, widened to whole repetitions, nothing past 6 RIR, never the user’s RPE', () => {
  const r = (lower, upper, value = (lower + upper) / 2) => ({ status: 'available', lower, upper, value, gates: [] });
  const a = rpeEquivalent(r(1, 3));
  assert.equal(a.lower, 7); assert.equal(a.upper, 9); assert.equal(a.label, RPE_LABEL); assert.equal(a.central, 8);
  assert.equal(rpeEquivalent(r(4, 6)).lower, 5); assert.equal(rpeEquivalent(r(4, 6)).upper, 6); assert.equal(rpeEquivalent(r(4, 6)).central, null, 'a band, not a value');
  assert.deepEqual([rpeEquivalent(r(3, 5)).lower, rpeEquivalent(r(3, 5)).upper], [5, 7]);
  assert.deepEqual([rpeEquivalent(r(1.3, 3.6)).lower, rpeEquivalent(r(1.3, 3.6)).upper], [5, 9], 'widened outward to 1–4 RIR');
  assert.deepEqual([rpeEquivalent(r(-0.6, 1.4)).lower, rpeEquivalent(r(-0.6, 1.4)).upper], [8, 10]);
  assert.equal(rpeEquivalent(r(5, 7.2)).status, 'unavailable', 'past the scale’s anchors');
  assert.equal(rpeEquivalent({ status: 'unavailable', reasons: [] }).status, 'unavailable');
  assert.equal(rpeEquivalent(r(NaN, 2)).status, 'unavailable');
  assert.equal(scaleRowForRir(7), null); assert.equal(scaleRowForRir(2.5), null);
  const input = { ...r(1, 3), reported: { rpe: 6 } }, before = JSON.stringify(input);
  const out = rpeEquivalent(input);
  assert.equal(JSON.stringify(input), before, 'the input, including any reported RPE, is untouched');
  assert.equal(out.lower, 7, 'a reported RPE never changes the estimate');
  assert.equal(out.category, 'PREDICTED'); assert.match(out.explanation, /Not a measured RPE/);
});
