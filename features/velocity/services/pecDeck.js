import { QC } from './measurementQuality.js';

// PDF-1214 front-view pec deck, grips, 30 kg. The fly tracker measures
// change in wrist separation in shoulder widths. Map that native rate
// directly to weight stack m/s, independent of the height setting.
// Mean of Vitruve / native rate on PDF-1214-1, rounded to 0.001 m.
// Keep this separate from wrist m/s, which is used for training history.
export const FLY_PROFILE = 'PDF-1214-front-30kg-v1';
export function flyVbtSpeed(rate, { loadKg, view, estimate, result }) {
  if (loadKg !== 30 || result !== 'counted' || estimate || !Number.isFinite(view) || view < QC.minView ||
      !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(rate * 0.075 * 1000) / 1000;
}
