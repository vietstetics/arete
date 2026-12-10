// Stage 1 (spec §63): evidence registry, model registry, support matrix, data contracts, eligibility.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVIDENCE, EVIDENCE_FIELDS, evidenceById } from '../data/evidence.js';
import { MODELS, PREDICTION_TYPES, STATES, KINDS, PROHIBITED, modelById } from '../data/models.js';
import { RPE_SCALE } from '../data/rpeScale.js';
import { adaptSet, repValue, comparabilityKey } from '../services/measurement.js';
import { checkMeasurement, checkModelState, checkDomain, checkCompatibility } from '../services/eligibility.js';
import { supportMatrix, supportFor, supportSummary } from '../services/support.js';
import { REGISTRY } from '../../velocity/data/trackingRegistry.js';
import { setRecord } from './fixtures.js';

test('every evidence record carries every spec §5 field and an honest verification level', () => {
  const ids = new Set();
  for (const e of EVIDENCE) {
    for (const f of EVIDENCE_FIELDS) assert.ok(Object.hasOwn(e, f), `${e.id} lacks ${f}`);
    assert.ok(!ids.has(e.id), `duplicate ${e.id}`); ids.add(e.id);
    assert.ok(['full-text', 'abstract', 'metadata'].includes(e.verification.accessed), e.id);
    if (e.verification.accessed !== 'full-text') assert.equal(e.verification.methodologyVerified, false, `${e.id}: methodology cannot be verified from an ${e.verification.accessed}`);
    assert.ok(e.doi || e.pmid, `${e.id} has no identifier`);
    assert.equal(e.areteValidation.status, 'not-tested', `${e.id}: no ARETE validation has run`);
  }
});

test('the spec’s 20 required sources are all in the registry', () => {
  for (const id of ['greig-2023', 'marston-2022', 'claassen-2026', 'jukic-2024-rir', 'qin-2025', 'martinez-rubio-2025', 'jukic-2023-vl', 'rodriguez-rosell-2020',
    'mansfield-2023', 'chen-2026', 'miras-moreno-2025', 'jukic-2023-fastest', 'haischer-2023', 'sanchez-medina-2011', 'jukic-2023-thresholds', 'cowley-2025',
    'weakley-2021', 'hirsch-2025', 'zourdos-2016', 'panagiotopoulos-2025']) assert.ok(evidenceById(id), id);
});

test('every model is traceable to evidence, typed, and published coefficients stay out of consumer views', () => {
  const types = new Set(PREDICTION_TYPES.map((t) => t.id));
  for (const m of MODELS) {
    assert.ok(types.has(m.type), `${m.id} type`); assert.ok(STATES.includes(m.status), `${m.id} status`); assert.ok(KINDS.includes(m.kind), `${m.id} kind`);
    assert.ok(m.evidence.length, `${m.id} has no evidence`);
    for (const id of m.evidence) assert.ok(evidenceById(id), `${m.id} → missing evidence ${id}`);
    if (m.coefficientSource === 'publication') assert.equal(m.consumer, false, `${m.id}: published coefficients are research-only`);
    // A model leaning on unverifiable methodology for its coefficients is flagged.
    if (m.coefficientSource === 'publication' && m.evidence.every((id) => !evidenceById(id).verification.methodologyVerified)) assert.equal(m.requiresFurtherEvidence, true, m.id);
    if (m.status === 'release-eligible') assert.equal(m.kind, 'direct-calculation', `${m.id}: only calculations are release-eligible today`);
  }
});

test('research thresholds and equations are stored exactly as published, never consumer-facing', () => {
  const thresholds = modelById('rir-bench-thresholds'), rtf = modelById('rtf-bench-garcia-ramos');
  assert.deepEqual(thresholds.coefficients.thresholds, [{ rir: 4, meanVelocity: 0.36 }, { rir: 2, meanVelocity: 0.27 }]);
  assert.equal(rtf.coefficients.slope, 37.01); assert.equal(rtf.coefficients.intercept, -7.95); assert.equal(rtf.coefficients.seeReps, 3.57);
  for (const m of [thresholds, rtf]) { assert.equal(m.consumer, false); assert.equal(m.status, 'research-candidate'); assert.equal(m.inputs.equipment, 'smith-machine'); }
  assert.equal(modelById('rir-from-velocity-loss').status, 'research-candidate');
  assert.equal(modelById('rest-duration').status, 'unsupported');
});

test('the RPE scale is the verified table: no half points, nothing past 6 RIR', () => {
  assert.deepEqual(RPE_SCALE.filter((r) => r.rir).map((r) => [r.rpe, r.rir]), [[[10, 10], [0, 0]], [[9, 9], [1, 1]], [[8, 8], [2, 2]], [[7, 7], [3, 3]], [[5, 6], [4, 6]]]);
  assert.ok(RPE_SCALE.every((r) => r.rpe.every(Number.isInteger)));
  assert.equal(PROHIBITED.length, 21);
});

test('measurement adapter keeps every definition, never fills a missing value', () => {
  const set = adaptSet(setRecord([0.62, 0.6, null, 0.5], { results: ['counted', 'counted', 'counted', 'short'] }));
  assert.equal(set.exercise.registryId, 'squat'); assert.equal(set.exercise.variant, 'barbell'); assert.equal(set.quantity, 'vertical-bar-velocity');
  assert.equal(set.units, 'm/s'); assert.equal(set.metric, 'mean-concentric-velocity'); assert.equal(set.loadKg, 100);
  assert.deepEqual(set.reps.map((r) => r.valid), [true, true, false, false]);
  assert.equal(set.completedReps, 3, 'a short repetition is not a completed repetition');
  assert.equal(repValue(set, set.reps[0]), 0.62);
  assert.equal(repValue(set, set.reps[0], 'peak-velocity'), set.reps[0].peak, 'peak only when asked for peak');
  assert.notEqual(repValue(set, set.reps[0], 'mean-propulsive-velocity'), repValue(set, set.reps[0]), 'MPV is not MCV');
  assert.equal(repValue(set, set.reps[2]), null);
  const negative = adaptSet(setRecord([0.6], { loadKg: -20 }));
  assert.equal(negative.loadKg, null, 'a negative load is not a load');
  assert.equal(adaptSet({}).exercise.registryId, null);
});

test('relative speeds and estimate-marked speeds never pass as metres per second', () => {
  const rel = adaptSet(setRecord([0.6, 0.55], { units: 'relative' }));
  assert.equal(rel.reps[0].mcv, null); assert.equal(repValue(rel, rel.reps[1]), rel.reps[1].rel);
  const r = setRecord([0.6, 0.55]); r.reps[1].estimate = true;
  assert.equal(adaptSet(r).reps[1].valid, false);
});

test('comparability: different lens, scale, point, version or person never share a key', () => {
  const base = comparabilityKey(adaptSet(setRecord([0.6])));
  assert.ok(base);
  const variants = [
    (r) => { r.lens = '0.5x'; }, (r) => { r.calibration = { ...r.calibration, diameterM: 0.4 }; }, (r) => { r.trackingProfile.measured = 'wrist'; },
    (r) => { r.measurementVersion = 'own-concentric-v3'; }, (r) => { r.userId = 'someone-else'; }, (r) => { r.units = 'relative'; },
  ];
  for (const change of variants) { const r = setRecord([0.6]); change(r); assert.notEqual(comparabilityKey(adaptSet(r)), base); }
  const missing = setRecord([0.6]); delete missing.measurementVersion;
  assert.equal(comparabilityKey(adaptSet(missing)), null);
});

test('eligibility: each missing condition is a reason, never a silent default', () => {
  const inputs = modelById('rir-individual-linear').inputs;
  assert.deepEqual(checkMeasurement(adaptSet(setRecord([0.6, 0.5])), inputs), []);
  const codes = (r) => checkMeasurement(adaptSet(r), inputs).map((x) => x.code);
  assert.ok(codes(setRecord([0.6], { units: 'relative' })).includes('unit-mismatch'));
  assert.ok(codes(setRecord([0.6], { maximalIntent: false })).includes('intent-required'));
  assert.ok(codes(setRecord([0.6], { quality: 'rejected' })).includes('insufficient-quality'));
  assert.ok(codes(setRecord([0.6], { synthetic: true })).includes('synthetic'));
  const wrist = setRecord([0.6], { exercise: 'Barbell Curl', registryId: 'barbell-curl', quantity: 'path-speed', point: 'wristMid' });
  assert.ok(codes(wrist).includes('quantity-mismatch'), 'wrist-path speed cannot use a barbell velocity model');
  const tempo = setRecord([0.6]); tempo.controlledTempo = true;
  assert.ok(codes(tempo).includes('intent-required'));
  const moved = setRecord([0.6]); moved.trackingProfile.matches = false;
  assert.ok(codes(moved).includes('point-mismatch'));
});

test('unsupported exercises can never reach a published model', () => {
  const thresholds = modelById('rir-bench-thresholds');
  for (const entry of REGISTRY) {
    const set = adaptSet(setRecord([0.5, 0.4], { exercise: entry.name, registryId: entry.id }));
    assert.ok(checkMeasurement(set, thresholds.inputs).length > 0, entry.id);
  }
  assert.deepEqual(checkModelState(thresholds, { experimental: true }).map((r) => r.code), ['research-only']);
});

test('model state gate: experimental personal models need the setting; research and unsupported never show', () => {
  assert.deepEqual(checkModelState(modelById('rir-individual-linear')).map((r) => r.code), ['experimental-off']);
  assert.deepEqual(checkModelState(modelById('rir-individual-linear'), { experimental: true }), []);
  assert.deepEqual(checkModelState(modelById('velocity-loss')), []);
  assert.deepEqual(checkModelState(modelById('rest-duration'), { experimental: true }).map((r) => r.code), ['unsupported-model']);
  assert.deepEqual(checkModelState(modelById('epley'), { experimental: true }).map((r) => r.code), ['research-only']);
});

test('domain and calibration compatibility', () => {
  assert.deepEqual(checkDomain(0.5, [0.3, 0.8]), []);
  assert.equal(checkDomain(0.9, [0.3, 0.8])[0].code, 'outside-calibration');
  assert.equal(checkDomain(NaN, [0.3, 0.8])[0].code, 'outside-calibration');
  const key = comparabilityKey(adaptSet(setRecord([0.6])));
  assert.deepEqual(checkCompatibility(adaptSet(setRecord([0.5])), key), []);
  const v3 = setRecord([0.5]); v3.measurementVersion = 'own-concentric-v3';
  assert.equal(checkCompatibility(adaptSet(v3), key)[0].code, 'version-mismatch');
});

test('support matrix: every registry exercise and variant, ten types, evidence-limited states', () => {
  const m = supportMatrix();
  assert.equal(new Set(m.map((r) => r.id)).size, REGISTRY.length);
  for (const r of m) {
    assert.equal(Object.keys(r.types).length, 10);
    for (const c of Object.values(r.types)) { assert.ok(STATES.includes(c.state)); for (const e of c.evidence) assert.ok(evidenceById(e), e); }
    // No prediction type is release-eligible except the calculated analytics.
    for (const t of ['e1rm', 'relative-intensity', 'target-load', 'repetition-capacity', 'rir', 'rpe-equivalent']) assert.notEqual(r.types[t].state, 'release-eligible');
    // Body-point quantities never inherit barbell evidence.
    if (r.quantity !== 'vertical-bar-velocity') for (const t of ['e1rm', 'rir', 'repetition-capacity']) assert.ok(['research-candidate', 'unsupported'].includes(r.types[t].state), `${r.id}/${r.variant} ${t}`);
  }
  assert.equal(supportFor('squat', 'barbell', m).types.rir.state, 'personal-calibration-required');
  assert.equal(supportFor('squat', 'bodyweight', m).types.rir.state, 'research-candidate');
  assert.equal(supportFor('deadlift', 'barbell', m).types.rir.state, 'research-candidate', 'hex-bar evidence was negative');
  assert.equal(supportFor('deadlift', 'barbell', m).types['velocity-loss'].state, 'release-eligible', 'velocity loss supported without RIR');
  assert.equal(supportFor('plank', null, m).types['velocity-loss'].state, 'unsupported');
  const s = supportSummary(m);
  assert.equal(s.e1rm['release-eligible'], 0);
});
