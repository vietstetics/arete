// Progression analytics (spec §39–§41): what was measured and calculated over time. A history, never a forecast.
//   - Velocity at the same load over time (calculated), judged against the person's own typical error.
//   - The estimated-strength trend: stored e1RM estimates, with measured 1RMs kept apart (never replaced).
//   - Load–velocity profile comparison between periods, only for compatible measurement and calibration.
import { comparabilityKey } from './measurement.js';
import { sameLoad } from './fatigue.js';
import { standardVelocity, readinessBaseline, READINESS_DEFINITION } from './readiness.js';
import { reason } from './eligibility.js';

const finite = Number.isFinite;
const usable = (s) => s.units === 'm/s' && s.intent.maximal && !s.intent.controlledTempo && s.quality.accepted && !s.synthetic
  && s.quality.class !== 'rejected' && s.quality.class !== 'unsupported' && s.loadKg != null && comparabilityKey(s);

/** One observation per session at a load: the session's first usable set at that load. */
function sessionObservations(sets, key, loadKg) {
  const first = new Map();
  for (const s of [...sets].filter((x) => finite(x.at)).sort((a, b) => a.at - b.at)) {
    if (!usable(s) || comparabilityKey(s) !== key || !sameLoad(s.loadKg, loadKg) || first.has(s.sessionId)) continue;
    const v = standardVelocity(s);
    if (v) first.set(s.sessionId, { sessionId: s.sessionId, at: s.at, value: v.value, loadKg: s.loadKg, setId: s.setId });
  }
  return [...first.values()];
}

/**
 * Today's velocity at this load against earlier sessions (spec §39). → { status, current, previous, changePct,
 * best, baseline, typicalError, sdc95, beyondTypicalVariation, sessions } — beyondTypicalVariation is null until
 * three earlier sessions give a typical error.
 */
export function sameLoadProgression(currentSet, history = []) {
  if (!usable(currentSet)) return { status: 'unavailable', reasons: [reason('insufficient-quality', 'Needs a tracked set in m/s with maximal intent and a known load.')] };
  const cur = standardVelocity(currentSet);
  if (!cur) return { status: 'unavailable', reasons: [reason('no-valid-reps')] };
  const key = comparabilityKey(currentSet);
  const earlier = sessionObservations(history.filter((s) => s.sessionId !== currentSet.sessionId && s.at < currentSet.at), key, currentSet.loadKg);
  if (!earlier.length) return { status: 'unavailable', reasons: [reason('insufficient-history', 'No earlier comparable session at this load.')] };
  const previous = earlier.at(-1), best = earlier.reduce((a, b) => (b.value > a.value ? b : a)), base = readinessBaseline(earlier);
  const change = cur.value - previous.value;
  return {
    status: 'ok', category: 'CALCULATED', definition: READINESS_DEFINITION, loadKg: currentSet.loadKg,
    current: { value: cur.value, at: currentSet.at }, previous, changePct: change / previous.value * 100,
    best: { value: best.value, at: best.at, isCurrentBest: cur.value > best.value },
    baseline: base.baseline, typicalError: base.typicalError, sdc95: base.sdc95, sessions: earlier.length,
    beyondTypicalVariation: base.sdc95 == null ? null : Math.abs(change) > base.sdc95,
    explanation: 'Your speed at the same load compared with earlier comparable sessions. Faster lifting at the same load may indicate improved lifting performance; it does not measure muscle size or a specific strength gain.',
  };
}

/** Every load the person has comparable history at (within the same-load tolerance), with its session series. */
export function loadSeries(sets, key) {
  const loads = [];
  for (const s of sets.filter((x) => usable(x) && comparabilityKey(x) === key)) if (!loads.some((l) => sameLoad(s.loadKg, l))) loads.push(s.loadKg);
  return loads.sort((a, b) => a - b).map((loadKg) => {
    const series = sessionObservations(sets, key, loadKg);
    return { loadKg, series, best: series.length ? Math.max(...series.map((o) => o.value)) : null };
  }).filter((l) => l.series.length);
}

/**
 * The estimated-strength history (spec §40): stored e1RM results (with bounds, model version and calibration date)
 * beside directly measured 1RMs. Nothing is projected forward.
 */
export function strengthTrend(predictionHistory = [], measured = []) {
  // Stored §54 records (engine.js) say eligibility; older results said status.
  const estimates = predictionHistory.filter((p) => p?.type === 'e1rm' && (p.eligibility ?? p.status) === 'available' && finite(p.value))
    .map((p) => ({ at: p.generatedAt, value: p.value, lower: p.lower ?? null, upper: p.upper ?? null, modelId: p.modelId, modelVersion: p.modelVersion,
      calibrationAt: p.calibrationAt ?? p.details?.calibratedAt ?? null }))
    .sort((a, b) => a.at - b.at);
  const tests = measured.filter((m) => finite(m?.loadKg) && finite(m?.at)).map((m) => ({ at: m.at, value: m.loadKg, kind: 'measured' })).sort((a, b) => a.at - b.at);
  return { category: 'PREDICTED', estimates, measured: tests, bestMeasured: tests.length ? Math.max(...tests.map((t) => t.value)) : null,
    note: 'Estimated and measured 1RMs are kept separate; a predicted 1RM never replaces a measured one, and no future strength is forecast.' };
}

/**
 * Two load–velocity profiles (strength.js fitLoadVelocityProfile results) from different periods (spec §41).
 * Compared only when they share the comparability key and calibration protocol.
 */
export function compareProfiles(previous, current) {
  if (previous?.status !== 'available' || current?.status !== 'available') return { status: 'unavailable', reasons: [reason('personal-calibration-required')] };
  if (previous.key !== current.key || previous.protocol !== current.protocol) return { status: 'unavailable', reasons: [reason('outside-calibration', 'The profiles were measured differently.')] };
  const at = (p, L) => p.fit.predictionInterval(L);
  const shared = [Math.max(previous.loadRange[0], current.loadRange[0]), Math.min(previous.loadRange[1], current.loadRange[1])];
  return {
    status: 'ok', category: 'CALCULATED', previous: { a: previous.a, b: previous.b, calibratedAt: previous.calibratedAt, points: previous.points },
    current: { a: current.a, b: current.b, calibratedAt: current.calibratedAt, points: current.points },
    sharedLoadRange: shared[0] <= shared[1] ? shared : null,
    velocityAtShared: shared[0] <= shared[1] ? [shared[0], shared[1]].map((L) => ({ loadKg: L, previous: at(previous, L), current: at(current, L) })) : [],
    note: 'A change in slope or intercept is not a specific physiological adaptation; compare within the loads both profiles cover.',
  };
}
