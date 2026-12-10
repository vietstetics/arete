// Stage 3 (spec §65): individual load–velocity profiles, e1RM, relative intensity, target loads, next-set states,
// the person's own held-out evaluations and versioned personal models. Expected values are computed here from the
// closed-form formulas, independently of stats.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import {
  calibrationPoints, calibrationSessions, fitProfile, currentProfiles, oneRmTests, oneRmVelocity, estimateOneRm, relativeIntensity,
  roundToIncrement, withinProgramme, targetVelocityLoad, targetPercentLoad, nextSetLoad, evaluateProfiles, evaluateOneRm, calibrationSummary,
} from '../services/strength.js';
import { profileModelRecord, appendModel, activeModel, modelVersions, reviewModel, modelUsable } from '../services/personalModels.js';
import { setRecord, lvVelocity } from './fixtures.js';

const CAL = { protocol: 'load-velocity', rested: true, version: 1 };
const T975_DF2 = 4.302652729911275; // Student t, two-sided 95%, df = 2
const close = (a, b, tol = 1e-9, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const NOISE = [0.02, -0.02, -0.02, 0.02];
/** One calibration session: 40/60/80/100 kg on v = 1.6 − 0.01·L with residuals, two repetitions each (first fastest). */
function calibration(session = 0, { loads = [40, 60, 80, 100], noise = NOISE, a = 1.6, b = -0.01, ...opts } = {}) {
  return loads.map((L, i) => {
    const v = lvVelocity(L, { a, b, noise: noise[i % noise.length] });
    return setRecord([v, +(v - 0.03).toFixed(4)], { loadKg: L, session, setNumber: i + 1, predictCalibration: CAL, ...opts });
  });
}
const adapt = (records) => records.map((r) => adaptSet(r));
const single = (velocity, loadKg, session, opts = {}) => setRecord([velocity], { loadKg, session, setNumber: 9, tested1RM: true, ...opts });

function ols(xs, ys) {
  const n = xs.length, mx = xs.reduce((s, x) => s + x, 0) / n, my = ys.reduce((s, y) => s + y, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0), sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const b = sxy / sxx, a = my - b * mx, sse = xs.reduce((s, x, i) => s + (ys[i] - a - b * x) ** 2, 0);
  return { n, mx, sxx, a, b, s: Math.sqrt(sse / (n - 2)) };
}

test('profile: ordinary least squares on the fastest valid repetition of each rested calibration set', () => {
  const sets = adapt(calibration());
  const session = calibrationSessions(calibrationPoints(sets).points)[0];
  const p = fitProfile(session);
  const xs = [40, 60, 80, 100], ys = xs.map((L, i) => lvVelocity(L, { noise: NOISE[i] })), ref = ols(xs, ys);
  assert.equal(p.status, 'available');
  assert.equal(p.distinctLoads, 4); assert.equal(p.n, 4); assert.equal(p.df, 2); assert.equal(p.intervals, true);
  close(p.a, ref.a, 1e-12, 'intercept'); close(p.b, ref.b, 1e-12, 'slope'); close(p.s, ref.s, 1e-12, 'residual SE');
  assert.deepEqual(p.points.map((x) => x.velocity), ys, 'the fastest repetition (the first here) of each set');
  const x0 = 70, pi = p.fit.predictionInterval(x0), half = T975_DF2 * ref.s * Math.sqrt(1 + 1 / 4 + (x0 - ref.mx) ** 2 / ref.sxx);
  close(pi.upper - pi.lower, 2 * half, 1e-9, 'prediction interval width');
  const ci = p.fit.meanInterval(x0);
  assert.ok(ci.upper - ci.lower < pi.upper - pi.lower, 'a fitted-mean interval is narrower and is never used as an individual interval');
  close(p.slopeInterval[1] - p.b, T975_DF2 * ref.s / Math.sqrt(ref.sxx), 1e-12, 'slope interval');
  assert.deepEqual(p.loadRange, [40, 100]);
  assert.equal(p.needsReview, false);
  assert.equal(p.scaleValidated, false, 'the fixture setup is not reference-checked');
});

test('profile: only labelled, rested, maximal-intent, accepted sets on one setup are used; workout sets never are', () => {
  const base = calibration();
  const extra = [
    setRecord([0.9], { loadKg: 70, setNumber: 11 }), // ordinary working set: no calibration label
    setRecord([0.9], { loadKg: 70, setNumber: 12, predictCalibration: { ...CAL, rested: false } }),
    setRecord([0.9], { loadKg: 70, setNumber: 13, predictCalibration: CAL, maximalIntent: false }),
    setRecord([0.9], { loadKg: 70, setNumber: 14, predictCalibration: CAL, quality: 'rejected' }),
    setRecord([0.9], { loadKg: 70, setNumber: 15, predictCalibration: CAL, synthetic: true }),
    setRecord([0.3], { loadKg: 130, setNumber: 16, predictCalibration: CAL, tested1RM: true }),
    setRecord([0.9], { loadKg: 70, setNumber: 17, predictCalibration: CAL, equipmentKey: 'rack-2' }),
  ];
  const { points, skipped } = calibrationPoints(adapt([...base, ...extra]));
  const sessions = calibrationSessions(points);
  assert.equal(sessions.length, 2, 'a different rack is a different profile');
  assert.equal(sessions.find((s) => s.points.length === 4).points.every((p) => [40, 60, 80, 100].includes(p.loadKg)), true);
  assert.deepEqual(skipped.map((s) => s.reasons.map((r) => r.code)).map((c) => c[0]), ['outside-calibration', 'intent-required', 'insufficient-quality', 'synthetic', 'outside-calibration']);
});

test('profile: two weights fit a line but give no interval; bad slopes are rejected; one weight is not a profile', () => {
  const two = fitProfile(calibrationSessions(calibrationPoints(adapt(calibration(0, { loads: [50, 90] }))).points)[0]);
  assert.equal(two.status, 'available'); assert.equal(two.twoPoint, true); assert.equal(two.intervals, false);
  assert.equal(two.s, null); assert.equal(two.r2, null, 'no goodness of fit from two weights');
  const one = fitProfile(calibrationSessions(calibrationPoints(adapt(calibration(0, { loads: [80, 80] }))).points)[0]);
  assert.equal(one.status, 'unavailable'); assert.equal(one.reasons[0].code, 'personal-calibration-required');
  const rising = fitProfile(calibrationSessions(calibrationPoints(adapt(calibration(0, { b: 0.004 }))).points)[0]);
  assert.equal(rising.status, 'unavailable'); assert.match(rising.reasons[0].message + rising.reasons[0].detail, /negative slope/);
  const flat = fitProfile(calibrationSessions(calibrationPoints(adapt(calibration(0, { b: -0.0005, noise: [0.15, -0.15, 0.15, -0.15] }))).points)[0]);
  assert.equal(flat.status, 'unavailable'); assert.match(flat.reasons[0].detail, /includes zero/);
});

test('e1RM: (v1RM − a)/b at the person’s own earlier 1RM speed, with the Fieller interval; never a published speed', () => {
  const records = [...calibration(0), single(0.28, 130, 0)];
  const sets = adapt(records);
  const profile = currentProfiles(sets).values().next().value;
  const v1 = oneRmVelocity(oneRmTests(sets), profile.key);
  assert.equal(v1.velocity, 0.28);
  const e = estimateOneRm(profile, v1);
  const xs = [40, 60, 80, 100], ref = ols(xs, xs.map((L, i) => lvVelocity(L, { noise: NOISE[i] })));
  const est = (0.28 - ref.a) / ref.b;
  close(e.value, est, 1e-9, 'estimate');
  const g = T975_DF2 ** 2 * ref.s ** 2 / (ref.b ** 2 * ref.sxx), d = est - ref.mx;
  const half = (T975_DF2 * ref.s / Math.abs(ref.b)) * Math.sqrt(d * d / ref.sxx + (1 - g) * (1 + 1 / 4));
  close(e.lower, ref.mx + (d - half) / (1 - g), 1e-6, 'Fieller lower'); close(e.upper, ref.mx + (d + half) / (1 - g), 1e-6, 'Fieller upper');
  assert.ok(e.lower < e.value && e.value < e.upper);
  assert.equal(e.category, 'PREDICTED'); assert.equal(e.modelId, 'e1rm-individual-lv'); assert.deepEqual(e.gates, []);
  assert.ok(e.limitations.some((l) => /overestimate/.test(l)), 'states the known overestimation');
  assert.ok(e.extrapolation.beyondKg > 0); assert.match(e.explanation, /Not a recommendation to attempt it/);

  const none = estimateOneRm(profile, null);
  assert.equal(none.status, 'unavailable'); assert.equal(none.reasons[0].code, 'personal-calibration-required');
  const lens = adapt([setRecord([0.28], { loadKg: 130, session: 0, setNumber: 9, tested1RM: true, id: 'lens' })]).map((s) => ({ ...s, source: 'plate@0.5x' }));
  const otherKey = oneRmVelocity(oneRmTests(lens), profile.key);
  assert.equal(otherKey, null, 'a 1RM speed measured differently never applies');
  const fast = estimateOneRm(profile, { ...v1, velocity: 0.7 });
  assert.equal(fast.status, 'unavailable'); assert.match(fast.reasons[0].detail, /Impossible/);
});

test('e1RM: a two-weight profile gives an estimate without an interval and says so', () => {
  const sets = adapt([...calibration(0, { loads: [50, 90] }), single(0.28, 130, 0)]);
  const profile = currentProfiles(sets).values().next().value;
  const e = estimateOneRm(profile, oneRmVelocity(oneRmTests(sets), profile.key));
  assert.equal(e.status, 'available'); assert.equal(e.lower, null); assert.equal(e.upper, null);
  assert.equal(e.gates[0].code, 'insufficient-history');
});

test('relative intensity and target %1RM propagate the e1RM bounds; nothing without an e1RM', () => {
  const sets = adapt([...calibration(0), single(0.28, 130, 0)]);
  const profile = currentProfiles(sets).values().next().value;
  const e = estimateOneRm(profile, oneRmVelocity(oneRmTests(sets), profile.key));
  const ri = relativeIntensity(100, e);
  close(ri.value, 100 / e.value * 100); close(ri.lower, 100 / e.upper * 100); close(ri.upper, 100 / e.lower * 100);
  assert.equal(relativeIntensity(100, { status: 'unavailable' }).status, 'unavailable');
  assert.equal(relativeIntensity(null, e).reasons[0].code, 'load-required');
  const tp = targetPercentLoad(e, 75, { incrementKg: 2.5 });
  close(tp.value, e.value * 0.75); close(tp.lower, e.lower * 0.75); close(tp.upper, e.upper * 0.75);
  assert.equal(tp.suggestedLoadKg, roundToIncrement(e.value * 0.75, 2.5));
  assert.equal(targetPercentLoad(e, 105).status, 'unavailable', 'never above the estimated maximum');
  assert.equal(targetPercentLoad({ status: 'unavailable' }, 75).status, 'unavailable');
});

test('rounding and programme limits', () => {
  assert.equal(roundToIncrement(101.2, 2.5), 100); assert.equal(roundToIncrement(101.3, 2.5), 102.5);
  assert.equal(roundToIncrement(102.4999, 2.5, 'down'), 100); assert.equal(roundToIncrement(100, 2.5, 'down'), 100); assert.equal(roundToIncrement(100.01, 2.5, 'up'), 102.5);
  assert.equal(roundToIncrement(100, null), null);
  assert.deepEqual(withinProgramme(110, { maxLoadKg: 106, incrementKg: 2.5 }), { loadKg: 105, constrainedBy: 'programme maximum' });
  assert.deepEqual(withinProgramme(40, { minLoadKg: 51, incrementKg: 2.5 }), { loadKg: 52.5, constrainedBy: 'programme minimum' });
});

test('target-velocity load: inside the calibrated range only, rounded, with the speed expected at the rounded load', () => {
  const sets = adapt(calibration(0));
  const p = currentProfiles(sets).values().next().value;
  const r = targetVelocityLoad(p, 0.9, { incrementKg: 2.5, currentLoadKg: 60 });
  close(r.value, (0.9 - p.a) / p.b);
  assert.equal(r.suggestedLoadKg, roundToIncrement(r.value, 2.5));
  close(r.predictedVelocity.estimate, p.a + p.b * r.suggestedLoadKg);
  assert.ok(r.predictedVelocity.lower < r.predictedVelocity.estimate && r.predictedVelocity.estimate < r.predictedVelocity.upper);
  assert.ok(r.lower < r.value && r.value < r.upper, 'fixed-target Fieller interval');
  assert.equal(r.differenceKg, r.suggestedLoadKg - 60);
  assert.equal(r.gates[0].code, 'not-validated', 'an absolute target speed needs a reference-checked setup');
  assert.equal(targetVelocityLoad(p, 1.4).status, 'unavailable', 'outside the calibrated speeds');
  assert.equal(targetVelocityLoad(p, 1.4).reasons[0].code, 'outside-calibration');
  assert.equal(targetVelocityLoad(p, 0.7, { incrementKg: 2.5, maxLoadKg: 85 }).suggestedLoadKg, 85);
  const validated = adapt(calibration(0, { calibration: { version: 'plate-diameter-v1', diameterM: 0.45, status: 'confirmed', validated: true } }));
  assert.deepEqual(targetVelocityLoad(currentProfiles(validated).values().next().value, 0.9).gates, []);
});

test('next-set state: maintain within the profile’s scatter, move toward the target, retest when slower than the profile allows', () => {
  const p = currentProfiles(adapt(calibration(0))).values().next().value;
  const at = (v, L = 80, opts = {}) => adaptSet(setRecord([v, v - 0.05, v - 0.1], { loadKg: L, session: 1, ...opts }));
  const opts = { targetVelocity: 0.8, incrementKg: 2.5 };
  const band = (L) => { const pi = p.fit.predictionInterval(L); return (pi.upper - pi.lower) / 2; };
  assert.equal(nextSetLoad(p, at(0.8), opts).state, 'maintain');
  assert.equal(nextSetLoad(p, at(0.8 - band(80) * 0.9), opts).state, 'maintain', 'inside the noise band');
  const fastAtLight = nextSetLoad(p, at(1.0, 60), opts);
  assert.equal(fastAtLight.state, 'consider-higher'); assert.ok(fastAtLight.suggestedLoadKg > 60);
  assert.equal(nextSetLoad(p, at(1.0, 60), { ...opts, maxLoadKg: 60 }).state, 'maintain', 'the programme maximum holds');
  const slowAtHeavy = nextSetLoad(p, at(0.6, 100), opts);
  assert.equal(slowAtHeavy.state, 'consider-lower'); assert.ok(slowAtHeavy.suggestedLoadKg < 100);
  const pi80 = p.fit.predictionInterval(80);
  assert.equal(nextSetLoad(p, at(pi80.lower - 0.05), opts).state, 'retest-after-rest');
  const faster = nextSetLoad(p, at(pi80.upper + 0.05), opts);
  assert.equal(faster.state, 'insufficient'); assert.equal(faster.status, 'unavailable'); assert.match(faster.explanation, /recalibrate/);
  assert.equal(nextSetLoad(p, at(0.8, 80, { equipmentKey: 'rack-2' }), opts).state, 'insufficient');
  assert.equal(nextSetLoad(p, at(0.8, 80, { maximalIntent: false }), opts).state, 'insufficient');
  assert.equal(nextSetLoad(p, at(0.8, 120), opts).state, 'insufficient', 'outside the calibrated weights');
  // The fastest of the first three repetitions decides, never a slow final repetition.
  const fatiguedEnd = adaptSet(setRecord([0.8, 0.78, 0.76, 0.55, 0.4], { loadKg: 80, session: 1 }));
  assert.equal(nextSetLoad(p, fatiguedEnd, opts).observed.velocity, 0.8);
  assert.equal(nextSetLoad(p, fatiguedEnd, opts).state, 'maintain');
});

test('one anomalous set marks the profile for review (Bonferroni outlier test); ordinary scatter does not', () => {
  const loads = [30, 40, 50, 60, 70, 80, 90, 100], res = [0.013, -0.021, 0.004, 0.018, -0.011, -0.006, 0.022, -0.017];
  const profile = (bump = {}) => currentProfiles(adapt(loads.map((L, i) => setRecord([lvVelocity(L, { noise: res[i] + (bump[i] ?? 0) })],
    { loadKg: L, setNumber: i + 1, predictCalibration: CAL })))).values().next().value;
  const clean = profile();
  assert.equal(clean.status, 'available'); assert.equal(clean.needsReview, false);
  const odd = profile({ 7: 0.15 });
  assert.equal(odd.status, 'available'); assert.equal(odd.needsReview, true);
  assert.deepEqual(odd.influence.points.filter((x) => x.flagged).map((x) => x.loadKg), [100]);
  assert.ok(odd.influence.points.every((x) => Number.isFinite(x.slopeWithout)), 'each set’s effect on the slope is reported');
  assert.equal(profile({ 7: 0.06 }).needsReview, false, 'a 3-SD set is within chance across eight sets');
  const sets = adapt([...loads.map((L, i) => setRecord([lvVelocity(L, { noise: res[i] + (i === 7 ? 0.15 : 0) })], { loadKg: L, setNumber: i + 1, predictCalibration: CAL })), single(0.25, 140, 0)]);
  const e = estimateOneRm(odd, oneRmVelocity(oneRmTests(sets), odd.key));
  assert.equal(e.status, 'available'); assert.ok(e.gates.some((g) => g.code === 'review-required'));
  assert.equal(nextSetLoad(odd, sets[3], { targetVelocity: 0.9 }).reasons[0].code, 'review-required');
});

test('held-out profile evaluation: each session’s profile predicts only the next session, inside its weights', () => {
  const s0 = calibration(0), s1 = calibration(1, { loads: [50, 70, 90, 110], a: 1.62 });
  const ev = evaluateProfiles(adapt([...s0, ...s1]));
  assert.equal(ev.steps.length, 1); assert.equal(ev.steps[0].status, 'evaluated');
  assert.deepEqual(ev.rows.map((r) => r.loadKg), [50, 70, 90], '110 kg is outside session 0’s 40–100 kg');
  assert.equal(ev.outsideRange, 1);
  const p0 = fitProfile(calibrationSessions(calibrationPoints(adapt(s0)).points)[0]);
  for (const r of ev.rows) close(r.predicted, p0.a + p0.b * r.loadKg, 1e-12);
  assert.ok(ev.rows.every((r) => r.toSession === 'w-1' && r.fromSession === 'w-0'), 'never tested on its own sets');
  assert.equal(ev.metrics.n, 3); assert.ok(ev.metrics.coverage >= 0 && ev.metrics.coverage <= 1);
  assert.ok(ev.metrics.bias < 0, 'session 1 was faster than session 0 predicted');
});

test('held-out e1RM evaluation: later measured maxima, earlier profile and an earlier 1RM speed only', () => {
  const records = [...calibration(0), single(0.28, 130, 0), ...calibration(2), single(0.27, 132.5, 3)];
  const ev = evaluateOneRm(adapt(records), [{ userId: 'LIFTER@example.test', registryId: 'squat', variant: 'barbell', equipmentKey: 'Rack-1', loadKg: 135, at: records.at(-1).at + 864e5 }]);
  assert.equal(ev.unavailable.length, 1, 'the first test has no earlier 1RM speed');
  assert.equal(ev.rows.length, 2);
  assert.ok(ev.rows.every((r) => r.v1rmAt < r.at && r.calibratedAt < r.at));
  const sets = adapt(records), tests = oneRmTests(sets), p2 = fitProfile(calibrationSessions(calibrationPoints(sets).points)[1]);
  close(ev.rows[0].predicted, (0.28 - p2.a) / p2.b, 1e-9, 'second test predicted from the first test’s speed');
  assert.equal(ev.rows[1].actual, 135, 'an untracked measured maximum is an outcome');
  close(ev.rows[1].predicted, (tests.at(-1).velocity - p2.a) / p2.b, 1e-9);
  close(ev.metrics.mape, (Math.abs(ev.rows[0].percentError) + Math.abs(ev.rows[1].percentError)) / 2);
  assert.equal(typeof ev.meetsProvisionalTarget, 'boolean');
  assert.match(ev.provisionalTarget.note, /not a scientific standard/);
});

test('no future data: profiles as of a time ignore later calibration sessions', () => {
  const s0 = calibration(0), s1 = calibration(2, { a: 1.7 });
  const sets = adapt([...s0, ...s1]);
  const asOf = s1[0].at - 1;
  const p = currentProfiles(sets, { asOf }).values().next().value;
  assert.equal(p.sessionId, 'w-0');
  assert.equal(currentProfiles(sets).values().next().value.sessionId, 'w-2');
});

test('calibration data-quality summary lists what is collected and what is missing (spec §46)', () => {
  const sets = adapt([...calibration(0, { loads: [50, 90] }), setRecord([0.9], { loadKg: 70, setNumber: 12, predictCalibration: { ...CAL, rested: false } })]);
  const sum = calibrationSummary(sets);
  assert.equal(sum.rows.length, 1);
  const r = sum.rows[0];
  assert.equal(r.sessions, 1); assert.equal(r.distinctLoads, 2); assert.equal(r.calibrationSets, 2); assert.equal(r.eligibleRepetitions, 4);
  assert.ok(r.missing.some((m) => /third weight/.test(m)));
  assert.ok(r.missing.some((m) => /1RM single/.test(m)));
  assert.ok(r.missing.some((m) => /later calibration session/.test(m)));
  assert.ok(r.missing.some((m) => /reference check/.test(m)));
  assert.equal(sum.skipped.length, 1);
  assert.match(sum.note, /not from counts/);
});

test('personal models are versioned, never overwritten, and a flagged model needs review (spec §47)', () => {
  const p0 = currentProfiles(adapt(calibration(0))).values().next().value;
  const p1 = currentProfiles(adapt(calibration(2, { a: 1.65 }))).values().next().value;
  const r0 = profileModelRecord(p0, { createdAt: 1 }), r1 = profileModelRecord(p1, { createdAt: 2 });
  let h = appendModel([], r0);
  assert.equal(appendModel(h, r0), h, 'the same training data adds nothing');
  h = appendModel(h, r1);
  assert.equal(h.length, 2);
  assert.equal(h[0].status, 'superseded'); assert.equal(h[0].supersededBy, r1.id);
  assert.deepEqual(h[0].coefficients, r0.coefficients, 'earlier coefficients preserved');
  assert.deepEqual(h[0].trainingData.map((t) => t.setId), p0.points.map((x) => x.setId), 'provenance preserved');
  assert.equal(activeModel(h, 'lv-profile-ols', p1.key).id, r1.id);
  assert.equal(modelVersions(h, 'lv-profile-ols', p1.key).length, 2);
  assert.equal(modelUsable(activeModel(h, 'lv-profile-ols', p1.key)), true);
  const flagged = { ...r1, id: 'x', needsReview: true };
  assert.equal(modelUsable(flagged), false);
  assert.equal(modelUsable(reviewModel([flagged], 'x', { accepted: true, at: 3 })[0]), true);
  assert.equal(reviewModel([flagged], 'x', { accepted: false })[0].status, 'rejected');
  assert.equal(profileModelRecord({ status: 'unavailable' }), null);
});

test('invalid inputs never become plausible-looking strength numbers (spec §59)', () => {
  const neg = calibrationPoints(adapt([setRecord([1.0], { loadKg: -40, predictCalibration: CAL, setNumber: 1 }), setRecord([0.8], { loadKg: 0, predictCalibration: CAL, setNumber: 2 })]));
  assert.equal(neg.points.length, 0, 'negative and zero loads are unknown loads');
  assert.ok(neg.skipped.every((s) => s.reasons.some((r) => r.code === 'load-required')));
  const rel = calibrationPoints(adapt(calibration(0, { units: 'relative' })));
  assert.equal(rel.points.length, 0, 'unscaled speeds are another unit');
  assert.ok(rel.skipped.every((s) => s.reasons.some((r) => r.code === 'unit-mismatch')));
  const flat = fitProfile(calibrationSessions(calibrationPoints(adapt(calibration(0, { b: 0, noise: [0] }))).points)[0]);
  assert.equal(flat.status, 'unavailable', 'zero slope: no profile and no division by zero');
  assert.equal(calibrationPoints(adapt([setRecord([NaN, Infinity], { loadKg: 60, predictCalibration: CAL })])).points.length, 0, 'non-finite speeds are not speeds');
  const p = currentProfiles(adapt(calibration(0))).values().next().value;
  for (const bad of [NaN, Infinity, -0.5, 0, null]) assert.equal(targetVelocityLoad(p, bad).status, 'unavailable', `target speed ${bad}`);
  const e = { status: 'available', value: 100, lower: 90, upper: 110, gates: [] };
  for (const bad of [NaN, Infinity, -10, 0, null, 120]) assert.equal(targetPercentLoad(e, bad).status, 'unavailable', `target % ${bad}`);
  assert.equal(roundToIncrement(NaN, 2.5), null); assert.equal(roundToIncrement(100, 0), null); assert.equal(roundToIncrement(100, -2.5), null);
  assert.equal(estimateOneRm(p, { velocity: NaN, key: p.key }).status, 'unavailable');
  assert.equal(relativeIntensity(100, { status: 'available', value: 0 }).status, 'unavailable', 'zero denominator');
  assert.equal(relativeIntensity(100, { status: 'available', value: NaN }).status, 'unavailable');
  assert.equal(nextSetLoad(p, null, { targetVelocity: 0.8 }).state, 'insufficient');
  assert.equal(fitProfile(undefined).status, 'unavailable');
});
