// ARETE Predict repetition models (spec Part G–H, §49–§52): labels from confirmed failure sets, individual
// repetitions-to-failure (RTF) and RIR models, model selection and the person's own walk-forward evaluation.
//
//   Labels (§23): a confirmed failure set with N successful repetitions labels repetition i with RIR = N − i. Only sets
//   whose endpoint (technical or momentary) was verified, unassisted and not ended voluntarily; endpoints are never
//   mixed in one model. Reported RIR is kept apart as a weaker label and never fitted.
//   RTF (§20–§22): RTF = a + b·v with v = the first repetition's speed (available after repetition 1), or the fastest
//   valid speed so far at repetition k, fitted on sets that reached repetition k — the live condition, never the
//   eventual fastest repetition of the set.
//   RIR (§24): RIR = a + b·v (or + c·v²), v = the current valid repetition's speed; one relationship across the
//   calibrated loads (Jukic 2024 found one relationship over 70–90% 1RM comparable to per-load profiles).
//   Evaluation (§49): sessions in time order; each session is predicted by models fitted only on earlier sessions.
//   The middle sessions select the model, the latest session is the final test, and the model shown is exactly the
//   one that took that test (fitted without it). Linear is preferred; quadratic only if linear misses the provisional
//   target on the selection sessions and the quadratic meets it and rises monotonically over its speed range.
import { polyFit, errorMetrics, metricsBy } from './stats.js';
import { comparabilityKey, measurementDefinition, repValue } from './measurement.js';
import { checkMeasurement, checkDomain, reason } from './eligibility.js';
import { modelById } from '../data/models.js';

export const REPETITIONS_VERSION = '1.0.0';
/** Spec §52: a proposed engineering objective for held-out RIR error, not a scientific standard. */
export const PROVISIONAL_RIR_MAE = 2;
export const ENDPOINTS = ['technical', 'momentary'];
const LEVEL = 0.95;
const finite = Number.isFinite;
const RIR_LINEAR = modelById('rir-individual-linear'), RIR_QUAD = modelById('rir-individual-quadratic'), RIR_RTF = modelById('rir-from-rtf');
const RTF_FIRST = modelById('rtf-individual-first'), RTF_FASTEST = modelById('rtf-individual-fastest'), RIR_VL = modelById('rir-from-velocity-loss');
const INPUTS = RIR_LINEAR.inputs;
const modelInfo = (m) => ({ modelId: m.id, modelVersion: m.version, category: m.category, evidence: m.evidence, limitations: [...m.limitations] });

// ── Labels (spec §23) ────────────────────────────────────────────────────────────────────────────────────────
/** Confirmed failure sets labelled per repetition (RIR = N − i), with the fatigue context kept beside them. */
export function failureLabels(sets) {
  const labelled = [], skipped = [];
  const ordered = [...sets].filter((s) => s && finite(s.at)).sort((a, b) => a.at - b.at);
  for (const set of ordered) {
    if (!set.failure?.confirmed) continue;
    const why = checkMeasurement(set, { ...INPUTS, load: true });
    if (set.failure.assisted || set.failure.forcedReps) why.push(reason('outside-calibration', 'Assisted or forced repetitions are not the same endpoint.'));
    if (set.endedVoluntarily) why.push(reason('outside-calibration', 'A voluntarily ended set is not a confirmed failure set.'));
    if (set.loadChanged) why.push(reason('outside-calibration', 'The load changed during the set.'));
    const full = set.reps.map((r) => r.full), N = full.filter(Boolean).length, last = full.lastIndexOf(true);
    if (!(N >= 1)) why.push(reason('no-valid-reps', 'No successful repetition.'));
    if (full.slice(0, last + 1).some((f) => !f)) why.push(reason('insufficient-quality', 'A partial or unseen repetition interrupts the successful ones, so repetition positions are uncertain.'));
    const key = comparabilityKey(set);
    if (!key) why.push(reason('unsupported-exercise', 'The set lacks the identity needed to compare it.'));
    if (why.length) { skipped.push({ setId: set.setId, at: set.at, reasons: why }); continue; }
    const prior = ordered.filter((o) => o !== set && o.sessionId === set.sessionId && o.at < set.at && comparabilityKey(o) === key && o.setType !== 'warmup').length;
    const reps = [];
    let fastest = null, first = null;
    set.reps.slice(0, last + 1).forEach((rep, idx) => {
      const v = repValue(set, rep);
      if (idx === 0) first = v > 0 ? v : null;
      if (v > 0) fastest = fastest == null ? v : Math.max(fastest, v);
      reps.push({ i: idx + 1, rir: N - (idx + 1), velocity: v > 0 ? v : null, fastestSoFar: fastest });
    });
    labelled.push({ setId: set.setId, sessionId: set.sessionId ?? `day:${new Date(set.at).toISOString().slice(0, 10)}`, at: set.at, key, endpoint: set.failure.endpoint,
      modelKey: JSON.stringify([key, set.failure.endpoint]), loadKg: set.loadKg, N, firstVelocity: first, setNumber: set.setNumber, restSec: set.restSec,
      priorSetsInSession: prior, measurement: measurementDefinition(set), reps });
  }
  return { sets: labelled, skipped };
}

/** Reported RIR: a weaker, subjective label stored apart from confirmed labels and never used to fit a model. */
export const reportedLabels = (sets) => sets.filter((s) => finite(s?.reported?.rir))
  .map((s) => ({ setId: s.setId, at: s.at, rir: s.reported.rir, enteredAs: s.reported.enteredAs, completed: s.completedReps, strength: 'weaker (subjective)' }));

// ── Live features (spec §21): only what is known at repetition i ─────────────────────────────────────────────
/** Features after repetition i of a set (1-based), from repetitions 1…i only. */
export function liveFeatures(set, i) {
  const seen = set.reps.slice(0, i), values = seen.map((r) => repValue(set, r));
  const valid = values.filter((v) => v > 0);
  return { i, completed: seen.filter((r) => r.full).length, current: values[i - 1] > 0 ? values[i - 1] : null,
    first: values[0] > 0 ? values[0] : null, fastestSoFar: valid.length ? Math.max(...valid) : null };
}

// ── Fitting ──────────────────────────────────────────────────────────────────────────────────────────────────
function domainOf(xs, loads) { return { velocity: [Math.min(...xs), Math.max(...xs)], load: [Math.min(...loads), Math.max(...loads)] }; }

/** RTF = a + b·x over training sets: x = first-repetition speed (k = null) or fastest-so-far at repetition k. */
export function fitRtf(train, { k = null } = {}) {
  const rows = train.filter((s) => (k == null ? s.firstVelocity > 0 : s.N >= k && s.reps[k - 1]?.fastestSoFar > 0))
    .map((s) => ({ x: k == null ? s.firstVelocity : s.reps[k - 1].fastestSoFar, y: s.N, loadKg: s.loadKg, setId: s.setId }));
  const model = k == null ? RTF_FIRST : RTF_FASTEST;
  const base = { ...modelInfo(model), feature: k == null ? 'first repetition speed' : `fastest valid speed in repetitions 1–${k}`, k, sets: rows.length };
  if (new Set(rows.map((r) => r.x)).size < 2) return { ...base, status: 'unavailable', reasons: [reason('personal-calibration-required', 'Needs confirmed failure sets with different speeds.')] };
  const fit = polyFit(rows.map((r) => r.x), rows.map((r) => r.y), 1);
  if (!fit) return { ...base, status: 'unavailable', reasons: [reason('insufficient-history')] };
  if (!(fit.coefficients.b > 0)) return { ...base, status: 'unavailable', reasons: [reason('outside-calibration', 'Repetitions to failure did not rise with speed.')] };
  return { ...base, status: 'available', fit, intervals: fit.df > 0 && fit.s > 0, domain: domainOf(rows.map((r) => r.x), rows.map((r) => r.loadKg)), trainedOn: rows.map((r) => r.setId) };
}

/** RIR = a + b·v (degree 1) or + c·v² (degree 2) on every labelled repetition with a valid speed. */
export function fitRir(train, degree = 1) {
  const rows = train.flatMap((s) => s.reps.filter((r) => r.velocity > 0).map((r) => ({ x: r.velocity, y: r.rir, loadKg: s.loadKg })));
  const model = degree === 2 ? RIR_QUAD : RIR_LINEAR;
  const base = { ...modelInfo(model), degree, repetitions: rows.length, sets: train.length };
  if (new Set(rows.map((r) => r.x)).size < degree + 1) return { ...base, status: 'unavailable', reasons: [reason('personal-calibration-required', 'Needs labelled repetitions at different speeds from confirmed failure sets.')] };
  const fit = polyFit(rows.map((r) => r.x), rows.map((r) => r.y), degree);
  if (!fit) return { ...base, status: 'unavailable', reasons: [reason('insufficient-history')] };
  const domain = domainOf(rows.map((r) => r.x), rows.map((r) => r.loadKg));
  const { b, c = 0 } = fit.coefficients, slopeAt = (v) => b + 2 * c * v;
  if (!(slopeAt(domain.velocity[0]) > 0 && slopeAt(domain.velocity[1]) > 0)) {
    return { ...base, status: 'unavailable', reasons: [reason('outside-calibration', 'Implausible: predicted RIR does not rise with speed across the calibrated speeds.')] };
  }
  const lowest = fit.predict(domain.velocity[0]);
  return { ...base, status: 'available', fit, intervals: fit.df > 0 && fit.s > 0, domain, negativeWithinDomain: lowest < 0,
    note: 'Repetitions within a set are not independent: the model interval is checked by its coverage on later sessions.' };
}

// ── Predictions from a fitted model ──────────────────────────────────────────────────────────────────────────
function inDomain(model, x, loadKg) {
  return [...checkDomain(x, model.domain.velocity, 'speed'), ...(loadKg != null ? checkDomain(loadKg, model.domain.load, 'weight') : [reason('load-required')])];
}

/** Total successful repetitions (RTF) after repetition i; flags, never hides, a prediction below the completed count. */
export function predictRtf(model, set, i) {
  const f = liveFeatures(set, i), x = model?.k == null ? f.first : f.fastestSoFar;
  const base = { type: 'repetition-capacity', units: 'repetitions', ...(model ? modelInfo(model.k == null ? RTF_FIRST : RTF_FASTEST) : {}), completed: f.completed, i };
  if (model?.status !== 'available') return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: model?.reasons ?? [reason('personal-calibration-required')] };
  if (!(x > 0)) return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: [reason('no-valid-reps', model.k == null ? 'The first repetition has no valid speed.' : 'No valid speed yet.')] };
  const domain = inDomain(model, x, set.loadKg);
  if (domain.length) return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: domain };
  const pi = model.intervals ? model.fit.predictionInterval(x, LEVEL) : { estimate: model.fit.predict(x), lower: null, upper: null };
  const inconsistent = pi.estimate < f.completed;
  return { ...base, status: 'available', value: pi.estimate, lower: pi.lower, upper: pi.upper, feature: x, remaining: pi.estimate - f.completed,
    remainingLower: pi.lower != null ? pi.lower - f.completed : null, remainingUpper: pi.upper != null ? pi.upper - f.completed : null,
    inconsistent, applicableLoadRange: model.domain.load, featureText: model.feature, reasons: [],
    gates: inconsistent ? [reason('outside-calibration', 'Model inconsistency: it predicts fewer total repetitions than were already completed.')] : [],
    explanation: inconsistent ? 'The model predicts fewer repetitions than you already completed, so it does not describe this set.'
      : rtfExplanation(pi, f.completed, model.feature) };
}

/** RIR at repetition i from the current repetition's speed. */
export function predictRir(model, set, i) {
  const f = liveFeatures(set, i);
  const base = { type: 'rir', units: 'repetitions', ...(model ? modelInfo(model.degree === 2 ? RIR_QUAD : RIR_LINEAR) : {}), i, completed: f.completed };
  if (model?.status !== 'available') return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: model?.reasons ?? [reason('personal-calibration-required')] };
  if (!(f.current > 0)) return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: [reason('no-valid-reps', 'This repetition has no valid speed.')] };
  const domain = inDomain(model, f.current, set.loadKg);
  if (domain.length) return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: domain };
  const pi = model.intervals ? model.fit.predictionInterval(f.current, LEVEL) : { estimate: model.fit.predict(f.current), lower: null, upper: null };
  return { ...base, status: 'available', value: pi.estimate, lower: pi.lower, upper: pi.upper, feature: f.current, reasons: [], gates: model.intervals ? [] : [reason('insufficient-history', 'No interval from this calibration.')],
    display: rirDisplay(pi), explanation: rirExplanation(pi) };
}

/** RIR from repetition capacity: RTF − completed, with the RTF interval carried over (spec §25). */
export function predictRirFromRtf(rtfModel, set, i) {
  const rtf = predictRtf(rtfModel, set, i);
  const base = { type: 'rir', units: 'repetitions', ...modelInfo(RIR_RTF), i, completed: rtf.completed, from: rtf };
  if (rtf.status !== 'available') return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: rtf.reasons };
  const pi = { estimate: rtf.remaining, lower: rtf.remainingLower, upper: rtf.remainingUpper };
  return { ...base, status: 'available', value: pi.estimate, lower: pi.lower, upper: pi.upper, reasons: [], gates: [...rtf.gates], display: rirDisplay(pi), explanation: rirExplanation(pi) };
}

/**
 * RIR from velocity loss (spec §26): research only. It needs a verified, measurement-compatible function f(VL) → the
 * completed fraction p; none exists for ARETE (no VL → RIR table is kept), so without one this is always unavailable.
 */
export function predictRirFromVelocityLoss({ vlPct, completed, f = null } = {}) {
  const base = { type: 'rir', units: 'repetitions', ...modelInfo(RIR_VL) };
  if (typeof f !== 'function') return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: [reason('research-only', 'No verified velocity-loss → completed-fraction function is compatible with ARETE’s measurement.')] };
  const p = finite(vlPct) && vlPct > 0 ? f(vlPct) : NaN;
  if (!(p > 0 && p <= 1) || !(completed >= 1)) return { ...base, status: 'unavailable', value: null, lower: null, upper: null, reasons: [reason('outside-calibration', 'The completed fraction is not between 0 and 1.')] };
  const total = completed / p;
  return { ...base, status: 'available', research: true, value: total - completed, total, p, lower: null, upper: null, reasons: [], gates: [reason('research-only')] };
}

/** A displayed RIR range: whole repetitions, widened outward, floored at 0 (the raw interval is kept for evaluation). */
export function rirDisplay(pi) {
  if (!finite(pi?.estimate)) return null;
  const lo = finite(pi.lower) ? Math.max(0, Math.floor(pi.lower)) : null, hi = finite(pi.upper) ? Math.max(0, Math.ceil(pi.upper)) : null;
  return { lower: lo, upper: hi, central: Math.max(0, Math.round(pi.estimate)), floored: finite(pi.lower) && pi.lower < 0 };
}
/** The RTF sentence for an interval (the engine rebuilds it for the range it shows when that range is widened). */
export function rtfExplanation(pi, completed, feature) {
  // Whole repetitions, rounded outward as the RIR display is (rirDisplay), never below those already completed.
  return `About ${Math.round(pi.estimate)} total repetitions${pi.lower != null ? ` (95% range ${Math.max(completed, Math.floor(pi.lower))}–${Math.ceil(pi.upper)})` : ''} from ${feature}. Never a reason to attempt more repetitions.`;
}
/** The RIR sentence for an interval. */
export function rirExplanation(pi) {
  const d = rirDisplay(pi);
  return d?.lower != null ? `Estimated ${d.lower}–${d.upper} repetitions in reserve. A range, not an exact count, and never a reason to continue a set or a sign of failure on its own.`
    : 'Estimated repetitions in reserve without a range: not shown until the model has an interval.';
}

// ── Walk-forward evaluation and selection (spec §28, §49–§52) ────────────────────────────────────────────────
/**
 * Selection on the selection sessions' MAE (null = no selection data). Direct RIR: linear unless linear misses the
 * provisional target and the quadratic meets it. Then the direct model or the RTF-derived one, whichever erred less;
 * with no selection data, the direct model (declared in advance, never the most appealing output).
 */
export function selectRirModel({ linear = null, quadratic = null, fromRtf = null } = {}) {
  const direct = linear == null || linear <= PROVISIONAL_RIR_MAE || !(quadratic != null && quadratic <= PROVISIONAL_RIR_MAE) ? 'rir-linear' : 'rir-quadratic';
  const directMae = direct === 'rir-linear' ? linear : quadratic;
  return { direct, choice: fromRtf != null && directMae != null && fromRtf < directMae ? 'rir-from-rtf' : direct };
}

/** Two predictions disagree when both have 95% intervals and those intervals do not overlap. */
export const intervalsDisagree = (a, b) => a?.status === 'available' && b?.status === 'available' && [a, b].every((p) => finite(p.lower) && finite(p.upper))
  && (a.upper < b.lower || b.upper < a.lower);

function sessionsOf(labelled) {
  const by = new Map();
  for (const s of labelled) { if (!by.has(s.sessionId)) by.set(s.sessionId, []); by.get(s.sessionId).push(s); }
  return [...by.values()].map((sets) => ({ sessionId: sets[0].sessionId, at: Math.min(...sets.map((s) => s.at)), sets })).sort((a, b) => a.at - b.at);
}
const rowFor = (s, r, pred, extra = {}) => ({ setId: s.setId, sessionId: s.sessionId, i: r.i, actualRir: r.rir, loadKg: s.loadKg, setNumber: s.setNumber,
  priorSetsInSession: s.priorSetsInSession, restSec: s.restSec, predicted: pred.value, lower: pred.lower, upper: pred.upper, ...extra });

/** Live predictions for one held-out labelled set from models fitted on earlier sessions. */
function heldOutRows(models, s) {
  const out = { 'rir-linear': [], 'rir-quadratic': [], 'rtf-first': [], 'rtf-fastest': [], 'rir-from-rtf': [] };
  const set = { reps: s.reps.map((r) => ({ valid: r.velocity > 0, full: true, mcv: r.velocity })), units: 'm/s', loadKg: s.loadKg };
  for (const r of s.reps) {
    for (const [name, m] of [['rir-linear', models.linear], ['rir-quadratic', models.quadratic]]) {
      const p = predictRir(m, set, r.i);
      if (p.status === 'available') out[name].push(rowFor(s, r, p, { actual: r.rir }));
    }
    const fastest = models.fastest(r.i), pf = predictRtf(fastest, set, r.i);
    if (pf.status === 'available') out['rtf-fastest'].push(rowFor(s, r, pf, { actual: s.N, inconsistent: pf.inconsistent }));
    const pd = predictRirFromRtf(models.first, set, r.i);
    if (pd.status === 'available') out['rir-from-rtf'].push(rowFor(s, r, pd, { actual: r.rir }));
  }
  const p1 = predictRtf(models.first, set, 1);
  if (p1.status === 'available') out['rtf-first'].push(rowFor(s, s.reps[0], p1, { actual: s.N, inconsistent: p1.inconsistent }));
  return out;
}

function modelsFor(train) {
  const cache = new Map();
  return { linear: fitRir(train, 1), quadratic: fitRir(train, 2), first: fitRtf(train),
    fastest: (k) => { if (!cache.has(k)) cache.set(k, fitRtf(train, { k })); return cache.get(k); } };
}

const summary = (rows) => ({
  overall: errorMetrics(rows, { discrete: true }),
  byLoad: metricsBy(rows, (r) => r.loadKg, { discrete: true }),
  bySetNumber: metricsBy(rows, (r) => r.setNumber ?? null, { discrete: true }),
  byProximity: metricsBy(rows, (r) => (r.actualRir <= 1 ? '0–1' : r.actualRir <= 3 ? '2–3' : r.actualRir <= 5 ? '4–5' : '6+'), { discrete: true }),
  byFatigue: metricsBy(rows, (r) => (r.priorSetsInSession === 0 ? 'first set' : 'after earlier sets'), { discrete: true }),
  inconsistent: rows.filter((r) => r.inconsistent).length,
});

/**
 * Per exercise setup and failure endpoint: walk-forward predictions, selection on the middle sessions, final test on
 * the latest, and the selected models that took that test. evaluation.overall.overestimates is the dangerous
 * direction for RIR and RTF (more repetitions predicted than remained).
 */
export function repetitionModels(sets) {
  const { sets: labelled, skipped } = failureLabels(sets);
  const keys = [...new Set(labelled.map((s) => s.modelKey))];
  const out = keys.map((modelKey) => {
    const sessions = sessionsOf(labelled.filter((s) => s.modelKey === modelKey));
    const [key, endpoint] = JSON.parse(modelKey), m = sessions.length;
    const rows = { 'rir-linear': [], 'rir-quadratic': [], 'rtf-first': [], 'rtf-fastest': [], 'rir-from-rtf': [] };
    for (let k = 1; k < m; k++) {
      const phase = k === m - 1 ? 'final' : 'selection', models = modelsFor(sessions.slice(0, k).flatMap((x) => x.sets));
      for (const s of sessions[k].sets) for (const [name, list] of Object.entries(heldOutRows(models, s))) rows[name].push(...list.map((r) => ({ ...r, phase })));
    }
    const of = (name, phase) => rows[name].filter((r) => r.phase === phase);
    const mae = (list) => (list.length ? errorMetrics(list).mae : null);
    const selL = mae(of('rir-linear', 'selection')), selQ = mae(of('rir-quadratic', 'selection')), selD = mae(of('rir-from-rtf', 'selection'));
    const { direct: rirType, choice: rirChoice } = selectRirModel({ linear: selL, quadratic: selQ, fromRtf: selD });
    const train = sessions.slice(0, Math.max(1, m - 1)).flatMap((x) => x.sets);
    const deployed = modelsFor(train);
    const finalOf = (name) => { const f = of(name, 'final'); return f.length ? summary(f) : null; };
    const passes = (name) => { const f = of(name, 'final'); return f.length > 0 && errorMetrics(f).mae <= PROVISIONAL_RIR_MAE; };
    return {
      modelKey, key, endpoint, sessions: m, setsLabelled: sessions.reduce((n, s) => n + s.sets.length, 0),
      trainedOnSessions: sessions.slice(0, Math.max(1, m - 1)).map((s) => s.sessionId), finalTestSession: m >= 2 ? sessions[m - 1].sessionId : null,
      models: deployed, selection: { rir: rirChoice, rirDirect: rirType, selectionMae: { 'rir-linear': selL, 'rir-quadratic': selQ, 'rir-from-rtf': selD } },
      evaluation: Object.fromEntries(Object.keys(rows).map((name) => [name, { selection: of(name, 'selection').length ? summary(of(name, 'selection')) : null, final: finalOf(name) }])),
      // RTF has no target of its own in spec §52; ARETE applies the RIR objective because RTF − completed repetitions is an RIR.
      gates: { rir: m < 2 ? 'needs a later session' : passes(rirChoice) ? 'passed' : 'did not meet the provisional target',
        rtf: m < 2 ? 'needs a later session' : passes('rtf-first') ? 'passed' : 'did not meet the provisional target',
        rtfTargetNote: 'Repetitions to failure is held to the RIR objective (MAE ≤ 2 repetitions): an ARETE choice, because RTF − completed repetitions is an RIR.' },
      rows,
    };
  });
  return { models: out, skipped, provisionalTarget: { mae: PROVISIONAL_RIR_MAE, note: 'Spec §52 engineering objective, not a scientific standard.' } };
}

/**
 * Live repetition predictions for one set after repetition i from that setup's evaluated models. Disagreement
 * between the direct and RTF-derived RIR (non-overlapping 95% intervals) withholds the RIR (spec §28).
 */
export function predictSetRepetitions(entry, set, i) {
  if (!entry) return { rir: { status: 'unavailable', reasons: [reason('personal-calibration-required')] }, rtf: { status: 'unavailable', reasons: [reason('personal-calibration-required')] } };
  const direct = entry.selection.rirDirect === 'rir-quadratic' ? entry.models.quadratic : entry.models.linear;
  const a = predictRir(direct, set, i), b = predictRirFromRtf(entry.models.first, set, i);
  const chosen = entry.selection.rir === 'rir-from-rtf' ? b : a, other = chosen === a ? b : a;
  const disagree = intervalsDisagree(a, b);
  const rir = disagree ? { ...chosen, status: 'unavailable', reasons: [reason('not-validated', 'The direct and repetition-capacity models disagree beyond their ranges, so no RIR is shown.')], disagreement: { direct: a, fromRtf: b } }
    : { ...chosen, alternative: other.status === 'available' ? { modelId: other.modelId, value: other.value, lower: other.lower, upper: other.upper } : null };
  const rtf = predictRtf(i >= 2 ? entry.models.fastest(i) : entry.models.first, set, i);
  return { rir, rtf, gates: entry.gates };
}
