// Joins the Vitruve validation pieces so every video is recognised and used (scripts/vbt-batch.mjs):
//   tracker entries  (the user's VBT tracker website: code, Vitruve + Arete numbers per rep, camera spot)
//   Arete records    (set records from the camera pages, carrying the same code and the tracked trace)
//   clips            (the original videos, the code in their name, or matched by name/size/time)
// then checks each one can be trusted, and compares rep start/end rules against the Vitruve's timing.

import { barMetrics, LIFT_THRESHOLD } from './bar3d.js';

/** A video code like BSQ-1205-3 (exercise, month+day, number that day). */
/** A rep one device missed (the tracker saves 'missed'). */
export const isMissed = (v) => /^\s*(missed|miss|x|n\/?a|-)\s*$/i.test(String(v ?? ''));
export const CODE_RE = /\b[A-Z0-9]{2,4}-\d{4}-\d{1,3}\b/;
export const codeIn = (text) => { const m = String(text || '').toUpperCase().match(CODE_RE); return m ? m[0] : null; };
export const validCode = (c) => !!c && CODE_RE.test(String(c).toUpperCase()) && codeIn(c) === String(c).toUpperCase().trim();

// ── Compact traces: heights (m) at full frame rate, small enough to keep in a set record ──
/** [{t, y}] (seconds, metres; y NaN when lost) → { t0, dt: 'ms deltas', y: '0.1 mm deltas, _ for lost' }. */
export function encodeTrace(samples) {
  if (!samples.length) return null;
  const t0 = samples[0].t; let lt = Math.round(t0 * 1000), ly = 0; const dts = [], ys = [];
  for (const s of samples) {
    const tm = Math.round(s.t * 1000); dts.push((tm - lt).toString(36)); lt = tm;
    if (Number.isFinite(s.y)) { const v = Math.round(s.y * 10000); ys.push((v - ly).toString(36)); ly = v; } else ys.push('_');
  }
  return { v: 1, t0: Math.round(t0 * 1000) / 1000, dt: dts.join(','), y: ys.join(',') };
}
export function decodeTrace(enc) {
  if (!enc || !enc.dt) return [];
  const dts = enc.dt.split(','), ys = enc.y.split(',');
  let t = Math.round(enc.t0 * 1000) - parseInt(dts[0], 36), y = 0; const out = [];
  for (let i = 0; i < dts.length; i++) {
    t += parseInt(dts[i], 36);
    if (ys[i] === '_') out.push({ t: t / 1000, y: NaN }); else { y += parseInt(ys[i], 36); out.push({ t: t / 1000, y: y / 10000 }); }
  }
  return out;
}
/** Keep full traces only on the newest `keep` records that have one (storage stays small). */
export function pruneTraces(records, keep = 40) {
  let n = 0;
  for (let i = records.length - 1; i >= 0; i--) {
    const o = records[i] && records[i].observations;
    if (o && o.heights) { if (++n > keep) { delete o.heights; o.trimmed = true; } }
  }
  return records;
}

// ── Joining ──
/** Tracker export ({ exerciseId: { sets } } or [{ id, sets }]) → one entry per video. */
export function trackerEntries(tracker) {
  const docs = Array.isArray(tracker) ? tracker.map((d) => [d.id, d]) : Object.entries(tracker || {});
  const out = [];
  for (const [exId, doc] of docs) for (const s of (doc && doc.sets) || []) out.push({ exId, ...s, code: s.code ? String(s.code).toUpperCase() : null });
  return out;
}
/**
 * entries ↔ Arete records (by code) ↔ clips ({ name, size, path }: by the code in the name, then by the
 * video's name and size as the tracker recorded them). Returns { joined, unmatchedRecords, unmatchedClips }.
 */
export function joinAll({ entries = [], records = [], clips = [] }) {
  const usedR = new Set(), usedC = new Set();
  const joined = entries.map((e) => {
    const record = e.code ? records.find((r, i) => !usedR.has(i) && r && String(r.code || '').toUpperCase() === e.code && (usedR.add(i), true)) || null : null;
    let clip = e.code ? clips.find((c, i) => !usedC.has(i) && codeIn(c.name) === e.code && (usedC.add(i), true)) : null;
    if (!clip && e.video && e.video.name) clip = clips.find((c, i) => !usedC.has(i) && c.name === e.video.name && (!Number.isFinite(e.video.size) || c.size === e.video.size) && (usedC.add(i), true));
    return { entry: e, record, clip: clip || null };
  });
  return {
    joined,
    unmatchedRecords: records.filter((r, i) => !usedR.has(i) && r && r.code),
    unmatchedClips: clips.filter((c, i) => !usedC.has(i)),
  };
}

const paired = (reps = []) => reps.filter((r) => Number(r.vitruve) > 0 && Number(r.arete) > 0);
/** Plain reasons a video can't be trusted (problems), and what's missing but not fatal (notes). */
export function intakeChecks({ entry, record, clip }, { machine = false } = {}) {
  const problems = [], notes = [];
  if (!entry.code) problems.push('No video code');
  else if (!validCode(entry.code)) problems.push(`Video code “${entry.code}” isn’t in the tracker’s format`);
  const reps = entry.reps || [];
  // A rep one device missed is marked 'missed' on its row, so the rows stay lined up; an unmarked gap means
  // the pairs after it may be off by one.
  const nV = reps.filter((r) => Number(r.vitruve) > 0).length, nA = reps.filter((r) => Number(r.arete) > 0).length;
  const marked = reps.filter((r) => isMissed(r.vitruve) || isMissed(r.arete)).length;
  const gaps = reps.map((r, i) => (!(Number(r.vitruve) > 0) && !isMissed(r.vitruve)) || (!(Number(r.arete) > 0) && !isMissed(r.arete)) ? i + 1 : 0).filter(Boolean);
  if (!paired(reps).length) problems.push('No rep has both a Vitruve and an Arete speed');
  else if (gaps.length) problems.push(`Rep${gaps.length > 1 ? 's' : ''} ${gaps.join(', ')} ha${gaps.length > 1 ? 've' : 's'} an empty speed that isn’t marked as missed (Vitruve ${nV}, Arete ${nA}), so the pairs may be off`);
  if (marked) notes.push(`${reps.filter((r) => isMissed(r.arete)).length} rep(s) the camera missed, ${reps.filter((r) => isMissed(r.vitruve)).length} the Vitruve missed`);
  const checks = entry.checks || {}, missing = ['rom', 'cable', 'view', 'reps'].filter((k) => !checks[k]);
  if (missing.length) notes.push(`Session checks not ticked: ${missing.join(', ')}`);
  if (!entry.angle || !entry.distance || !entry.height || !entry.side) notes.push('Camera spot not fully recorded');
  if (!record) notes.push('No Arete record with this code: only the typed numbers can be checked');
  else {
    if (machine && !(record.observations && record.observations.cal)) problems.push('Machine set saved without its tap calibration: the clip can’t be re-run');
    if (!(record.observations && record.observations.heights)) notes.push('No saved trace: rep-edge rules can’t be compared on this set');
  }
  if (!clip) notes.push('Clip not found on the computer yet (upload it with the Dev sheet, the code in its name)');
  return { ok: !problems.length, problems, notes };
}

// ── Rep start/end rules against the Vitruve ──
export const RULES = [
  { id: 'arete', label: `Arete now (${LIFT_THRESHOLD * 100}% of peak, tail model)`, threshold: LIFT_THRESHOLD },
  { id: 't5-notail', label: '5% of peak, no tail', threshold: 0.05, tail: 0 },
  { id: 't10', label: '10% of peak, tail model', threshold: 0.1 },
  { id: 't10-notail', label: '10% of peak, no tail', threshold: 0.1, tail: 0 },
  { id: 't15-notail', label: '15% of peak, no tail', threshold: 0.15, tail: 0 },
];
/**
 * For sets with a saved trace and Vitruve reps: every rule's speeds, paired in order with the Vitruve's.
 * items: [{ samples: [{t,y}], vitruve: [m/s…], minRom }]. Returns rules ranked by mean absolute % error.
 */
export function compareRules(items) {
  const res = RULES.map((rule) => {
    const errs = [];
    for (const it of items) {
      const opts = { minRom: it.minRom ?? 0.05, threshold: rule.threshold, ...(rule.tail === undefined ? {} : { tail: rule.tail }) };
      const reps = barMetrics(it.samples, opts).reps.filter((r) => r.ok);
      reps.forEach((r, i) => { const v = it.vitruve[i]; if (v > 0) errs.push((r.mcv / v - 1) * 100); });
    }
    const n = errs.length, bias = n ? errs.reduce((a, b) => a + b, 0) / n : NaN, mae = n ? errs.reduce((a, b) => a + Math.abs(b), 0) / n : NaN;
    return { ...rule, n, bias, mae };
  });
  return res.filter((r) => r.n).sort((a, b) => a.mae - b.mae);
}

/** Bias, 95% interval and spread (in %) of paired reps. */
export function agreementPct(pairs) {
  const p = pairs.map((x) => (x.arete / x.vitruve - 1) * 100), n = p.length;
  if (!n) return { n: 0, bias: NaN, ci: NaN, sd: NaN };
  const bias = p.reduce((a, b) => a + b, 0) / n, sd = n > 1 ? Math.sqrt(p.reduce((s, x) => s + (x - bias) ** 2, 0) / (n - 1)) : NaN;
  return { n, bias, sd, ci: n > 1 ? 1.96 * sd / Math.sqrt(n) : NaN };
}
export const pairsOf = (entry) => paired(entry.reps).map((r) => ({ vitruve: Number(r.vitruve), arete: Number(r.arete), vitruveRom: Number(r.vitruveRom), areteRom: Number(r.areteRom) }));

// ── Validation statistics against the Vitruve ──
/** Mean absolute error the speed must reach against the Vitruve, m/s — judged on validation sessions only. */
export const MAE_TARGET = 0.05;
/** Paired reps a verdict needs; fewer and the numbers are shown without one. */
export const MIN_VERDICT_PAIRS = 30;
/** Share of sessions held out for validation (never used to choose a rule or a constant). */
export const VALIDATION_SHARE = 1 / 3;

/**
 * Agreement of paired reps ([{ vitruve, arete }], m/s): bias (mean Arete − Vitruve), SD of the differences,
 * MAE, RMSE and the Bland–Altman 95% limits of agreement (bias ± 1.96 SD), all in m/s; bias and MAE also in %
 * of the Vitruve. verdict: whether the MAE target is met ('few' under MIN_VERDICT_PAIRS pairs).
 */
export function velocityStats(pairs) {
  const p = pairs.filter((x) => x.vitruve > 0 && x.arete > 0), n = p.length;
  if (!n) return { n: 0, bias: NaN, sd: NaN, mae: NaN, rmse: NaN, loa: [NaN, NaN], biasPct: NaN, maePct: NaN, verdict: 'few' };
  const d = p.map((x) => x.arete - x.vitruve), pct = p.map((x) => (x.arete / x.vitruve - 1) * 100);
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const bias = avg(d), sd = n > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - bias) ** 2, 0) / (n - 1)) : NaN;
  const mae = avg(d.map(Math.abs)), rmse = Math.sqrt(avg(d.map((x) => x * x)));
  return { n, bias, sd, mae, rmse, loa: [bias - 1.96 * sd, bias + 1.96 * sd], biasPct: avg(pct), maePct: avg(pct.map(Math.abs)),
    verdict: n < MIN_VERDICT_PAIRS ? 'few' : mae <= MAE_TARGET ? 'met' : 'not met' };
}

/**
 * Rep counting against the reps that happened. sets: [{ rows: the tracker's reps (one row per rep done; a
 * device that missed one is marked 'missed' on its row), counted: the Arete set record's count, or null }].
 * missed: reps the camera didn't count; extra: reps Arete counted beyond those it caught (a set record is
 * needed to see them: the tracker has a row only for reps that happened); exact: sets with a record whose
 * count was right (exactRate is over those sets).
 */
export function countStats(sets) {
  let reps = 0, missed = 0, extra = 0, areteCounted = 0, withRecord = 0, exact = 0;
  for (const s of sets) {
    const rows = s.rows || [], m = rows.filter((r) => isMissed(r.arete)).length, caught = rows.length - m;
    reps += rows.length; missed += m;
    if (Number.isFinite(s.counted)) {
      withRecord++; areteCounted += s.counted;
      extra += Math.max(0, s.counted - caught);
      if (s.counted === rows.length) exact++;
    }
  }
  return { sets: sets.length, reps, missed, extra, withRecord, exact,
    missedRate: reps ? missed / reps : NaN, falsePositiveRate: areteCounted ? extra / areteCounted : NaN, exactRate: withRecord ? exact / withRecord : NaN };
}

/**
 * Reps Arete counted but gave no trusted speed, from set records: no speed at all (velocity not 'ok'), or
 * a speed marked unsuitable (the camera saw the movement edge-on). Returns { counted, noSpeed, badView, pct }.
 */
export function rejectedStats(records) {
  let counted = 0, noSpeed = 0, badView = 0;
  for (const r of records) for (const x of (r && r.reps) || []) {
    if (x.result !== 'counted') continue;
    counted++;
    if (x.velocity !== 'ok') noSpeed++; else if (x.cameraView && x.cameraView.ok === false) badView++;
  }
  return { counted, noSpeed, badView, pct: counted ? ((noSpeed + badView) / counted) * 100 : NaN };
}

/**
 * Tuning or validation, by session (date + visit): a fixed hash, so a session never changes side as more
 * are filmed, and about VALIDATION_SHARE of them are held out. A set may name its side (split: 'tuning').
 */
export function splitOf(entry) {
  if (entry && (entry.split === 'tuning' || entry.split === 'validation')) return entry.split;
  const key = `${entry?.date || ''}#${entry?.visit || 1}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return (h % 1000) / 1000 < VALIDATION_SHARE ? 'validation' : 'tuning';
}

/**
 * One row per rep for the validation export (reps.csv): what each device read, where the camera stood, how
 * Arete measured and how sure it was. entry: a tracker entry; record: its Arete set record (or null).
 */
export function repRows(entry, record, exercise = '') {
  const rows = [], recReps = (record && record.reps) || [];
  const counted = recReps.filter((x) => x.result === 'counted');
  let k = 0; // the record's counted reps, in the order of the tracker's rows the camera caught
  (entry.reps || []).forEach((r, i) => {
    const a = isMissed(r.arete) ? null : counted[k++] || null;
    rows.push({
      code: entry.code || '', exercise: exercise || entry.exId || '', kg: entry.kg ?? '', session: `${entry.date || ''}#${entry.visit || 1}`, split: splitOf(entry),
      rep: i + 1, vitruve: isMissed(r.vitruve) ? 'missed' : Number(r.vitruve) || '', arete: isMissed(r.arete) ? 'missed' : Number(r.arete) || '',
      vitruveRom: Number(r.vitruveRom) || '', areteRom: Number(r.areteRom) || '',
      aretePeak: a && Number.isFinite(a.peak) ? a.peak : '', concentricS: a && Number.isFinite(a.T) ? a.T : '',
      angle: entry.angle || '', distance: entry.distance || '', height: entry.height || '', side: entry.side || '', lens: entry.lens || record?.lens || '',
      calibration: record ? record.calibration?.version || record.calibration?.method || record.source || '' : '',
      viewScore: a && a.cameraView ? a.cameraView.score : '', estimate: a ? !!(a.estimate || (a.cameraView && a.cameraView.ok === false)) : '',
      accepted: record ? !!record.quality?.accepted : '', rejected: a && a.velocity !== 'ok' ? a.why || 'no speed' : '',
      // How far the rep's speed could be trusted when it was measured (measurementQuality.js), and the feed it came from.
      quality: a?.measurementQuality?.class || '', fps: record ? record.timing?.fps ?? record.fps ?? '' : '', model: record?.timing?.model || '',
    });
  });
  return rows;
}
export const REP_COLUMNS = ['code', 'exercise', 'kg', 'session', 'split', 'rep', 'vitruve', 'arete', 'vitruveRom', 'areteRom', 'aretePeak', 'concentricS', 'angle', 'distance', 'height', 'side', 'lens', 'calibration', 'viewScore', 'estimate', 'accepted', 'rejected', 'quality', 'fps', 'model'];
// ── Systematic errors (stage 8): what kind of error, and what it goes with ──
// 97.5% point of Student's t (a close fit for df ≥ 3; 1.96 in the limit).
const t975 = (df) => (df >= 1 ? 1.959964 + 2.37 / df + 2.8 / (df * df) : NaN);
const SPEED_BANDS = [[0, 0.5, 'under 0.5 m/s'], [0.5, 0.8, '0.5–0.8 m/s'], [0.8, 1.1, '0.8–1.1 m/s'], [1.1, Infinity, 'over 1.1 m/s']];
/** The factors a rep's error is split by (repRows' columns), with how each value is named. */
export const ERROR_FACTORS = {
  exercise: (r) => r.exercise || null,
  angle: (r) => r.angle || null, distance: (r) => r.distance || null, height: (r) => r.height || null, side: (r) => r.side || null,
  lens: (r) => r.lens || null, calibration: (r) => r.calibration || null, quality: (r) => r.quality || null, model: (r) => r.model || null,
  fps: (r) => { const f = Number(r.fps); return f > 0 ? (f < 24 ? 'under 24 fps' : f < 50 ? '24–49 fps' : '50+ fps') : null; },
  speed: (r) => { const v = Number(r.vitruve); const b = SPEED_BANDS.find(([lo, hi]) => v >= lo && v < hi); return v > 0 && b ? b[2] : null; },
};

/**
 * What kind of error the paired reps show, and what it goes with. rows: repRows() rows (or { vitruve, arete } in
 * m/s, with any of ERROR_FACTORS' columns, vitruveRom/areteRom for the distance/timing split). Diagnose on tuning
 * sessions: the held-out sessions judge the result, never choose it.
 *   fit: Arete = intercept + slope × Vitruve (least squares; the Vitruve taken as the reference), with 95% intervals.
 *     A slope away from 1 is proportional error (a scale: plate size, height, lens field of view, camera distance);
 *     an intercept away from 0 with the slope near 1 is a constant offset (where reps start and end).
 *   split: of the % error, how much is distance (ROM) and how much timing (duration), when both ROMs are known.
 *   factors: each factor's share of the variance of the % error (η²), its groups' bias and MAE in %, ranked.
 *   findings: plain sentences, most important first. kind: 'proportional' | 'constant' | 'both' | 'bias' (a mean
 *     error the fit can't attribute, often a narrow speed range) | 'none' | 'few'.
 */
export function diagnoseErrors(rows, { minPairs = 10, minGroup = 5 } = {}) {
  const p = rows.map((r) => ({ ...r, vitruve: Number(r.vitruve), arete: Number(r.arete) })).filter((r) => r.vitruve > 0 && r.arete > 0);
  const n = p.length;
  if (n < minPairs) return { n, kind: 'few', fit: null, split: null, factors: [], findings: [`${n} paired reps: ${minPairs} are needed before errors can be told apart`] };
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const x = p.map((r) => r.vitruve), y = p.map((r) => r.arete), mx = avg(x), my = avg(y);
  const sxx = x.reduce((a, v) => a + (v - mx) ** 2, 0), sxy = x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0);
  const slope = sxx > 0 ? sxy / sxx : NaN, intercept = my - slope * mx;
  const res = y.map((v, i) => v - (intercept + slope * x[i])), s2 = res.reduce((a, e) => a + e * e, 0) / Math.max(1, n - 2), t = t975(n - 2);
  const seSlope = Math.sqrt(s2 / sxx), seInt = Math.sqrt(s2 * (1 / n + (mx * mx) / sxx));
  const fit = { slope, slopeCi: [slope - t * seSlope, slope + t * seSlope], intercept, interceptCi: [intercept - t * seInt, intercept + t * seInt], residualSd: Math.sqrt(s2), speedRange: [Math.min(...x), Math.max(...x)] };
  // Proportional only when the speeds span enough to tell a slope from an offset (0.25 m/s between the slowest and fastest).
  const spread = fit.speedRange[1] - fit.speedRange[0] >= 0.25;
  const proportional = spread && (fit.slopeCi[0] > 1 || fit.slopeCi[1] < 1) && Math.abs(slope - 1) >= 0.02;
  const constant = (fit.interceptCi[0] > 0 || fit.interceptCi[1] < 0) && Math.abs(intercept) >= 0.01;
  // The mean % error and its 95% interval: systematic even when the fit can't say which kind.
  const pct = p.map((r) => (r.arete / r.vitruve - 1) * 100), mp = avg(pct);
  const sdp = Math.sqrt(pct.reduce((a, v) => a + (v - mp) ** 2, 0) / Math.max(1, n - 1)), cip = t975(n - 1) * sdp / Math.sqrt(n);
  const biased = Math.abs(mp) >= 1 && Math.abs(mp) > cip;
  const kind = proportional && constant ? 'both' : proportional ? 'proportional' : constant ? 'constant' : biased ? 'bias' : 'none';
  // Distance vs timing: ln(Arete/Vitruve) = ln(ROM ratio) − ln(duration ratio).
  const roms = p.filter((r) => Number(r.vitruveRom) > 0 && Number(r.areteRom) > 0);
  let split = null;
  if (roms.length >= minGroup) {
    const tot = avg(roms.map((r) => Math.log(r.arete / r.vitruve))), dist = avg(roms.map((r) => Math.log(Number(r.areteRom) / Number(r.vitruveRom))));
    split = { n: roms.length, totalPct: (Math.exp(tot) - 1) * 100, distancePct: (Math.exp(dist) - 1) * 100, timingPct: (Math.exp(tot - dist) - 1) * 100 };
  }
  // Each factor's groups, and its share of the % error's variance (between-group sum of squares / total).
  const sst = pct.reduce((a, v) => a + (v - mp) ** 2, 0);
  const factors = [];
  for (const [name, key] of Object.entries(ERROR_FACTORS)) {
    const m = new Map();
    p.forEach((r, i) => { const k = key(r); if (k == null || k === '') return; if (!m.has(k)) m.set(k, []); m.get(k).push(pct[i]); });
    const groups = [...m].filter(([, v]) => v.length >= minGroup).map(([value, v]) => ({ value, n: v.length, biasPct: avg(v), maePct: avg(v.map(Math.abs)) }));
    if (groups.length < 2) continue;
    const used = groups.reduce((a, g) => a + g.n, 0);
    const ssb = groups.reduce((a, g) => a + g.n * (g.biasPct - mp) ** 2, 0);
    factors.push({ factor: name, eta2: sst > 0 ? ssb / sst : 0, covered: used / n, groups: groups.sort((a, b) => Math.abs(b.biasPct) - Math.abs(a.biasPct)) });
  }
  factors.sort((a, b) => b.eta2 - a.eta2);
  const f1 = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`, f3 = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(3)}`;
  const findings = [];
  if (proportional) findings.push(`Proportional error: Arete reads ${f1((slope - 1) * 100)} per unit of speed (slope ${slope.toFixed(3)}, 95% ${fit.slopeCi[0].toFixed(3)}–${fit.slopeCi[1].toFixed(3)}): a scale problem (plate size, height, lens field of view, camera distance)`);
  if (constant) findings.push(`Constant offset: ${f3(intercept)} m/s at every speed (95% ${f3(fit.interceptCi[0])} to ${f3(fit.interceptCi[1])}): where reps start and end (see the rule table)`);
  if (kind === 'bias') findings.push(`Overall bias ${f1(mp)} (95% ±${cip.toFixed(1)}%): systematic, but ${spread ? 'neither clearly a scale error nor an offset' : `the speeds span only ${fit.speedRange[0].toFixed(2)}–${fit.speedRange[1].toFixed(2)} m/s, too little to tell a scale error from an offset: film lighter and heavier sets`}`);
  if (split && Math.max(Math.abs(split.distancePct), Math.abs(split.timingPct)) >= 1) findings.push(Math.abs(split.distancePct) >= Math.abs(split.timingPct) ? `Most of the error is distance: ROM reads ${f1(split.distancePct)} (timing ${f1(split.timingPct)})` : `Most of the error is timing: durations make speed read ${f1(split.timingPct)} (distance ${f1(split.distancePct)})`);
  for (const fx of factors.filter((q) => q.eta2 >= 0.1).slice(0, 3)) {
    const g = fx.groups[0];
    findings.push(`${fx.factor} explains ${Math.round(fx.eta2 * 100)}% of the error's spread: ${g.value} reads ${f1(g.biasPct)} (${g.n} reps)`);
  }
  if (!findings.length) findings.push('No systematic error stands out: what remains is rep-to-rep scatter');
  return { n, kind, fit, biasPct: mp, biasCiPct: cip, split, factors, findings };
}

/** Rows → CSV text (quoted where needed). */
export const toCsv = (rows, cols = REP_COLUMNS) => [cols.join(','), ...rows.map((r) => cols.map((c) => { const v = String(r[c] ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(','))].join('\n') + '\n';

/**
 * What has reached Claude, set by set (Speed accuracy's "What Claude can see"). records: this phone's
 * Arete set records; sandboxTries: this phone's sandbox tries; status: the dev server's vbt-status (null
 * when not on the dev server). Every problem names the set or clip, so nothing is guessed.
 * Returns { phone, computer, problems: [{ kind, code?, text }], allGood }.
 */
export function claudeSees({ records = [], sandboxTries = [], status = null, phoneClips = [] } = {}) {
  const coded = records.filter((r) => validCode(r?.code));
  // The machine camera is only used for Vitruve checks, so its sets need a code; ordinary workout sets don't.
  const uncoded = records.filter((r) => r && !validCode(r.code) && r.source === 'machine');
  const problems = [];
  for (const r of uncoded) problems.push({ kind: 'noCode', text: `A set from ${r.at ? new Date(r.at).toLocaleString() : 'an unknown time'} has no video code, so its clip can’t be matched` });
  // Videos still on the phone (clip vault): none of them has reached Claude yet.
  for (const c of phoneClips) problems.push({ kind: 'clipOnPhone', code: c.code || undefined, text: `${c.code || 'A video with no code'}: still on this phone (tap Send everything to the computer)` });
  const phone = { sets: coded.length, uncoded: uncoded.length, sandboxTries: sandboxTries.length, clips: phoneClips.length };
  if (!status) return { phone, computer: null, problems, allGood: false };
  const exported = new Set(status.records?.codes || []);
  const clipCodes = new Map();
  for (const c of status.clips || []) for (const k of c.codes || []) clipCodes.set(k, c);
  const tracker = new Set(status.tracker?.codes || []);
  for (const r of coded) {
    const k = String(r.code).toUpperCase();
    if (!exported.has(k)) problems.push({ kind: 'notExported', code: k, text: `${k}: the set isn’t on the computer yet (tap Send everything to the computer)` });
    if (!clipCodes.has(k) && phoneClips.some((c) => c.code === k)) continue;
    if (!clipCodes.has(k)) problems.push({ kind: 'noClip', code: k, text: `${k}: no clip on the computer with this code in its name or note (send it from the phone that filmed it, or upload it with the Dev sheet into the vbt folder)` });
    else if (!clipCodes.get(k).framesRead) problems.push({ kind: 'framesNotRead', code: k, text: `${k}: the clip is there, but its frames haven’t been read yet (tap Analyse on it in the Dev sheet)` });
  }
  const mine = new Set(coded.map((r) => String(r.code).toUpperCase()));
  for (const c of status.clips || []) if (!c.codes?.length) problems.push({ kind: 'clipNoCode', text: `${c.name}: this clip has no video code in its name or note` });
  for (const k of tracker) if (!mine.has(k) && !exported.has(k)) problems.push({ kind: 'trackerOnly', code: k, text: `${k}: on the tracker, but no Arete set has this code` });
  const sbxOnComputer = new Set(status.sandbox?.codes || []);
  const sbxClips = new Set((status.sandboxClips || []).flatMap((c) => c.codes || []));
  for (const t of sandboxTries) {
    if (!sbxOnComputer.has(t.code)) problems.push({ kind: 'sandboxNotSent', code: t.code, text: `${t.code}: sandbox try not on the computer yet (Send to Claude on the sandbox page)` });
    else if (t.video && !sbxClips.has(t.code)) problems.push({ kind: 'sandboxNoClip', code: t.code, text: `${t.code}: the try’s numbers are there, but not its video` });
  }
  const computer = {
    setsExported: status.records?.count ?? 0, exportedAt: status.records?.exportedAt || null,
    clips: (status.clips || []).length, clipsRead: (status.clips || []).filter((c) => c.framesRead).length,
    trackerSets: status.tracker?.sets ?? 0, trackerAt: status.tracker?.at || null,
    sandboxTries: status.sandbox?.tries ?? 0, sandboxClips: (status.sandboxClips || []).length,
    reportAt: status.report?.at || null,
  };
  return { phone, computer, problems, allGood: problems.length === 0 };
}
