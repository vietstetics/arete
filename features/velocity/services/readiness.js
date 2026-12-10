// The app's shared same-load and set-speed definitions (training analytics, the set chain and ARETE Predict all
// use these, so "the same weight" and "a set's speed" mean one thing everywhere). Pure logic: no DOM, no storage.
//
// Readiness itself (today's speed against your usual at a weight) lives in ARETE Predict
// (features/predict/services/readiness.js): it judges a difference only against your own session-to-session
// variation, never against fixed percentages, and never as recovery or fatigue.

/** Same load: within max(minLoadKg, loadTol × load). History window for readiness baselines, in days. */
export const READINESS = { loadTol: 0.025, minLoadKg: 1, windowDays: 90 };

const SPEED_REJECTED = new Set(['rejected', 'unsupported']);

/**
 * A set's speed: the fastest of its first three counted reps with a clean speed in m/s (not marked an estimate,
 * not rejected by the measurement-quality check), or NaN.
 */
export function setSpeed(record) {
  if (!record || record.units !== 'm/s' || !Array.isArray(record.reps)) return NaN;
  const v = record.reps.filter((r) => r && r.result === 'counted' && r.velocity === 'ok' && !r.estimate && !SPEED_REJECTED.has(r.measurementQuality?.class)
    && Number.isFinite(r.mcv) && r.mcv > 0).slice(0, 3).map((r) => r.mcv);
  return v.length ? Math.max(...v) : NaN;
}
