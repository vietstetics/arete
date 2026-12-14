// ARETE Predict engine (spec §7, §54–§58, §69): joins the measurement adapter, eligibility, personal calibration,
// model registry, algorithms, uncertainty and the person's own held-out evaluations into results the app can show.
// Pure: data in, results out. Storage lives in store.js, rendering in features/predict/ui/dashboard.js.
//
// Display categories (spec §56) are decided here and only here:
//   MEASURED      a speed the tracker measured, or a 1RM the person tested.
//   CALCULATED    exact arithmetic on measured inputs: velocity loss, start-velocity change, readiness deviation,
//                 same-load progression, a profile line drawn over its own calibration sets.
//   PREDICTED     an estimate from a model whose registry status is release-eligible (none today).
//   EXPERIMENTAL  an estimate from a personal model that passed this person's later-session evaluation (PASS_RULES),
//                 for an exercise the support matrix allows, with no gate, while the experimental setting is on.
//   UNAVAILABLE   everything else, always with reasons. A value that was computed but not shown keeps its number in
//                 the §54 record (eligibility 'available', category 'UNAVAILABLE') so it can be evaluated later.
import { comparabilityKey, measurementDefinition } from './measurement.js';
import { reason, checkModelState } from './eligibility.js';
import { currentProfiles, calibrationPoints, calibrationSessions, fitProfile, oneRmTests, oneRmVelocity, estimateOneRm, relativeIntensity,
  targetVelocityLoad, targetPercentLoad, nextSetLoad, evaluateProfiles, evaluateOneRm, calibrationSummary, keyIdentity, maximumIdentity, e1rmExplanation, PROVISIONAL_E1RM_MAPE } from './strength.js';
import { repetitionModels, predictSetRepetitions, rirDisplay, rtfExplanation, rirExplanation, PROVISIONAL_RIR_MAE } from './repetitions.js';
import { rpeEquivalent } from './rpe.js';
import { readiness } from './readiness.js';
import { velocityLoss, betweenSetSeries, recoveryObservations, sameLoad } from './fatigue.js';
import { sameLoadProgression, loadSeries, strengthTrend, compareProfiles } from './progression.js';
import { replayLoadPrescriptions } from './validation.js';
import { describeUncertainty, empiricalCheck, shownRange, coverageSentence } from './uncertainty.js';
import { profileModelRecord } from './personalModels.js';
import { supportMatrix, supportFor } from './support.js';
import { mean } from './stats.js';
import { WORKFLOWS, workflowExercises } from '../data/calibration.js';
import { modelById, REGISTRY_VERSION, STATE_LABELS, PROHIBITED } from '../data/models.js';
import { evidenceById } from '../data/evidence.js';

export const ENGINE_VERSION = '2.0.0';
const finite = Number.isFinite;
const DAY = 864e5;
const SUPPORTED = new Set(['personal-calibration-required', 'experimental-personal', 'independently-evaluated', 'release-eligible']);
const UNITS = { e1rm: 'kg', 'relative-intensity': '%1RM', 'target-load': 'kg', 'repetition-capacity': 'repetitions', rir: 'repetitions', 'rpe-equivalent': 'rpe',
  'performance-readiness': '%', 'velocity-loss': '%', 'performance-recovery': '%', 'strength-progression': '%' };

/** What a personal model must show on this person's later data before it can be shown (pre-declared, spec §49–§52). */
export const PASS_RULES = {
  e1rm: `At least one later measured 1RM predicted only from earlier data on this setup, a mean absolute percentage error of ${PROVISIONAL_E1RM_MAPE}% or less (spec §52 engineering objective), and ranges not shown to contain fewer outcomes than stated.`,
  load: 'At least one later set predicted from an earlier profile (the next calibration session, or a later training set inside the calibrated weights), with ranges not shown to contain fewer outcomes than stated.',
  repetitions: `Tested on the latest session with confirmed failure sets, which the shown model never saw: mean absolute error of ${PROVISIONAL_RIR_MAE} repetitions or less (spec §52 engineering objective), and ranges not shown to contain fewer outcomes than stated.`,
};

/** How each model's result was generated, in plain words (spec §58). */
const WHY = {
  'e1rm-individual-lv': 'Your estimated strength is derived from your personal load–velocity profile, using eligible repetitions recorded at different loads, read at your own measured 1RM speed.',
  'relative-intensity': 'The weight divided by your estimated 1RM: a calculation from an estimate, not a measurement.',
  'target-load-velocity': 'The weight your personal load–velocity profile expects you to lift at the target speed, rounded to your weight steps.',
  'target-load-percent': 'The target percentage of your estimated 1RM, rounded to your weight steps.',
  'next-set-load': 'This set’s speed compared with the target, using your profile’s normal set-to-set scatter as the band.',
  'rtf-individual-first': 'Your estimated repetition capacity comes from your personal model of how many repetitions you completed at each first-repetition speed in earlier confirmed failure sets.',
  'rtf-individual-fastest': 'Your estimated repetition capacity comes from your personal model of how many repetitions you completed at each speed in earlier confirmed failure sets.',
  'rir-individual-linear': 'Your estimated RIR is derived from your personal velocity-to-RIR model, established using earlier confirmed failure sets.',
  'rir-individual-quadratic': 'Your estimated RIR is derived from your personal velocity-to-RIR model, established using earlier confirmed failure sets.',
  'rir-from-rtf': 'Your estimated RIR is your estimated repetition capacity minus the repetitions already completed.',
  'rpe-equivalent': 'Your estimated RIR converted with the RIR-based RPE scale (Zourdos 2016): an equivalent, not a measured RPE.',
  'readiness-baseline': 'Your first comparable set at this weight today, compared with your average at the same weight in earlier sessions.',
  'velocity-loss': 'How much slower each repetition moved than the fastest one in the set.',
  'vl-threshold-alert': 'The first repetition whose velocity loss reached the threshold your programme or coach set.',
  'start-velocity-change': 'The first valid repetition of this set compared with the first comparable set at the same weight earlier in the session.',
  'recovery-ratio': 'This set’s first-repetition speed as a percentage of the first comparable set’s.',
  'same-load-progression': 'Your speed at the same weight compared with earlier comparable sessions.',
  'lv-profile-comparison': 'A straight line fitted to your rested calibration sets at different weights (ordinary least squares).',
  'e1rm-trend': 'Your stored estimated 1RMs over time, with measured 1RMs kept separate.',
  'rest-duration': 'ARETE does not collect what published rest-duration models need, so no rest time is predicted.',
};

/** Empty-state headlines (spec §57), chosen from the first applicable reason. */
const HEADLINES = {
  'research-only': 'This exercise supports velocity tracking but not validated {type} prediction.',
  'unsupported-exercise': 'This exercise supports velocity tracking but not validated {type} prediction.',
  'unsupported-model': 'ARETE does not predict this yet.',
  'outside-calibration': 'Measurement conditions are outside your calibrated profile.',
  'insufficient-history': 'More comparable sessions required.',
  'not-validated': 'Not validated yet.',
  'experimental-off': 'Experimental predictions are off.',
  'review-required': 'Check a calibration set before the profile is used.',
  'no-valid-reps': 'No valid repetition speeds.',
  'synthetic': 'Demonstration data is never used.',
};
const TYPE_WORDS = { e1rm: '1RM', 'relative-intensity': 'relative intensity', 'target-load': 'target-load', 'repetition-capacity': 'repetition-capacity', rir: 'RIR',
  'rpe-equivalent': 'RPE-equivalent', 'performance-readiness': 'readiness', 'performance-recovery': 'recovery', 'strength-progression': 'progression', 'velocity-loss': 'velocity-loss' };
const CALIBRATION_HEADLINE = { e1rm: 'Build your load–velocity profile.', 'relative-intensity': 'Build your load–velocity profile.', 'target-load': 'Build your load–velocity profile.',
  'repetition-capacity': 'Repetition-capacity prediction requires personal calibration.', rir: 'RIR prediction requires personal calibration.', 'rpe-equivalent': 'RIR prediction requires personal calibration.',
  'performance-readiness': 'More comparable warm-up sessions required.' };

const available = (r) => r?.status === 'available' || r?.status === 'ok';
const compact = (r) => ({ code: r.code, message: r.message, ...(r.detail ? { detail: r.detail } : {}) });
/** Drop repeats, and a bare reason when the same code also comes with a detail. */
function dedupe(reasons) {
  const detailed = new Set(reasons.filter((r) => r.detail).map((r) => r.code)), seen = new Set();
  return reasons.filter((r) => {
    if (!r.detail && detailed.has(r.code)) return false;
    const k = `${r.code}|${r.detail ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true;
  });
}
/** 64-bit FNV-1a (two 32-bit lanes): deterministic prediction ids, so re-rendering never duplicates a logged result. */
function id64(text) {
  let h1 = 0x811c9dc5, h2 = 0x050c5d1f;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 ^ c, 0x01000193) >>> 0; h2 = (h2 ^ (h2 >>> 13)) >>> 0; }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
const round = (x, d = 6) => (finite(x) ? +x.toFixed(d) : null);
const keyPart = (key, i) => { try { return JSON.parse(key)[i] ?? null; } catch { return null; } };

// ── The person's own held-out evaluations, per setup (spec §49–§52) ──────────────────────────────────────────
/**
 * Every evaluation the gates need, computed once over the data available at prediction time.
 * → { e1rm(key), load(key), repetitions(key, endpoint) } each → { passed, n, empirical, reasons, rule, ... }
 */
export function personalEvaluation(sets, measuredMaxima = []) {
  const oneRm = evaluateOneRm(sets, measuredMaxima), profiles = evaluateProfiles(sets), replayed = replayLoadPrescriptions(sets), reps = repetitionModels(sets);
  const cache = new Map();
  const memo = (id, f) => { if (!cache.has(id)) cache.set(id, f()); return cache.get(id); };
  const undercovers = (e) => e != null && !e.passed;
  // Session order, for marking each setup's latest outcomes (the ones a widening factor never sees).
  const sessionAt = new Map();
  for (const s of sets) { const id = sessionOf(s); if (id && finite(s.at) && !(sessionAt.get(id) <= s.at)) sessionAt.set(id, s.at); }
  const latestOf = (rows, sessionIdOf) => { const at = Math.max(...rows.map((r) => sessionAt.get(sessionIdOf(r)) ?? -Infinity)); return (r) => (sessionAt.get(sessionIdOf(r)) ?? -Infinity) === at; };
  return {
    oneRm, profiles, replayed, repetitions: reps,
    e1rm: (key) => memo(`e1rm|${key}`, () => {
      const rows = oneRm.rows.filter((r) => r.key === key), lastAt = Math.max(...rows.map((r) => r.at));
      const empirical = empiricalCheck(rows, { isFinal: (r) => r.at === lastAt });
      const mape = rows.length ? mean(rows.map((r) => Math.abs(r.percentError))) : null, biasPct = rows.length ? mean(rows.map((r) => r.percentError)) : null;
      const reasons = [];
      if (!rows.length) reasons.push(reason('not-validated', 'Your estimated 1RM has not yet been compared with a later measured 1RM on this setup.'));
      else if (mape > PROVISIONAL_E1RM_MAPE) reasons.push(reason('not-validated', `Its error against your later measured 1RMs (${mape.toFixed(1)}% on average) is above the ${PROVISIONAL_E1RM_MAPE}% objective.`));
      if (undercovers(empirical)) reasons.push(reason('not-validated', 'Its ranges contained your later measured 1RMs less often than they state.'));
      return { family: 'e1rm', rule: PASS_RULES.e1rm, passed: reasons.length === 0, n: rows.length, mape, biasPct, empirical, rows, reasons };
    }),
    load: (key) => memo(`load|${key}`, () => {
      const rows = [...profiles.rows.filter((r) => r.key === key), ...replayed.rows.filter((r) => r.key === key)];
      const empirical = rows.length ? empiricalCheck(rows, { isFinal: latestOf(rows, (r) => r.toSession ?? r.sessionId) }) : null;
      const reasons = [];
      if (!rows.length) reasons.push(reason('not-validated', 'Your profile has not yet predicted a later session: calibrate again, or train at weights inside your calibrated range on another day.'));
      if (undercovers(empirical)) reasons.push(reason('not-validated', 'Its ranges contained your later sets less often than they state (one session’s scatter misses day-to-day change).'));
      return { family: 'load', rule: PASS_RULES.load, passed: reasons.length === 0, n: rows.length, empirical, rows, reasons };
    }),
    repetitions: (key, endpoint) => memo(`reps|${key}|${endpoint}`, () => {
      const entry = reps.models.find((m) => m.key === key && m.endpoint === endpoint) ?? null;
      if (!entry) {
        const why = [reason('personal-calibration-required', 'Needs confirmed failure sets on this setup, with the same failure endpoint.')];
        return { entry: null, rir: { family: 'repetitions', rule: PASS_RULES.repetitions, passed: false, n: 0, empirical: null, reasons: why }, rtf: { family: 'repetitions', rule: PASS_RULES.repetitions, passed: false, n: 0, empirical: null, reasons: why } };
      }
      const held = (name) => entry.rows[name].filter((r) => r.phase === 'final' || r.phase === 'selection');
      const judge = (gate, name) => {
        const empirical = empiricalCheck(held(name), { isFinal: (r) => r.phase === 'final' }), reasons = [];
        if (gate === 'needs a later session') reasons.push(reason('not-validated', 'Needs a later session with confirmed failure sets to test the model.'));
        else if (gate !== 'passed') reasons.push(reason('not-validated', `On your latest session it erred by more than ${PROVISIONAL_RIR_MAE} repetitions on average.`));
        if (undercovers(empirical)) reasons.push(reason('not-validated', 'Its ranges contained your later outcomes less often than they state.'));
        const final = entry.evaluation[name]?.final?.overall ?? null;
        return { family: 'repetitions', rule: PASS_RULES.repetitions, passed: reasons.length === 0, n: final?.n ?? 0, finalMae: final?.mae ?? null, overestimates: final?.overestimates ?? null, empirical, reasons };
      };
      return { entry, rir: judge(entry.gates.rir, entry.selection.rir), rtf: judge(entry.gates.rtf, 'rtf-first') };
    }),
  };
}

// ── Display decision and the §54 record ──────────────────────────────────────────────────────────────────────
/**
 * The display category for one result. personal: the person's evaluation for the model's family ({ passed, reasons });
 * support: the support-matrix cell for the exercise and prediction type.
 */
export function decide(model, result, { personal = null, experimental = false, support = null } = {}) {
  if (!model) return { category: 'UNAVAILABLE', validationStatus: 'unsupported', reasons: [reason('unsupported-model')] };
  const reasons = [];
  if (support && !SUPPORTED.has(support.state)) reasons.push(reason(support.state === 'unsupported' ? 'unsupported-exercise' : 'research-only', support.why || null));
  reasons.push(...checkModelState(model, { experimental: true }));
  const computed = available(result);
  if (!computed) reasons.push(...(result?.reasons?.length ? result.reasons : [reason('insufficient-history')]));
  let validationStatus = model.status;
  if (model.category === 'CALCULATED') return { category: reasons.length ? 'UNAVAILABLE' : 'CALCULATED', validationStatus, reasons: dedupe(reasons) };
  if (personal?.passed && model.status === 'personal-calibration-required') validationStatus = 'experimental-personal';
  if (computed) {
    if (model.status !== 'release-eligible') {
      if (!personal) reasons.push(reason('not-validated'));
      else if (!personal.passed) reasons.push(...personal.reasons);
    }
    reasons.push(...(result.gates || []));
    if (model.status !== 'release-eligible' && !experimental) reasons.push(reason('experimental-off'));
  }
  const out = dedupe(reasons);
  return { category: out.length ? 'UNAVAILABLE' : model.status === 'release-eligible' ? 'PREDICTED' : 'EXPERIMENTAL', validationStatus, reasons: out };
}

/** The §54 prediction result record (camelCase of supabase/predict.sql predict_results). */
export function resultRecord({ model, type, value = null, lower = null, upper = null, units, set = null, key = null, profile = null, inputRefs = [], repIndex = null,
  decision, uncertainty, gates = [], asOf = null, generatedAt = Date.now(), details = null, computed = true }) {
  const v = computed && finite(value) ? value : null;
  const bounded = computed && finite(lower) && finite(upper);
  const lo = bounded ? lower : null, hi = bounded ? upper : null;
  const eligibility = v != null || bounded ? 'available' : 'unavailable';
  const calibrationProfileId = profile?.status === 'available' ? profileModelRecord(profile, { createdAt: profile.calibratedAt })?.id ?? null : null;
  const id = `p${id64(JSON.stringify([model.id, model.version, key, set?.setId ?? null, repIndex, type, round(v), round(lo), round(hi), calibrationProfileId, asOf]))}`;
  return {
    id, predictionId: id, engineVersion: ENGINE_VERSION, registryVersion: REGISTRY_VERSION,
    userId: set?.userId ?? keyPart(key, 0), exerciseId: set?.exercise?.registryId ?? keyPart(key, 1) ?? set?.exercise?.name ?? 'unknown',
    sessionId: set?.sessionId ?? null, setId: set?.setId ?? null, repIndex, type, value: v, lower: lo, upper: hi, units,
    modelId: model.id, modelVersion: model.version, evidenceIds: [...model.evidence], calibrationProfileId, inputRefs,
    measurementDefinition: set?.point ? measurementDefinition(set) : profile?.measurement ?? null,
    trackingAlgorithmVersion: set?.measurementVersion ?? profile?.measurement?.measurementVersion ?? null,
    eligibility, validationStatus: decision.validationStatus, category: decision.category,
    unavailableReasons: decision.category === 'UNAVAILABLE' ? decision.reasons.map(compact) : [], gates: gates.map(compact),
    uncertainty, generatedAt, at: generatedAt, asOf, key, details,
  };
}

/** Records worth keeping for later evaluation: estimates (PREDICTED-category models) that produced a value. */
export const loggable = (record) => record?.eligibility === 'available' && modelById(record.modelId)?.category === 'PREDICTED';

function sources(model) {
  return (model?.evidence ?? []).map((id) => evidenceById(id)).filter(Boolean)
    .map((e) => ({ id: e.id, label: `${e.authors?.[0]?.split(' ')[0] ?? ''} ${e.year}`.trim(), title: e.title, url: e.url || (e.doi ? `https://doi.org/${e.doi}` : null) }));
}
function headline(reasons, type, support) {
  if (support && !SUPPORTED.has(support.state)) return HEADLINES['research-only'].replace('{type}', TYPE_WORDS[type] ?? type);
  const codes = reasons.map((r) => r.code);
  if (codes.includes('personal-calibration-required') && CALIBRATION_HEADLINE[type]) return CALIBRATION_HEADLINE[type];
  for (const code of ['unsupported-exercise', 'research-only', 'unsupported-model', 'synthetic', 'outside-calibration', 'review-required', 'no-valid-reps', 'insufficient-history', 'not-validated', 'experimental-off']) {
    if (codes.includes(code)) return (code === 'insufficient-history' && CALIBRATION_HEADLINE[type] ? CALIBRATION_HEADLINE[type] : HEADLINES[code]).replace('{type}', TYPE_WORDS[type] ?? type);
  }
  return reasons[0]?.message ?? 'Unavailable.';
}

/**
 * One dashboard item: the result, its display decision, uncertainty, explanation and §54 record.
 * opts: { personal, support, experimental, set, key, profile, inputRefs, repIndex, value(result), lower(result), upper(result),
 *         kind ('prediction' | 'calculation' | 'typical-error'), noIntervalReason, details(result), asOf, generatedAt, label,
 *         reexplain(result, lower, upper): the model's sentence for another range, used when the shown range is widened }
 */
export function item(modelId, result, opts = {}) {
  const model = modelById(modelId);
  const decision = decide(model, result, opts);
  // Even a released registry entry needs compatible hardware and personal held-out evidence.
  if (decision.category === 'PREDICTED' && opts.set) {
    const { set, profile, personal } = opts;
    const hardware = set.scale.referenceValidated && set.point.matches && set.equipmentKey && set.calibrationVersion
      && set.loadConvention && set.protocol && set.quality.accepted && !set.loadChanged && !set.intent.controlledTempo;
    const verified = personal?.passed && personal.empirical?.passed && personal.empirical.n >= 3;
    const reliable = !profile || (profile.scaleValidated && profile.distinctLoads >= 3 && profile.intervals && !profile.needsReview
      && profile.loadRange[0] <= 0.8 * profile.loadRange[1] && profile.s <= 0.05
      && set.at >= profile.calibratedAt && set.at - profile.calibratedAt <= 90 * 864e5
      && !(result.extrapolation?.beyondPct > 25));
    if (!hardware || !verified || !reliable || !finite(result.lower) || !finite(result.upper)) {
      decision.category = 'UNAVAILABLE';
      decision.reasons.push(reason('not-validated', 'Needs a validated setup, personal holdout results and a reliable interval.'));
    }
  }
  const computed = available(result);
  const value = computed ? (opts.value ? opts.value(result) : result.value) : null;
  const lower = computed ? (opts.lower ? opts.lower(result) : result.lower) : null, upper = computed ? (opts.upper ? opts.upper(result) : result.upper) : null;
  const kind = opts.kind ?? (model?.category === 'CALCULATED' ? 'calculation' : 'prediction');
  const uncertainty = describeUncertainty({ ...result, value, lower, upper }, { kind, empirical: opts.personal?.empirical ?? null, reason: opts.noIntervalReason ?? null, widening: opts.widen !== false });
  const type = model?.type ?? opts.type ?? null;
  const numeric = finite(value) || (finite(lower) && finite(upper));
  const record = model && opts.record !== false && !(computed && !numeric) ? resultRecord({ model, type, value, lower, upper, units: opts.units ?? UNITS[type], set: opts.set, key: opts.key, profile: opts.profile, inputRefs: opts.inputRefs ?? [],
    repIndex: opts.repIndex ?? null, decision, uncertainty, gates: computed ? result.gates ?? [] : [], asOf: opts.asOf ?? null, generatedAt: opts.generatedAt ?? Date.now(), details: computed && opts.details ? opts.details(result) : null, computed }) : null;
  const shown = decision.category !== 'UNAVAILABLE';
  return {
    modelId, label: opts.label ?? model?.name ?? modelId, type, category: decision.category, shown, units: opts.units ?? UNITS[type] ?? null,
    value: shown ? value : null, lower: shown ? lower : null, upper: shown ? upper : null, range: shown ? shownRange(uncertainty) : null,
    result: shown ? result : null, explanation: shown ? explanationFor(result, uncertainty, opts.reexplain) : null, why: WHY[modelId] ?? null,
    reasons: decision.reasons, headline: shown ? null : opts.headline ?? headline(decision.reasons, type, opts.support),
    validationStatus: decision.validationStatus, stateLabel: STATE_LABELS[decision.validationStatus] ?? decision.validationStatus,
    uncertainty, uncertaintyText: kind === 'prediction' && shown ? opts.uncertaintyText ?? coverageSentence(uncertainty) : null,
    sources: sources(model), assumptions: model?.assumptions ?? [], limitations: model?.limitations ?? [], equation: model?.equation ?? null,
    passRule: opts.personal?.rule ?? null, record,
  };
}

/** The model's sentence, rebuilt for the range shown when the person's later outcomes widened it (so text and number agree). */
function explanationFor(result, uncertainty, reexplain) {
  if (!finite(uncertainty?.shownLower) || typeof reexplain !== 'function') return result.explanation ?? null;
  return `${reexplain(result, uncertainty.shownLower, uncertainty.shownUpper)} The range is widened to fit your later sessions.`;
}
const REEXPLAIN = {
  e1rm: (r, lo, hi) => e1rmExplanation(r, lo, hi),
  rtf: (r, lo, hi) => rtfExplanation({ estimate: r.value, lower: lo, upper: hi }, r.completed, r.featureText),
  rir: (r, lo, hi) => rirExplanation({ estimate: r.value, lower: lo, upper: hi }),
};

/** A measured value (spec §56 MEASURED): straight from the tracker or the logger, never a model output. */
export const measured = (label, value, units, explanation) => ({ modelId: null, label, category: 'MEASURED', shown: finite(value), value: finite(value) ? value : null, units, explanation, reasons: [], record: null });

// ── Helpers over sets ────────────────────────────────────────────────────────────────────────────────────────
const sessionOf = (s) => s.sessionId ?? (finite(s.at) ? `day:${new Date(s.at).toISOString().slice(0, 10)}` : null);
const ordered = (sets) => sets.filter((s) => s && finite(s.at)).sort((a, b) => a.at - b.at);
function cellFor(set, type, matrix) {
  const row = set?.exercise?.registryId ? supportFor(set.exercise.registryId, set.exercise.variant, matrix) : null;
  return row ? { ...row.types[type], exercise: row.name } : { state: 'unsupported', why: 'Not an exercise in the tracking registry.' };
}
function endpointFor(set, prior, key) {
  if (set.failure?.endpoint) return set.failure.endpoint;
  const counts = { technical: 0, momentary: 0 };
  for (const s of prior) if (s.failure?.confirmed && comparabilityKey(s) === key && counts[s.failure.endpoint] != null) counts[s.failure.endpoint]++;
  return counts.momentary > counts.technical ? 'momentary' : 'technical';
}
const lastIndex = (set) => set.reps.length;
/** A result carrying the range its item shows (widened when the person's outcomes required it), for derived results. */
const withShownRange = (result, it) => (it?.range ? { ...result, lower: it.range[0], upper: it.range[1] } : result);
const bandScaleOf = (personal) => (personal?.passed && personal.empirical?.calibrated?.factor > 1 ? personal.empirical.calibrated.factor : 1);

// ── Set-level results: what the logger and camera pages show under a set ─────────────────────────────────────
/**
 * Every Predict result for one set from data recorded before it (other sessions only; same-session sets only for
 * between-set comparisons). history: adapted sets; measuredMaxima: logger maxima. → { items, records, evaluation }
 */
export function predictForSet(set, history = [], { measuredMaxima = [], experimental = false, targetVelocity = null, incrementKg = null, minLoadKg = null, maxLoadKg = null,
  vlThresholdPct = null, generatedAt = Date.now(), matrix = supportMatrix() } = {}) {
  const prior = ordered(history.filter((h) => h && h.setId !== set.setId && sessionOf(h) !== sessionOf(set) && finite(set.at) && h.at < set.at));
  const sameSession = ordered([...history.filter((h) => h && h.setId !== set.setId && sessionOf(h) === sessionOf(set) && h.at <= set.at), set]);
  const evaluation = personalEvaluation(prior, measuredMaxima.filter((m) => finite(m?.at) && m.at < set.at));
  const key = comparabilityKey(set), asOf = set.at;
  const common = { set, key, experimental, asOf, generatedAt };
  const items = {};

  // Strength (spec Part D–F)
  const profile = key ? currentProfiles(prior).get(key) ?? null : null;
  const v1 = key ? oneRmVelocity(oneRmTests(prior), key, { before: set.at }) : null;
  const e1rm = profile ? estimateOneRm(profile, v1) : { status: 'unavailable', reasons: [reason('personal-calibration-required', 'Build your load–velocity profile on this setup first.')] };
  const strengthRefs = [...(profile?.points ?? []).map((p) => p.setId), ...(v1 ? [v1.setId] : [])];
  items.e1rm = item('e1rm-individual-lv', e1rm, { ...common, profile, personal: key ? evaluation.e1rm(key) : null, support: cellFor(set, 'e1rm', matrix), inputRefs: strengthRefs,
    noIntervalReason: 'Two calibration weights give no uncertainty range.', reexplain: REEXPLAIN.e1rm, details: (r) => ({ calibratedAt: r.calibratedAt, v1rm: r.v1rm }) });
  const e1rmShown = withShownRange(e1rm, items.e1rm);
  items.relativeIntensity = item('relative-intensity', relativeIntensity(set.loadKg, e1rmShown), { ...common, profile, personal: key ? evaluation.e1rm(key) : null,
    support: cellFor(set, 'relative-intensity', matrix), inputRefs: [set.setId, ...strengthRefs], widen: false });
  if (finite(targetVelocity)) {
    const loadEval = key ? evaluation.load(key) : null;
    items.nextSet = item('next-set-load', nextSetLoad(profile, set, { targetVelocity, incrementKg, minLoadKg, maxLoadKg, bandScale: bandScaleOf(loadEval) }), { ...common, profile, personal: loadEval,
      support: cellFor(set, 'target-load', matrix), inputRefs: [set.setId, ...strengthRefs], value: (r) => r.suggestedLoadKg, lower: () => null, upper: () => null,
      noIntervalReason: 'A load decision: the band is your profile’s 95% prediction interval for one set at this weight.',
      details: (r) => ({ state: r.state, label: r.label, suggestedLoadKg: r.suggestedLoadKg, targetVelocity: r.targetVelocity, observed: r.observed, band: r.band }) });
  }

  // Repetitions (spec Part G–I): after the set's last repetition
  const endpoint = endpointFor(set, prior, key);
  const repEval = key ? evaluation.repetitions(key, endpoint) : null;
  const live = predictSetRepetitions(repEval?.entry ?? null, set, lastIndex(set));
  const repCommon = { ...common, repIndex: lastIndex(set) || null, inputRefs: [set.setId, ...(repEval?.entry?.models?.linear?.trainedOn ?? [])] };
  items.rtf = item(live.rtf.modelId ?? 'rtf-individual-first', live.rtf, { ...repCommon, personal: repEval?.rtf ?? null, support: cellFor(set, 'repetition-capacity', matrix),
    noIntervalReason: 'The calibration gives no interval yet.', reexplain: REEXPLAIN.rtf, details: (r) => ({ completed: r.completed, endpoint }) });
  items.rir = item(live.rir.modelId ?? 'rir-individual-linear', live.rir, { ...repCommon, personal: repEval?.rir ?? null, support: cellFor(set, 'rir', matrix),
    noIntervalReason: 'The calibration gives no interval yet.', reexplain: REEXPLAIN.rir, details: (r) => ({ completed: r.completed, endpoint, display: r.display ?? null }) });
  items.rir.display = items.rir.range ? rirDisplay({ estimate: items.rir.value, lower: items.rir.range[0], upper: items.rir.range[1] }) : null;
  const rpeSource = items.rir.category === 'UNAVAILABLE' ? { status: 'unavailable', reasons: items.rir.reasons } : withShownRange(live.rir, items.rir);
  items.rpe = item('rpe-equivalent', rpeEquivalent(rpeSource), { ...repCommon, personal: repEval?.rir ?? null, support: cellFor(set, 'rpe-equivalent', matrix), widen: false,
    uncertaintyText: 'Converted from the estimated RIR range, so it carries that range’s uncertainty.',
    value: (r) => r.central, noIntervalReason: 'No RIR range to convert.', details: (r) => ({ rirRange: r.rirRange ?? null }) });

  // Velocity loss (spec Part K) and the programme's threshold
  const vl = velocityLoss(set, { mode: 'final' });
  items.velocityLoss = item('velocity-loss', vl, { ...common, support: cellFor(set, 'velocity-loss', matrix), value: (r) => r.current.vlPct, lower: () => null, upper: () => null,
    details: (r) => ({ perRep: r.perRep.map((p) => ({ index: p.index, vlPct: round(p.vlPct, 2) })), maxVlPct: round(r.maxVlPct, 2) }) });
  items.threshold = thresholdItem(set, vlThresholdPct, common, matrix);

  // Between sets in the session (spec Part L)
  const series = betweenSetSeries(sameSession.filter((s) => comparabilityKey(s) === key));
  const here = series.find((r) => r.setId === set.setId) ?? { status: 'unavailable', reasons: [reason('insufficient-history', 'No earlier comparable set at this load in the session.')] };
  items.startChange = item('start-velocity-change', here, { ...common, support: cellFor(set, 'performance-recovery', matrix), value: (r) => r.changePct, lower: () => null, upper: () => null });
  items.recoveryRatio = item('recovery-ratio', here, { ...common, support: cellFor(set, 'performance-recovery', matrix), value: (r) => r.ratioPct, lower: () => null, upper: () => null });

  // Readiness: only the first comparable set at this load in its session is a standardised measurement (spec §31)
  const firstHere = sameSession.find((s) => comparabilityKey(s) === key && sameLoad(s.loadKg, set.loadKg));
  const ready = firstHere === set ? readiness(set, prior) : { status: 'unavailable', reasons: [reason('outside-calibration', 'Readiness uses the first comparable set at this weight in the session.')] };
  items.readiness = item('readiness-baseline', ready, { ...common, support: cellFor(set, 'performance-readiness', matrix), kind: 'typical-error', value: (r) => r.diffPct, lower: () => null, upper: () => null,
    details: (r) => ({ classification: r.classification, today: r.today, baseline: r.baseline, sessions: r.sessions }) });
  items.progression = item('same-load-progression', sameLoadProgression(set, prior), { ...common, support: cellFor(set, 'strength-progression', matrix), kind: 'typical-error',
    value: (r) => r.changePct, lower: () => null, upper: () => null });

  const records = Object.values(items).map((i) => i.record).filter(Boolean);
  return { engineVersion: ENGINE_VERSION, setId: set.setId, key, endpoint, experimental, items, records, evaluation };
}

function thresholdItem(set, thresholdPct, common, matrix) {
  if (!(thresholdPct > 0)) {
    return item('vl-threshold-alert', { status: 'unavailable', reasons: [reason('outside-calibration', 'No velocity-loss threshold is set for this exercise: it comes from your programme or coach.')] },
      { ...common, support: cellFor(set, 'velocity-loss', matrix), headline: 'No velocity-loss threshold set.' });
  }
  const live = velocityLoss(set, { mode: 'live' });
  if (live.status !== 'ok') return item('vl-threshold-alert', live, { ...common, support: cellFor(set, 'velocity-loss', matrix) });
  const hit = live.perRep.find((p) => p.vlPct >= thresholdPct) ?? null;
  const result = { status: 'ok', thresholdPct, reached: !!hit, atRep: hit?.index ?? null, value: hit ? hit.vlPct : live.current.vlPct,
    explanation: hit ? `Velocity loss reached your ${thresholdPct}% threshold at repetition ${hit.index}.` : `Velocity loss stayed below your ${thresholdPct}% threshold (last repetition ${live.current.vlPct.toFixed(1)}%).` };
  return item('vl-threshold-alert', result, { ...common, support: cellFor(set, 'velocity-loss', matrix), lower: () => null, upper: () => null, details: (r) => ({ thresholdPct: r.thresholdPct, reached: r.reached, atRep: r.atRep }) });
}

// ── The dashboard (spec §55): the latest state of one setup ──────────────────────────────────────────────────
/** Every setup (comparability key) with data, newest first, with a readable label. */
export function setups(sets) {
  const by = new Map();
  for (const s of ordered(sets)) {
    const key = comparabilityKey(s);
    if (!key) continue;
    const row = by.get(key) ?? { key, exercise: s.exercise.name, registryId: s.exercise.registryId, variant: s.exercise.variant, equipment: s.equipmentKey, source: s.source, units: s.units, sets: 0, lastAt: 0 };
    row.sets++; row.lastAt = Math.max(row.lastAt, s.at);
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b.lastAt - a.lastAt).map((r) => ({ ...r,
    label: [r.exercise, r.variant && r.variant !== 'barbell' ? r.variant : null, r.equipment, r.source?.includes('@0.5x') ? '0.5× lens' : null].filter(Boolean).join(' · ') }));
}

/**
 * The dashboard state for one setup. dataset: { sets, measuredMaxima, predictions } (history.js predictionDataset).
 * opts: { key, experimental, targetVelocity, targetPercent, incrementKg, minLoadKg, maxLoadKg, vlThresholdPct, now }
 */
export function predictDashboard(dataset = {}, opts = {}) {
  const sets = ordered((dataset.sets ?? []).filter(Boolean)), measuredMaxima = dataset.measuredMaxima ?? [], log = dataset.predictions ?? [];
  const { experimental = false, targetVelocity = null, targetPercent = null, incrementKg = null, minLoadKg = null, maxLoadKg = null, vlThresholdPct = null, now = Date.now() } = opts;
  const matrix = supportMatrix(), list = setups(sets);
  const key = list.some((s) => s.key === opts.key) ? opts.key : list[0]?.key ?? null;
  const setup = list.find((s) => s.key === key) ?? null;
  const own = key ? sets.filter((s) => comparabilityKey(s) === key) : [];
  const latest = own.at(-1) ?? null;
  const base = { engineVersion: ENGINE_VERSION, registryVersion: REGISTRY_VERSION, generatedAt: now, experimental, setups: list, key, setup, sets: sets.length,
    prohibited: PROHIBITED, workflows: workflowsFor(matrix) };
  if (!latest) return { ...base, empty: 'No camera-tracked sets yet. Track a set with the camera to start.', sections: null, records: [] };

  const evaluation = personalEvaluation(sets, measuredMaxima);
  // asOf is the time of the newest data a result was computed from, so re-rendering the same data gives the same
  // prediction ids (the log keeps one record per prediction) and new data gives new ones.
  const common = { key, experimental, generatedAt: now, asOf: latest.at };
  const support = (type) => cellFor(latest, type, matrix);

  // Strength: the latest profile, the latest earlier 1RM speed, and targets the person entered.
  const profiles = currentProfiles(sets), profile = profiles.get(key) ?? null;
  const v1 = oneRmVelocity(oneRmTests(sets), key);
  const e1rm = profile ? estimateOneRm(profile, v1) : { status: 'unavailable', reasons: [reason('personal-calibration-required', 'Mark rested sets at three or more weights as load–velocity calibration sets.')] };
  const refs = [...(profile?.points ?? []).map((p) => p.setId), ...(v1 ? [v1.setId] : [])];
  const strengthAt = Math.max(profile?.calibratedAt ?? -Infinity, v1?.at ?? -Infinity);
  const strengthOpts = { ...common, asOf: finite(strengthAt) ? strengthAt : latest.at, profile, personal: evaluation.e1rm(key), inputRefs: refs };
  const working = [...own].reverse().find((s) => s.loadKg != null && s.setType !== 'warmup') ?? null;
  const e1rmItem = item('e1rm-individual-lv', e1rm, { ...strengthOpts, support: support('e1rm'), label: 'Estimated 1RM', noIntervalReason: 'Two calibration weights give no uncertainty range.', reexplain: REEXPLAIN.e1rm,
    details: (r) => ({ calibratedAt: r.calibratedAt, v1rm: r.v1rm, extrapolation: r.extrapolation }) });
  const e1rmShown = withShownRange(e1rm, e1rmItem);
  const strength = {
    e1rm: e1rmItem,
    relativeIntensity: item('relative-intensity', relativeIntensity(working?.loadKg ?? null, e1rmShown), { ...strengthOpts, support: support('relative-intensity'), label: 'Estimated relative intensity', widen: false,
      set: working, asOf: Math.max(strengthOpts.asOf, working?.at ?? -Infinity), inputRefs: working ? [working.setId, ...refs] : refs, details: (r) => ({ loadKg: r.loadKg }) }),
    targetVelocity: item('target-load-velocity', finite(targetVelocity) ? targetVelocityLoad(profile, targetVelocity, { incrementKg, minLoadKg, maxLoadKg })
      : { status: 'unavailable', reasons: [reason('outside-calibration', 'Enter a target speed from your programme or coach.')] },
    { ...common, asOf: strengthOpts.asOf, profile, personal: evaluation.load(key), support: support('target-load'), label: 'Target training weight (speed)', inputRefs: refs, widen: false,
      headline: finite(targetVelocity) ? undefined : 'Enter a target speed from your programme or coach.',
      details: (r) => ({ targetVelocity: r.targetVelocity, roundedLoadKg: r.roundedLoadKg, suggestedLoadKg: r.suggestedLoadKg, constrainedBy: r.constrainedBy, incrementKg: r.incrementKg, predictedVelocity: r.predictedVelocity }) }),
    targetPercent: item('target-load-percent', finite(targetPercent) ? targetPercentLoad(e1rmShown, targetPercent, { incrementKg, minLoadKg, maxLoadKg })
      : { status: 'unavailable', reasons: [reason('outside-calibration', 'Enter a target percentage of your estimated 1RM.')] },
    { ...strengthOpts, support: support('target-load'), label: 'Target training weight (%1RM)', widen: false, headline: finite(targetPercent) ? undefined : 'Enter a target percentage of your estimated 1RM.',
      details: (r) => ({ targetPercent: r.targetPercent, roundedLoadKg: r.roundedLoadKg, suggestedLoadKg: r.suggestedLoadKg, constrainedBy: r.constrainedBy, incrementKg: r.incrementKg }) }),
  };
  const identityMaxima = measuredMaxima.filter((m) => maximumIdentity(m) === keyIdentity(key));
  const trend = strengthTrend(log.filter((p) => p?.key === key && p.category !== 'UNAVAILABLE'), identityMaxima);
  const progression = { series: loadSeries(own, key), loadKg: working?.loadKg ?? null, latest: item('same-load-progression', working ? sameLoadProgression(working, sets) : { status: 'unavailable', reasons: [reason('insufficient-history')] },
    { ...common, set: working, asOf: working?.at ?? latest.at, support: support('strength-progression'), kind: 'typical-error', value: (r) => r.changePct, lower: () => null, upper: () => null, label: 'Speed at the same weight' }),
    trend: { ...trend, shown: strength.e1rm.shown, reason: strength.e1rm.shown ? null : 'Estimated 1RMs are listed once your estimated 1RM is shown.' },
    measured: identityMaxima.map((m) => measured('Tested 1RM', m.loadKg, 'kg', `Successful maximal single logged ${new Date(m.at).toISOString().slice(0, 10)}`)) };

  // Set performance: the latest set on this setup.
  const setResult = predictForSet(latest, sets, { measuredMaxima, experimental, targetVelocity, incrementKg, minLoadKg, maxLoadKg, vlThresholdPct, generatedAt: now, matrix });
  const setPerformance = { set: { setId: latest.setId, at: latest.at, loadKg: latest.loadKg, reps: latest.reps.length, validReps: latest.reps.filter((r) => r.valid).length, endpoint: setResult.endpoint },
    rtf: setResult.items.rtf, rir: setResult.items.rir, rpe: setResult.items.rpe, velocityLoss: setResult.items.velocityLoss, threshold: setResult.items.threshold };

  // Readiness: the latest session's first comparable set at a weight with history.
  const lastSession = sessionOf(latest), sessionSets = own.filter((s) => sessionOf(s) === lastSession);
  const firsts = sessionSets.filter((s, i) => sessionSets.findIndex((x) => sameLoad(x.loadKg, s.loadKg)) === i);
  const earlier = sets.filter((s) => sessionOf(s) !== lastSession && s.at < sessionSets[0].at);
  const candidates = firsts.map((s) => ({ s, r: readiness(s, earlier) }));
  const pick = candidates.find((c) => c.r.status === 'ok' && c.r.classification !== 'insufficient') ?? candidates.find((c) => c.r.status === 'ok') ?? candidates[0];
  const ready = pick?.r ?? { status: 'unavailable', reasons: [reason('insufficient-history')] };
  const readinessItem = item('readiness-baseline', ready, { ...common, set: pick?.s, asOf: pick?.s?.at ?? latest.at, support: support('performance-readiness'), kind: 'typical-error', value: (r) => r.diffPct, lower: () => null, upper: () => null,
    label: 'Observed performance deviation', details: (r) => ({ classification: r.classification, today: r.today, baseline: r.baseline, sessions: r.sessions }) });
  const readinessSection = {
    set: pick?.s ? { setId: pick.s.setId, loadKg: pick.s.loadKg, at: pick.s.at } : null,
    today: measured('Current warm-up velocity', ready.status === 'ok' ? ready.today : null, 'm/s', ready.status === 'ok' ? `Fastest of the first three valid repetitions at ${pick.s.loadKg} kg` : null),
    baseline: { label: 'Historical baseline', category: ready.status === 'ok' ? 'CALCULATED' : 'UNAVAILABLE', value: ready.status === 'ok' ? ready.baseline : null, units: 'm/s', sessions: ready.sessions ?? 0,
      observations: ready.observations ?? [] },
    deviation: readinessItem,
    variation: { label: 'Comparable historical variation', category: finite(ready.typicalError) ? 'CALCULATED' : 'UNAVAILABLE', typicalError: ready.typicalError ?? null,
      typicalErrorPct: ready.typicalErrorPct ?? null, sdc95: ready.sdc95 ?? null, sessions: ready.sessions ?? 0,
      headline: finite(ready.typicalError) ? null : 'More comparable warm-up sessions required.' },
    actions: ready.status === 'ok' ? ready.actions : [],
  };

  // Fatigue and recovery: the latest set and session.
  const series = betweenSetSeries(sessionSets);
  const fatigue = {
    withinSet: setResult.items.velocityLoss,
    betweenSet: series.map((r) => ({ setId: r.setId, ...item('start-velocity-change', r, { ...common, set: sessionSets.find((s) => s.setId === r.setId), asOf: sessionSets.find((s) => s.setId === r.setId)?.at ?? latest.at, support: support('performance-recovery'),
      value: (x) => x.changePct, lower: () => null, upper: () => null, label: 'Between-set starting velocity change' }), ratioPct: r.status === 'ok' ? r.ratioPct : null, restSec: r.status === 'ok' ? r.restSec : null })),
    recovery: recoveryObservations(sessionSets),
    restPrediction: item('rest-duration', { status: 'unavailable', reasons: [reason('unsupported-model', 'Published rest-duration models need a test to exhaustion and a maximal-velocity test that ARETE does not collect; observed recovery is shown instead.')] },
      { ...common, label: 'Recovery predictions' }),
  };

  // Calibration: profile, repetitions, support and limitations.
  const sessions = calibrationSessions(calibrationPoints(own).points);
  const fitted = sessions.map((s) => fitProfile(s));
  const currentFit = fitted.filter((p) => p.status === 'available').at(-1) ?? fitted.at(-1) ?? null;
  const previousFit = fitted.filter((p) => p.status === 'available' && p !== currentFit).at(-1) ?? null;
  const profileItem = item('lv-profile-comparison', currentFit?.status === 'available' ? { status: 'ok', explanation: profileExplanation(currentFit) } : { status: 'unavailable', reasons: currentFit?.reasons?.length ? currentFit.reasons : [reason('personal-calibration-required', 'Mark rested sets at three or more weights as load–velocity calibration sets.')] },
    { ...common, profile: currentFit, support: support('strength-progression'), label: 'Load–velocity profile' });
  const summary = calibrationSummary(sets, { measuredMaxima });
  const repEntries = ['technical', 'momentary'].map((endpoint) => ({ endpoint, ...evaluation.repetitions(key, endpoint) })).filter((e) => e.entry);
  const supportRow = latest.exercise.registryId ? supportFor(latest.exercise.registryId, latest.exercise.variant, matrix) : null;
  const calibration = {
    profile: { item: profileItem, fit: currentFit?.status === 'available' ? profileView(currentFit) : null, previous: previousFit ? profileView(previousFit) : null,
      comparison: previousFit && currentFit?.status === 'available' ? compareProfiles(previousFit, currentFit) : null, evaluation: evaluation.load(key) },
    summary: summary.rows.find((r) => r.key === key) ?? null, note: summary.note,
    repetitions: repEntries.map((e) => ({ endpoint: e.endpoint, sessions: e.entry.sessions, sets: e.entry.setsLabelled, finalTestSession: e.entry.finalTestSession, selection: e.entry.selection.rir,
      rir: { passed: e.rir.passed, finalMae: e.rir.finalMae, overestimates: e.rir.overestimates, reasons: e.rir.reasons },
      rtf: { passed: e.rtf.passed, finalMae: e.rtf.finalMae, overestimates: e.rtf.overestimates, reasons: e.rtf.reasons } })),
    repetitionsHeadline: repEntries.length ? null : support('rir').state && SUPPORTED.has(support('rir').state) ? 'RIR prediction requires personal calibration.' : 'This exercise supports velocity tracking but not validated RIR prediction.',
    support: supportRow, passRules: PASS_RULES,
  };

  const sections = { strength: { ...strength, progression }, setPerformance, readiness: readinessSection, fatigue, calibration };
  const records = collectRecords(sections);
  return { ...base, sections, records, latestSetId: latest.setId };
}

/** A fitted profile as the charts draw it. */
export function profileView(p) {
  return { a: p.a, b: p.b, n: p.n, distinctLoads: p.distinctLoads, intervals: p.intervals, s: p.s, r2: p.r2, slopeInterval: p.slopeInterval, loadRange: p.loadRange, velocityRange: p.velocityRange,
    calibratedAt: p.calibratedAt, needsReview: p.needsReview, scaleValidated: p.scaleValidated, points: p.points.map((x) => ({ setId: x.setId, loadKg: x.loadKg, velocity: x.velocity, at: x.at })),
    influence: p.influence?.points ?? [] };
}
/** One plain sentence about a fitted profile. */
export function profileExplanation(p) {
  return `${p.distinctLoads} weights from ${p.loadRange[0]} to ${p.loadRange[1]} kg on ${new Date(p.calibratedAt).toISOString().slice(0, 10)}: speed falls ${Math.abs(p.b * 10).toFixed(3)} m/s for every 10 kg added.`
    + (p.intervals ? ` Sets scatter ${p.s.toFixed(3)} m/s around the line.` : ' Two weights draw a line but cannot show its scatter.')
    + ' The line describes only the weights you calibrated.';
}
function workflowsFor(matrix) {
  return WORKFLOWS.map((w) => ({ ...w, exercises: workflowExercises(w, matrix) }));
}
function collectRecords(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => collectRecords(n, out)); return out; }
  if (node.record && node.record.predictionId && !out.some((r) => r.id === node.record.id)) out.push(node.record);
  for (const [k, v] of Object.entries(node)) if (k !== 'record' && k !== 'result' && v && typeof v === 'object') collectRecords(v, out);
  return out;
}
