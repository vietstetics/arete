// Resolves an exercise to its tracking profile before recording (TrackingProfileResolver), and reads the
// profile's measurement point from a pose frame (MeasurementPointResolver).
//
// Rules this file enforces (docs/exercise-tracking-registry.md):
// - The exercise decides the point. No "whichever landmark moves most".
// - A profile with variants (barbell or dumbbells, pads or grips, which machine part moves) is not ready
//   to record until a variant is chosen: `ready` is false and `ask` says what to choose.
// - A point that can't be seen well enough is reported missing (null with a reason). It is never swapped
//   for another body part, the other side, or a different plate.
// - Independent limbs are read separately; a midpoint exists only where the profile says the two sides are
//   one rigid implement (or the body moving as one).

import { REGISTRY, REGISTRY_VERSION, TEMPLATES, POINTS, ANGLES, QUANTITIES, slug } from '../data/trackingRegistry.js';

const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const BY_KEY = new Map();
for (const p of REGISTRY) {
  BY_KEY.set(norm(p.name), p);
  BY_KEY.set(norm(p.id), p);
  for (const a of p.aliases) if (!BY_KEY.has(norm(a))) BY_KEY.set(norm(a), p);
}

/** The registry entry for an exercise name / id / { name } (exact name or alias match), or null. */
export function registryEntry(exercise) {
  const name = typeof exercise === 'string' ? exercise : exercise?.name || exercise?.id;
  return BY_KEY.get(norm(name)) || null;
}

const MIN_VIS = 0.55; // the camera pages' own threshold for "seen" (curl-lab MIN_VIS)

/**
 * Full profile for recording. options.variant: a variant id (required when the entry has variants, unless
 * options.useDefault is true, e.g. for reports). options.side: 'L' | 'R' for unilateral exercises.
 */
export function profileFor(exercise, { variant = null, side = null, useDefault = false } = {}) {
  const entry = registryEntry(exercise);
  if (!entry) return null;
  const chosen = entry.variants ? entry.variants.find((v) => v.id === variant) || (useDefault ? entry.variants[0] : null) : null;
  const templateId = chosen?.template || entry.template;
  const tpl = TEMPLATES[templateId];
  const primary = chosen?.primary || entry.primary;
  const mode = chosen?.mode || entry.mode;
  const quantity = chosen?.quantity || entry.quantity || (mode === 'angular' ? 'angular-velocity' : mode === 'isometric' ? 'hold' : mode === 'unsupported' ? tpl.quantity : tpl.quantity);
  const equipment = mode === 'equipment';
  const needsVariant = !!entry.variants && !chosen;
  const needsSide = mode === 'unilateral' && side !== 'L' && side !== 'R';
  const point = POINTS[primary];
  const linked = mode === 'linked' || equipment;
  return {
    id: entry.id, name: entry.name, group: entry.group, aliases: entry.aliases, version: REGISTRY_VERSION, profileKey: `${entry.id}${chosen ? '/' + chosen.id : ''}@${REGISTRY_VERSION}`,
    variant: chosen ? chosen.id : null, variants: entry.variants ? entry.variants.map(({ id, label }) => ({ id, label })) : null,
    template: templateId, mode, sbd: entry.sbd && equipment,
    // Measurement
    primary, primaryLabel: point.label, primaryLandmarks: { L: point.L || [], R: point.R || [] }, needsHandModel: !!point.hand,
    tracking: equipment ? 'equipment' : mode === 'isometric' ? 'isometric' : mode === 'unsupported' ? 'none' : 'pose',
    secondary: tpl.secondary, reference: tpl.reference, phaseAngle: tpl.phaseAngle, phaseAngleJoints: ANGLES[tpl.phaseAngle] || null,
    concentric: tpl.concentric, eccentric: tpl.eccentric, concentricAngle: tpl.concentricAngle,
    quantity, unit: QUANTITIES[quantity].unit, axis: quantity === 'vertical-bar-velocity' ? 'vertical' : tpl.axis,
    // Limbs and reps
    laterality: mode === 'unilateral' ? 'unilateral' : linked || point.kind === 'mid' ? 'bilateral-linked' : point.kind === 'side' || point.kind === 'derive' ? 'bilateral-independent' : 'bilateral-linked',
    side: mode === 'unilateral' ? side : null,
    repCount: mode === 'independent' ? 'per-side' : mode === 'unilateral' ? 'active-side' : mode === 'isometric' ? 'holds' : 'bilateral',
    start: chosen?.start || entry.start || tpl.start, orientations: tpl.orientations,
    // Camera and calibration
    cameraPlane: tpl.plane,
    calibration: equipment ? 'plate-diameter (user-confirmed)' : quantity === 'angular-velocity' || quantity === 'hold' ? 'none (angles need no scale)' : 'body-scale (height) until a physical reference is set',
    rom: mode === 'isometric' ? 'hold position' : 'rep 1 sets the range; later reliable reps may widen it, fatigue never shrinks it',
    minVisibility: MIN_VIS,
    supported: mode !== 'unsupported',
    ready: mode !== 'unsupported' && !needsVariant && !needsSide,
    ask: needsVariant ? `Choose how you do ${entry.name}: ${entry.variants.map((v) => v.label).join(' or ')}` : needsSide ? 'Choose the working side' : null,
    note: entry.note, validation: entry.validation,
  };
}

const vis = (p) => (p ? p.visibility ?? p.presence ?? 1 : 0);

/**
 * The profile's measurement point on one side ('L' | 'R') or, for a midpoint, both together.
 * pose: an array of landmarks ({ x, y, z?, visibility? }), MediaPipe order.
 * Returns { x, y, z, conf, landmarks } or { missing: reason }: never another point in its place.
 */
export function measurePoint(profile, pose, side = null) {
  const def = POINTS[profile.primary];
  if (!def || def.kind === 'equipment') return { missing: 'equipment target: read by the plate / machine tracker, not the pose' };
  if (def.kind === 'angle') return { missing: 'angular profile: use the angle, not a point' };
  const pick = (ids) => ids.map((i) => pose?.[i]);
  const avg = (pts) => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length, z: pts.reduce((a, p) => a + (p.z || 0), 0) / pts.length });
  const check = (pts, ids) => {
    const low = pts.findIndex((p) => vis(p) < MIN_VIS);
    return low >= 0 ? { missing: `landmark ${ids[low]} not seen clearly (visibility ${vis(pts[low]).toFixed(2)} < ${MIN_VIS})` } : null;
  };
  if (def.kind === 'mid') {
    const ids = [...def.L, ...def.R], pts = pick(ids);
    const bad = check(pts, ids); if (bad) return bad;
    return { ...avg(pts), conf: Math.min(...pts.map(vis)), landmarks: ids };
  }
  if (side !== 'L' && side !== 'R') return { missing: 'side not chosen: each limb is measured on its own' };
  const ids = def[side], pts = pick(ids);
  const bad = check(pts, ids); if (bad) return bad;
  if (def.kind === 'derive' && Number.isFinite(def.along) && pts.length === 2) {
    const [a, b] = pts, k = def.along;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: (a.z || 0) + ((b.z || 0) - (a.z || 0)) * k, conf: Math.min(vis(a), vis(b)), landmarks: ids };
  }
  return { ...avg(pts), conf: Math.min(...pts.map(vis)), landmarks: ids };
}

/**
 * One standardised observation handed to the velocity engine (section 10 of the VBT 2.0 spec).
 * image: { x, y } in pixels; physical: { x, y, z } in metres when calibrated, else null (never pixels as metres).
 */
export function observation(profile, { t, side = null, image = null, physical = null, conf = null, phase = null, calibrated = false, valid = true, why = '' }) {
  return {
    t, profile: profile.profileKey, mode: profile.mode, target: profile.primary, side,
    image, physical: calibrated ? physical : null, coords: calibrated ? 'scene-metres' : 'image-pixels',
    quantity: profile.quantity, unit: calibrated || profile.unit !== 'm/s' ? profile.unit : 'px/s',
    conf, phase, calibration: calibrated ? 'calibrated' : 'uncalibrated', valid, why,
  };
}

export { REGISTRY, REGISTRY_VERSION, slug };
