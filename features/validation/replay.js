// Replays a saved recording through the tracking code without the camera. Never sees reference readings:
// its inputs are the pose frames (or bar trace) and the session's own context (exercise, height,
// calibration), nothing else.
//
// Landmark replay (body lifts): saved pose frames → the same lift session the camera page runs
// (liftSession.js) → reps, each with its speed by several methods:
//   arete-path      ARETE's live method: the moving point's path in body units × the lifter's height
//                   (landmark-velocity: along the arc, not comparable with an encoder)
//   world-vertical  the wrist's up-and-down speed from the pose model's 3D points (metres, model-scaled)
//   world-axis      the wrist's speed along the rep's main line of movement, same 3D points
// Trace replay (plate lifts): the saved bar-height trace (metres) re-measured over each live rep's window.
// Times are seconds of video time, speeds m/s, distances metres.

import { createLiftSession } from '../standard/services/liftSession.js';
import { concentricVelocity, repConcentric } from '../standard/services/velocity.js';
import { toPose, toWorld } from '../standard/services/liftFeatures.js';

export const REPLAY_VERSION = 'replay-2';
export const METHODS = {
  'arete-path': { quantity: 'landmark-velocity', label: 'ARETE live method (along the body path)' },
  'world-vertical': { quantity: 'vertical-resistance-velocity', label: 'Wrist vertical speed (pose 3D)' },
  'world-axis': { quantity: '3d-resistance-speed', label: 'Wrist speed along its line (pose 3D)' },
  'plate-trace': { quantity: 'vertical-resistance-velocity', label: 'Bar height from the plate tracker' },
};
const LIFT_TOL_PCT = 0.2; // as curl-lab.html
const fin = Number.isFinite;
const WRIST = [15, 16], SH = [11, 12], HIP = [23, 24];

const mid2 = (lm, ids) => { const ps = ids.map((i) => lm && lm[i]).filter((p) => p && fin(p.x)); return ps.length ? { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length } : null; };
/** Which of the frame's bodies is the one the session followed (matched by shoulder and hip centres, left/right-blind). */
function lifterIndex(poses, lm) {
  if (!lm || !poses.length) return -1;
  const a = mid2(lm, SH), b = mid2(lm, HIP);
  if (!a || !b) return -1;
  let best = -1, bd = Infinity;
  poses.forEach((p, i) => { const c = mid2(p, SH), d = mid2(p, HIP); if (!c || !d) return; const dist = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(d.x - b.x, d.y - b.y); if (dist < bd) { bd = dist; best = i; } });
  return bd < 0.2 ? best : -1;
}

/** The speed of a 1-D trace [{t, y}] over a fixed window (the comparison methods), with times and range. */
function measure(trace, t0, t1, k = 1) { return fromCv(concentricVelocity(trace, t0, t1), k); }
function fromCv(cv, k = 1) {
  if (!cv) return null;
  return { mcv: cv.mv * k, pcv: cv.pv * k, rom: cv.range * k, dur: cv.dur, start: cv.start, end: cv.end };
}

/**
 * Landmark replay. data: arete-landmarks/1 (or extract-poses output). ctx: { lift, heightCm }.
 * Returns { reps, unit, mode, frames, seen } — reps in time order with per-method speeds.
 */
export function replayLandmarks(data, { lift, heightCm = null, start = 0, end = Infinity, tolPct = LIFT_TOL_PCT } = {}) {
  const s = createLiftSession(lift, { tolPct, traceSecs: Infinity });
  const measured = new Map();
  const world = []; // the followed body's wrists in 3D, per frame: { t, l: [x,y,z], r: [x,y,z] }
  let seen = 0, n = 0;
  for (const fr of data.frames || []) {
    if (fr.t < start || fr.t > end) continue;
    n++;
    const poses = (fr.poses || []).map((p) => toPose(p.lm)), worlds = (fr.poses || []).map((p) => toWorld(p.w));
    const hands = (fr.hands || []).map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] })));
    const out = s.push(fr.t, poses, worlds, data.vw, data.vh, hands);
    // A live decision cannot use frames from a later rep.
    for (const { rep } of out.events) {
      if (rep) measured.set(rep, repConcentric(s.traceOf(rep), rep, s.reps));
    }
    if (out.ok) seen++;
    const i = lifterIndex(poses, out.lm);
    const w = i >= 0 ? (fr.poses[i].w || []) : [];
    if (w[WRIST[0]] && w[WRIST[1]]) world.push({ t: fr.t, l: w[WRIST[0]], r: w[WRIST[1]] });
  }
  const unit = s.tracker.unit, mode = s.tracker.mode;
  const k = heightCm && fin(unit) ? (unit * heightCm) / 100 : NaN;
  const reps = s.reps.map((rep) => {
    const t0 = rep.startT - 0.15, t1 = rep.topT + 0.15;
    const methods = {};
    // ARETE's own reading, exactly as the camera page takes it (its window can reach past t1 on a fast rep).
    const own = fromCv(measured.get(rep), fin(k) ? k : 1);
    if (own) methods['arete-path'] = { ...own, units: fin(k) ? 'm/s' : 'relative', quantity: METHODS['arete-path'].quantity };
    const win = world.filter((q) => q.t >= t0 && q.t <= t1);
    if (win.length >= 5) {
      // Which wrist moved: the one with the bigger range in this rep, or both averaged when they moved alike.
      const rng = (key) => { const ys = win.map((q) => q[key][1]); return Math.max(...ys) - Math.min(...ys); };
      const rl = rng('l'), rr = rng('r');
      const pick = rl > 1.5 * rr ? ['l'] : rr > 1.5 * rl ? ['r'] : ['l', 'r'];
      const pos = world.map((q) => { const ps = pick.map((key) => q[key]); return { t: q.t, p: [0, 1, 2].map((d) => ps.reduce((a, v) => a + v[d], 0) / ps.length) }; });
      const inRep = pos.filter((q) => q.t >= t0 && q.t <= t1);
      // Vertical: the model's y points down. Concentric = the way the hand went from the rep's start to its top.
      const at = (t) => inRep.reduce((b, q) => (Math.abs(q.t - t) < Math.abs(b.t - t) ? q : b), inRep[0]);
      const dir = Math.sign(at(rep.startT).p[1] - at(rep.topT).p[1]) || 1;
      // dir = +1: the hand rose (y fell), so the concentric "height" is −y; dir = −1: it fell, so +y.
      const vert = measure(pos.map((q) => ({ t: q.t, y: -dir * q.p[1] })), t0, t1);
      if (vert) methods['world-vertical'] = { ...vert, units: 'm/s', quantity: METHODS['world-vertical'].quantity };
      // Along the line: the main direction of the rep's wrist positions (power iteration), oriented start → top.
      const mu = [0, 1, 2].map((d) => inRep.reduce((a, q) => a + q.p[d], 0) / inRep.length);
      const C = [0, 1, 2].map((a) => [0, 1, 2].map((b) => inRep.reduce((acc, q) => acc + (q.p[a] - mu[a]) * (q.p[b] - mu[b]), 0)));
      let v = [0, 1, 0];
      for (let it = 0; it < 30; it++) { const nv = [0, 1, 2].map((a) => C[a][0] * v[0] + C[a][1] * v[1] + C[a][2] * v[2]); const L = Math.hypot(...nv) || 1; v = nv.map((x) => x / L); }
      const d0 = at(rep.startT).p, d1 = at(rep.topT).p;
      if ((d1[0] - d0[0]) * v[0] + (d1[1] - d0[1]) * v[1] + (d1[2] - d0[2]) * v[2] < 0) v = v.map((x) => -x);
      const axis = measure(pos.map((q) => ({ t: q.t, y: (q.p[0] - mu[0]) * v[0] + (q.p[1] - mu[1]) * v[1] + (q.p[2] - mu[2]) * v[2] })), t0, t1);
      if (axis) methods['world-axis'] = { ...axis, units: 'm/s', quantity: METHODS['world-axis'].quantity };
    }
    const vc = s.viewCheck(rep, own);
    const src = s.sourcesOf(rep, own);
    if (!vc.ok || (src.wrist || 0) + (src.elbow || 0) + (src.missing || 0) > 0.3) delete methods['arete-path'];
    const timing = methods['arete-path'] || methods['world-vertical'] || null;
    return {
      side: rep.both ? 'both' : rep.side === 'L' || rep.side === 'left' ? 'left' : rep.side === 'R' || rep.side === 'right' ? 'right' : rep.side == null ? null : 'both',
      classification: rep.result === 'counted' ? 'counted' : rep.result === 'unclear' ? 'unclear' : 'short',
      startT: rep.startT, liftT: rep.liftT, topT: rep.topT,
      con_start: timing ? timing.start : rep.liftT ?? rep.startT, con_end: timing ? timing.end : rep.topT,
      view_score: vc && fin(vc.score) ? vc.score : null, methods,
    };
  }).sort((a, b) => a.topT - b.topT);
  return { reps: reps.map((r, i) => ({ rep_index: i, ...r })), unit, mode, frames: n, seen: n ? seen / n : 0, version: REPLAY_VERSION };
}

/** Trace replay (plate lifts): heights [{t, y}] in metres; windows: the live reps' [{ rep_index, start, end, classification }]. */
export function replayTrace(heights, windows) {
  return windows.map((w) => {
    const m = measure(heights, w.start - 0.3, w.end + 0.3);
    return { rep_index: w.rep_index, classification: w.classification, con_start: m ? m.start : w.start, con_end: m ? m.end : w.end,
      methods: m ? { 'plate-trace': { ...m, units: 'm/s', quantity: METHODS['plate-trace'].quantity } } : {} };
  });
}

/** One method's flat rep rows for storing (val_reps shape). method missing → no speed. */
export function repRowsFor(reps, method) {
  return reps.map((r) => {
    const m = r.methods[method];
    return { rep_index: r.rep_index, side: r.side ?? null, classification: r.classification, con_start: m ? m.start : r.con_start ?? null, con_end: m ? m.end : r.con_end ?? null,
      mcv: m && m.units === 'm/s' ? m.mcv : null, pcv: m && m.units === 'm/s' ? m.pcv : null, rom_m: m && m.units === 'm/s' ? m.rom : null, con_dur: m ? m.dur : null,
      view_score: r.view_score ?? null, units: m ? m.units : 'm/s', confidence: null };
  });
}
