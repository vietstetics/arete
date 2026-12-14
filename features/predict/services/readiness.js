// Performance readiness (spec §31–§33): today's standardised velocity at a load against the person's own earlier
// comparable sessions, with variability estimated from those sessions. No universal thresholds, no score out of
// 100, no diagnosis: the result is an observed deviation, classified only against the person's own typical error.
//   Typical error (Hopkins 2000): SD of consecutive between-session differences / √2 (removes slow trends).
//   SDC95 = 1.96 × √2 × TE (spec §32; Weir 2005). Used as a conservative comparison band.
import { adaptSet, repValue, comparabilityKey } from './measurement.js';
import { sameLoad } from './fatigue.js';
import { reason } from './eligibility.js';
import { median, sd } from './stats.js';
import { READINESS } from '../../velocity/services/readiness.js';

const finite = Number.isFinite;
export const READINESS_DEFINITION = 'fastest of the first three valid repetitions (mean concentric velocity) of the first comparable set at this load in a session, with maximal intent';
/** Product minimum for interpreting a matched session baseline. */
export const MIN_VARIABILITY_SESSIONS = 5;

/** The standardised velocity of one set (same definition as velocity/services/readiness.js setSpeed). */
export function standardVelocity(set) {
  if (set.units !== 'm/s') return null;
  const valid = set.reps.map((r) => ({ r, v: repValue(set, r) })).filter((x) => finite(x.v) && x.v > 0).slice(0, 3);
  if (!valid.length) return null;
  const best = valid.reduce((a, b) => (b.v > a.v ? b : a));
  return { value: best.v, index: best.r.index };
}

function eligible(set) {
  const out = [];
  if (set.units !== 'm/s') out.push(reason('unit-mismatch', 'Readiness compares sets in metres per second.'));
  if (!set.intent.maximal || set.intent.controlledTempo) out.push(reason('intent-required'));
  if (!set.quality.accepted || set.quality.class === 'rejected' || set.quality.class === 'unsupported') out.push(reason('insufficient-quality'));
  if (set.synthetic) out.push(reason('synthetic'));
  if (set.loadKg == null) out.push(reason('load-required'));
  if (!comparabilityKey(set)) out.push(reason('unsupported-exercise', 'The set lacks the exercise, point or measurement version needed to compare it.'));
  return out;
}

/** Earlier sessions' observations comparable with today's set: one per session (its first set at this load). */
export function readinessHistory(today, history, { windowDays = READINESS.windowDays } = {}) {
  const key = comparabilityKey(today), first = new Map();
  for (const s of [...history].filter((h) => finite(h.at)).sort((a, b) => a.at - b.at)) {
    if (s.sessionId === today.sessionId || !(s.at < today.at) || today.at - s.at > windowDays * 864e5) continue;
    if (comparabilityKey(s) !== key || !sameLoad(s.loadKg, today.loadKg) || eligible(s).length || first.has(s.sessionId)) continue;
    const v = standardVelocity(s);
    if (v) first.set(s.sessionId, { sessionId: s.sessionId, at: s.at, value: v.value, setId: s.setId });
  }
  return [...first.values()];
}

/** Baseline and the person's own variability from earlier comparable sessions (spec §32). */
export function readinessBaseline(observations) {
  const values = observations.map((o) => o.value), n = values.length;
  const out = { sessions: n, baseline: n ? median(values) : null, sd: n > 1 ? sd(values) : null, typicalError: null, typicalErrorPct: null, sdc95: null, df: null,
    estimator: 'median of earlier comparable sessions' };
  if (n >= MIN_VARIABILITY_SESSIONS) {
    const diffs = values.slice(1).map((v, i) => v - values[i]), te = sd(diffs) / Math.SQRT2;
    if (te > 0) Object.assign(out, { typicalError: te, typicalErrorPct: te / out.baseline * 100, sdc95: 1.96 * Math.SQRT2 * te, df: diffs.length - 1 });
  }
  return out;
}

const ACTIONS = {
  within: ['Continue the planned warm-up.'],
  above: ['Continue the planned warm-up.', 'Consider adjusting training load using your calibrated load–velocity relationship.'],
  below: ['Repeat the standardised measurement.', 'Consider adjusting training load using your calibrated load–velocity relationship.', 'Review the result alongside sleep, soreness and how ready you feel.'],
  insufficient: ['Continue the planned warm-up.', 'More comparable warm-up sessions are needed to know your usual variation.'],
};

/**
 * todaySet, historySets: adapted sets (measurement.js). → { status, classification: 'above' | 'within' | 'below' |
 * 'insufficient', today, baseline, diffPct, typicalError, sdc95, sessions, actions, explanation } or unavailable.
 */
export function readiness(todaySet, historySets = []) {
  const blockers = eligible(todaySet);
  const today = standardVelocity(todaySet);
  if (!today) blockers.push(reason('no-valid-reps'));
  if (blockers.length) return { status: 'unavailable', reasons: blockers };
  const observations = readinessHistory(todaySet, historySets), base = readinessBaseline(observations);
  if (base.sessions < MIN_VARIABILITY_SESSIONS) return { status: 'unavailable', reasons: [reason('insufficient-history', 'More comparable warm-up sessions required at this load.')], sessions: base.sessions, observations };
  const diff = today.value - base.baseline, diffPct = diff / base.baseline * 100;
  const classification = base.sdc95 == null ? 'insufficient' : diff > base.sdc95 ? 'above' : diff < -base.sdc95 ? 'below' : 'within';
  const direction = diff >= 0 ? 'above' : 'below';
  return {
    status: 'ok', category: 'CALCULATED', classification, definition: READINESS_DEFINITION,
    today: today.value, todayRep: today.index, baseline: base.baseline, diffPct, sessions: base.sessions, sd: base.sd,
    typicalError: base.typicalError, typicalErrorPct: base.typicalErrorPct, sdc95: base.sdc95, observations,
    scale: { method: todaySet.scale.method, status: todaySet.scale.status, referenceValidated: todaySet.scale.referenceValidated },
    actions: ACTIONS[classification],
    explanation: classification === 'insufficient'
      ? `Today’s speed is ${Math.abs(diffPct).toFixed(1)}% ${direction} your median at this load over ${base.sessions} earlier session${base.sessions === 1 ? '' : 's'}. At least ${MIN_VARIABILITY_SESSIONS} comparable sessions are needed to estimate your usual variation.`
      : classification === 'within'
        ? 'Your starting speed at this load is within your usual session-to-session variation.'
        : `Your starting speed is ${direction} your usual recorded performance at this load, beyond your usual variation. This does not independently establish the cause of the change.`,
    limitations: ['An observed velocity deviation, not physiological readiness, recovery or nervous-system fatigue.',
      todaySet.scale.referenceValidated ? null : 'ARETE’s camera speed for this setup has not yet been checked against a reference device.'].filter(Boolean),
  };
}

/**
 * The workout logger's entry point (records, not adapted sets):
 *   today: { record, loadKg, equipmentKey?, sessionId, at }, history: [{ record, loadKg, equipmentKey?, sessionId, at }]
 * → { status, level: classification, diffPct, usual, today, sessions, typicalError, sdc95, message, actions } | unavailable
 */
export function speedReadiness(today, history = []) {
  const toSet = (x) => {
    if (!x?.record) return null;
    const set = adaptSet({ ...x.record, loadKg: x.loadKg ?? x.record.loadKg, sessionId: x.sessionId ?? x.record.sessionId, at: x.at ?? x.record.at,
      equipmentKey: x.record.equipmentKey ?? x.equipmentKey ?? null });
    return set;
  };
  const t = toSet({ ...today, at: finite(today?.at) ? today.at : Date.now() });
  if (!t) return { status: 'unavailable', reason: 'No tracked set.' };
  const r = readiness(t, (history || []).map(toSet).filter(Boolean));
  if (r.status !== 'ok') return { status: 'unavailable', reason: r.reasons.map((x) => x.detail || x.message).join(' ') };
  return { status: 'ok', level: r.classification, diffPct: r.diffPct, usual: r.baseline, today: r.today, sessions: r.sessions,
    typicalError: r.typicalError, sdc95: r.sdc95, message: r.explanation, actions: r.actions, definition: r.definition, limitations: r.limitations };
}
