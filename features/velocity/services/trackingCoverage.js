// Coverage: for each exercise (and each of its variants), what the registry says to measure vs what the
// camera plan measures. Used by `npm run validation:exercise-coverage` and the tests. Pure.

import { profileFor, registryEntry } from './trackingProfile.js';
import { cameraPlanFor, samePoint } from './cameraPlan.js';

/**
 * One row per exercise and variant. status:
 *   'speed'       the camera measures the registry's point: reps and speed
 *   'reps-only'   a camera setup counts reps but measures another point: speed off
 *   'no-camera'   no camera setup yet
 *   'isometric'   the isometric page (hold time and angle)
 *   'unsupported' no velocity by definition (e.g. carries)
 *   'no-profile'  missing from the registry (a test failure)
 */
export function coverageRows(names) {
  const rows = [];
  for (const name of names) {
    const entry = registryEntry(name);
    if (!entry) { rows.push({ name, status: 'no-profile' }); continue; }
    for (const v of entry.variants || [null]) {
      const plan = cameraPlanFor(name, { variant: v?.id ?? null });
      const p = plan.profile;
      const status = plan.page === 'isometric.html' ? 'isometric' : !p.supported ? 'unsupported' : !plan.page ? 'no-camera' : plan.speed ? 'speed' : 'reps-only';
      rows.push({ name, variant: v?.id ?? null, variantLabel: v?.label ?? null, id: p.id, group: p.group, mode: p.mode, target: p.primary, quantity: p.quantity, sbd: p.sbd, ex: plan.ex, measured: plan.measured, status, why: plan.why });
    }
  }
  return rows;
}

export function coverageSummary(rows) {
  const by = {};
  for (const r of rows) by[r.status] = (by[r.status] || 0) + 1;
  return by;
}

/**
 * What a saved set record says about its measurement target, so every Validation Lab pair carries it:
 * the registry's profile (and variant) and target, and the point the camera actually measured.
 * matches: false when they differ (plate lost, or a setup that reads another point). null outside the registry.
 */
export function recordProfile(name, { variant = null, measured = null } = {}) {
  const p = profileFor(name, { variant, useDefault: true });
  if (!p) return null;
  const point = measured || cameraPlanFor(name, { variant: p.variant })?.measured || null;
  return { id: p.id, version: p.version, variant: p.variant, variantChosen: !p.variants || p.variant === variant, mode: p.mode, target: p.primary, quantity: p.quantity, unit: p.unit, measured: point, matches: samePoint(p.primary, point) };
}
