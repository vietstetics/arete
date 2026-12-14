// Stage 2 (spec §64): direct analytics — velocity loss, threshold alerts, between-set change, recovery ratio,
// same-load progression, readiness baselines from the person's own variability.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import { velocityLoss, vlThresholdController, startComparison, betweenSetSeries, recoveryObservations, sameLoad } from '../services/fatigue.js';
import { readiness, readinessBaseline, speedReadiness, MIN_VARIABILITY_SESSIONS } from '../services/readiness.js';
import { sameLoadProgression, strengthTrend, loadSeries } from '../services/progression.js';
import { comparabilityKey } from '../services/measurement.js';
import { setRecord, T0 } from './fixtures.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const A = (v, o) => adaptSet(setRecord(v, o));

test('velocity loss: live uses the fastest rep so far, completed-set uses the fastest of the set', () => {
  const s = A([0.5, 0.6, 0.45, 0.3]);
  const live = velocityLoss(s, { mode: 'live' }), final = velocityLoss(s, { mode: 'final' });
  assert.deepEqual(live.perRep.map((p) => +p.vlPct.toFixed(6)), [0, 0, 25, 50]);
  assert.deepEqual(final.perRep.map((p) => +p.vlPct.toFixed(6)), [+((0.6 - 0.5) / 0.6 * 100).toFixed(6), 0, 25, 50]);
  assert.equal(live.category, 'CALCULATED');
  assert.match(live.explanation, /not a percentage of muscular fatigue/);
});

test('future repetitions cannot change an earlier live velocity loss', () => {
  const early = velocityLoss(A([0.5, 0.45]), { mode: 'live' }).perRep, later = velocityLoss(A([0.5, 0.45, 0.9, 0.3]), { mode: 'live' }).perRep;
  assert.deepEqual(later.slice(0, 2), early);
});

test('velocity loss skips invalid and partial reps, and refuses meaningless sets', () => {
  const s = A([0.6, null, 0.5, 0.4], { results: ['counted', 'counted', 'counted', 'short'] });
  const v = velocityLoss(s);
  assert.deepEqual(v.perRep.map((p) => p.index), [1, 3]);
  assert.deepEqual(v.skipped.map((p) => p.index), [2, 4]);
  const changed = setRecord([0.6, 0.5]); changed.loadChanged = true;
  assert.equal(velocityLoss(adaptSet(changed)).status, 'unavailable');
  const tempo = setRecord([0.6, 0.5]); tempo.controlledTempo = true;
  assert.equal(velocityLoss(adaptSet(tempo)).reasons[0].code, 'intent-required');
  const moved = setRecord([0.6, 0.5]); moved.trackingProfile.matches = false;
  assert.equal(velocityLoss(adaptSet(moved)).reasons[0].code, 'point-mismatch');
  assert.equal(velocityLoss(A([null, null])).status, 'unavailable');
  // A reference below the tracker's own lower bound for a lift is not a reference.
  assert.equal(velocityLoss(A([0.02, 0.01])).status, 'unavailable');
});

test('velocity loss works on relative speeds within a set (the ratio is unit-free)', () => {
  const v = velocityLoss(A([0.6, 0.48], { units: 'relative' }));
  assert.equal(v.status, 'ok'); close(v.current.vlPct, 20, 1e-6);
});

test('threshold alert fires exactly once per set, at the first crossing, and resets', () => {
  const vl = vlThresholdController({ thresholdPct: 20, source: 'coach' });
  const seen = [];
  const reps = [0.6, 0.55, 0.47, 0.45, 0.3];
  for (let i = 1; i <= reps.length; i++) { const { event } = vl.update(A(reps.slice(0, i))); if (event) seen.push(event); }
  assert.equal(seen.length, 1); assert.equal(seen[0].index, 3);
  // A later re-measure of the same set never fires again.
  assert.equal(vl.update(A([0.6, 0.55, 0.3, 0.45, 0.3])).event, null);
  const summary = vl.summary();
  assert.equal(summary.reached, true); assert.equal(summary.crossedAtRep, 3); assert.equal(summary.repsAfterCrossing, 2);
  assert.match(summary.note, /not the same as reaching a specific RIR/);
  vl.reset();
  assert.equal(vl.update(A([0.6, 0.3])).event.index, 2);
});

test('no threshold, no alert; an exact hit counts as reached', () => {
  assert.equal(vlThresholdController({}).update(A([0.6, 0.3])).event, null);
  assert.equal(vlThresholdController({ thresholdPct: 150 }).thresholdPct, null);
  assert.equal(vlThresholdController({ thresholdPct: 25 }).update(A([0.8, 0.6])).event.index, 2);
});

test('between-set change and recovery ratio: first valid rep, same load, compatible sets only', () => {
  const ref = A([0.6, 0.55], { setNumber: 1 }), cur = A([0.54, 0.5], { setNumber: 2, restSec: 120 });
  const c = startComparison(cur, ref);
  assert.equal(c.status, 'ok'); close(c.changePct, -10, 1e-9); close(c.ratioPct, 90, 1e-9);
  assert.match(c.explanation, /not muscle fatigue/);
  assert.equal(startComparison(A([0.5], { loadKg: 120 }), ref).status, 'unavailable', 'different load');
  assert.equal(startComparison(A([0.5], { maximalIntent: false }), ref).status, 'unavailable', 'no maximal intent');
  const lens = setRecord([0.5]); lens.lens = '0.5x';
  assert.equal(startComparison(adaptSet(lens), ref).status, 'unavailable', 'other lens');
  assert.equal(startComparison(A([0.5], { units: 'relative' }), ref).status, 'unavailable', 'relative units');
  assert.ok(sameLoad(100, 100) && !sameLoad(101, 100));
});

test('a session series compares each set with the first comparable set and records rest', () => {
  const sets = [A([0.6, 0.55], { setNumber: 1 }), A([0.57], { setNumber: 2, restSec: 90 }), A([0.4], { setNumber: 3, loadKg: 140 }), A([0.6], { setNumber: 4, restSec: 240 })];
  const series = betweenSetSeries(sets);
  assert.equal(series[0].status, 'unavailable');
  close(series[1].ratioPct, 95, 1e-9);
  assert.equal(series[2].status, 'unavailable', 'nothing earlier at 140 kg');
  close(series[3].ratioPct, 100, 1e-9);
  assert.deepEqual(recoveryObservations(sets).map((r) => r.restSec), [90, 240]);
});

const session = (i, v, extra = {}) => A([v, v * 0.97], { session: i, setNumber: 1, ...extra });

test('readiness variability is the person’s own typical error, exactly as defined', () => {
  const obs = [0.60, 0.62, 0.59, 0.63, 0.61].map((value, i) => ({ value, at: i }));
  const b = readinessBaseline(obs);
  const diffs = [0.02, -0.03, 0.04, -0.02], m = diffs.reduce((a, x) => a + x) / diffs.length;
  const te = Math.sqrt(diffs.reduce((a, x) => a + (x - m) ** 2, 0) / 3) / Math.SQRT2;
  close(b.typicalError, te); close(b.sdc95, 1.96 * Math.SQRT2 * te); close(b.baseline, 0.61);
  assert.equal(readinessBaseline(obs.slice(0, 2)).sdc95, null, 'two sessions give no variability');
  assert.equal(MIN_VARIABILITY_SESSIONS, 5);
});

test('readiness classifies only against personal variability: no universal percentages', () => {
  // Noisy history: a small drop is within this person's usual variation.
  const noisy = [0.55, 0.65, 0.56, 0.66, 0.57].map((v, i) => session(i, v));
  const r1 = readiness(session(9, 0.55), noisy);
  assert.equal(r1.status, 'ok'); assert.equal(r1.classification, 'within'); assert.ok(r1.diffPct < -3);
  // Very steady history: a 2% drop is below this person's usual variation.
  const steady = [0.600, 0.601, 0.600, 0.601, 0.600].map((v, i) => session(i, v));
  const r2 = readiness(session(9, 0.588), steady);
  assert.equal(r2.classification, 'below');
  assert.match(r2.explanation, /does not independently establish the cause/);
  assert.equal(readiness(session(9, 0.62), steady).classification, 'above');
  for (const r of [r1, r2]) assert.doesNotMatch(JSON.stringify(r), /under-recovered|primed|overtrain|fatigued|score/i);
});

test('readiness: fewer than five sessions withholds a baseline', () => {
  const r = readiness(session(9, 0.55), [session(1, 0.6), session(2, 0.6)]);
  assert.equal(r.status, 'unavailable'); assert.equal(r.sessions, 2); assert.equal(r.diffPct, undefined);
  assert.equal(readiness(session(9, 0.55), []).status, 'unavailable');
  assert.equal(readiness(session(9, 0.55, { maximalIntent: false }), [session(1, 0.6)]).status, 'unavailable');
});

test('readiness uses one set per earlier session, same load and key, never today’s own sets', () => {
  const hist = [session(1, 0.6), A([0.4], { session: 1, setNumber: 2 }), session(2, 0.62, { loadKg: 140 }), session(3, 0.58, { equipmentKey: 'other' }),
    session(4, 0.61), A([0.6], { session: 9, setNumber: 0 })];
  const r = readiness(session(9, 0.6), hist);
  assert.deepEqual(r.observations.map((o) => o.sessionId), ['w-1', 'w-4']);
});

test('the logger entry point keeps the logger’s shape with the new levels', () => {
  const rec = (i, v) => ({ record: setRecord([v], { session: i }), loadKg: 100, sessionId: `w-${i}`, at: T0 + i * 3 * 864e5 });
  const r = speedReadiness(rec(9, 0.6), [rec(1, 0.6), rec(2, 0.62), rec(3, 0.59), rec(4, 0.61), rec(5, 0.6)]);
  assert.equal(r.status, 'ok'); assert.ok(['above', 'within', 'below'].includes(r.level));
  assert.ok(Number.isFinite(r.usual) && Number.isFinite(r.sdc95) && Array.isArray(r.actions));
  assert.equal(speedReadiness(rec(9, 0.6), []).status, 'unavailable');
});

test('same-load progression: against the previous comparable session, judged by typical error', () => {
  const hist = [0.60, 0.61, 0.60, 0.61, 0.62].map((v, i) => session(i, v));
  const p = sameLoadProgression(session(9, 0.66), hist);
  assert.equal(p.status, 'ok'); close(p.changePct, (0.66 - 0.62) / 0.62 * 100);
  assert.equal(p.best.isCurrentBest, true); assert.equal(typeof p.beyondTypicalVariation, 'boolean');
  assert.match(p.explanation, /does not measure muscle size/);
  assert.equal(sameLoadProgression(session(9, 0.66), []).status, 'unavailable');
  const series = loadSeries([...hist, session(5, 0.4, { loadKg: 140 })], comparabilityKey(hist[0]));
  assert.deepEqual(series.map((l) => l.loadKg), [100, 140]);
});

test('strength trend keeps measured and estimated 1RMs apart and forecasts nothing', () => {
  const t = strengthTrend([{ type: 'e1rm', status: 'available', value: 150, lower: 140, upper: 160, generatedAt: 2, modelId: 'e1rm-individual-lv', modelVersion: '1.0.0' },
    { type: 'rir', status: 'available', value: 2, generatedAt: 3 }], [{ loadKg: 145, at: 1 }]);
  assert.equal(t.estimates.length, 1); assert.equal(t.measured.length, 1); assert.equal(t.bestMeasured, 145);
  assert.ok(!('forecast' in t));
});
