// Stage 7 (spec §54–§58, §69): the engine's display categories, the person's later-session gates, the support matrix,
// uncertainty propagation, empty states and the §54 record. Simulated data for tests only, never a baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import { predictDashboard, predictForSet, decide, item, loggable, personalEvaluation, PASS_RULES, ENGINE_VERSION } from '../services/engine.js';
import { MODELS, modelById, CATEGORIES, STATES } from '../data/models.js';
import { syntheticRecords } from '../../../scripts/predict/synthetic.mjs';
import { setRecord, lvVelocity } from './fixtures.js';

const NOW = Date.UTC(2026, 3, 1);
const CAL = { protocol: 'load-velocity', rested: true, version: 1 };
const { records } = syntheticRecords({ seed: 3 });
const SETS = records.map((r) => adaptSet(r));
const dashboard = (sets, opts = {}) => predictDashboard({ sets, measuredMaxima: [], predictions: [] }, { targetVelocity: 0.6, targetPercent: 80, incrementKg: 2.5, now: NOW, ...opts });
const as = (exercise, registryId, extra = {}) => records.map((r) => adaptSet({ ...r, exercise, trackingProfile: { ...r.trackingProfile, id: registryId }, ...extra(r) }));
const UNITS = ['kg', 'm/s', 'repetitions', 'rpe', '%', '%1RM'];
const NOISE = [0.02, -0.02, -0.02, 0.02];
const calibrationSession = (session) => [40, 60, 80, 100].map((L, i) => setRecord([lvVelocity(L, { noise: NOISE[i] })], { session, loadKg: L, setNumber: i + 1, predictCalibration: CAL }));

test('with the experimental setting off, estimates stay UNAVAILABLE while calculations show as CALCULATED', () => {
  const d = dashboard(SETS, { experimental: false });
  const { strength, setPerformance, readiness } = d.sections;
  for (const it of [strength.e1rm, strength.relativeIntensity, strength.targetPercent, setPerformance.rtf, setPerformance.rir]) {
    assert.equal(it.category, 'UNAVAILABLE', it.label);
    assert.equal(it.value, null, `${it.label}: no number on screen`);
    assert.ok(it.reasons.some((r) => r.code === 'experimental-off'), it.label);
    assert.equal(it.record.eligibility, 'available', `${it.label}: the computed value is kept for later evaluation`);
    assert.ok(Number.isFinite(it.record.value));
  }
  assert.equal(setPerformance.velocityLoss.category, 'CALCULATED');
  assert.equal(readiness.deviation.category, 'CALCULATED');
  assert.equal(readiness.today.category, 'MEASURED');
});

test('an estimate is EXPERIMENTAL only after the person’s later-session evaluation passes, with the setting on', () => {
  const d = dashboard(SETS, { experimental: true });
  const { strength, setPerformance } = d.sections;
  for (const it of [strength.e1rm, strength.relativeIntensity, strength.targetPercent, setPerformance.rtf, setPerformance.rir, setPerformance.rpe]) {
    assert.equal(it.category, 'EXPERIMENTAL', `${it.label}: ${JSON.stringify(it.reasons)}`);
    assert.equal(it.validationStatus, 'experimental-personal');
    assert.ok(it.passRule, 'the rule it passed is shown');
  }
  // One calibration session and one tested single: an e1RM exists but nothing has tested it yet.
  const early = [...calibrationSession(0), setRecord([lvVelocity(140)], { session: 1, loadKg: 140, tested1RM: true })].map((r) => adaptSet(r));
  const e = dashboard(early, { experimental: true }).sections.strength.e1rm;
  assert.ok(Number.isFinite(e.record.value), 'computed');
  assert.equal(e.category, 'UNAVAILABLE');
  assert.ok(e.reasons.some((r) => r.code === 'not-validated'), JSON.stringify(e.reasons));
  assert.equal(e.headline, 'Not validated yet.');
});

test('gates keep a computed estimate hidden: loads at a target speed need a reference-checked speed scale', () => {
  const unchecked = dashboard(SETS, { experimental: true }).sections.strength.targetVelocity;
  assert.equal(unchecked.category, 'UNAVAILABLE');
  assert.ok(unchecked.reasons.some((r) => r.code === 'not-validated' && /reference device/.test(r.detail)));
  assert.ok(Number.isFinite(unchecked.record.value), 'still computed and kept');
  const checked = records.map((r) => adaptSet({ ...r, calibration: { ...r.calibration, validated: true } }));
  const shown = dashboard(checked, { experimental: true }).sections.strength.targetVelocity;
  assert.equal(shown.category, 'EXPERIMENTAL', JSON.stringify(shown.reasons));
  assert.ok(shown.result.suggestedLoadKg % 2.5 === 0, 'rounded to the weight step');
});

test('the support matrix decides: a lift without exercise-specific evidence never shows an estimate', () => {
  const rdl = as('Romanian Deadlift', 'romanian-deadlift', () => ({}));
  const d = dashboard(rdl, { experimental: true });
  const e = d.sections.strength.e1rm;
  assert.equal(e.category, 'UNAVAILABLE');
  assert.ok(e.reasons.some((r) => r.code === 'research-only'));
  assert.equal(e.headline, 'This exercise supports velocity tracking but not validated 1RM prediction.');
  assert.equal(d.sections.setPerformance.velocityLoss.category, 'CALCULATED', 'measured analytics stay');
  const dl = as('Deadlift', 'deadlift', () => ({}));
  const rir = dashboard(dl, { experimental: true }).sections.setPerformance.rir;
  assert.equal(rir.category, 'UNAVAILABLE');
  assert.equal(rir.headline, 'This exercise supports velocity tracking but not validated RIR prediction.');
});

test('nothing is PREDICTED today: no estimate model is release-eligible, and decide() never promotes one', () => {
  const predicted = MODELS.filter((m) => m.category === 'PREDICTED');
  assert.ok(predicted.length > 0);
  assert.ok(predicted.every((m) => m.status !== 'release-eligible'));
  for (const m of predicted) {
    const d = decide(m, { status: 'available', value: 1, lower: 0, upper: 2, gates: [] }, { personal: { passed: true, reasons: [] }, experimental: true });
    assert.notEqual(d.category, 'PREDICTED', m.id);
    if (m.status === 'research-candidate' || m.status === 'unsupported' || m.consumer === false) assert.equal(d.category, 'UNAVAILABLE', m.id);
  }
  const noEvaluation = decide(modelById('e1rm-individual-lv'), { status: 'available', value: 100, lower: 90, upper: 110, gates: [] }, { experimental: true });
  assert.equal(noEvaluation.category, 'UNAVAILABLE', 'a personal estimate without an evaluation is never shown');
});

test('§54 records carry every field and satisfy the database checks', () => {
  for (const experimental of [false, true]) {
    const d = dashboard(SETS, { experimental });
    assert.ok(d.records.length >= 10);
    for (const r of d.records) {
      for (const f of ['predictionId', 'userId', 'exerciseId', 'sessionId', 'setId', 'repIndex', 'type', 'value', 'lower', 'upper', 'units', 'modelId', 'modelVersion', 'evidenceIds',
        'calibrationProfileId', 'inputRefs', 'measurementDefinition', 'trackingAlgorithmVersion', 'eligibility', 'validationStatus', 'unavailableReasons', 'generatedAt']) assert.ok(f in r, `${r.modelId}: ${f}`);
      assert.ok(UNITS.includes(r.units), `${r.modelId} units ${r.units}`);
      assert.ok(CATEGORIES.includes(r.category) && STATES.includes(r.validationStatus));
      assert.equal(r.eligibility === 'unavailable', r.value == null && r.lower == null, `${r.modelId}: unavailable ⇔ no value`);
      if (r.eligibility === 'unavailable') assert.ok(r.unavailableReasons.length > 0, `${r.modelId}: reasons`);
      assert.equal(r.lower == null, r.upper == null);
      if (r.lower != null) assert.ok(r.lower <= r.upper && (r.value == null || (r.lower <= r.value + 1e-9 && r.value <= r.upper + 1e-9)), `${r.modelId}: bounds`);
      assert.ok(r.value == null || r.lower != null || typeof r.uncertainty?.state === 'string', `${r.modelId}: explicit uncertainty state`);
      assert.equal(r.uncertainty?.confidenceValue ?? null, null, 'no invented confidence value');
      assert.equal(r.engineVersion, ENGINE_VERSION);
    }
  }
  const a = dashboard(SETS).records, b = dashboard(SETS).records;
  assert.deepEqual(a.map((r) => r.id), b.map((r) => r.id), 'the same data gives the same ids');
});

test('a set’s predictions use only earlier sessions: same-session labels and later data change nothing', () => {
  const target = SETS.find((s) => s.failure.confirmed && s.at > SETS[SETS.length / 2 | 0].at);
  const earlier = SETS.filter((s) => s.at < target.at && s.sessionId !== target.sessionId);
  const everything = SETS.map((s) => (s.sessionId === target.sessionId && s !== target ? { ...s, failure: { ...s.failure, confirmed: true, endpoint: 'technical' } } : s));
  const a = predictForSet(target, earlier, { experimental: true, generatedAt: NOW }), b = predictForSet(target, everything, { experimental: true, generatedAt: NOW });
  for (const k of ['e1rm', 'relativeIntensity', 'rtf', 'rir', 'rpe']) assert.deepEqual(a.items[k].record, b.items[k].record, k);
});

test('ranges: too-narrow ranges are widened by a factor learned from earlier outcomes, checked on the latest, and inherited', () => {
  const d = dashboard(SETS, { experimental: true });
  const rir = d.sections.setPerformance.rir, rpe = d.sections.setPerformance.rpe;
  const cal = rir.uncertainty.empirical.calibrated;
  assert.ok(cal && cal.factor > 1 && !cal.undercovers, JSON.stringify(rir.uncertainty.empirical));
  assert.ok(rir.range[1] - rir.range[0] > rir.result.upper - rir.result.lower, 'shown range is wider than the model’s');
  assert.equal(rir.uncertainty.widenedBy, cal.factor);
  assert.deepEqual(rpe.result.from && [rpe.result.from.lower, rpe.result.from.upper], rir.range, 'RPE converts the widened RIR range');
  assert.equal(rpe.uncertainty.widenedBy, undefined, 'never widened twice');
  const e = d.sections.strength.e1rm, rel = d.sections.strength.relativeIntensity, load = rel.result.loadKg;
  assert.ok(Math.abs(rel.lower - load / e.range[1] * 100) < 1e-9 && Math.abs(rel.upper - load / e.range[0] * 100) < 1e-9, 'relative intensity from the shown e1RM range');
  assert.match(rir.uncertaintyText, /later outcomes/);
  // The sentence under the number states the range shown, not the model's narrower one.
  assert.match(rir.explanation, new RegExp(`Estimated ${rir.display.lower}–${rir.display.upper} repetitions in reserve`));
  assert.match(rir.explanation, /widened to fit your later sessions/);
  assert.doesNotMatch(e.explanation, /widened/, 'an unwidened range keeps the model’s own sentence');
});

test('empty states name what is missing (spec §57) and nothing is filled in', () => {
  const none = predictDashboard({ sets: [] }, { now: NOW });
  assert.equal(none.sections, null);
  assert.match(none.empty, /No camera-tracked sets/);
  const warmups = [0, 1].map((session) => setRecord([0.9, 0.88, 0.87], { session, loadKg: 60, setNumber: 1 })).map((r) => adaptSet(r));
  const d = dashboard(warmups, { experimental: true });
  assert.equal(d.sections.strength.e1rm.headline, 'Build your load–velocity profile.');
  assert.equal(d.sections.setPerformance.rir.headline, 'RIR prediction requires personal calibration.');
  assert.equal(d.sections.readiness.variation.headline, 'More comparable warm-up sessions required.');
  assert.equal(d.sections.readiness.variation.typicalError, null);
  for (const it of [d.sections.strength.e1rm, d.sections.setPerformance.rir, d.sections.setPerformance.rtf]) assert.equal(it.value, null);
  const outside = setRecord([0.2, 0.19], { session: 9, loadKg: 300, setNumber: 1 });
  const out = predictForSet(adaptSet(outside), calibrationSession(8).map((r) => adaptSet(r)), { experimental: true, targetVelocity: 0.9 });
  assert.equal(out.items.nextSet.headline, 'Measurement conditions are outside your calibrated profile.');
});

test('rest duration is never predicted; observed recovery is', () => {
  const f = dashboard(SETS).sections.fatigue;
  assert.equal(f.restPrediction.category, 'UNAVAILABLE');
  assert.ok(f.restPrediction.reasons.every((r) => r.code === 'unsupported-model'));
  assert.ok(Array.isArray(f.recovery));
});

test('only estimates with a value are logged; calculations and unavailable results are not', () => {
  const d = dashboard(SETS, { experimental: false });
  const kept = d.records.filter(loggable);
  assert.ok(kept.length > 0);
  assert.ok(kept.every((r) => modelById(r.modelId).category === 'PREDICTED' && r.eligibility === 'available'));
  assert.ok(!d.records.filter((r) => r.modelId === 'velocity-loss').some(loggable));
  assert.equal(typeof PASS_RULES.e1rm, 'string');
  const ev = personalEvaluation(SETS, []);
  assert.equal(ev.e1rm(d.key).family, 'e1rm');
  assert.equal(item('rest-duration', { status: 'unavailable', reasons: [] }).category, 'UNAVAILABLE');
});
