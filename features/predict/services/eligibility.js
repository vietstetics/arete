// Prediction Eligibility Controller (spec §11): before any model runs, every condition it needs is checked and
// each failure is kept as a reason. An unavailable result is the normal outcome when something is missing.
import { comparabilityKey } from './measurement.js';
import { EXPERIMENTAL_FLAG } from '../data/models.js';

export const REASONS = {
  'unsupported-exercise': 'Unsupported exercise for this prediction.',
  'unsupported-model': 'This prediction is not supported by verified evidence for ARETE’s measurements.',
  'research-only': 'Research model: kept out of training views until its compatibility and accuracy are shown.',
  'personal-calibration-required': 'Personal calibration required.',
  'insufficient-quality': 'Insufficient measurement quality.',
  'outside-calibration': 'Movement performed outside calibrated conditions.',
  'not-validated': 'Prediction model not independently validated.',
  'insufficient-history': 'Insufficient historical data.',
  'experimental-off': 'Experimental personal predictions are turned off.',
  'unit-mismatch': 'Measurement units do not match the model.',
  'metric-mismatch': 'Velocity definition does not match the model.',
  'quantity-mismatch': 'This exercise is measured as a different velocity quantity than the model uses.',
  'point-mismatch': 'Measured at a different point than the exercise’s tracking point.',
  'equipment-mismatch': 'Equipment does not match the model.',
  'load-required': 'The load must be known.',
  'intent-required': 'Needs maximal intended concentric speed; tempo-controlled sets are excluded.',
  'synthetic': 'Demonstration data is never used.',
  'no-valid-reps': 'No valid repetition speeds.',
  'version-mismatch': 'Measured with a different algorithm version than the personal calibration.',
  'prohibited': 'ARETE does not predict this.',
  'review-required': 'One set changes this profile a lot on its own: check it before the profile is used.',
};
export const reason = (code, detail = null) => ({ code, message: REASONS[code] || code, ...(detail ? { detail } : {}) });

/**
 * Does this set meet a model's measurement requirements (model.inputs)? → reasons ([] = eligible).
 * opts.relaxQuality: accept sets the tracker didn't accept as a whole (within-set calculations only).
 */
export function checkMeasurement(set, inputs = {}, { relaxQuality = false } = {}) {
  const out = [];
  if (!set) return [reason('no-valid-reps')];
  if (set.synthetic) out.push(reason('synthetic'));
  if (!set.exercise.registryId) out.push(reason('unsupported-exercise', 'Not in the exercise tracking registry.'));
  else if (inputs.exercise && set.exercise.registryId !== inputs.exercise) out.push(reason('unsupported-exercise', `The model was derived for ${inputs.exercise} only.`));
  if (inputs.units && !inputs.units.includes(set.units)) out.push(reason('unit-mismatch', `Needs ${inputs.units.join(' or ')}; this set is ${set.units ?? 'unscaled'}.`));
  if (inputs.metric && set.metric !== inputs.metric) out.push(reason('metric-mismatch', `Needs ${inputs.metric}; this set has ${set.metric ?? 'none'}.`));
  if (inputs.quantities && !inputs.quantities.includes(set.quantity)) out.push(reason('quantity-mismatch', `Needs ${inputs.quantities.join(', ')}; this exercise is ${set.quantity ?? 'unknown'}.`));
  if (set.point.matches === false) out.push(reason('point-mismatch'));
  if (inputs.equipment && set.equipmentKey && !set.equipmentKey.includes(inputs.equipment)) out.push(reason('equipment-mismatch'));
  if (inputs.load && set.loadKg == null) out.push(reason('load-required'));
  if (inputs.maximalIntent && (!set.intent.maximal || set.intent.controlledTempo)) out.push(reason('intent-required'));
  if (inputs.referenceValidated && !set.scale.referenceValidated) out.push(reason('not-validated', 'ARETE’s speed for this setup has not been checked against a reference device.'));
  if (!relaxQuality) {
    if (!set.quality.accepted) out.push(reason('insufficient-quality', 'The tracker did not accept this set as a whole.'));
    if (set.quality.class === 'rejected' || set.quality.class === 'unsupported') out.push(reason('insufficient-quality', `Set speed quality: ${set.quality.class}.`));
  }
  if (!set.reps.some((r) => r.valid)) out.push(reason('no-valid-reps'));
  return out;
}

/** Is the model allowed to show a personal result to this user at all? → reasons ([] = allowed). */
export function checkModelState(model, { experimental = false } = {}) {
  if (!model) return [reason('unsupported-model')];
  if (model.status === 'unsupported') return [reason('unsupported-model')];
  if (model.status === 'research-candidate' || model.consumer === false) return [reason('research-only')];
  if (model.flag === 'experimental' && model.status !== 'release-eligible' && !experimental) return [reason('experimental-off')];
  return [];
}

/** Value inside the calibrated domain [lo, hi]? → reasons. */
export function checkDomain(value, range, what = 'value') {
  if (!Array.isArray(range) || !Number.isFinite(value)) return [reason('outside-calibration', `No calibrated range for the ${what}.`)];
  const [lo, hi] = range;
  return value >= lo - 1e-9 && value <= hi + 1e-9 ? [] : [reason('outside-calibration', `The ${what} (${+value.toFixed(3)}) is outside the calibrated ${+lo.toFixed(3)}–${+hi.toFixed(3)}.`)];
}

/** The set was measured the way the personal calibration was (same comparability key). */
export function checkCompatibility(set, calibrationKey) {
  const key = comparabilityKey(set);
  if (!key || !calibrationKey) return [reason('personal-calibration-required')];
  if (key === calibrationKey) return [];
  const a = JSON.parse(key), b = JSON.parse(calibrationKey);
  return [a[9] !== b[9] ? reason('version-mismatch') : reason('outside-calibration', 'Exercise, equipment, measured point, lens or scale differ from the calibration.')];
}

/** The user's experimental setting (default off). */
export function experimentalEnabled(storage = globalThis.localStorage) {
  try { return storage?.getItem(EXPERIMENTAL_FLAG) === '1'; } catch { return false; }
}
