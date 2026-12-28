// Point-path speed (VBT 2.0 stage 4): the speed of the exercise's own measurement point (from the
// tracking registry), taken from that point's tracked path, not from a joint angle × an average lever.
//
// Coordinates: the pose model's world landmarks (metres at the model's own body scale, centred on the
// hips). Hip-centred coordinates can't show the body moving through the room, so every point is measured
// RELATIVE TO A FIXED ANCHOR: the joint it turns about for limb movements (wrist from the shoulder, ankle
// from the hip), or what stays put for whole-body movements (shoulders from the feet on a squat or hack
// squat, from the hands on a pull-up or dip). A difference of two world landmarks is a real length, which
// the hip-centring cancels out.
//
// Scale: the model's metres assume an average body. With the lifter's height, lengths are rescaled by
// their torso (0.288 of height, the same Drillis & Contini share the rest of the app uses) over the
// model's median torso in the set. Without a height the numbers are kept in model metres and say so.
//
// Kept alongside the existing speed (a separate measurement, 'point-path-v1'), never in its place, until
// Vitruve pairs show which agrees better (Validation Lab, scripts/vbt-batch.mjs).

import { POINTS } from '../data/trackingRegistry.js';

export const POINT_PATH_VERSION = 'point-path-v1';
const TORSO_SHARE = 0.288;
const MIN_VIS = 0.5;

// Anchor for each template's body points. Arm points turn about the shoulder, leg points about the hip;
// whole-body movements are measured from what doesn't move.
const BODY_ANCHOR = {
  bodyweightPull: 'wrist', bodyweightPress: 'wrist', squat: 'ankle', barbellSquat: 'ankle', legPress: 'ankle', hinge: 'ankle',
  barbellHinge: 'ankle', trunkExtension: 'ankle', hipExtension: 'ankle', kneeFlexion: 'ankle', trunkFlexion: 'hip', pelvicCurl: 'shoulder',
  scapularElevation: 'hip', plantarFlexion: 'forefoot', antiRotation: 'shoulder',
};
const ARM = new Set(['wrist', 'wristMid', 'elbow', 'forearmContact', 'handCentre', 'fingers']);
const LEG = new Set(['ankle', 'shinContact', 'knee']);

/** The anchor point for a profile's measurement point (registry point name). */
export function anchorFor(profile) {
  const p = profile.primary;
  if (p === 'heel' || p === 'forefoot') return p === 'heel' ? 'forefoot' : 'heel';
  if (ARM.has(p)) return 'shoulder';
  // Leg press with the footplate moving: the ankle from the (fixed) hip; seat moving: the hip from the feet.
  if (LEG.has(p)) return profile.template === 'pelvicCurl' ? 'shoulder' : 'hip';
  return BODY_ANCHOR[profile.template] || 'ankle';
}

const v3 = (q) => (q ? [q.x, q.y, q.z || 0] : null);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

/** A point (registry name) on one side ('L' | 'R') or, for midpoints / 'mid', both sides averaged. */
function pointOf(name, side, pose, world) {
  const def = POINTS[name];
  if (!def || !def.L) return null;
  const ids = side === 'M' ? [...def.L, ...def.R] : def[side];
  const vis = ids.map((i) => pose?.[i]?.visibility ?? 1);
  if (Math.min(...vis) < MIN_VIS) return null;
  const pts = ids.map((i) => v3(world?.[i]));
  if (pts.some((q) => !q)) return null;
  if (def.kind === 'derive' && Number.isFinite(def.along) && pts.length === 2 && side !== 'M') { const [a, b] = pts; return a.map((x, k) => x + (b[k] - x) * def.along); }
  return pts.reduce((s, q) => s.map((x, k) => x + q[k]), [0, 0, 0]).map((x) => x / pts.length);
}

/**
 * Follows a profile's point through a set. push(t, pose, world) per frame (the lifter the rep counter
 * follows: image landmarks for visibility, world landmarks for position). rep(t0, t1, side) → speed of the
 * point over the concentric window [t0, t1] (the same window the existing speed uses).
 */
export function createPointPath(profile, { traceSecs = 120 } = {}) {
  const anchor = anchorFor(profile);
  const mid = POINTS[profile.primary]?.kind === 'mid';
  const frames = [];
  const torsos = [];
  return {
    anchor, method: POINT_PATH_VERSION,
    push(t, pose, world) {
      if (!pose || !world || world.length < 33) { frames.push({ t, L: null, R: null, M: null }); return; }
      const rel = (s) => {
        const p = pointOf(profile.primary, s, pose, world);
        const a = pointOf(anchor, s, pose, world);
        return p && a ? sub(p, a) : null;
      };
      frames.push(mid ? { t, M: rel('M'), L: null, R: null } : { t, L: rel('L'), R: rel('R'), M: null });
      const sh = pointOf('shoulderMid', 'M', pose, world), hp = pointOf('hipMid', 'M', pose, world);
      if (sh && hp) torsos.push(len(sub(sh, hp)));
      while (frames.length > 2 && t - frames[0].t > traceSecs) frames.shift();
      if (torsos.length > 600) torsos.splice(0, torsos.length - 600);
    },
    /** Scale from model metres to the lifter's: their torso (0.288 × height) over the model's median torso. */
    scale(heightCm, torsoCm) {
      if (!(heightCm > 0) || torsos.length < 10) return null;
      const s = [...torsos].sort((a, b) => a - b), m = s[s.length >> 1];
      const length = Number.isFinite(torsoCm) && torsoCm>0 ? torsoCm : TORSO_SHARE * heightCm;
      return m > 0 ? length / 100 / m : null;
    },
    rep(t0, t1, side = null, { heightCm = null, torsoCm } = {}) {
      return pointSpeed(frames, t0, t1, mid ? 'M' : side === 'R' ? 'R' : side === 'L' ? 'L' : null, profile, this.scale(heightCm,torsoCm));
    },
    frames,
  };
}

/**
 * Speed of the point over [t0, t1] from frames { t, L, R, M } (relative positions, model metres).
 * side null (a two-sided lift read as one): both sides measured and averaged after, each on its own path.
 * Returns { mcv, peak, path, disp, dur, n, quantity, scaled, method } or { missing: why }.
 */
export function pointSpeed(frames, t0, t1, side, profile, scale = null) {
  if (!(t1 > t0)) return { missing: 'no concentric window' };
  const q = profile.quantity;
  if (q === 'angular-velocity' || q === 'hold' || q === 'travel-speed') return { missing: `${q}: not a point speed` };
  const sides = side ? [side] : ['L', 'R'];
  const per = sides.map((s) => one(frames.filter((f) => f.t >= t0 - 1e-9 && f.t <= t1 + 1e-9 && f[s]).map((f) => ({ t: f.t, p: f[s] })), q)).filter((r) => r && !r.missing);
  if (!per.length) return { missing: 'measurement point not seen clearly through the rep' };
  const avg = (k) => per.reduce((a, r) => a + r[k], 0) / per.length;
  const k = scale || 1;
  const dur = t1 - t0;
  return { mcv: avg('dist') * k / dur, peak: avg('peak') * k, path: avg('path') * k, disp: avg('disp') * k, dur, n: Math.min(...per.map((r) => r.n)), quantity: q, scaled: !!scale, method: POINT_PATH_VERSION };
}

// One side's path: light smoothing (3-sample moving average), then path length, straight-line
// displacement, vertical rise and the peak frame-to-frame speed. Needs 5+ frames covering 80% of the window.
function one(pts, quantity) {
  if (pts.length < 5) return { missing: 'too few frames' };
  const sm = pts.map((x, i) => {
    const w = pts.slice(Math.max(0, i - 1), i + 2);
    return { t: x.t, p: [0, 1, 2].map((k) => w.reduce((a, y) => a + y.p[k], 0) / w.length) };
  });
  let path = 0, peak = 0;
  for (let i = 1; i < sm.length; i++) {
    const d = len(sub(sm[i].p, sm[i - 1].p)), dt = sm[i].t - sm[i - 1].t;
    path += d;
    if (dt > 0) peak = Math.max(peak, d / dt);
  }
  const disp = len(sub(sm[sm.length - 1].p, sm[0].p));
  const rise = -(sm[sm.length - 1].p[1] - sm[0].p[1]); // world y points down
  const dist = quantity === 'path-speed' ? path : quantity === 'vertical-bar-velocity' ? Math.abs(rise) : disp;
  return { dist, path, disp, peak, n: pts.length };
}
