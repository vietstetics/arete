// Coverage: for each exercise, what the registry says to measure vs what the camera measures today.
// Used by `npm run validation:exercise-coverage` and the registry tests. Pure (no files, no DOM).

import { profileFor } from './trackingProfile.js';
import { trackerModeFor } from './workout.js';
import { isoModeFor } from '../../isometric/services/isometric.js';
import { LIFTS } from '../../standard/services/liftTrackers.js';

// curl-lab's height modes: bar speed from the plate when the plate is found (PLATE_ON), else the body.
const HEIGHT_MODES = { squat: 'plate', bench: 'plate', deadlift: 'plate' };
// liftTrackers.js `end` (the point whose speed each lift tracker measures) in registry point names.
const END_POINT = { wrist: 'wrist', elbow: 'elbow', ankle: 'ankle', heel: 'heel', knee: 'knee', shoulder: 'shoulderMid', shoulders: 'shoulderMid', hips: 'hipMid' };
// Points that are the same physical target for this comparison (a midpoint of two wrists is the wrists;
// the shin pad contact is read near the ankle).
const SAME = { wristMid: 'wrist', shinContact: 'ankle', forearmContact: 'elbow' };
const same = (a, b) => a === b || SAME[a] === b || SAME[b] === a || (SAME[a] && SAME[a] === SAME[b]);

/** Current camera behaviour for an exercise name: { page, mode, point } (point in registry names). */
export function currentCamera(name) {
  if (isoModeFor({ name })) return { page: 'isometric.html', mode: isoModeFor({ name }), point: 'hold' };
  const mode = trackerModeFor({ name });
  if (!mode) return { page: null, mode: null, point: null };
  if (HEIGHT_MODES[mode]) return { page: 'curl-lab.html', mode, point: HEIGHT_MODES[mode] };
  const lift = mode === 'lateral' ? 'lateralRaise' : mode;
  return { page: 'curl-lab.html', mode, point: END_POINT[LIFTS[lift]?.end] || null };
}

/**
 * One row per exercise name: status is
 *   'matches'          the camera already measures the registry's point (default variant)
 *   'different-point'  the camera has a setup but measures another point: must change
 *   'no-camera'        no camera setup yet
 *   'isometric'        handled by the isometric page (hold time and angle)
 *   'unsupported'      the registry says no velocity (e.g. carries)
 *   'no-profile'       missing from the registry (a test failure)
 */
export function coverageRows(names) {
  return names.map((name) => {
    const p = profileFor(name, { useDefault: true });
    const cam = currentCamera(name);
    if (!p) return { name, status: 'no-profile', cam };
    const base = { name, id: p.id, group: p.group, mode: p.mode, primary: p.primary, quantity: p.quantity, variants: p.variants?.length || 0, sbd: p.sbd, cam };
    if (!p.supported) return { ...base, status: 'unsupported' };
    if (p.mode === 'isometric') return { ...base, status: cam.page === 'isometric.html' ? 'isometric' : 'no-camera' };
    if (!cam.page) return { ...base, status: 'no-camera' };
    if (cam.page === 'isometric.html') return { ...base, status: 'different-point' };
    return { ...base, status: same(p.primary, cam.point) ? 'matches' : 'different-point' };
  });
}

export function coverageSummary(rows) {
  const by = {};
  for (const r of rows) by[r.status] = (by[r.status] || 0) + 1;
  return by;
}

/**
 * What a saved set record says about its measurement target, so every Validation Lab pair carries it:
 * the registry's profile and target, and the point the camera actually measured (they differ until the
 * camera follows the registry for that exercise). null for exercises outside the registry.
 */
export function recordProfile(name, { measured = null } = {}) {
  const p = profileFor(name, { useDefault: false });
  if (!p) return null;
  const cam = currentCamera(name);
  const point = measured || cam.point;
  const def = profileFor(name, { useDefault: true });
  return { id: p.id, version: p.version, variant: p.variant, variantChosen: !p.variants || !!p.variant, mode: def.mode, target: def.primary, quantity: def.quantity, unit: def.unit, measured: point, matches: !!point && same(def.primary, point) };
}
