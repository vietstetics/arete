// Prediction uncertainty (spec §47, §54, §56): every result says how its uncertainty was estimated, what the range
// covers and what it leaves out, how often the person's own earlier ranges contained the later outcomes, and,
// explicitly, when no range can be given. Nothing here invents a confidence value or a percentage.
//
//   state 'interval'     a statistical interval from the fitted model (prediction interval or Fieller interval).
//   state 'unquantified' a value without a responsible range (for example a profile from two weights): said so.
//   state 'typical-error' a calculation judged against the person's own session-to-session typical error.
//   state 'calculation'  exact arithmetic on measured speeds; the camera's measurement error is not propagated.
//
// Empirical checks come from the person's own held-out outcomes (validation.js): coverageCheck (exact binomial test
// that the ranges contained enough later outcomes) and conformalScale (split conformal widening factor, available
// from 19 outcomes at 95%). A widening factor above 1 widens the shown range; it never narrows one.
import { coverageCheck, conformalScale } from './validation.js';

export const UNCERTAINTY_VERSION = '1.0.0';
export const UNCERTAINTY_STATES = ['interval', 'unquantified', 'typical-error', 'calculation'];
const LEVEL = 0.95;
const finite = Number.isFinite;

/**
 * The person's own held-out outcomes for one model and setup (rows: { predicted, actual, lower, upper }).
 * → { n, coverage, conformal, calibrated, passed } or null without rows.
 *   passed: the stated ranges are not shown to contain fewer outcomes than stated (exact binomial, 5%). When they
 *   are, and isFinal marks the latest outcomes: a split-conformal factor from the earlier outcomes widens the ranges,
 *   and the widened ranges must hold on the latest outcomes, which the factor never saw (calibrated).
 */
export function empiricalCheck(rows, { isFinal = null, level = LEVEL } = {}) {
  const usable = (rows || []).filter((r) => finite(r?.actual) && finite(r?.lower) && finite(r?.upper));
  if (!usable.length) return null;
  const coverage = coverageCheck(usable, level);
  const out = { n: usable.length, coverage, conformal: null, calibrated: null, passed: !coverage.undercovers };
  if (coverage.undercovers && typeof isFinal === 'function') {
    const earlier = usable.filter((r) => !isFinal(r)), latest = usable.filter((r) => isFinal(r));
    out.conformal = conformalScale(earlier, level);
    if (out.conformal.available && latest.length) {
      const factor = out.conformal.factor;
      const widened = latest.map((r) => ({ ...r, ...widen(r.predicted, r.lower, r.upper, factor) }));
      const check = coverageCheck(widened, level);
      out.calibrated = { factor, from: earlier.length, testedOn: latest.length, coverage: check };
      out.passed = !check.undercovers;
    }
  }
  return out;
}

/** Widen [lower, upper] around value by a conformal factor (≥ 1); the model's own interval is always kept inside. */
export function widen(value, lower, upper, factor) {
  if (![value, lower, upper].every(finite) || !(factor > 1)) return { lower, upper, widened: false };
  const half = (upper - lower) / 2;
  return { lower: Math.min(lower, value - factor * half), upper: Math.max(upper, value + factor * half), widened: true };
}

/**
 * The §54 uncertainty record for one result. result: a model result ({ status, value, lower, upper, level?,
 * uncertainty? }). kind: 'prediction' | 'calculation' | 'typical-error'. empirical: empiricalCheck(...) for this model
 * and setup, or null. reason: why no interval exists, when there is none. widening false: report the outcomes but do not
 * widen (results whose interval is in another quantity, or derived from an already widened result).
 */
export function describeUncertainty(result, { kind = 'prediction', empirical = null, reason = null, widening = true } = {}) {
  const base = { version: UNCERTAINTY_VERSION, confidenceValue: null };
  if (kind === 'calculation') {
    return { ...base, state: 'calculation', note: 'Calculated exactly from measured speeds. The camera’s own measurement error is not included in the number.' };
  }
  if (kind === 'typical-error') {
    const te = finite(result?.typicalError) ? result.typicalError : null;
    return { ...base, state: 'typical-error', typicalError: te, sdc95: finite(result?.sdc95) ? result.sdc95 : null, sessions: result?.sessions ?? null,
      note: te == null ? 'Your usual session-to-session variation is not known yet (it needs three comparable sessions).'
        : 'Judged against your own typical error between comparable sessions (Hopkins 2000); SDC95 = 1.96 × √2 × typical error.' };
  }
  const bounded = finite(result?.lower) && finite(result?.upper);
  if (!bounded) {
    return { ...base, state: 'unquantified', reason: reason || 'No responsible uncertainty range can be estimated for this result yet.', empirical: summary(empirical) };
  }
  const level = finite(result.level) ? result.level : LEVEL;
  const out = { ...base, state: 'interval', level, lower: result.lower, upper: result.upper,
    method: result.uncertainty?.method ?? 'model prediction interval for one new observation',
    covers: result.uncertainty?.covers ?? ['scatter of the calibration data', 'coefficient uncertainty'],
    excludes: result.uncertainty?.excludes ?? ['day-to-day change not seen in the calibration data', 'error in the camera’s speed scale'],
    empirical: summary(empirical) };
  // Widened only where the outcomes measure the same quantity as the result; derived results inherit a widened source.
  const factor = widening && empirical?.passed && empirical.calibrated ? empirical.calibrated.factor : null;
  if (factor > 1 && finite(result.value)) {
    const w = widen(result.value, result.lower, result.upper, factor);
    Object.assign(out, { shownLower: w.lower, shownUpper: w.upper, widenedBy: factor,
      widening: `Your later outcomes fell outside the model’s ranges more often than stated, so the shown range is ${factor.toFixed(2)}× wider (split conformal from ${empirical.calibrated.from} earlier outcomes, then checked on ${empirical.calibrated.testedOn} later ones).` });
  }
  return out;
}

function summary(empirical) {
  if (!empirical) return null;
  const c = empirical.coverage;
  return { n: empirical.n, covered: c?.covered ?? null, observed: c?.observed ?? null, nominal: c?.nominal ?? null, undercovers: c?.undercovers ?? null, passed: empirical.passed,
    calibrated: empirical.calibrated ? { factor: empirical.calibrated.factor, from: empirical.calibrated.from, testedOn: empirical.calibrated.testedOn,
      covered: empirical.calibrated.coverage.covered, undercovers: empirical.calibrated.coverage.undercovers } : null };
}

/** The range to display: widened when a conformal factor applies, otherwise the model's own. */
export function shownRange(uncertainty) {
  if (uncertainty?.state !== 'interval') return null;
  return finite(uncertainty.shownLower) ? [uncertainty.shownLower, uncertainty.shownUpper] : [uncertainty.lower, uncertainty.upper];
}

/** Plain-language coverage line for an explanation ("2 of 3 later outcomes were inside the range"). */
export function coverageSentence(uncertainty) {
  const e = uncertainty?.empirical;
  if (!e || !finite(e.n) || !e.n) return 'Its ranges have not yet been checked against later outcomes.';
  const line = `${e.covered} of ${e.n} later outcome${e.n === 1 ? ' was' : 's were'} inside the model’s ${Math.round((e.nominal ?? LEVEL) * 100)}% range${e.undercovers ? ', fewer than it claims' : ''}.`;
  return e.calibrated ? `${line} Widened ${e.calibrated.factor.toFixed(2)}×, ${e.calibrated.covered} of ${e.calibrated.testedOn} of your latest outcomes were inside.` : line;
}
