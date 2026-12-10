// Estimated RPE equivalent (spec §30): an eligible RIR prediction converted through the resistance-training RIR-based
// RPE scale (Zourdos 2016; Helms 2016 Table 1, data/rpeScale.js). Never "measured RPE"; the lifter's own reported RPE
// is a separate value that this module never reads or changes.
//   RIR 0–3 → RPE 10–7 (10 − RIR, the upper part of the scale only); RIR 4–6 → the 5–6 band; past 6 RIR the scale has
//   no repetition anchor, so no equivalent is given. A RIR interval is widened outward to whole repetitions first.
import { RPE_SCALE, MAX_ANCHORED_RIR } from '../data/rpeScale.js';
import { reason } from './eligibility.js';
import { modelById } from '../data/models.js';

const MODEL = modelById('rpe-equivalent');
const finite = Number.isFinite;
export const RPE_LABEL = 'Estimated RPE equivalent';

/** The scale row anchoring a whole number of repetitions in reserve (0–6), or null. */
export function scaleRowForRir(rir) {
  if (!Number.isInteger(rir) || rir < 0 || rir > MAX_ANCHORED_RIR) return null;
  return RPE_SCALE.find((row) => row.rir && rir >= row.rir[0] && rir <= row.rir[1]) || null;
}

/**
 * rir: a RIR prediction { status, value, lower, upper }. → { status, label, lower, upper, central, ... } where lower/upper
 * are RPE values from the scale and central is a single RPE only where the scale has one (RIR 0–3).
 */
export function rpeEquivalent(rir) {
  const base = { type: 'rpe-equivalent', label: RPE_LABEL, category: MODEL.category, modelId: MODEL.id, modelVersion: MODEL.version, evidence: MODEL.evidence,
    limitations: [...MODEL.limitations], from: rir ? { modelId: rir.modelId ?? null, value: rir.value ?? null, lower: rir.lower ?? null, upper: rir.upper ?? null } : null };
  const none = (reasons) => ({ ...base, status: 'unavailable', lower: null, upper: null, central: null, reasons });
  if (rir?.status !== 'available') return none(rir?.reasons?.length ? rir.reasons : [reason('personal-calibration-required', 'No eligible RIR prediction to convert.')]);
  if (!finite(rir.lower) || !finite(rir.upper) || !finite(rir.value) || rir.upper < rir.lower) return none([reason('insufficient-history', 'The RIR prediction has no range to convert.')]);
  const lo = Math.max(0, Math.floor(rir.lower)), hi = Math.ceil(rir.upper);
  if (hi < 0) return none([reason('outside-calibration', 'The RIR range is below zero: the model does not describe this repetition.')]);
  if (hi > MAX_ANCHORED_RIR) return none([reason('outside-calibration', `The RIR range reaches ${hi}; the RPE scale anchors repetitions in reserve only up to ${MAX_ANCHORED_RIR}.`)]);
  const top = scaleRowForRir(lo), bottom = scaleRowForRir(hi);
  const lower = bottom.rpe[0], upper = top.rpe[1];
  const c = Math.round(rir.value), centralRow = c >= 0 && c <= 3 ? scaleRowForRir(c) : null;
  return { ...base, status: 'available', lower, upper, central: centralRow ? centralRow.rpe[0] : null, rirRange: [lo, hi], reasons: [], gates: [...(rir.gates ?? [])],
    explanation: `${RPE_LABEL}: ${lower === upper ? lower : `${lower}–${upper}`}, converted from an estimated ${lo}–${hi} repetitions in reserve on the RIR-based RPE scale. Not a measured RPE; your own RPE is kept separately.` };
}
