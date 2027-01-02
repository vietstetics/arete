// A machine set measured from the camera: the tracked patch (features/velocity/services/vision/patchTracker.js)
// turned into metres along the line the load moves on, then into reps with Arete's own bar maths
// (barMetrics, features/velocity/services/bar3d.js), the same as the barbell plate.
//
// Scale and direction come from two taps on the first frame: the part that moves (tap 1) and a point a
// measured distance away along the line it moves on (tap 2), e.g. the top plate and the bottom of the stack.
// A long reference keeps the tap error small (3 px on 600 px is 0.5%).

import { barMetrics } from './bar3d.js';

/** Small-travel machines (stack moves a few cm) get a smaller minimum lift. */
export const MIN_ROM = { default: 0.05, small: 0.02 };
const SMALL = /calf|shrug|wrist|supination|pronation|finger|tibialis|abduction|adduction|crunch/;
export const minRomFor = (exerciseId = '') => SMALL.test(exerciseId) ? MIN_ROM.small : MIN_ROM.default;

/**
 * Scale and axis from the two taps. p1: the moving part, p2: the reference point, distanceM: between them.
 * direction: 'away' (lifting moves the part away from p2, e.g. a stack rising off its base) or 'toward'.
 * Returns { mPerPx, ux, uy, sign } or null if the taps are unusable.
 */
export function calibrate(p1, p2, distanceM, direction = 'away') {
  const dx = p1.x - p2.x, dy = p1.y - p2.y, d = Math.hypot(dx, dy);
  if (!(d >= 40) || !(distanceM > 0.05 && distanceM < 5)) return null;
  return { mPerPx: distanceM / d, ux: dx / d, uy: dy / d, sign: direction === 'toward' ? -1 : 1, refPx: d };
}

// Follow a small area of the moving plate. A fixed fraction of the image can
// include more stationary rail than plate when a wider lens shrinks the load.
// Use the two taps to limit the footprint to about 6 cm, with enough samples
// for matching and the existing upper bound on work per frame.
export function machinePatchSize(frameW, cal) {
  const side = Math.min(frameW * 0.06, 0.06 / cal.mPerPx);
  return Math.max(15, Math.min(61, Math.round(side) | 1));
}

/** The track (pixels) as heights in metres along the axis, from the first good frame; lost frames are NaN. */
export function heightsFrom(track, cal) {
  const first = track.find((f) => f.ok);
  if (!first || !cal) return [];
  return track.map((f) => ({ t: f.t, y: f.ok ? cal.sign * cal.mPerPx * ((f.x - first.x) * cal.ux + (f.y - first.y) * cal.uy) : NaN }));
}

/**
 * The set: reps with mean concentric velocity (m/s), distance (m) and duration (s), plus how well it was seen.
 * opts: { minRom, motionMoved }
 */
export function measureMachineSet(track, cal, { minRom = MIN_ROM.default, motionMoved = false } = {}) {
  const samples = heightsFrom(track, cal);
  const seen = samples.filter((s) => Number.isFinite(s.y)).length;
  const flags = [];
  if (!cal) flags.push('noCalibration');
  if (samples.length && seen / samples.length < 0.8) flags.push('lostOften');
  if (motionMoved) flags.push('phoneMoved');
  const dts = samples.slice(1).map((s, i) => s.t - samples[i].t).filter((d) => d > 0).sort((a, b) => a - b);
  const fps = dts.length ? 1 / dts[dts.length >> 1] : null;
  if (fps && fps < 24) flags.push('lowFps');
  if (seen < 10) return { samples, reps: [], fps, flags };
  const { reps } = barMetrics(samples, { minRom });
  return { samples, reps, fps, flags };
}

export const FLAG_TEXT = {
  noCalibration: 'Tap the moving part and a measured point first',
  lostOften: 'The camera lost the plate for part of the set: better light, or tap a part with more detail',
  phoneMoved: 'The phone moved, so speeds can’t be trusted. Prop it up',
  lowFps: 'The camera ran slowly: speeds are less exact',
};
