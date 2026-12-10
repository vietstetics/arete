// ARETE Predict strength models (spec Part D–F, §41, §46, §50): the individual load–velocity profile, the estimated
// 1RM at the person's own measured 1RM speed, relative intensity, loads for a target velocity or a target %1RM, the
// next-set load state, and the person's own held-out evaluations. Pure functions over adapted sets
// (measurement.js adaptSet); every result says what it used and, when unavailable, why.
//
// Profiles use only sets labelled as rested load–velocity calibration sets (record.predictCalibration), one
// calibration session at a time: arbitrary workout sets never make a profile (spec §13). A consistent linear error
// in ARETE's speed scale cancels out of the e1RM, because the 1RM speed is measured on the same setup; it does not
// cancel for a load at an absolute target speed, which therefore needs a reference-checked setup.
import { polyFit, inversePrediction, errorMetrics, tQuantile, mean, outlierTest } from './stats.js';
import { comparabilityKey, measurementDefinition, repValue } from './measurement.js';
import { checkMeasurement, checkDomain, reason } from './eligibility.js';
import { standardVelocity } from './readiness.js';
import { modelById } from '../data/models.js';

export const STRENGTH_VERSION = '1.0.0';
export const PROFILE_VELOCITY = 'fastest of the first three valid repetitions (mean concentric velocity) of a rested calibration set, with maximal intent';
/** Spec §52: a proposed engineering objective for the held-out e1RM error, not a scientific standard. */
export const PROVISIONAL_E1RM_MAPE = 10;
const LEVEL = 0.95;
const DAY = 864e5;
const finite = Number.isFinite;
const PROFILE = modelById('lv-profile-ols'), E1RM = modelById('e1rm-individual-lv'), RELATIVE = modelById('relative-intensity');
const TARGET_V = modelById('target-load-velocity'), TARGET_P = modelById('target-load-percent'), NEXT = modelById('next-set-load');
const loadId = (kg) => Math.round(kg * 100);
const distinctLoads = (points) => new Set(points.map((p) => loadId(p.loadKg))).size;
const kg = (x) => `${+x.toFixed(1)} kg`;
const ms = (x) => `${x.toFixed(2)} m/s`;
const unavailable = (base, reasons) => ({ ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons, gates: [] });
const modelInfo = (m) => ({ modelId: m.id, modelVersion: m.version, category: m.category, evidence: m.evidence, limitations: [...m.limitations] });

// ── Calibration observations ──────────────────────────────────────────────────────────────────────────────────
/** Sets labelled as rested load–velocity calibration sets that meet the profile's measurement requirements. */
export function calibrationPoints(sets) {
  const points = [], skipped = [];
  for (const set of sets) {
    if (set?.calibration?.protocol !== 'load-velocity') continue;
    const why = checkMeasurement(set, PROFILE.inputs);
    if (set.calibration.rested !== true) why.push(reason('outside-calibration', 'Not marked as a rested calibration set.'));
    if (set.tested1RM) why.push(reason('outside-calibration', 'A maximal single is not a submaximal calibration set.'));
    if (!finite(set.at)) why.push(reason('insufficient-history', 'The set has no time.'));
    const key = comparabilityKey(set);
    if (!key) why.push(reason('unsupported-exercise', 'The set lacks the identity needed to compare it.'));
    const v = standardVelocity(set);
    if (!v && !why.some((r) => r.code === 'no-valid-reps')) why.push(reason('no-valid-reps'));
    if (why.length) { skipped.push({ setId: set.setId, at: set.at, loadKg: set.loadKg, reasons: why }); continue; }
    points.push({ setId: set.setId, recordId: set.recordId, sessionId: set.sessionId ?? `day:${new Date(set.at).toISOString().slice(0, 10)}`, at: set.at,
      loadKg: set.loadKg, velocity: v.value, repIndex: v.index, validReps: set.reps.filter((r) => r.valid).length, key, restSec: set.restSec, scaleValidated: set.scale.referenceValidated === true,
      measurement: measurementDefinition(set) });
  }
  return { points, skipped };
}

/** Calibration points grouped by measurement key and session, oldest first. */
export function calibrationSessions(points) {
  const groups = new Map();
  for (const p of points) {
    const id = JSON.stringify([p.key, p.sessionId]);
    if (!groups.has(id)) groups.set(id, { key: p.key, sessionId: p.sessionId, points: [] });
    groups.get(id).points.push(p);
  }
  return [...groups.values()].map((g) => {
    const pts = [...g.points].sort((a, b) => a.at - b.at);
    return { ...g, points: pts, startedAt: pts[0].at, completedAt: pts.at(-1).at };
  }).sort((a, b) => a.completedAt - b.completedAt);
}

// ── The individual load–velocity profile (spec §12–§13) ──────────────────────────────────────────────────────
/**
 * v = a + b·L by ordinary least squares on one calibration session. Intervals need three or more distinct loads
 * (two give no residual variance). Rejected: no negative slope, or a slope whose 95% interval includes zero.
 * A set the Bonferroni outlier test flags (one anomalous measurement) marks the profile for review (spec §47);
 * each set's effect on the slope is reported beside it.
 */
export function fitProfile(session, { level = LEVEL } = {}) {
  const points = session?.points ?? [];
  const base = { ...modelInfo(PROFILE), type: 'load-velocity-profile', strengthVersion: STRENGTH_VERSION, key: session?.key ?? null, protocol: 'load-velocity',
    sessionId: session?.sessionId ?? null, startedAt: session?.startedAt ?? null, calibratedAt: session?.completedAt ?? null, points,
    definition: PROFILE_VELOCITY, measurement: points[0]?.measurement ?? null, scaleValidated: points.length > 0 && points.every((p) => p.scaleValidated) };
  const loads = distinctLoads(points);
  if (loads < 2) return { ...base, status: 'unavailable', reasons: [reason('personal-calibration-required', 'Needs rested calibration sets at two or more different weights in one session (three or more for an uncertainty range).')] };
  const fit = polyFit(points.map((p) => p.loadKg), points.map((p) => p.velocity), 1);
  if (!fit) return { ...base, status: 'unavailable', reasons: [reason('insufficient-history', 'The calibration sets could not be fitted.')] };
  const { a, b } = fit.coefficients;
  const intervals = loads >= 3 && fit.df > 0 && fit.s > 0;
  const t = intervals ? tQuantile(1 - (1 - level) / 2, fit.df) : null, se = intervals ? fit.s / Math.sqrt(fit.sxx) : null;
  const slopeInterval = intervals ? [b - t * se, b + t * se] : null;
  const reasons = [];
  if (!(b < 0)) reasons.push(reason('outside-calibration', 'Speed did not fall as the weight rose: the profile has no negative slope.'));
  else if (intervals && !(slopeInterval[1] < 0)) reasons.push(reason('outside-calibration', 'The sets scatter too much for the spread of weights: the slope’s 95% interval includes zero.'));
  const L = points.map((p) => p.loadKg), V = points.map((p) => p.velocity);
  const loadRange = [Math.min(...L), Math.max(...L)];
  const fittedVelocityRange = [fit.predict(loadRange[1]), fit.predict(loadRange[0])].sort((x, y) => x - y);
  const influence = intervals && !reasons.length ? influenceOf(points, fit) : { method: null, needsReview: false, points: [] };
  return {
    ...base, status: reasons.length ? 'unavailable' : 'available', reasons, fit, a, b, n: fit.n, df: fit.df,
    s: intervals ? fit.s : null, r2: intervals ? fit.r2 : null, distinctLoads: loads, twoPoint: loads === 2, intervals, level, slopeInterval,
    loadRange, velocityRange: [Math.min(...V), Math.max(...V)], fittedVelocityRange, influence, needsReview: influence.needsReview,
    limitations: [...base.limitations, ...(loads === 2 ? ['Two weights: no residual variance, goodness of fit or uncertainty range.'] : [])],
  };
}

function influenceOf(points, fit) {
  const test = outlierTest(fit, points.map((p) => p.loadKg), points.map((p) => p.velocity));
  const rows = points.map((p, i) => {
    const rest = points.filter((_, j) => j !== i);
    const f = distinctLoads(rest) >= 2 ? polyFit(rest.map((r) => r.loadKg), rest.map((r) => r.velocity), 1) : null;
    return { setId: p.setId, loadKg: p.loadKg, velocity: p.velocity, residual: p.velocity - fit.predict(p.loadKg), slopeWithout: f ? f.coefficients.b : null,
      studentized: test ? test.rows[i].t : null, flagged: test ? test.rows[i].flagged : false };
  });
  return { method: test ? `Bonferroni outlier test on externally studentized residuals (95% across all ${points.length} sets; critical |t| = ${test.critical.toFixed(2)}, df ${test.df})`
    : 'needs four or more sets to test for an anomalous set', critical: test?.critical ?? null, needsReview: rows.some((r) => r.flagged), points: rows };
}

/** The current profile per measurement key: the latest calibration session that gives an available profile. */
export function currentProfiles(sets, { level = LEVEL, asOf = Infinity } = {}) {
  const sessions = calibrationSessions(calibrationPoints(sets).points).filter((s) => s.completedAt < asOf);
  const out = new Map();
  for (const s of sessions) { const p = fitProfile(s, { level }); if (p.status === 'available' || !out.has(s.key)) out.set(s.key, p); }
  return out;
}

// ── 1RM speed and the estimated 1RM (spec §14) ───────────────────────────────────────────────────────────────
/** Camera-tracked successful maximal singles: their speed is the person's own 1RM speed on that setup. */
export function oneRmTests(sets) {
  const out = [];
  for (const set of sets) {
    if (!set?.tested1RM) continue;
    const why = checkMeasurement(set, { metric: PROFILE.inputs.metric, units: ['m/s'], quantities: PROFILE.inputs.quantities });
    if (set.completedReps !== 1) why.push(reason('outside-calibration', 'A tested 1RM is exactly one completed repetition.'));
    if (set.loadKg != null && Math.abs(set.loadKg - set.tested1RM.loadKg) > 1e-6) why.push(reason('outside-calibration', 'The recorded weight differs from the tested 1RM.'));
    const rep = set.reps.find((r) => r.full);
    const velocity = rep ? repValue(set, rep) : null;
    if (!(velocity > 0) && !why.some((r) => r.code === 'no-valid-reps')) why.push(reason('no-valid-reps'));
    out.push({ setId: set.setId, at: set.tested1RM.at ?? set.at, loadKg: set.tested1RM.loadKg, velocity: velocity > 0 ? velocity : null, key: comparabilityKey(set), usable: why.length === 0, reasons: why });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The latest usable 1RM speed on this measurement key measured strictly before `before`. */
export function oneRmVelocity(tests, key, { before = Infinity, excludeSetId = null } = {}) {
  return tests.filter((t) => t.usable && t.key === key && t.at < before && t.setId !== excludeSetId).at(-1) ?? null;
}

/**
 * e1RM = (v1RM − a) / b with the person's own measured 1RM speed (never a published or invented one). The interval
 * is the Fieller interval for the load at a new single-repetition speed (classical calibration): it carries the
 * profile's scatter and the extrapolation, not day-to-day change or the systematic overestimation reported for
 * load–velocity 1RM estimates.
 */
export function estimateOneRm(profile, v1rm, { level = LEVEL } = {}) {
  const base = { ...modelInfo(E1RM), type: 'e1rm', units: 'kg', key: profile?.key ?? null, calibratedAt: profile?.calibratedAt ?? null,
    calibrationSessionId: profile?.sessionId ?? null, measurement: profile?.measurement ?? null,
    v1rm: v1rm ? { velocity: v1rm.velocity, at: v1rm.at, setId: v1rm.setId, loadKg: v1rm.loadKg } : null };
  if (profile?.status !== 'available') return unavailable(base, profile?.reasons?.length ? profile.reasons : [reason('personal-calibration-required')]);
  if (!v1rm?.velocity) return unavailable(base, [reason('personal-calibration-required', 'Record a successful maximal single with the camera on this setup: ARETE needs your own 1RM speed and never assumes one.')]);
  if (v1rm.key !== profile.key) return unavailable(base, [reason('outside-calibration', 'The 1RM single was measured differently from the profile.')]);
  const value = (v1rm.velocity - profile.a) / profile.b;
  if (!finite(value) || !(value > 0)) return unavailable(base, [reason('outside-calibration', 'Impossible result.')]);
  if (!(value > profile.loadRange[1])) return unavailable(base, [reason('outside-calibration', `Impossible result: your 1RM speed (${ms(v1rm.velocity)}) is not slower than the profile’s speed at your heaviest calibration weight.`)]);
  let lower = null, upper = null;
  const gates = [];
  if (profile.intervals) {
    const inv = inversePrediction(profile.fit, v1rm.velocity, { level, m: 1 });
    if (!inv?.bounded || !(inv.lower > 0)) return unavailable(base, [reason('outside-calibration', 'Too uncertain to extrapolate the profile to your 1RM speed.')]);
    ({ lower, upper } = inv);
  } else gates.push(reason('insufficient-history', 'Two weights give no uncertainty range: calibrate with three or more.'));
  if (profile.needsReview) gates.push(reason('review-required'));
  const beyondKg = value - profile.loadRange[1];
  const out = {
    ...base, status: 'available', value, lower, upper, level: profile.intervals ? level : null, reasons: [], gates,
    uncertainty: profile.intervals ? { method: 'Fieller interval for a new single repetition (classical calibration)', covers: ['calibration-set scatter (measurement and within-session variation)', 'coefficient uncertainty', 'extrapolation distance'],
      excludes: ['day-to-day change in strength or 1RM speed', 'systematic overestimation of load–velocity 1RM estimates (Greig 2023)'] } : null,
    extrapolation: { heaviestCalibratedKg: profile.loadRange[1], beyondKg, beyondPct: beyondKg / profile.loadRange[1] * 100, slowestFittedVelocity: profile.fittedVelocityRange[0], v1rmVelocity: v1rm.velocity },
    distinctLoads: profile.distinctLoads,
  };
  return { ...out, explanation: e1rmExplanation(out) };
}
/** The e1RM sentence for a result and a range (the engine rebuilds it for the range it shows when that range is widened). */
export function e1rmExplanation(r, lower = r.lower, upper = r.upper) {
  return `Your load–velocity profile (${r.distinctLoads} weights, ${new Date(r.calibratedAt).toISOString().slice(0, 10)}) read at your own 1RM speed of ${ms(r.v1rm.velocity)}`
    + ` gives ${kg(r.value)}${lower != null ? ` (95% range ${kg(lower)}–${kg(upper)})` : ''}. It extends ${kg(r.extrapolation.beyondKg)} beyond your heaviest calibration weight. Not a recommendation to attempt it.`;
}

// ── Relative intensity (spec §16) ────────────────────────────────────────────────────────────────────────────
/** %1RM = load / e1RM × 100, range load/U … load/L from the e1RM bounds. Never without a credible e1RM. */
export function relativeIntensity(loadKg, e1rm) {
  const base = { ...modelInfo(RELATIVE), type: 'relative-intensity', units: '%1RM', loadKg: finite(loadKg) ? loadKg : null, basedOn: e1rm?.status === 'available' ? { value: e1rm.value, lower: e1rm.lower, upper: e1rm.upper, calibratedAt: e1rm.calibratedAt } : null };
  if (!(loadKg > 0)) return unavailable(base, [reason('load-required')]);
  if (e1rm?.status !== 'available' || !(e1rm.value > 0)) return unavailable(base, [reason('personal-calibration-required', 'No credible estimated 1RM: relative intensity is not invented.')]);
  const value = loadKg / e1rm.value * 100;
  const bounded = e1rm.lower > 0 && e1rm.upper > 0;
  const lower = bounded ? loadKg / e1rm.upper * 100 : null, upper = bounded ? loadKg / e1rm.lower * 100 : null;
  return { ...base, status: 'available', value, lower, upper, reasons: [], gates: [...(e1rm.gates ?? [])],
    explanation: `${kg(loadKg)} is about ${Math.round(value)}% of your estimated 1RM${bounded ? ` (range ${Math.round(lower)}–${Math.round(upper)}%)` : ''}: a calculation from an estimate, not a measurement.` };
}

// ── Loads (spec §17–§19) ─────────────────────────────────────────────────────────────────────────────────────
/** Round to the equipment's weight increment ('nearest' | 'down' | 'up'). null without an increment. */
export function roundToIncrement(loadKg, incrementKg, mode = 'nearest') {
  if (!(incrementKg > 0) || !finite(loadKg)) return null;
  const q = loadKg / incrementKg;
  const steps = mode === 'down' ? Math.floor(q + 1e-9) : mode === 'up' ? Math.ceil(q - 1e-9) : Math.round(q);
  return +(steps * incrementKg).toFixed(3);
}

/** Keep a suggestion inside the programme's or coach's limits (never overrides them). */
export function withinProgramme(loadKg, { minLoadKg = null, maxLoadKg = null, incrementKg = null } = {}) {
  let out = loadKg, constrainedBy = null;
  if (finite(maxLoadKg) && out > maxLoadKg) { out = roundToIncrement(maxLoadKg, incrementKg, 'down') ?? maxLoadKg; constrainedBy = 'programme maximum'; }
  if (finite(minLoadKg) && out < minLoadKg) { out = roundToIncrement(minLoadKg, incrementKg, 'up') ?? minLoadKg; constrainedBy = 'programme minimum'; }
  return { loadKg: out, constrainedBy };
}

function suggestion(load, { incrementKg, minLoadKg, maxLoadKg }) {
  const rounded = roundToIncrement(load, incrementKg);
  const limited = withinProgramme(rounded ?? load, { minLoadKg, maxLoadKg, incrementKg });
  return { roundedLoadKg: rounded, suggestedLoadKg: limited.loadKg, constrainedBy: limited.constrainedBy, incrementKg: incrementKg > 0 ? incrementKg : null };
}

/**
 * Target load = (v_target − a) / b, only for a target speed inside the profile's calibrated range. Returns the
 * load, its interval (Fieller, fixed target), the equipment-rounded and programme-limited suggestion and the
 * speed expected at it (with a prediction interval for one set).
 */
export function targetVelocityLoad(profile, targetVelocity, { incrementKg = null, currentLoadKg = null, minLoadKg = null, maxLoadKg = null, level = LEVEL } = {}) {
  const base = { ...modelInfo(TARGET_V), type: 'target-load', units: 'kg', targetVelocity: finite(targetVelocity) ? targetVelocity : null, key: profile?.key ?? null, calibratedAt: profile?.calibratedAt ?? null };
  if (profile?.status !== 'available') return unavailable(base, profile?.reasons?.length ? profile.reasons : [reason('personal-calibration-required')]);
  if (!(targetVelocity > 0)) return unavailable(base, [reason('outside-calibration', 'No target speed: it comes from your programme or coach.')]);
  const domain = checkDomain(targetVelocity, profile.fittedVelocityRange, 'target speed');
  if (domain.length) return unavailable(base, domain);
  const value = (targetVelocity - profile.a) / profile.b;
  const inv = profile.intervals ? inversePrediction(profile.fit, targetVelocity, { level, m: 0 }) : null;
  const s = suggestion(value, { incrementKg, minLoadKg, maxLoadKg });
  const at = profile.intervals ? profile.fit.predictionInterval(s.suggestedLoadKg, level) : { estimate: profile.fit.predict(s.suggestedLoadKg), lower: null, upper: null };
  const gates = [];
  if (!profile.scaleValidated) gates.push(reason('not-validated', 'ARETE’s speed scale for this setup has not been checked against a reference device, so a target speed from a programme may not be the same real speed.'));
  if (!profile.intervals) gates.push(reason('insufficient-history', 'Two weights give no uncertainty range: calibrate with three or more.'));
  if (profile.needsReview) gates.push(reason('review-required'));
  const outside = s.suggestedLoadKg < profile.loadRange[0] - 1e-9 || s.suggestedLoadKg > profile.loadRange[1] + 1e-9;
  return {
    ...base, status: 'available', value, lower: inv?.bounded ? inv.lower : null, upper: inv?.bounded ? inv.upper : null, reasons: [], gates, ...s,
    predictedVelocity: { estimate: at.estimate, lower: at.lower ?? null, upper: at.upper ?? null, extrapolated: outside },
    differenceKg: currentLoadKg > 0 ? s.suggestedLoadKg - currentLoadKg : null,
    explanation: `For ${ms(targetVelocity)} your profile gives ${kg(value)}${s.roundedLoadKg != null ? `; with your weight steps, ${kg(s.suggestedLoadKg)}` : ''}${s.constrainedBy ? ` (held at the ${s.constrainedBy})` : ''},`
      + ` where it expects about ${ms(at.estimate)}${at.lower != null ? ` (one set: ${at.lower.toFixed(2)}–${at.upper.toFixed(2)})` : ''}. A suggestion: you or your coach choose the load.`,
  };
}

/** Target load = e1RM × target fraction, bounds from the e1RM bounds (spec §18). Never above the estimated maximum. */
export function targetPercentLoad(e1rm, targetPercent, { incrementKg = null, currentLoadKg = null, minLoadKg = null, maxLoadKg = null } = {}) {
  const base = { ...modelInfo(TARGET_P), type: 'target-load', units: 'kg', targetPercent: finite(targetPercent) ? targetPercent : null, basedOn: e1rm?.status === 'available' ? { value: e1rm.value, lower: e1rm.lower, upper: e1rm.upper, calibratedAt: e1rm.calibratedAt } : null };
  if (e1rm?.status !== 'available') return unavailable(base, [reason('personal-calibration-required', 'No credible estimated 1RM.')]);
  if (!(targetPercent > 0 && targetPercent <= 100)) return unavailable(base, [reason('outside-calibration', 'The target must be between 0 and 100% of the estimated 1RM.')]);
  const f = targetPercent / 100, value = e1rm.value * f;
  const bounded = e1rm.lower > 0 && e1rm.upper > 0;
  const s = suggestion(value, { incrementKg, minLoadKg, maxLoadKg });
  return { ...base, status: 'available', value, lower: bounded ? e1rm.lower * f : null, upper: bounded ? e1rm.upper * f : null, reasons: [], gates: [...(e1rm.gates ?? [])], ...s,
    differenceKg: currentLoadKg > 0 ? s.suggestedLoadKg - currentLoadKg : null,
    explanation: `${targetPercent}% of your estimated 1RM is about ${kg(value)}${bounded ? ` (range ${kg(e1rm.lower * f)}–${kg(e1rm.upper * f)})` : ''}${s.roundedLoadKg != null ? `; with your weight steps, ${kg(s.suggestedLoadKg)}` : ''}. Not an exact requirement.` };
}

export const NEXT_SET_STATES = {
  maintain: 'Maintain the current load',
  'consider-lower': 'Consider a lower load',
  'consider-higher': 'Consider a higher load within your programme',
  'retest-after-rest': 'Retest after rest',
  insufficient: 'Insufficient measurement information',
};

/**
 * Next-set load state (spec §19). The set's standard speed (fastest of its first three valid repetitions, never a
 * fatigued last repetition) is compared with the target speed using the profile's own 95% prediction interval for
 * one set at the current load as the noise band; no adjustment multipliers. A set slower than the profile allows
 * at this load means retest after rest; faster means the profile no longer describes today.
 */
export function nextSetLoad(profile, set, { targetVelocity, incrementKg = null, minLoadKg = null, maxLoadKg = null, level = LEVEL, bandScale = 1 } = {}) {
  const base = { ...modelInfo(NEXT), type: 'target-load', units: 'kg', targetVelocity: finite(targetVelocity) ? targetVelocity : null, currentLoadKg: set?.loadKg ?? null };
  const insufficient = (reasons) => ({ ...base, status: 'unavailable', state: 'insufficient', label: NEXT_SET_STATES.insufficient, suggestedLoadKg: null, reasons, gates: [],
    explanation: reasons.map((r) => r.detail || r.message).join(' ') });
  if (profile?.status !== 'available') return insufficient(profile?.reasons?.length ? profile.reasons : [reason('personal-calibration-required')]);
  if (!profile.intervals) return insufficient([reason('insufficient-history', 'Needs a profile from three or more weights to know your normal scatter.')]);
  if (profile.needsReview) return insufficient([reason('review-required')]);
  if (!(targetVelocity > 0)) return insufficient([reason('outside-calibration', 'No target speed: it comes from your programme or coach.')]);
  const why = [...checkDomain(targetVelocity, profile.fittedVelocityRange, 'target speed')];
  if (!set) return insufficient([reason('no-valid-reps')]);
  why.push(...checkMeasurement(set, { metric: PROFILE.inputs.metric, units: ['m/s'], quantities: PROFILE.inputs.quantities, maximalIntent: true, load: true }));
  if (comparabilityKey(set) !== profile.key) why.push(reason('outside-calibration', 'This set was measured differently from your calibration.'));
  if (set.loadKg != null) why.push(...checkDomain(set.loadKg, profile.loadRange, 'current weight'));
  const v = standardVelocity(set);
  if (!v && !why.some((r) => r.code === 'no-valid-reps')) why.push(reason('no-valid-reps'));
  if (why.length) return insufficient(why);
  // bandScale (≥ 1): the person's own later sets showed more day-to-day scatter than one calibration session (uncertainty.js).
  const L = set.loadKg, scale = bandScale > 1 ? bandScale : 1, pi = profile.fit.predictionInterval(L, level);
  const band = (pi.upper - pi.lower) / 2 * scale, expected = { estimate: pi.estimate, lower: pi.estimate - band, upper: pi.estimate + band };
  const target = targetVelocityLoad(profile, targetVelocity, { incrementKg, currentLoadKg: L, minLoadKg, maxLoadKg, level });
  if (target.status !== 'available') return insufficient(target.reasons);
  const gates = [...target.gates];
  const out = (state, suggestedLoadKg, explanation) => ({ ...base, status: 'available', state, label: NEXT_SET_STATES[state], suggestedLoadKg, reasons: [], gates,
    observed: { velocity: v.value, repIndex: v.index }, expectedAtCurrent: { estimate: expected.estimate, lower: expected.lower, upper: expected.upper }, band,
    target: { loadKg: target.value, suggestedLoadKg: target.suggestedLoadKg, constrainedBy: target.constrainedBy }, explanation });
  const diff = v.value - targetVelocity, seen = `This set’s speed was ${ms(v.value)} against a target of ${ms(targetVelocity)}`;
  if (Math.abs(diff) <= band) return out('maintain', L, `${seen}: within your normal set-to-set scatter (±${band.toFixed(2)} m/s), so keep the load.`);
  if (v.value < expected.lower) return out('retest-after-rest', L, `${seen}, and slower than your profile allows at ${kg(L)} (${expected.lower.toFixed(2)}–${expected.upper.toFixed(2)} m/s). Rest fully and repeat the weight before changing it; one slow set does not show why it was slow.`);
  if (v.value > expected.upper) return insufficient([reason('outside-calibration', `${seen}, faster than your profile allows at ${kg(L)} (${expected.lower.toFixed(2)}–${expected.upper.toFixed(2)} m/s): recalibrate before using the profile to raise the load.`)]);
  const next = target.suggestedLoadKg;
  if (diff < 0) return next < L ? out('consider-lower', next, `${seen}: slower than your normal scatter allows, so consider about ${kg(next)}.`)
    : out('maintain', L, `${seen}: slower than the target, but your profile and weight steps give no lighter load to move to.`);
  return next > L ? out('consider-higher', next, `${seen}: faster than your normal scatter allows, so consider about ${kg(next)} if your programme allows it.`)
    : out('maintain', L, `${seen}: faster than the target, but ${target.constrainedBy ? `the ${target.constrainedBy}` : 'your weight steps'} give no heavier load to move to.`);
}

// ── The person's own held-out evaluations (spec §49–§50) ─────────────────────────────────────────────────────
/**
 * Walk-forward: each calibration session's profile predicts the next calibration session's sets (same key) at
 * weights inside its calibrated range. Never tested on the sets it was fitted to. requireIntervals false also scores
 * two-weight profiles (point predictions only, for model comparison; coverage counts only rows with intervals).
 */
export function evaluateProfiles(sets, { level = LEVEL, requireIntervals = true } = {}) {
  const sessions = calibrationSessions(calibrationPoints(sets).points), byKey = new Map();
  for (const s of sessions) { if (!byKey.has(s.key)) byKey.set(s.key, []); byKey.get(s.key).push(s); }
  const rows = [], steps = [];
  let outsideRange = 0;
  for (const [key, list] of byKey) for (let k = 0; k + 1 < list.length; k++) {
    const profile = fitProfile(list[k], { level }), next = list[k + 1];
    if (profile.status !== 'available' || (requireIntervals && !profile.intervals)) { steps.push({ key, from: list[k].sessionId, to: next.sessionId, status: 'unavailable', reasons: profile.status !== 'available' ? profile.reasons : [reason('insufficient-history', 'Two weights give no prediction interval.')] }); continue; }
    let used = 0;
    for (const p of next.points) {
      if (p.loadKg < profile.loadRange[0] - 1e-9 || p.loadKg > profile.loadRange[1] + 1e-9) { outsideRange++; continue; }
      const pi = profile.intervals ? profile.fit.predictionInterval(p.loadKg, level) : { estimate: profile.fit.predict(p.loadKg), lower: null, upper: null };
      rows.push({ key, fromSession: list[k].sessionId, toSession: next.sessionId, setId: p.setId, loadKg: p.loadKg, predicted: pi.estimate, actual: p.velocity,
        lower: pi.lower, upper: pi.upper, daysApart: (p.at - profile.calibratedAt) / DAY });
      used++;
    }
    steps.push({ key, from: list[k].sessionId, to: next.sessionId, status: 'evaluated', sets: used });
  }
  return { method: 'walk-forward: each calibration session’s profile predicts the next calibration session at weights inside its calibrated range', level,
    rows, steps, outsideRange, metrics: errorMetrics(rows) };
}

const identityOf = (key) => { try { return JSON.stringify(JSON.parse(key).slice(0, 4)); } catch { return null; } };
const norm = (x) => (typeof x === 'string' && x.trim() ? x.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : null);
/** The identity part of a comparability key (person, exercise, variant, equipment) for matching measured maxima. */
export const keyIdentity = identityOf;
/** The same identity for a measured maximum recorded without the camera (normalised like measurement.js). */
export const maximumIdentity = (m) => JSON.stringify([norm(m.userId) ?? 'local-device', m.registryId ?? null, m.variant ?? '-', norm(m.equipmentKey) ?? '-']);

/**
 * e1RM against later measured 1RMs (spec §50). For each measured maximum: the latest profile calibrated before it
 * and the latest earlier 1RM speed on the same setup (never the test being predicted). measuredMaxima adds tests
 * recorded without the camera ({ userId, registryId, variant, equipmentKey, loadKg, at }).
 */
export function evaluateOneRm(sets, measuredMaxima = [], { level = LEVEL } = {}) {
  const sessions = calibrationSessions(calibrationPoints(sets).points), tests = oneRmTests(sets);
  const outcomes = [
    ...tests.filter((t) => t.key).map((t) => ({ identity: identityOf(t.key), loadKg: t.loadKg, at: t.at, setId: t.setId })),
    ...measuredMaxima.filter((m) => m?.loadKg > 0 && finite(m.at) && !tests.some((t) => t.setId != null && t.setId === m.setId)).map((m) => ({ identity: maximumIdentity(m), loadKg: m.loadKg, at: m.at, setId: m.setId ?? null })),
  ].sort((a, b) => a.at - b.at);
  const rows = [], unavailableRows = [];
  for (const o of outcomes) {
    const prior = sessions.filter((s) => identityOf(s.key) === o.identity && s.completedAt < o.at);
    const profiles = prior.map((s) => fitProfile(s, { level })).filter((p) => p.status === 'available');
    const profile = profiles.at(-1);
    if (!profile) { unavailableRows.push({ at: o.at, actual: o.loadKg, reasons: [reason('personal-calibration-required', 'No profile calibrated before this test.')] }); continue; }
    const v1 = oneRmVelocity(tests, profile.key, { before: o.at, excludeSetId: o.setId });
    const est = estimateOneRm(profile, v1, { level });
    if (est.status !== 'available') { unavailableRows.push({ at: o.at, actual: o.loadKg, reasons: est.reasons }); continue; }
    rows.push({ key: profile.key, at: o.at, predicted: est.value, actual: o.loadKg, lower: est.lower, upper: est.upper, percentError: (est.value - o.loadKg) / o.loadKg * 100,
      calibratedAt: profile.calibratedAt, v1rmAt: v1.at, twoPoint: profile.twoPoint });
  }
  const metrics = errorMetrics(rows);
  const mape = rows.length ? mean(rows.map((r) => Math.abs(r.percentError))) : null, biasPct = rows.length ? mean(rows.map((r) => r.percentError)) : null;
  return { method: 'each measured 1RM predicted from the latest earlier profile and the latest earlier 1RM speed', level, rows, unavailable: unavailableRows,
    metrics: { ...metrics, mape, biasPct }, provisionalTarget: { mape: PROVISIONAL_E1RM_MAPE, note: 'Spec §52 engineering objective, not a scientific standard.' },
    meetsProvisionalTarget: rows.length ? mape <= PROVISIONAL_E1RM_MAPE : null };
}

// ── Personal calibration data quality (spec §46) ─────────────────────────────────────────────────────────────
/** Per measurement key: what has been collected, how the profile has predicted later sessions, and what is missing. */
export function calibrationSummary(sets, { measuredMaxima = [], level = LEVEL } = {}) {
  const { points, skipped } = calibrationPoints(sets);
  const sessions = calibrationSessions(points), tests = oneRmTests(sets);
  const lv = evaluateProfiles(sets, { level }), oneRm = evaluateOneRm(sets, measuredMaxima, { level });
  const keys = [...new Set(sessions.map((s) => s.key))];
  const rows = keys.map((key) => {
    const own = sessions.filter((s) => s.key === key), latest = fitProfile(own.at(-1), { level });
    const failures = sets.filter((s) => s.failure?.confirmed && comparabilityKey(s) === key).length;
    const keyRows = lv.rows.filter((r) => r.key === key), oneRmRows = oneRm.rows.filter((r) => r.key === key);
    const usableTests = tests.filter((t) => t.usable && t.key === key);
    const missing = [];
    if (latest.status !== 'available') missing.push(...latest.reasons.map((r) => r.detail || r.message));
    else if (latest.twoPoint) missing.push('Calibrate at a third weight for an uncertainty range.');
    if (!usableTests.length) missing.push('A successful 1RM single tracked with the camera on this setup (only if you test maxima in your training).');
    if (!keyRows.length) missing.push('A later calibration session, to check the profile against new sets.');
    if (!oneRmRows.length) missing.push('A measured 1RM after a calibration and an earlier 1RM speed, to check the estimated 1RM.');
    if (!latest.scaleValidated) missing.push('A reference check of this camera setup (needed for loads at a target speed).');
    return {
      key, identity: JSON.parse(key).slice(0, 4), sessions: own.length, calibrationSets: own.reduce((n, s) => n + s.points.length, 0),
      distinctLoads: new Set(own.flatMap((s) => s.points.map((p) => loadId(p.loadKg)))).size, latestDistinctLoads: latest.distinctLoads ?? distinctLoads(own.at(-1).points),
      eligibleRepetitions: own.reduce((n, s) => n + s.points.reduce((m, p) => m + p.validReps, 0), 0), confirmedFailureSets: failures, oneRmSpeeds: usableTests.length,
      velocityRange: latest.velocityRange ?? null, loadRange: latest.loadRange ?? null, lastCalibratedAt: own.at(-1).completedAt,
      modelVersion: PROFILE.version, status: latest.status, needsReview: latest.needsReview === true,
      crossSessionError: keyRows.length ? errorMetrics(keyRows) : null, oneRmError: oneRmRows.length ? errorMetrics(oneRmRows) : null, missing,
    };
  });
  return { rows, skipped, note: 'Sets from one session are not independent sessions; data sufficiency is judged from later-session prediction error, not from counts.' };
}
