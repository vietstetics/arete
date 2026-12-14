import { QC } from './measurementQuality.js';

export const PUSHDOWN_PROFILE = 'TPU-1214-straight-bar-side-30kg-v1';

// TPU-1214-2 gave a mean stack / hand speed ratio of 0.4995.
// Specific to this station and the elbow-based wrist estimate.
export function pushdownStackSpeed(handMps, { result, view, estimate, mode, heightCm, loadKg, fps }) {
  // Low-rate live replays systematically underestimated fast pushdowns.
  if (!Number.isFinite(fps) || fps < QC.goodFps) return null;
  if (result !== 'counted' || estimate || mode !== 'joints' || heightCm !== 167 || loadKg !== 30 ||
      !Number.isFinite(view) || view < QC.minView || !Number.isFinite(handMps) ||
      handMps < QC.minMps || handMps > QC.maxMps) return null;
  return Math.round(handMps * 0.5 * 1000) / 1000;
}
