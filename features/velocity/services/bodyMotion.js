// Body sandbox (body-sandbox.html): what the camera sees a body part do, with no weight or equipment.
//
// Each exercise is defined by the joint that moves (elbow, shoulder, knee…), read as an angle between
// three pose points, from a camera spot (side, front, 45°, above). A try is filmed and read here: the
// angle's range, its angular speed (degrees per second) and how well this camera spot can see it. The
// definitions say what the machine camera's body tracking will follow; they are never anyone's norms
// (no ranges or speeds from one person become defaults for another).
//
// Frames are { t (seconds), pose: [{ x, y, visibility }] } with x and y in pixels, as the isometric page
// uses. Every window is in seconds, never frames.

import { jointAngle } from '../../standard/services/repEngine.js';
import { ISO_ACTIONS } from '../../isometric/data/actions.js';

// MediaPipe Pose indices for the person's own sides.
export const POINTS = {
  left: { ear: 7, shoulder: 11, elbow: 13, wrist: 15, index: 19, hip: 23, knee: 25, ankle: 27, toe: 31, otherShoulder: 12, otherHip: 24 },
  right: { ear: 8, shoulder: 12, elbow: 14, wrist: 16, index: 20, hip: 24, knee: 26, ankle: 28, toe: 32, otherShoulder: 11, otherHip: 23 },
};
// The points kept in a saved try (both sides): enough for every reading, small enough to store.
export const KEPT = [7, 8, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24, 25, 26, 27, 28, 31, 32];

/** The joints you can mark as "this moves", and the angle readings that can measure each. */
export const JOINT_LABEL = { shoulder: 'Shoulder', elbow: 'Elbow', wrist: 'Wrist', spine: 'Trunk', hip: 'Hip', knee: 'Knee', ankle: 'Ankle', scapula: 'Shoulder blade' };
export const READINGS = {
  elbow: { joint: 'elbow', pts: ['shoulder', 'elbow', 'wrist'], views: ['side', '45', 'front', 'above'], label: 'Elbow angle' },
  wrist: { joint: 'wrist', pts: ['elbow', 'wrist', 'index'], views: ['side', '45'], label: 'Wrist angle' },
  shoulderSide: { joint: 'shoulder', pts: ['hip', 'shoulder', 'elbow'], views: ['side', '45'], label: 'Shoulder angle (side)' },
  shoulderFront: { joint: 'shoulder', pts: ['hip', 'shoulder', 'elbow'], views: ['front', '45'], label: 'Shoulder angle (front)' },
  armLevel: { joint: 'shoulder', pts: ['otherShoulder', 'shoulder', 'elbow'], views: ['front', 'above'], label: 'Arm across the body' },
  scapula: { joint: 'scapula', pts: ['ear', 'shoulder', 'hip'], views: ['side', '45'], label: 'Shoulder against ear and hip' },
  spine: { joint: 'spine', pts: ['shoulder', 'hip', 'knee'], views: ['side', '45'], label: 'Trunk to thigh' },
  hipSide: { joint: 'hip', pts: ['shoulder', 'hip', 'knee'], views: ['side', '45'], label: 'Hip angle (side)' },
  hipFront: { joint: 'hip', pts: ['otherHip', 'hip', 'knee'], views: ['front', 'above'], label: 'Leg out to the side' },
  knee: { joint: 'knee', pts: ['hip', 'knee', 'ankle'], views: ['side', '45'], label: 'Knee angle' },
  ankle: { joint: 'ankle', pts: ['knee', 'ankle', 'toe'], views: ['side', '45'], label: 'Ankle angle' },
};
export const VIEWS = { side: 'Side-on', '45': '45°', front: 'Facing the phone', above: 'From above' };
// The order to show them in ('45' looks like a number, so an object would list it first).
export const VIEW_ORDER = ['side', '45', 'front', 'above'];

export const LIMITS = {
  minVisibility: 0.5,
  smoothSec: 0.1,       // angles averaged over this long before the speed is taken
  movingDegPerSec: 20,  // faster than this counts as moving (for the mean speed)
  clearRangeDeg: 30,    // a reading that swings this far is clearly seen moving
  maxStoreHz: 30,       // saved tries are thinned to this many frames a second
};

const finite = Number.isFinite;
const seen = (p) => !!p && finite(p.x) && finite(p.y) && (p.visibility ?? 1) >= LIMITS.minVisibility;
const r = (v, d = 1) => finite(v) ? Math.round(v * 10 ** d) / 10 ** d : null;
function pct(values, q) {
  const v = values.filter(finite).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = (v.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return v[lo] + (v[hi] - v[lo]) * (i - lo);
}

/** The angle of one reading in one frame (degrees), or null when any of its points is out of view. */
export function readingAngle(pose, reading, side) {
  const R = READINGS[reading], j = POINTS[side];
  if (!R || !j || !Array.isArray(pose)) return null;
  const [a, b, c] = R.pts.map((n) => pose[j[n]]);
  return seen(a) && seen(b) && seen(c) ? jointAngle(a, b, c) : null;
}

/** The side ('left' | 'right') whose points for these readings are most visible over the frames. */
export function pickSide(frames, readings = Object.keys(READINGS)) {
  const names = [...new Set(readings.flatMap((k) => READINGS[k]?.pts || []))];
  const score = (side) => frames.reduce((s, f) => s + names.reduce((a, n) => a + (f.pose?.[POINTS[side][n]]?.visibility ?? 0), 0), 0);
  return score('right') > score('left') ? 'right' : 'left';
}

/**
 * One reading over a try: range (5th to 95th percentile, so one bad frame can't make it), peak and mean
 * angular speed while moving, the share of frames it was seen in, and a 0–1 "the camera sees it" score.
 */
export function readingStats(frames, reading, side) {
  const raw = frames.map((f) => ({ t: f.t, a: readingAngle(f.pose, reading, side) }));
  const ok = raw.filter((x) => finite(x.a));
  const shown = frames.length ? ok.length / frames.length : 0;
  if (ok.length < 3) return { reading, side, frames: frames.length, seenPct: r(shown * 100, 0), rangeDeg: null, minDeg: null, maxDeg: null, peakDegPerSec: null, meanDegPerSec: null, score: 0 };
  // Smooth over smoothSec (centred, by time), then a central difference for the speed.
  // (+1e-6: at 60 fps half a window is exactly 3 frames, and rounding must not flip frames in and out.)
  const half = LIMITS.smoothSec / 2 + 1e-6, sm = [];
  for (let i = 0, lo = 0, hi = 0; i < ok.length; i++) {
    while (ok[lo].t < ok[i].t - half) lo++;
    while (hi + 1 < ok.length && ok[hi + 1].t <= ok[i].t + half) hi++;
    // Time averaged over the same frames as the angle: frames that arrive unevenly (a busy phone) would
    // otherwise skew the speed.
    let s = 0, st = 0; for (let k = lo; k <= hi; k++) { s += ok[k].a; st += ok[k].t; }
    sm.push({ t: st / (hi - lo + 1), a: s / (hi - lo + 1) });
  }
  const speeds = [];
  for (let i = 1; i < sm.length - 1; i++) {
    const dt = sm[i + 1].t - sm[i - 1].t;
    if (dt > 0 && dt <= 0.25) speeds.push(Math.abs(sm[i + 1].a - sm[i - 1].a) / dt);
  }
  const angles = sm.map((x) => x.a);
  const lo = pct(angles, 0.05), hi = pct(angles, 0.95), range = hi - lo;
  const moving = speeds.filter((v) => v >= LIMITS.movingDegPerSec);
  const score = Math.max(0, Math.min(1, shown * Math.min(1, range / LIMITS.clearRangeDeg)));
  return {
    reading, side, frames: frames.length, seenPct: r(shown * 100, 0),
    rangeDeg: r(range, 0), minDeg: r(lo, 0), maxDeg: r(hi, 0),
    peakDegPerSec: r(pct(speeds, 0.98), 0), meanDegPerSec: moving.length ? r(moving.reduce((a, b) => a + b, 0) / moving.length, 0) : null,
    score: r(score, 2),
  };
}

/** Plain words for a score. */
export const seenText = (score) => score >= 0.8 ? 'Sees it clearly' : score >= 0.5 ? 'Partly: try another spot' : 'Can’t see it from here';

/** The readings that can measure a marked joint, best first for this camera spot. */
export function readingsFor(joint, view = 'side') {
  const all = Object.entries(READINGS).filter(([, R]) => R.joint === joint);
  return all.sort(([, a], [, b]) => (a.views.indexOf(view) < 0 ? 9 : a.views.indexOf(view)) - (b.views.indexOf(view) < 0 ? 9 : b.views.indexOf(view))).map(([k]) => k);
}

/**
 * A try, read: for each marked joint, the reading that suits this camera spot; and, across every
 * reading, which one actually moved most (a check that the marked joint is the one that moved).
 */
export function analyseTry(frames, { joints = [], view = 'side' } = {}) {
  const side = pickSide(frames);
  const marked = joints.map((j) => {
    const options = readingsFor(j, view);
    const stats = options.map((k) => readingStats(frames, k, side));
    return stats.sort((a, b) => b.score - a.score || (b.rangeDeg ?? 0) - (a.rangeDeg ?? 0))[0] || null;
  }).filter(Boolean);
  const all = Object.keys(READINGS).map((k) => readingStats(frames, k, side));
  const mostMoved = all.filter((s) => s.seenPct >= 50 && finite(s.rangeDeg)).sort((a, b) => b.rangeDeg - a.rangeDeg)[0] || null;
  const score = marked.length ? Math.min(...marked.map((s) => s.score)) : 0;
  const fps = frames.length > 1 ? (frames.length - 1) / Math.max(1e-6, frames.at(-1).t - frames[0].t) : null;
  return { side, view, marked, mostMoved, score: r(score, 2), fps: r(fps, 0), durationSec: frames.length > 1 ? r(frames.at(-1).t - frames[0].t, 1) : 0 };
}

const SETUP_JOINT = { arms: 'elbow', legs: 'knee', hinge: 'hip', shoulder: 'shoulder', shoulderFront: 'shoulder', goalpost: 'shoulder', scapula: 'scapula', hipFront: 'hip', ankle: 'ankle' };
const SETUP_VIEW = { shoulderFront: 'front', goalpost: 'front', hipFront: 'front' };
// Exercises whose muscle action isn't in the muscle database: what moves, set here.
const NO_ACTION = { 'cable-wrist-curl': { joints: ['wrist'], view: 'side' }, 'cable-crunch': { joints: ['spine'], view: 'side' }, 'tibialis-raise': { joints: ['ankle'], view: 'side' } };

/**
 * The starting definition for an exercise or muscle action: which joint moves and from where to film,
 * from the muscle action's isometric setup. The sandbox lets the person correct it.
 */
export function defaultDefinition({ exerciseId = null, actionId = null } = {}) {
  if (exerciseId && NO_ACTION[exerciseId] && !actionId) return { ...NO_ACTION[exerciseId], from: 'set' };
  const iso = ISO_ACTIONS.find((a) => a.id === actionId);
  if (!iso) return { joints: [], view: 'side', from: 'none' };
  return { joints: [SETUP_JOINT[iso.setup] || 'elbow'], view: SETUP_VIEW[iso.setup] || 'side', from: 'action' };
}

/**
 * A try's frames made small enough to keep: the KEPT points only, at most maxStoreHz, x and y as whole
 * pixels and visibility in tenths. { t0, rows: [[dtMs, x, y, v, x, y, v, …]] }.
 */
export function packFrames(frames) {
  const out = []; let last = -Infinity;
  const t0 = frames.length ? frames[0].t : 0;
  for (const f of frames) {
    if (f.t - last < 1 / LIMITS.maxStoreHz - 1e-6) continue;
    last = f.t;
    const row = [Math.round((f.t - t0) * 1000)];
    for (const i of KEPT) { const p = f.pose?.[i]; row.push(p ? Math.round(p.x) : 0, p ? Math.round(p.y) : 0, p ? Math.round((p.visibility ?? 0) * 10) : 0); }
    out.push(row);
  }
  return { t0, kept: KEPT, rows: out };
}

/** packFrames, undone (points not kept come back invisible). */
export function unpackFrames(packed) {
  const kept = packed?.kept || KEPT;
  return (packed?.rows || []).map((row) => {
    const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    kept.forEach((i, k) => { pose[i] = { x: row[1 + k * 3], y: row[2 + k * 3], visibility: row[3 + k * 3] / 10 }; });
    return { t: (packed.t0 || 0) + row[0] / 1000, pose };
  });
}

// ── Saved on the phone, sent to the computer ──
export const SANDBOX_KEY = 'arete.sandbox';
const MAX_TRIES = 80;
export function loadSandbox(store) {
  try { const d = JSON.parse(store.getItem(SANDBOX_KEY) || 'null'); if (d && typeof d === 'object') return { definitions: d.definitions || {}, tries: Array.isArray(d.tries) ? d.tries : [] }; } catch {}
  return { definitions: {}, tries: [] };
}
/** Saves, dropping the oldest tries' frames first (their numbers are kept) if the phone runs out of room. */
export function saveSandbox(store, data) {
  const d = { definitions: data.definitions || {}, tries: (data.tries || []).slice(-MAX_TRIES) };
  for (let drop = 0; drop <= d.tries.length; drop++) {
    try { store.setItem(SANDBOX_KEY, JSON.stringify(d)); return true; }
    catch { if (d.tries[drop]) d.tries[drop] = { ...d.tries[drop], frames: null }; }
  }
  return false;
}

/** The best camera spot so far for a definition key: the spot whose tries scored highest on average. */
export function bestView(tries, key) {
  const by = {};
  for (const t of tries) if (t.key === key && finite(t.result?.score)) (by[t.view] ||= []).push(t.result.score);
  const ranked = Object.entries(by).map(([view, s]) => ({ view, n: s.length, score: s.reduce((a, b) => a + b, 0) / s.length })).sort((a, b) => b.score - a.score);
  return ranked;
}
