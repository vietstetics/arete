// Agreement and rep-detection statistics for the Validation Lab. Pure, shared by the lab page, the CLI and
// tests. Units: speeds m/s, ROM metres in and centimetres out, times seconds in and milliseconds out,
// velocity loss in percentage points.
//
// The reference (e.g. a Vitruve) is a practical device with its own error, not ground truth: "error" here
// means ARETE minus the reference.

import { MIN_PAIRS_FOR_VERDICT } from './protocol.js';

const fin = Number.isFinite;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const sd = (xs) => { if (xs.length < 2) return NaN; const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };

/**
 * Speed agreement for pairs [{ arete, ref, participant? }] (m/s).
 * bias = mean(arete − ref); mae; medianAE; rmse; sd of differences; 95% limits (bias ± 1.96 sd);
 * proportional bias = least-squares slope of the difference against the pair's mean (a slope near 0 means
 * the error doesn't grow with speed); repeated = limits allowing for several reps per participant
 * (Bland & Altman 2007, true value varying): between-participant spread of mean differences is added to
 * the within-participant spread, so many reps from one person don't make the limits look narrower.
 */
export function agreement(pairs) {
  const ps = pairs.filter((p) => fin(p.arete) && fin(p.ref));
  const n = ps.length;
  if (!n) return { n: 0 };
  const d = ps.map((p) => p.arete - p.ref), m = ps.map((p) => (p.arete + p.ref) / 2);
  const bias = mean(d), s = sd(d), absd = d.map(Math.abs);
  const refMean = mean(ps.map((p) => p.ref));
  let slope = NaN, intercept = NaN;
  if (n >= 3) {
    const mm = mean(m), md = bias;
    const sxx = m.reduce((a, x) => a + (x - mm) ** 2, 0), sxy = m.reduce((a, x, i) => a + (x - mm) * (d[i] - md), 0);
    if (sxx > 0) { slope = sxy / sxx; intercept = md - slope * mm; }
  }
  return {
    n, bias, sd: s, mae: mean(absd), medianAE: median(absd), rmse: Math.sqrt(mean(d.map((x) => x * x))),
    within05: absd.filter(x => x <= 0.05 + 1e-12).length / n,
    loa: fin(s) ? [bias - 1.96 * s, bias + 1.96 * s] : null,
    proportional: { slope, intercept },
    biasPct: refMean > 0 ? (100 * bias) / refMean : NaN, maePct: refMean > 0 ? (100 * mean(absd)) / refMean : NaN,
    repeated: repeatedLimits(ps, d),
  };
}

/** Bland–Altman limits for several pairs per participant (true value varies). null without 2+ participants. */
export function repeatedLimits(ps, d = ps.map((p) => p.arete - p.ref)) {
  const groups = new Map();
  ps.forEach((p, i) => { const k = p.participant ?? '?'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d[i]); });
  const k = groups.size, n = d.length;
  if (k < 2 || n <= k) return null;
  const grand = mean(d);
  let ssw = 0, ssb = 0, sumM2 = 0;
  for (const g of groups.values()) { const gm = mean(g); ssw += g.reduce((a, x) => a + (x - gm) ** 2, 0); ssb += g.length * (gm - grand) ** 2; sumM2 += g.length ** 2; }
  const msw = ssw / (n - k), msb = ssb / (k - 1);
  const divisor = (n * n - sumM2) / ((k - 1) * n);
  const between = Math.max(0, (msb - msw) / divisor);
  const total = Math.sqrt(between + msw);
  return { participants: k, sd: total, loa: [grand - 1.96 * total, grand + 1.96 * total], withinSd: Math.sqrt(msw), betweenSd: Math.sqrt(between) };
}

/**
 * Rep detection over sets. Each set: { counted: ARETE counted reps, matched: counted reps matched to a
 * reference rep, references: reference reps, measuredMatched: matched reps that also have an ARETE speed }.
 * precision = matched / counted; recall = matched / references; false-positive rate = 1 − precision;
 * missed rate = 1 − recall; coverage = matched reps with a speed / references.
 */
export function detection(sets) {
  let counted = 0, matched = 0, references = 0, measured = 0;
  for (const s of sets) { counted += s.counted || 0; matched += s.matched || 0; references += s.references || 0; measured += s.measuredMatched || 0; }
  const precision = counted ? matched / counted : NaN, recall = references ? matched / references : NaN;
  return { sets: sets.length, counted, matched, references, falseReps: counted - matched, missedReps: references - matched,
    precision, recall, falsePositiveRate: counted ? 1 - precision : NaN, missedRate: references ? 1 - recall : NaN,
    coverage: references ? measured / references : NaN };
}

/** Mean absolute error of a paired field; scale converts units (e.g. 100 for m → cm, 1000 for s → ms). */
export function pairedMae(pairs, a, b, scale = 1) {
  const ds = pairs.filter((p) => fin(p[a]) && fin(p[b])).map((p) => Math.abs(p[a] - p[b]) * scale);
  return { n: ds.length, mae: ds.length ? mean(ds) : NaN, bias: ds.length ? mean(pairs.filter((p) => fin(p[a]) && fin(p[b])).map((p) => (p[a] - p[b]) * scale)) : NaN };
}

/**
 * Velocity loss error per set, in percentage points: loss = (fastest − last) / fastest × 100 over the
 * set's matched reps, for each system, then |ARETE − reference|. Sets need 3+ matched reps.
 */
export function velocityLossError(setsOfPairs) {
  const errs = [];
  for (const pairs of setsOfPairs) {
    const ps = pairs.filter((p) => fin(p.arete) && fin(p.ref));
    if (ps.length < 3) continue;
    const loss = (xs) => { const best = Math.max(...xs); return best > 0 ? (100 * (best - xs[xs.length - 1])) / best : NaN; };
    const e = Math.abs(loss(ps.map((p) => p.arete)) - loss(ps.map((p) => p.ref)));
    if (fin(e)) errs.push(e);
  }
  return { sets: errs.length, mae: errs.length ? mean(errs) : NaN };
}

/** Split pairs by a field (or function) and compute agreement for each group, sample size included. */
export function byGroup(pairs, key) {
  const f = typeof key === 'function' ? key : (p) => p[key];
  const groups = new Map();
  for (const p of pairs) { const k = f(p) ?? 'not recorded'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  return [...groups.entries()].map(([group, ps]) => ({ group: String(group), ...agreement(ps) })).sort((a, b) => b.n - a.n);
}

/** Speed bands for "error by lifting speed" (m/s, by the reference reading). */
export const SPEED_BANDS = [[0, 0.3, '< 0.30'], [0.3, 0.5, '0.30–0.50'], [0.5, 0.75, '0.50–0.75'], [0.75, 1, '0.75–1.00'], [1, Infinity, '≥ 1.00']];
export const speedBand = (v) => (SPEED_BANDS.find(([lo, hi]) => v >= lo && v < hi) || [, , 'unknown'])[2];

/**
 * Each target as met / not met / not enough data. summary: { agreement, detection, romMaeCm, timingMaeMs,
 * velocityLossMaePts }. A verdict needs minPairs pairs; below that it is null (never "met").
 */
export function judgeTargets(summary, targets, minPairs = MIN_PAIRS_FOR_VERDICT) {
  const a = summary.agreement || {}, det = summary.detection || {};
  const enough = (a.n || 0) >= minPairs;
  const rows = [
    ['mae', 'Mean velocity MAE (m/s)', a.mae, (v, t) => v <= t, enough],
    ['within05', 'Share within ±0.05 m/s', a.within05, (v, t) => v >= t, enough],
    ['rmse', 'Mean velocity RMSE (m/s)', a.rmse, (v, t) => v <= t, enough],
    ['absBias', 'Absolute mean bias (m/s)', fin(a.bias) ? Math.abs(a.bias) : NaN, (v, t) => v <= t, enough],
    ['romMaeCm', 'Range-of-motion MAE (cm)', summary.romMaeCm, (v, t) => v <= t, (summary.romN || 0) >= minPairs],
    ['timingMaeMs', 'Concentric timing MAE (ms)', summary.timingMaeMs, (v, t) => v <= t, (summary.timingN || 0) >= minPairs],
    ['precision', 'Rep detection precision', det.precision, (v, t) => v >= t, (det.counted || 0) >= minPairs],
    ['recall', 'Rep detection recall', det.recall, (v, t) => v >= t, (det.references || 0) >= minPairs],
    ['coverage', 'Measurement coverage', det.coverage, (v, t) => v >= t, (det.references || 0) >= minPairs],
    ['velocityLossMaePts', 'Velocity loss MAE (points)', summary.velocityLossMaePts, (v, t) => v <= t, (summary.velocityLossSets || 0) >= 10],
  ];
  return rows.filter(([k]) => targets[k] != null).map(([key, label, value, pass, ok]) => ({
    key, label, value: fin(value) ? value : null, target: targets[key],
    met: !ok || !fin(value) ? null : pass(value, targets[key]),
  }));
}

/**
 * ICC(2,1): two-way random effects, absolute agreement, single measurement (Shrout & Fleiss 1979), for
 * repeated trials of the same reps or the same lifters. rows: [[trial1, trial2, …], …] (one row per subject,
 * every row the same length, k ≥ 2). ci: 95% percentile bootstrap over subjects (seeded, so it repeats).
 */
export function icc21(rows, { boot = 2000, seed = 1 } = {}) {
  const ok = rows.filter((r) => r.length >= 2 && r.every(fin));
  const k = ok[0]?.length, n = ok.length;
  if (!n || n < 3 || ok.some((r) => r.length !== k)) return { n, k: k || 0, icc: NaN, ci: [NaN, NaN] };
  const est = (rs) => {
    const N = rs.length, all = rs.flat(), g = mean(all);
    const rowM = rs.map(mean), colM = Array.from({ length: k }, (_, j) => mean(rs.map((r) => r[j])));
    const ssR = k * rowM.reduce((a, m) => a + (m - g) ** 2, 0), ssC = N * colM.reduce((a, m) => a + (m - g) ** 2, 0);
    const ssE = all.reduce((a, x) => a + (x - g) ** 2, 0) - ssR - ssC;
    const msR = ssR / (N - 1), msC = ssC / (k - 1), msE = ssE / ((N - 1) * (k - 1));
    return (msR - msE) / (msR + (k - 1) * msE + (k * (msC - msE)) / N);
  };
  let s = seed >>> 0; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const bs = [];
  for (let b = 0; b < boot; b++) { const v = est(Array.from({ length: n }, () => ok[Math.floor(rnd() * n)])); if (fin(v)) bs.push(v); }
  bs.sort((a, b) => a - b);
  return { n, k, icc: est(ok), ci: bs.length ? [bs[Math.floor(0.025 * bs.length)], bs[Math.ceil(0.975 * bs.length) - 1]] : [NaN, NaN] };
}

/** Typical error (Hopkins): SD of the trial-to-trial differences ÷ √2, for pairs [[trial1, trial2], …]; cv% when means are given. */
export function typicalError(pairs) {
  const ps = pairs.filter((p) => fin(p[0]) && fin(p[1]));
  const te = sd(ps.map((p) => p[1] - p[0])) / Math.SQRT2;
  const m = ps.length ? mean(ps.map((p) => (p[0] + p[1]) / 2)) : NaN;
  return { n: ps.length, te, cvPct: m ? (100 * te) / m : NaN };
}
