// Movement phases from the exercise's own profile (VBT 2.0 stage 5).
//
// Reads the profile's phase angle (e.g. the elbow for a curl or pushdown, the knee for a leg extension or
// hack squat) from 3D landmarks, so it is the same standing, seated, lying or inclined, and it never uses
// "up the screen". The profile's concentricAngle says whether that angle closes (curl) or opens
// (pushdown) while lifting; the machine turns it into "progress", which always rises during the
// concentric phase.
//
// States: initialising → setup → ready → concentric → concentric-complete → eccentric → (pause) → …
// plus partial (a concentric that turned well short of the set's standard range) and interrupted (the
// angle lost mid-rep). A rep is counted once, when a concentric of at least minRange turns back
// (hysteresis), so a fast lowering, a bounce at the bottom or jitter never counts. Sets that start with
// the lowering (bench, squat, RDL) and sets that start with the lift (deadlift, curl) are both handled:
// only completed concentrics count.
//
// Runs beside the proven rep counter (repEngine / liftSession) as a cross-check saved with each set; it
// does not replace it until real sets show it agrees.

import { POINTS, ANGLES } from '../data/trackingRegistry.js';

export const PHASE_VERSION = 'phase-machine-v1';
const DEG = 180 / Math.PI;
const JOINT_PHASES = new Set(['elbow', 'knee', 'hip', 'ankle', 'shoulderElev', 'trunk', 'wrist']);

const pos = (w, i) => (w?.[i] ? [w[i].x, w[i].y, w[i].z || 0] : null);
function angleAt(a, b, c) {
  if (!a || !b || !c) return NaN;
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const nu = Math.hypot(...u), nv = Math.hypot(...v);
  if (!(nu > 1e-9 && nv > 1e-9)) return NaN;
  return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (nu * nv)))) * DEG;
}
const first = (name, s) => POINTS[name]?.[s]?.[0];

/** Can this profile's phases be read from joint angles? */
export const phaseSupported = (profile) => JOINT_PHASES.has(profile?.phaseAngle);

/**
 * The profile's phase angle on one side ('L' | 'R') from world landmarks (degrees), or NaN.
 * pose (optional): image landmarks for visibility; a joint below minVis gives NaN, never a guess.
 */
export function phaseAngle(profile, world, side, pose = null, minVis = 0.5) {
  const joints = ANGLES[profile.phaseAngle];
  if (!joints || !phaseSupported(profile)) return NaN;
  const ids = joints.map((j) => first(j === 'fingers' ? 'fingers' : j === 'forefoot' ? 'forefoot' : j, side));
  if (ids.some((i) => i == null)) return NaN;
  if (pose && ids.some((i) => (pose[i]?.visibility ?? 1) < minVis)) return NaN;
  // The trunk angle (shoulder–hip–knee) and the hip angle are the same three joints.
  return angleAt(pos(world, ids[0]), pos(world, ids[1]), pos(world, ids[2]));
}

/**
 * One phase machine per side. push(t, angle) → { state, rep? } where rep = { n, startT, topT, range, partial }
 * is given once, when a concentric completes. options: minRange (degrees: smallest movement that can be a
 * rep), hysteresis (degrees past a turn before it counts as one), pauseSecs, lostSecs, partialShare.
 */
export function createPhaseMachine(profile, { minRange = 20, hysteresis = 8, pauseSecs = 0.35, lostSecs = 0.25, partialShare = 0.7, smoothSecs = 0.1 } = {}) {
  const sign = profile.concentricAngle === 'closes' ? -1 : 1; // progress rises while lifting
  let state = 'initialising', lo = null, hi = null, loT = null, hiT = null, dir = 0, standard = null, n = 0;
  let lastOkT = null, stillSince = null, win = [];
  const reps = [];
  const band = hysteresis / 4; // within this of the bottom still counts as "at the bottom"
  function smooth(t, v) { win.push({ t, v }); while (win.length > 1 && t - win[0].t > smoothSecs) win.shift(); return win.reduce((a, q) => a + q.v, 0) / win.length; }
  return {
    get state() { return state; }, reps, get standard() { return standard; },
    push(t, angle) {
      if (!Number.isFinite(angle)) {
        if (lastOkT != null && t - lastOkT > lostSecs && (state === 'concentric' || state === 'eccentric')) state = 'interrupted';
        return { state };
      }
      // Back after a loss mid-rep: the rep in progress is not trusted; start again from here.
      if (state === 'interrupted') { lo = hi = null; dir = 0; win = []; }
      lastOkT = t;
      const p = smooth(t, sign * angle);
      if (lo === null) { lo = hi = p; loT = hiT = t; state = 'setup'; return { state }; }
      let rep = null;
      // Moving at all? (°/s over the smoothing window.) A hold of pauseSecs is a pause.
      const prev = win.length > 1 ? win[0] : null;
      const moving = !!prev && Math.abs(p - prev.v) / Math.max(1e-6, t - prev.t) > 15;
      if (!moving) stillSince = stillSince ?? t; else stillSince = null;
      const held = stillSince != null && t - stillSince >= pauseSecs;
      // A concentric is complete when it turns back (by `hysteresis`) or is held at the top (a lockout held
      // to the end of the set) — once, and only if it moved at least minRange.
      const complete = () => {
        const range = hi - lo;
        if (range >= minRange) {
          const partial = standard != null && range < partialShare * standard;
          if (!partial) { n += 1; if (standard == null) standard = range; }
          rep = { n: partial ? null : n, startT: loT, topT: hiT, range, partial };
          reps.push(rep);
          state = partial ? 'partial' : 'concentric-complete';
        }
        dir = -1; lo = p; loT = t;
      };
      if (dir >= 0) {
        // Rising (or not yet moving): follow the top.
        if (p > hi) { hi = p; hiT = t; }
        if (p < lo) lo = p;
        if (p - lo <= band) loT = t; // the start is the last moment at the bottom, not the first (a resting arm)
        // The first movement: up from the lowest point is a concentric (curl, deadlift); down from the highest
        // is an eccentric (bench, squat, RDL start at the top), and only the lift after it can count.
        if (dir === 0 && p - lo >= hysteresis && p >= hi) { dir = 1; state = 'concentric'; }
        else if (dir === 0 && hi - p >= hysteresis) { dir = -1; state = 'eccentric'; lo = p; loT = t; }
        if (dir === 1 && (hi - p >= hysteresis || (held && hi - lo >= minRange))) complete();
      } else {
        // Falling (lowering): follow the bottom; a rise of `hysteresis` from it starts the next concentric.
        if (p < lo) lo = p;
        if (p - lo <= band) loT = t;
        if ((state !== 'partial' && state !== 'concentric-complete' && state !== 'pause') || p < hi - 2 * hysteresis) state = 'eccentric';
        if (p - lo >= hysteresis) { dir = 1; hi = p; hiT = t; state = 'concentric'; }
      }
      if (held) { if (state === 'setup') state = 'ready'; else if (state === 'concentric' || state === 'eccentric') state = 'pause'; }
      else if (moving && state === 'pause') state = dir === 1 ? 'concentric' : 'eccentric';
      return rep ? { state, rep } : { state };
    },
    summary() { return { method: PHASE_VERSION, counted: n, partial: reps.filter((r) => r.partial).length, standard, reps: reps.map((r) => ({ ...r })) }; },
  };
}

/**
 * Phase machines for a profile: one per side for independent / one-sided limbs, one for linked limbs
 * (both sides' angles averaged: one bar or the body moving as one). push(t, world, pose).
 */
export function createPhaseTracker(profile, options = {}) {
  if (!phaseSupported(profile)) return null;
  const linked = profile.laterality === 'bilateral-linked';
  const sides = linked ? ['M'] : ['L', 'R'];
  const m = Object.fromEntries(sides.map((s) => [s, createPhaseMachine(profile, options)]));
  return {
    sides, machines: m,
    push(t, world, pose = null) {
      if (linked) {
        const a = [phaseAngle(profile, world, 'L', pose), phaseAngle(profile, world, 'R', pose)].filter(Number.isFinite);
        return { M: m.M.push(t, a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN) };
      }
      return { L: m.L.push(t, phaseAngle(profile, world, 'L', pose)), R: m.R.push(t, phaseAngle(profile, world, 'R', pose)) };
    },
    summary() {
      const per = Object.fromEntries(sides.map((s) => [s, m[s].summary()]));
      // Reps: both sides lifting at the same time (overlapping concentrics) are one rep; alternating sides
      // are one rep each. The workout logs reps the same way (liftSession merges the two sides alike).
      const all = sides.flatMap((s) => per[s].reps.filter((r) => !r.partial).map((r) => ({ ...r, side: s }))).sort((a, b) => a.startT - b.startT);
      const merged = [];
      for (const r of all) { const last = merged[merged.length - 1]; if (last && r.startT <= last.topT && r.topT >= last.startT) last.sides.push(r.side); else merged.push({ startT: r.startT, topT: r.topT, sides: [r.side] }); }
      return { method: PHASE_VERSION, repCount: profile.repCount, counted: merged.length, reps: merged, sides: per };
    },
  };
}
