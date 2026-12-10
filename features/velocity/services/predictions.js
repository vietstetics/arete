// The workout logger's and camera pages' prediction entry point. Since ARETE Predict 1.0 (features/predict/) this is
// a thin adapter over the Predict engine: the records the pages already save pass through Predict's measurement
// adapter, and every estimate comes from features/predict/services/engine.js with its display category, reasons,
// range and §54 record. Nothing is estimated here.
//
// The earlier personal-v1 models (session-weighted ridge RIR, a load–MCV line through maximal-intent sets,
// RPE = 10 − RIR and an optional Epley estimate) are retired; docs/ARETE_PREDICTION_SCIENCE.md lists what replaced each
// and why. Estimates read 'available' only when Predict shows them: a passed personal evaluation, a supported
// exercise, no gate, and the experimental setting on (context.experimental, else the stored setting).
//
// The identity helpers are unchanged: they key camera sets by person, exercise, equipment, source and lens, units and
// metric (lens.test.js). Predict's own comparability key (measurement.js) adds the measured point and versions.
import { adaptSet } from '../../predict/services/measurement.js';
import { predictForSet, ENGINE_VERSION } from '../../predict/services/engine.js';
import { experimentalEnabled } from '../../predict/services/eligibility.js';
import { appendPredictions } from '../../predict/services/store.js';

export const MODEL_VERSION = `arete-predict-${ENGINE_VERSION}`;
const textId = (x) => typeof x === 'string' && x.trim() ? x.trim() : null;
const endpointOf = (r) => r.rirEndpoint || r.failureEndpoint?.type || r.verifiedFailure?.endpoint?.replace('-failure', '').replace('-muscular', '') || 'unspecified';

/** Identity fields must be retained in every historical record. Context fills only the current record. */
export function predictionProfile(record = {}, context = {}) {
  return {
    userId: textId(record.userId ?? context.userId),
    exerciseId: textId(record.profileExerciseId ?? record.exerciseId ?? context.exerciseId),
    equipmentId: textId(record.equipmentId ?? record.equipmentKey ?? context.equipmentId ?? context.equipmentKey),
    // 0.5× sets are their own profile (the lens measures a little differently); 1× keeps the plain source,
    // so sets from before lenses were recorded still match.
    source: textId((record.source ?? context.source) && ((record.lens ?? context.lens) === '0.5x' ? `${record.source ?? context.source}@0.5x` : (record.source ?? context.source))), units: record.units ?? context.units,
    metric: textId(record.metric ?? context.metric), endpoint: context.endpoint ?? endpointOf(record),
  };
}
export function strengthProfileKey(profile) {
  if (!profile || !['userId', 'exerciseId', 'equipmentId', 'source', 'metric'].every((k) => textId(profile[k]))
      || !['m/s', 'relative'].includes(profile.units)) return null;
  return JSON.stringify(['userId', 'exerciseId', 'equipmentId', 'source', 'units', 'metric'].map((k) => profile[k]));
}
export function profileKey(profile) {
  const identity = strengthProfileKey(profile);
  return identity && ['technical', 'momentary'].includes(profile.endpoint) ? JSON.stringify([identity, profile.endpoint]) : null;
}

/** Epley stays research-only in Predict's registry (data/models.js 'epley'): never shown in training views. */
export const EPLEY_RETIRED = 'Research only: the Epley equation’s source methodology could not be verified, so ARETE Predict keeps it out of training views.';
const unique = (x, i, all) => x && all.indexOf(x) === i;

/** A Predict item in the shape the pages render: { status, estimate, range, reason, method, category, modelId }. */
export function pageShape(it, { wholeRepetitions = false } = {}) {
  if (!it) return { status: 'unavailable', estimate: null, range: null, category: 'UNAVAILABLE', reason: 'Unavailable.', method: null, modelId: null };
  const base = { category: it.category, method: it.label, modelId: it.modelId, validationStatus: it.validationStatus ?? null };
  if (!it.shown) return { ...base, status: 'unavailable', estimate: null, range: null, reason: [it.headline, ...it.reasons.map((r) => r.detail || r.message)].filter(unique).join(' ') };
  const d = wholeRepetitions ? it.display : null;
  return { ...base, status: 'available', estimate: d ? d.central : it.value, range: d && d.lower != null ? [d.lower, d.upper] : it.range ?? null,
    reason: [it.explanation, it.uncertaintyText].filter(Boolean).join(' ') };
}

/**
 * Pure apart from one opt-in write: with context.storage, the estimates Predict computed (shown or not) are appended
 * to its prediction log (store.js) for later evaluation, instead of being returned.
 * context: { userId, exerciseId, equipmentKey, experimental?, measuredMaxima?, targetVelocity?, incrementKg?, vlThresholdPct?, now?, storage? }
 */
export function predictionsForSet(record, historyRecords = [], context = {}) {
  const set = adaptSet(record, context);
  const history = (Array.isArray(historyRecords) ? historyRecords : []).filter((r) => r && r.id !== record.id).map((r) => adaptSet(r));
  const experimental = context.experimental ?? experimentalEnabled(context.storage ?? globalThis.localStorage);
  const result = predictForSet(set, history, { experimental, measuredMaxima: context.measuredMaxima ?? [], targetVelocity: context.targetVelocity ?? null,
    incrementKg: context.incrementKg ?? null, vlThresholdPct: context.vlThresholdPct ?? record.vlThreshold?.thresholdPct ?? null, generatedAt: context.now ?? Date.now() });
  const i = result.items;
  let logged = null;
  if (context.storage) logged = appendPredictions(context.storage, result.records);
  const epley = { status: 'unavailable', estimate: null, range: null, category: 'UNAVAILABLE', reason: EPLEY_RETIRED, method: 'Epley repetition-based 1RM', modelId: 'epley' };
  const oneRm = pageShape(i.e1rm);
  return {
    version: MODEL_VERSION, engineVersion: ENGINE_VERSION, experimental,
    rir: pageShape(i.rir, { wholeRepetitions: true }), rpe: pageShape(i.rpe), rtf: pageShape(i.rtf), oneRm, relativeIntensity: pageShape(i.relativeIntensity),
    velocityLoss: pageShape(i.velocityLoss), repetitionOneRm: epley, velocity1RM: oneRm, repetition1RM: epley,
    profile: { key: result.key, endpoint: result.endpoint }, ...(logged ? { logged: { added: logged.added, error: logged.error ?? null } } : { records: result.records }),
  };
}
export const predictSet = (history, record, { profile = {} } = {}) => predictionsForSet(record, history, profile);
