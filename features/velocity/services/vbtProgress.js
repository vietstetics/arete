// How close each exercise is to a validated camera speed: paired reps (camera and Vitruve on the same rep)
// against the target, ±1% average difference proven over about 300 reps.
//
// Pairs come from the validation store (arete_velocity_validation): sets compared in velocity-lab.html or
// with the "Vitruve check" on the camera page. Each rep has the camera's mean concentric velocity and the
// Vitruve's (m/s), and where both gave it, range of motion (cm). Speed is distance / time, so with ROM the
// difference splits into distance (scale: plate size, lens) and timing (where the rep starts and ends).

import { VBT_EXERCISES, exerciseIdForSession } from '../data/vbtExercises.js';
import { parseReference } from './compare.js';

export const VALIDATION_KEY = 'arete_velocity_validation';
/** Done when: at least `reps` paired reps, the average difference within ±biasPct, and its 95% range inside ±ciPct. */
export const VBT_TARGET = { reps: 300, biasPct: 1, ciPct: 1.5 };

const fin = Number.isFinite;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { if (xs.length < 2) return NaN; const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)); };
const r = (v, d = 2) => fin(v) ? Math.round(v * 10 ** d) / 10 ** d : null;

export function listSessions(storage) {
  try { const v = JSON.parse(storage.getItem(VALIDATION_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** One rep pair from a saved session's rep row: { ours, ref, oursRom, refRom, lens, at, session }. */
function repPairs(s, i) {
  const rows = Array.isArray(s.reps) && s.reps.length ? s.reps.map((x) => ({ ours: x.oursMv, ref: x.refMv, oursRom: x.oursRom, refRom: x.refRom }))
    : (s.pairs || []).map((p) => ({ ours: p.ours, ref: p.ref }));
  return rows.filter((p) => fin(p.ours) && fin(p.ref) && p.ref > 0 && p.ours > 0)
    .map((p) => ({ ...p, lens: s.lens === '0.5x' ? '0.5x' : '1x', at: s.at || 0, session: s.at ?? i }));
}

/** Every exercise's paired reps, by exercise id. Sessions for unknown exercises are left out. */
export function pairsByExercise(sessions) {
  const out = new Map();
  sessions.forEach((s, i) => {
    const id = exerciseIdForSession(s);
    if (!id) return;
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(...repPairs(s, i));
  });
  return out;
}

/**
 * Agreement for a set of pairs, in % of the Vitruve's speed:
 * bias (mean difference) and its 95% confidence half-width, per-rep spread and 95% limits,
 * slope (does the difference grow with speed), and the distance / timing split where ROM is known.
 */
export function stats(pairs) {
  const n = pairs.length;
  const pct = pairs.map((p) => (p.ours / p.ref - 1) * 100);
  const bias = n ? mean(pct) : NaN, spread = sd(pct);
  const ci = n > 1 ? 1.96 * spread / Math.sqrt(n) : NaN;
  // Through-origin fit of camera on Vitruve: 1.00 means no difference that grows or shrinks with speed.
  const slope = n > 1 ? pairs.reduce((s, p) => s + p.ours * p.ref, 0) / pairs.reduce((s, p) => s + p.ref * p.ref, 0) : NaN;
  const withRom = pairs.filter((p) => fin(p.oursRom) && fin(p.refRom) && p.oursRom > 0 && p.refRom > 0);
  const distance = withRom.map((p) => (p.oursRom / p.refRom - 1) * 100);
  // Time = distance / speed on each side.
  const timing = withRom.map((p) => ((p.oursRom / p.ours) / (p.refRom / p.ref) - 1) * 100);
  const sessions = new Set(pairs.map((p) => p.session)).size;
  return {
    n, sessions, biasPct: r(bias), ciPct: r(ci), sdPct: r(spread), loaPct: fin(spread) ? [r(bias - 1.96 * spread), r(bias + 1.96 * spread)] : null,
    slope: r(slope, 3), split: withRom.length >= 5 ? { n: withRom.length, distancePct: r(mean(distance)), timingPct: r(mean(timing)) } : null,
  };
}

/** About how many paired reps, in all, the ±1% claim needs at this spread (confidence half-width ≤ 0.5%). */
export function repsNeeded(st, target = VBT_TARGET) {
  const bySpread = fin(st.sdPct) && st.n >= 20 ? Math.ceil((1.96 * st.sdPct / 0.5) ** 2) : target.reps;
  return Math.max(target.reps, bySpread);
}

/**
 * Where an exercise stands:
 *   untracked  nothing moves in a straight line to clip the Vitruve to
 *   waiting    the camera doesn't yet measure what the Vitruve does (the stack, sled or lever mode isn't built)
 *   ready      can start: nothing paired yet
 *   collecting paired reps coming in
 *   fixing     enough reps to be sure the camera is off by more than ±1%: fix before collecting more
 *   validated  target met
 */
export function statusOf(ex, st, target = VBT_TARGET) {
  if (ex.how === 'none') return 'untracked';
  if (st.n >= target.reps && Math.abs(st.biasPct) <= target.biasPct && Math.abs(st.biasPct) + st.ciPct <= target.ciPct) return 'validated';
  if (st.n >= 100 && fin(st.ciPct) && Math.abs(st.biasPct) - st.ciPct > target.biasPct) return 'fixing';
  if (st.n > 0) return 'collecting';
  return ex.same ? 'ready' : 'waiting';
}

/** One line on what to do next, from the numbers. */
export function adviceFor(ex, st, status) {
  if (status === 'untracked') return 'Not judged by bar speed: nothing moves in a straight line to clip the Vitruve to.';
  if (status === 'waiting') return ex.how === 'stack' ? 'Waiting for the camera mode that watches the weight stack.' : ex.how === 'sled' ? 'Waiting for the camera mode that watches the sled.' : ex.how === 'lever' ? 'Waiting for the camera mode that follows the lever.' : 'No camera mode for this yet.';
  if (status === 'ready') return 'Ready: film sets with the Vitruve clipped on and add its numbers after each set.';
  if (status === 'validated') return `Validated: within ±${VBT_TARGET.biasPct}% of the Vitruve over ${st.n} reps.`;
  const s = st.split;
  if (s && Math.max(Math.abs(s.distancePct), Math.abs(s.timingPct)) >= 1) {
    return Math.abs(s.distancePct) >= Math.abs(s.timingPct)
      ? `Distance reads ${s.distancePct > 0 ? '+' : ''}${s.distancePct}% against the Vitruve: check the plate’s real diameter and the camera’s lens (scale).`
      : `Rep timing is ${s.timingPct > 0 ? '+' : ''}${s.timingPct}% against the Vitruve: where each rep starts and ends differs. Fix the timing before collecting more.`;
  }
  if (!s && st.n >= 20) return 'Add the Vitruve’s range of motion (cm) with each rep, so the difference can be split into distance and timing.';
  if (fin(st.slope) && Math.abs(st.slope - 1) > 0.01 && st.n >= 50) return `The difference changes with speed (slope ${st.slope}): check light and heavy sets separately.`;
  const more = Math.max(0, repsNeeded(st) - st.n);
  return more ? `About ${more} more paired reps to prove ±${VBT_TARGET.biasPct}%.` : 'Enough reps: the average is still outside ±1%.';
}

/** The whole dashboard: every exercise with its numbers, status and advice, plus the totals. */
export function vbtProgress(sessions, exercises = VBT_EXERCISES) {
  const byEx = pairsByExercise(sessions);
  const rows = exercises.map((ex) => {
    const pairs = byEx.get(ex.id) || [];
    const st = stats(pairs);
    const lenses = {};
    for (const lens of ['1x', '0.5x']) { const p = pairs.filter((x) => x.lens === lens); if (p.length) lenses[lens] = stats(p); }
    const status = statusOf(ex, st);
    return { ex, ...st, lenses, status, needed: repsNeeded(st), advice: adviceFor(ex, st, status), last: pairs.length ? Math.max(...pairs.map((p) => p.at)) : null };
  });
  const tracked = rows.filter((x) => x.status !== 'untracked');
  const count = (s) => rows.filter((x) => x.status === s).length;
  return {
    rows,
    totals: {
      exercises: rows.length, tracked: tracked.length, validated: count('validated'), collecting: count('collecting') + count('fixing'),
      fixing: count('fixing'), ready: count('ready'), waiting: count('waiting'), untracked: count('untracked'),
      reps: rows.reduce((s, x) => s + x.n, 0),
      // Progress toward every tracked exercise validated: each counts up to 1 by its share of the reps it needs.
      progress: tracked.length ? tracked.reduce((s, x) => s + (x.status === 'validated' ? 1 : Math.min(0.99, x.n / x.needed)), 0) / tracked.length : 0,
    },
  };
}

/** A set compared on the camera page, as a validation session (same shape velocity-lab.html saves). */
export function sessionFromSet({ exerciseId, variant = null, record, comparison, loadKg = null, lens = '1x', reference = 'Vitruve', at = Date.now() }) {
  const c = comparison;
  return {
    at, exerciseId, variant, lift: record?.exercise || exerciseId, reference, tracker: record?.tracker || 'unknown', lens,
    fps: record?.fps ?? null, loadKg, detected: c.detected, refReps: c.refReps,
    pairs: c.reps.filter((x) => x.mv).map((x) => x.mv),
    reps: c.reps.map((x) => ({ i: x.i, result: x.ours ? x.ours.result : 'missing',
      oursMv: x.ours && x.ours.velocity === 'ok' ? x.ours.mcv : NaN, refMv: x.ref ? x.ref.mv : NaN,
      oursRom: x.ours ? x.ours.romCm : NaN, refRom: x.ref ? x.ref.romCm : NaN })),
  };
}

/**
 * The Vitruve's numbers for a set, typed or pasted: one rep per line, mean velocity (m/s) then range of
 * motion (cm), e.g. "0.62, 48"; a CSV export with column names works as parseReference() reads it. A
 * second number above 3 can't be a speed, so it's the range of motion (parseReference reads the second
 * number as peak velocity).
 */
export function parseVitruve(text) {
  return parseReference(text).map((row) => fin(row.pv) && row.pv > 3 && !fin(row.romCm) ? { ...row, romCm: row.pv, pv: NaN } : row);
}

/** The camera page's set record, as compareSet() rows. */
export const oursFromRecord = (record) => (record?.reps || []).map((x) => ({
  n: x.n, result: x.result, velocity: x.velocity, mcv: x.mcv, mcvOwn: x.mcvOwn, loss: x.loss, pv: x.peak,
  romCm: fin(x.distance) ? x.distance * 100 : NaN, avgPower: x.avgPower,
}));
