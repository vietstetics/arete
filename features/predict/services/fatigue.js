// Fatigue and recovery analytics (spec §34–§37): calculated from measured velocities, never physiological claims.
//   - Within-set velocity loss, live (fastest valid repetition so far) and completed-set (fastest of the set).
//   - The velocity-loss threshold alert: once per set, from the programme's or coach's threshold.
//   - Between-set starting velocity change and relative starting-velocity performance (the "recovery ratio").
import { repValue, comparabilityKey } from './measurement.js';
import { reason } from './eligibility.js';
import { QC } from '../../velocity/services/measurementQuality.js';
import { READINESS } from '../../velocity/services/readiness.js';

const finite = Number.isFinite;
const r1 = (x) => (finite(x) ? Math.round(x * 10) / 10 : null);
/** Below this a reference speed is not a lift (the tracker's own lower bound, m/s); relative speeds use 3% of rep 1. */
const nearZero = (set, v) => !(v > (set.units === 'm/s' ? QC.minMps : 0.03));
export const START_DEFINITION = 'first valid repetition of the set (repetition index recorded)';
export const LIVE_REFERENCE = 'fastest valid repetition observed so far';
export const FINAL_REFERENCE = 'fastest valid repetition of the completed set';

/** Same load: the app's one definition (features/velocity/services/readiness.js): within max(1 kg, 2.5%). */
export const sameLoad = (a, b) => finite(a) && finite(b) && Math.abs(a - b) <= Math.max(READINESS.minLoadKg, READINESS.loadTol * b);

/** Conditions that make every velocity-loss number meaningless for this set. → reasons */
function setBlockers(set) {
  const out = [];
  if (set.synthetic) out.push(reason('synthetic'));
  if (set.point.matches === false) out.push(reason('point-mismatch'));
  if (set.loadChanged) out.push(reason('outside-calibration', 'The load changed during the set.'));
  if (set.intent.controlledTempo) out.push(reason('intent-required', 'Deliberately slowed repetitions are not velocity loss.'));
  if (set.quality.class === 'unsupported') out.push(reason('insufficient-quality', 'This setup cannot measure this exercise’s speed.'));
  return out;
}

/**
 * Within-set velocity loss after every valid repetition (spec §34).
 * mode 'live': each repetition against the fastest valid one so far (what a live screen can know).
 * mode 'final': each repetition against the fastest valid repetition of the whole set (post-set analytics).
 * Invalid and partial repetitions are skipped and listed; they never become a reference.
 */
export function velocityLoss(set, { mode = 'live' } = {}) {
  const blockers = setBlockers(set);
  if (blockers.length) return { status: 'unavailable', reasons: blockers, mode, perRep: [] };
  const values = set.reps.map((rep) => ({ rep, v: repValue(set, rep) }));
  const valid = values.filter((x) => finite(x.v) && x.v > 0);
  if (!valid.length) return { status: 'unavailable', reasons: [reason('no-valid-reps')], mode, perRep: [] };
  const finalRef = Math.max(...valid.map((x) => x.v));
  let best = -Infinity, bestIndex = null;
  const perRep = [], skipped = [];
  for (const { rep, v } of values) {
    if (!(finite(v) && v > 0)) { skipped.push({ index: rep.index, why: rep.why.length ? rep.why : ['no valid speed'] }); continue; }
    if (v > best) { best = v; bestIndex = rep.index; }
    const ref = mode === 'final' ? finalRef : best;
    if (nearZero(set, ref)) { skipped.push({ index: rep.index, why: ['reference speed too low to be a lift'] }); continue; }
    perRep.push({ index: rep.index, value: v, reference: ref, referenceIndex: mode === 'final' ? valid.find((x) => x.v === finalRef).rep.index : bestIndex,
      vlPct: (ref - v) / ref * 100 });
  }
  if (!perRep.length) return { status: 'unavailable', reasons: [reason('no-valid-reps')], mode, perRep: [], skipped };
  const current = perRep.at(-1);
  return { status: 'ok', category: 'CALCULATED', mode, definition: mode === 'final' ? FINAL_REFERENCE : LIVE_REFERENCE, units: set.units,
    current: { index: current.index, vlPct: current.vlPct }, maxVlPct: Math.max(...perRep.map((p) => p.vlPct)), perRep, skipped,
    explanation: 'Velocity loss is how much slower a repetition moved than the reference repetition. It is a calculated decline in lifting speed, not a percentage of muscular fatigue, and does not equal a specific number of repetitions in reserve.' };
}

/**
 * The velocity-loss threshold alert (spec §36): feed it the repetitions as they are measured (the whole list each
 * time, so a re-measured repetition is handled); it fires once per set, the first time live VL reaches the threshold.
 *   const vl = vlThresholdController({ thresholdPct: 20, source: 'coach' });
 *   vl.update(set) → { event: { type: 'threshold', index, vlPct } | null, live }
 *   vl.summary()  → post-set summary;  vl.reset() for the next set.
 */
export function vlThresholdController({ thresholdPct, source = 'programme' } = {}) {
  const valid = finite(thresholdPct) && thresholdPct > 0 && thresholdPct < 100;
  let fired = null, last = null;
  return {
    thresholdPct: valid ? thresholdPct : null, source,
    update(set) {
      if (!valid) return { event: null, live: null, reasons: [reason('outside-calibration', 'No velocity-loss threshold has been prescribed.')] };
      const live = velocityLoss(set, { mode: 'live' });
      last = live;
      if (live.status !== 'ok' || fired) return { event: null, live };
      const crossing = live.perRep.find((p) => p.vlPct >= thresholdPct - 1e-9);
      if (!crossing) return { event: null, live };
      fired = { type: 'threshold', index: crossing.index, vlPct: crossing.vlPct, thresholdPct, at: Date.now() };
      return { event: fired, live };
    },
    summary() {
      if (!valid) return { status: 'unavailable', reasons: [reason('outside-calibration', 'No velocity-loss threshold has been prescribed.')] };
      const final = last?.status === 'ok' ? last : null;
      return { status: final ? 'ok' : 'unavailable', category: 'CALCULATED', thresholdPct, source, reached: !!fired, crossedAtRep: fired?.index ?? null,
        repsAfterCrossing: fired && final ? final.perRep.filter((p) => p.index > fired.index).length : null,
        finalLiveVlPct: final ? final.current.vlPct : null,
        note: 'Reaching a velocity-loss threshold is not the same as reaching a specific RIR; no threshold is optimal for every goal.' };
    },
    reset() { fired = null; last = null; },
  };
}

/**
 * A minimal set for live use on a camera page: the repetitions measured so far as [{ index, value, valid }] in one
 * unit ('m/s', or 'relative' for any unscaled speed: velocity loss is a ratio within the set).
 */
export function liveVelocitySet(reps, { units = 'm/s', pointMatches = true } = {}) {
  return { units, synthetic: false, loadChanged: false, intent: { maximal: true, controlledTempo: false }, point: { matches: pointMatches },
    quality: { accepted: true, class: null }, reps: reps.map((r, i) => {
      const valid = r.valid !== false && finite(r.value) && r.value > 0;
      return { index: r.index ?? i + 1, valid, why: valid ? [] : ['no valid speed'], mcv: units === 'm/s' && valid ? r.value : null, rel: units !== 'm/s' && valid ? r.value : null };
    }) };
}

/** The set's starting velocity under one fixed definition (spec §35). */
export function startVelocity(set) {
  const rep = set.reps.find((r) => finite(repValue(set, r)) && repValue(set, r) > 0);
  return rep ? { value: repValue(set, rep), index: rep.index, definition: START_DEFINITION } : null;
}

/** Why two sets cannot be compared (spec §35: exercise, load, equipment, ROM/point, method, intent). → reasons */
export function comparability(a, b) {
  const out = [];
  if (a.units !== 'm/s' || b.units !== 'm/s') out.push(reason('unit-mismatch', 'Sets are compared only in metres per second.'));
  const ka = comparabilityKey(a), kb = comparabilityKey(b);
  if (!ka || !kb || ka !== kb) out.push(reason('outside-calibration', 'Exercise, equipment, measured point, lens or measurement method differ.'));
  if (!sameLoad(a.loadKg, b.loadKg)) out.push(reason('load-required', 'Different or unknown loads.'));
  if (!a.intent.maximal || !b.intent.maximal || a.intent.controlledTempo || b.intent.controlledTempo) out.push(reason('intent-required'));
  for (const s of [a, b]) out.push(...setBlockers(s));
  return out;
}

/** Between-set starting velocity change and relative starting-velocity performance (spec §35, §37). */
export function startComparison(current, reference) {
  const reasons = comparability(current, reference);
  const cur = startVelocity(current), ref = startVelocity(reference);
  if (!cur || !ref) reasons.push(reason('no-valid-reps'));
  if (reasons.length) return { status: 'unavailable', reasons };
  return { status: 'ok', category: 'CALCULATED', definition: START_DEFINITION, current: cur, reference: ref,
    changePct: (cur.value - ref.value) / ref.value * 100, ratioPct: cur.value / ref.value * 100,
    restSec: current.restSec, loadKg: current.loadKg,
    explanation: 'Compares the first valid repetition of comparable sets at the same load. It shows observed lifting performance, not muscle fatigue or the percentage of physiological recovery; a return to the reference speed does not mean full recovery.' };
}

/**
 * A session's sets of one exercise, in order: every set compared with the first comparable set at its load
 * (spec §35, §37). Records rest before each set for the recovery dataset.
 */
export function betweenSetSeries(sets) {
  const ordered = [...sets].filter((s) => finite(s.at)).sort((a, b) => a.at - b.at), out = [];
  for (const s of ordered) {
    const ref = ordered.find((r) => r !== s && r.at < s.at && comparability(s, r).length === 0 && startVelocity(r));
    out.push(ref ? { setId: s.setId, ...startComparison(s, ref), referenceSetId: ref.setId } : { setId: s.setId, status: 'unavailable', reasons: [reason('insufficient-history', 'No earlier comparable set at this load in the session.')] });
  }
  return out;
}

/** Rows for the rest-duration research dataset (spec §38): observations only, no prediction. */
export function recoveryObservations(sets) {
  return betweenSetSeries(sets).filter((r) => r.status === 'ok').map((r) => ({ setId: r.setId, referenceSetId: r.referenceSetId, restSec: r.restSec,
    loadKg: r.loadKg, referenceStart: r.reference.value, start: r.current.value, ratioPct: r1(r.ratioPct) }));
}
