// The developer overlay's points (curl-lab ?diag): the exercise's registry profile drawn on the body, so it is
// plain whether Arete is measuring the intended point (the VBT 2.0 brief, §25):
//   green  the point the speed is measured at        blue    points that recognise the movement
//   orange the body's reference points               red     any of them missing or too faint to use
// Pure: landmarks in, points out (image fractions, as the pose model gives them); the page draws them. On the
// plate lifts the measured point is the plate itself (the page draws the plate, its centre and its path).
import { POINTS } from '../data/trackingRegistry.js';

export const DIAG_COLORS = { primary: '#34C759', secondary: '#0A84FF', reference: '#FF9F0A', missing: '#FF3B30' };

/**
 * Where a registry point is in one frame: [{ key, side, x, y, vis, ok }], one per point drawn.
 *   side, angle: each landmark (per side)          mid: one point between both sides
 *   derive: per side, `along` the way from its first landmark to its second (the shin pad near the ankle),
 *           else the middle of its landmarks; with `extra` landmarks (the head: ears and nose), one point.
 * A built point is as sure as its least visible landmark, and missing when any of them is.
 */
function resolve(name, sides, pose, minVis) {
  const p = POINTS[name];
  if (!p || p.kind === 'equipment') return [];
  const lm = (id) => {
    const q = pose && pose[id], has = !!q && Number.isFinite(q.x) && Number.isFinite(q.y);
    return { x: has ? q.x : null, y: has ? q.y : null, vis: q ? q.visibility ?? 1 : null, has };
  };
  const built = (key, side, ids, along = null) => {
    const qs = ids.map(lm), vis = qs.some((q) => q.vis === null) ? null : Math.min(...qs.map((q) => q.vis));
    if (!qs.length || qs.some((q) => !q.has)) return { key, side, x: null, y: null, vis, ok: false };
    const [x, y] = along !== null && qs.length === 2
      ? [qs[0].x + along * (qs[1].x - qs[0].x), qs[0].y + along * (qs[1].y - qs[0].y)]
      : [qs.reduce((a, q) => a + q.x, 0) / qs.length, qs.reduce((a, q) => a + q.y, 0) / qs.length];
    return { key, side, x, y, vis, ok: vis >= minVis };
  };
  if (p.kind === 'mid' || p.extra) return [built(name, null, [...(p.L || []), ...(p.R || []), ...(p.extra || [])])];
  if (p.kind === 'derive') return sides.filter((s) => p[s]?.length).map((s) => built(`${name}:${s}`, s, p[s], Number.isFinite(p.along) ? p.along : null));
  return sides.flatMap((s) => (p[s] || []).map((id) => { const q = lm(id); return { key: id, side: s, x: q.x, y: q.y, vis: q.vis, ok: q.has && q.vis >= minVis }; }));
}

/**
 * profile: a registry profile (trackingProfile.js profileFor) or fallbackProfile(); pose: 33 landmarks
 * ({ x, y, visibility }). sides: which sides to draw ('L', 'R' or both).
 * → [{ id, name, side, role, ok, x, y, vis, color }] (id: the landmark's index, or name:side for a built point)
 * A point with two roles is drawn once, as the more important (primary, then secondary, then reference).
 */
export function diagPoints(profile, pose, { minVis = 0.5, sides = ['L', 'R'] } = {}) {
  if (!profile) return [];
  const out = [], seen = new Set();
  const add = (role, name) => {
    for (const q of resolve(name, sides, pose, minVis)) {
      if (seen.has(q.key)) continue;
      seen.add(q.key);
      out.push({ id: q.key, name, side: q.side, role, ok: q.ok, x: q.x, y: q.y, vis: q.vis, color: q.ok ? DIAG_COLORS[role] : DIAG_COLORS.missing });
    }
  };
  add('primary', profile.primary);
  for (const n of profile.secondary || []) add('secondary', n);
  for (const n of profile.reference || []) add('reference', n);
  return out;
}

/** How sure the tracker is of the measured point: the mean visibility of its landmarks (null: none, or equipment). */
export function primaryConfidence(points) {
  const v = points.filter((p) => p.role === 'primary' && Number.isFinite(p.vis)).map((p) => p.vis);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// Without a registry profile (the camera page opened directly, not from the logger), the lift tracker's own
// measured end and the joints its limb moves about.
const LIMB_ROLES = {
  arm: [['shoulder', 'elbow'], ['hip', 'head']],
  leg: [['hip', 'knee'], ['shoulder', 'heel']],
  hip: [['shoulder', 'knee'], ['ankle']],
  body: [['hip', 'knee'], ['ankle', 'head']],
};
/** A stand-in profile from a lift tracker's definition ({ end, limb }), marked `fallback`. */
export function fallbackProfile({ end, limb } = {}) {
  const primary = ({ hips: 'hip', shoulders: 'shoulder' })[end] || end; // the lift trackers name some ends in the plural
  if (!primary || !POINTS[primary]) return null;
  const [secondary, reference] = LIMB_ROLES[limb] || [[], []];
  return { id: null, primary, primaryLabel: POINTS[primary].label, secondary: secondary.filter((n) => n !== primary), reference: reference.filter((n) => n !== primary), fallback: true };
}

/** The signed speed of a path over its last `secs` (units per second × scale): the overlay's "speed now". */
export function speedNow(trace, { secs = 0.2, scale = 1 } = {}) {
  if (!trace || trace.length < 2) return null;
  const last = trace[trace.length - 1];
  let first = null;
  for (let i = trace.length - 2; i >= 0; i--) { const q = trace[i]; if (!Number.isFinite(q.y)) break; first = q; if (last.t - q.t >= secs) break; }
  if (!first || !Number.isFinite(last.y) || !(last.t > first.t)) return null;
  return ((last.y - first.y) / (last.t - first.t)) * scale;
}
