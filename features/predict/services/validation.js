// ARETE Predict independent validation (spec §48–§52, §61, §68): how every prediction model is tested before
// anyone is shown it. Pure functions over adapted sets (measurement.js adaptSet); the CLI (scripts/predict/cli.mjs)
// reads the data, keeps the final-test ledger and writes the reports.
//
//   Partitions (§49). Personal models fit on earlier sessions, choose between candidate models walk-forward on the
//   sessions after, and are tested once on the latest session(s), which neither step saw. Population models (ARETE
//   fits none) would be grouped by participant with a fixed hash, so one person's data never sits in two
//   partitions. Repetitions of one set always stay together; leakageCheck proves it for any split.
//   Outcomes (§50). Each evaluation pairs a prediction made only from data before it with the outcome the spec names:
//   a measured 1RM, the count of a confirmed failure set, the velocity achieved at a suggested load, repeated
//   warm-up measurements. Reference-device (Vitruve) readings are never an outcome here: they validate the speed
//   measurement, not the predictions made from it.
//   Final-test looks (§61). Recorded in a ledger: a second model version evaluated on the same final sessions spends
//   that test, as the Validation Lab's val_final_evaluate does for camera accuracy.
//   Release (§52). Nothing here promotes a model to release-eligible: an evaluation can only make a model ready for a
//   person's review of its bias, coverage, individual errors and failure modes.
import { errorMetrics, metricsBy, mean, sd, tCdf } from './stats.js';
import { evaluateProfiles, evaluateOneRm, calibrationPoints, calibrationSessions, fitProfile, PROVISIONAL_E1RM_MAPE } from './strength.js';
import { repetitionModels, failureLabels, PROVISIONAL_RIR_MAE, REPETITIONS_VERSION } from './repetitions.js';
import { readiness, readinessHistory, readinessBaseline, standardVelocity, MIN_VARIABILITY_SESSIONS } from './readiness.js';
import { recoveryObservations, sameLoad } from './fatigue.js';
import { comparabilityKey } from './measurement.js';
import { checkMeasurement, reason } from './eligibility.js';
import { fingerprint } from './personalModels.js';
import { MODELS, modelById } from '../data/models.js';
import { agreement } from '../../validation/stats.js';

export const VALIDATION_VERSION = '1.0.0';
export const PARTITIONS = ['development', 'selection', 'final'];
/** The velocity a suggested load is judged by: the load–velocity profile's own definition. */
export const ACHIEVED_DEFINITION = 'fastest of the first three valid repetitions (mean concentric velocity) of the first set at that load, with maximal intent: the profile’s own definition';
const finite = Number.isFinite;
const LEVEL = 0.95;
const DAY = 864e5;
const sessionIdOf = (s) => s.sessionId ?? (finite(s.at) ? `day:${new Date(s.at).toISOString().slice(0, 10)}` : null);

// ── Partitions (spec §49) ────────────────────────────────────────────────────────────────────────────────────
/**
 * Walk-forward folds for a personal model. Sessions are ordered by their first row's time. The latest `final`
 * sessions are the independent test (fitted on every earlier session); each session between the first `minTrain`
 * and the final ones is a selection step (fitted only on the sessions before it).
 * → { sessions, development, selection: [{ train, test }], final: { train, test } | null, reasons }
 */
export function sessionFolds(rows, { sessionOf = sessionIdOf, atOf = (r) => r.at, final = 1, minTrain = 1 } = {}) {
  const first = new Map();
  for (const r of rows) {
    const s = sessionOf(r), t = atOf(r);
    if (s == null || !finite(t)) continue;
    if (!first.has(s) || t < first.get(s)) first.set(s, t);
  }
  const sessions = [...first].sort((a, b) => a[1] - b[1] || String(a[0]).localeCompare(String(b[0]))).map(([s]) => s);
  const m = sessions.length, enough = m >= minTrain + final;
  const pool = enough ? sessions.slice(0, m - final) : sessions;
  const selection = [];
  for (let j = minTrain; j < pool.length; j++) selection.push({ train: pool.slice(0, j), test: pool[j] });
  return {
    sessions, development: pool.slice(0, minTrain), selection, final: enough ? { train: pool, test: sessions.slice(m - final) } : null,
    reasons: enough ? [] : [reason('insufficient-history', `An independent test needs ${minTrain + final} sessions; ${m} recorded.`)],
  };
}

/** The rows of the given sessions. */
export const rowsIn = (rows, ids, sessionOf = sessionIdOf) => { const keep = new Set([].concat(ids)); return rows.filter((r) => keep.has(sessionOf(r))); };

/**
 * Population models (spec §49): every participant's data in one partition, by a fixed hash of the participant
 * code. `fractions` must be given ({ development, selection, final }, summing to 1): no default split is assumed.
 */
export function partitionParticipants(rows, { participantOf = (r) => r.userId, fractions, salt = 'arete-predict-partition-v1' } = {}) {
  const f = fractions || {};
  const parts = PARTITIONS.map((p) => f[p]);
  if (!parts.every((x) => finite(x) && x >= 0) || Math.abs(parts.reduce((s, x) => s + x, 0) - 1) > 1e-9) throw new Error('fractions must give development, selection and final, summing to 1');
  const assign = (p) => {
    const u = parseInt(fingerprint(`${salt}:${p}`), 16) / 2 ** 32;
    return u < f.development ? 'development' : u < f.development + f.selection ? 'selection' : 'final';
  };
  const out = { development: [], selection: [], final: [], participants: {} };
  for (const r of rows) {
    const p = participantOf(r);
    if (p == null) continue;
    const part = out.participants[p] ?? (out.participants[p] = assign(p));
    out[part].push(r);
  }
  return out;
}

const DEFAULT_GROUPS = { session: sessionIdOf, set: (r) => r.setId ?? null, recording: (r) => r.recordId ?? null, participant: (r) => r.userId ?? null };
/**
 * Leakage between a training and a test partition (spec §49): no session, set (so no repetition of one set),
 * recording or participant on both sides. `temporal`: every training row must precede every test row (personal
 * walk-forward). groups: { name: row → id } to check (pass a subset; participant sharing is expected for personal
 * models, so leave it out there).
 */
export function leakageCheck(train, test, { groups = DEFAULT_GROUPS, temporal = false, atOf = (r) => r.at } = {}) {
  const problems = [];
  for (const [name, of] of Object.entries(groups)) {
    const seen = new Set(train.map(of).filter((x) => x != null));
    const shared = [...new Set(test.map(of).filter((x) => x != null && seen.has(x)))];
    if (shared.length) problems.push({ kind: name, shared });
  }
  if (temporal && train.length && test.length) {
    const lastTrain = Math.max(...train.map(atOf).filter(finite)), firstTest = Math.min(...test.map(atOf).filter(finite));
    if (!(lastTrain < firstTest)) problems.push({ kind: 'time', lastTrain, firstTest });
  }
  return { ok: problems.length === 0, problems };
}

/**
 * What a live prediction may see after repetition i (spec §21, §49): repetitions 1…i, and none of the set's
 * outcomes (failure label, completed count, reported effort, a tested 1RM flag).
 */
export function liveInputs(set, i) {
  const reps = set.reps.slice(0, i);
  return { ...set, reps, completedReps: reps.filter((r) => r.full).length, failure: { confirmed: false, endpoint: null, assisted: false, forcedReps: false },
    reported: { rir: null, rpe: null, enteredAs: null }, tested1RM: null, endedVoluntarily: false };
}

// ── Final-test ledger (spec §61) ─────────────────────────────────────────────────────────────────────────────
/**
 * Record one look at a final test. look: { family, modelId, key, finalSessions: [...], modelVersion, fingerprint, at }.
 * A test is one prediction family (e.g. 'rir': every candidate RIR model) on one setup's final sessions. It stays
 * independent while every look comes from the same model (same fingerprint); a different model evaluated on the same
 * final sessions spends it (independent: false from then on, for every later look).
 * → { ledger (new array), entry }
 */
export function recordFinalLook(ledger = [], look) {
  const testId = JSON.stringify([look.family ?? look.modelId, look.key, [...(look.finalSessions || [])].sort()]);
  const earlier = ledger.filter((e) => e.testId === testId);
  const spent = earlier.some((e) => e.fingerprint !== look.fingerprint || e.independent === false);
  const entry = { ...look, testId, at: look.at ?? Date.now(), looks: earlier.length + 1, repeat: earlier.some((e) => e.fingerprint === look.fingerprint), independent: !spent,
    note: spent ? 'Another model version was already evaluated on these final sessions: this result is a selection result, not an independent test.' : null };
  return { ledger: [...ledger, entry], entry };
}

// ── Statistics for repeated measurements (spec §48, §51) ─────────────────────────────────────────────────────
/** A small deterministic PRNG (mulberry32) so a bootstrap is reproducible. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Cluster (participant- or set-grouped) percentile bootstrap: whole clusters are resampled, so many repetitions
 * from one set or one person don't make an interval look narrower than the data allow.
 * → { estimate, lower, upper, level, clusters, iterations, seed } | null (fewer than two clusters)
 */
export function clusterBootstrap(rows, { clusterOf, statistic, iterations = 2000, level = LEVEL, seed = 1 } = {}) {
  const groups = new Map();
  for (const r of rows) { const k = clusterOf(r); if (k == null) continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const clusters = [...groups.values()], k = clusters.length;
  if (k < 2) return null;
  const rand = seededRandom(seed), stats = [];
  for (let b = 0; b < iterations; b++) {
    const sample = [];
    for (let j = 0; j < k; j++) sample.push(...clusters[Math.floor(rand() * k)]);
    const v = statistic(sample);
    if (finite(v)) stats.push(v);
  }
  stats.sort((x, y) => x - y);
  const q = (p) => stats[Math.min(stats.length - 1, Math.max(0, Math.round(p * (stats.length - 1))))];
  return { estimate: statistic(rows), lower: q((1 - level) / 2), upper: q(1 - (1 - level) / 2), level, clusters: k, iterations: stats.length, seed };
}

/** log C(n, k) by a product of ratios (exact enough for interval counts). */
const logChoose = (n, k) => { let s = 0; for (let i = 1; i <= k; i++) s += Math.log((n - k + i) / i); return s; };
const bounded = (rows) => rows.filter((r) => finite(r.lower) && finite(r.upper) && finite(r.actual));
/**
 * Do intervals cover fewer outcomes than they state (spec §48, §51)? Exact one-sided binomial test of the covered count
 * against the stated level, at the conventional 5% level. Rows from one set or session are not independent, so the
 * test is indicative. → { n, covered, observed, nominal, pLower, undercovers } | null
 */
export function coverageCheck(rows, level = LEVEL) {
  const b = bounded(rows), n = b.length;
  if (!n) return null;
  const k = b.filter((r) => r.actual >= r.lower && r.actual <= r.upper).length;
  let p = 0;
  for (let i = 0; i <= k; i++) p += Math.exp(logChoose(n, i) + i * Math.log(level) + (n - i) * Math.log(1 - level));
  return { n, covered: k, observed: k / n, nominal: level, pLower: Math.min(1, p), undercovers: p < 0.05,
    note: 'Exact one-sided binomial test at the conventional 5% level; repeated measurements make it indicative, not exact.' };
}

/**
 * Empirically calibrated intervals (spec §48): split-conformal factor by which later outcomes say the model's own
 * one-set intervals must be widened to cover `level` of them. Scores are |actual − predicted| / half-width on held-out
 * rows; the factor is the ⌈(n + 1)·level⌉-th smallest score, never below 1 (an ARETE choice: data may widen an interval,
 * never narrow it). Needs n ≥ level / (1 − level) held-out rows (19 at 95%): with fewer, no finite factor exists.
 */
export function conformalScale(rows, level = LEVEL) {
  const scores = bounded(rows).filter((r) => finite(r.predicted) && r.upper > r.lower).map((r) => Math.abs(r.actual - r.predicted) / ((r.upper - r.lower) / 2)).sort((a, b) => a - b);
  const n = scores.length, rank = Math.ceil((n + 1) * level), needed = Math.ceil(level / (1 - level) - 1e-9);
  if (rank > n) return { available: false, n, needed, level, reason: `Needs ${needed} later outcomes with intervals; ${n} so far.` };
  return { available: true, n, needed, level, factor: Math.max(1, scores[rank - 1]), rawQuantile: scores[rank - 1], method: 'split conformal on normalised held-out residuals' };
}

const maeOf = (rows) => { const ok = rows.filter((r) => finite(r.predicted) && finite(r.actual)); return ok.length ? mean(ok.map((r) => Math.abs(r.predicted - r.actual))) : NaN; };
/** Bland–Altman agreement of predictions with outcomes (the Validation Lab's agreement(); clusters as participants). */
export function predictionAgreement(rows, { clusterOf = null } = {}) {
  return agreement(rows.filter((r) => finite(r.predicted) && finite(r.actual)).map((r) => ({ arete: r.predicted, ref: r.actual, participant: clusterOf ? clusterOf(r) : undefined })));
}

// ── Outcome evaluations (spec §50) ───────────────────────────────────────────────────────────────────────────
function eligibleForSpeed(set) {
  return set && !set.synthetic && set.units === 'm/s' && set.intent?.maximal && !set.intent.controlledTempo && set.quality?.accepted && set.loadKg != null && finite(set.at);
}
/** The first eligible set of each (key, session, load) in time order: the least fatigued set at that load. */
function firstSetsAtLoad(sets) {
  const out = [], seen = [];
  for (const s of [...sets].filter(eligibleForSpeed).sort((a, b) => a.at - b.at)) {
    const key = comparabilityKey(s), v = standardVelocity(s);
    if (!key || !v) continue;
    if (seen.some((x) => x.key === key && x.session === sessionIdOf(s) && sameLoad(x.loadKg, s.loadKg))) continue;
    seen.push({ key, session: sessionIdOf(s), loadKg: s.loadKg });
    out.push({ set: s, key, velocity: v.value, repIndex: v.index });
  }
  return out;
}

/**
 * Target-velocity loads that were logged (spec §50): the target against the velocity achieved at the suggested load
 * in a later set of the same session, and the profile's expected velocity at that load (with its one-set interval).
 * Error sign (errorMetrics): predicted − achieved, so positive = the set moved slower than predicted.
 * predictions: [{ id, type: 'target-load', modelId: 'target-load-velocity', status, key, at, sessionId, targetVelocity,
 *   suggestedLoadKg, predictedVelocity: { estimate, lower, upper }, modelVersion }]
 */
export function evaluateTargetLoads(sets, predictions = []) {
  const firsts = firstSetsAtLoad(sets), rows = [], unmatched = [];
  // Logged §54 records (engine.js) keep the load details under details and say eligibility; older results were flat.
  const flat = (x) => ({ ...(x?.details ?? {}), ...x, id: x?.predictionId ?? x?.id ?? null, at: x?.generatedAt ?? x?.at, status: x?.eligibility ?? x?.status });
  for (const p of predictions.map(flat).filter((x) => x?.type === 'target-load' && x.modelId === 'target-load-velocity' && x.status === 'available')) {
    const load = p.suggestedLoadKg ?? p.roundedLoadKg ?? p.value;
    const match = firsts.find((x) => x.key === p.key && x.set.at > p.at && (p.sessionId == null || sessionIdOf(x.set) === p.sessionId) && sameLoad(x.set.loadKg, load));
    if (!match) { unmatched.push({ predictionId: p.id ?? null, at: p.at, reason: 'No eligible set at the suggested load later in that session.' }); continue; }
    const pv = p.predictedVelocity || {};
    rows.push({ predictionId: p.id ?? null, key: p.key, setId: match.set.setId, sessionId: sessionIdOf(match.set), loadKg: match.set.loadKg, target: p.targetVelocity,
      achieved: match.velocity, predictedAtLoad: finite(pv.estimate) ? pv.estimate : null, lower: finite(pv.lower) ? pv.lower : null, upper: finite(pv.upper) ? pv.upper : null,
      errorVsTarget: match.velocity - p.targetVelocity, incrementEffect: finite(pv.estimate) ? pv.estimate - p.targetVelocity : null, modelVersion: p.modelVersion ?? null });
  }
  return {
    method: 'each logged target-velocity load against the velocity achieved at the suggested load later in the same session', definition: ACHIEVED_DEFINITION,
    rows, unmatched,
    prescription: errorMetrics(rows.map((r) => ({ predicted: r.target, actual: r.achieved }))),
    model: errorMetrics(rows.filter((r) => r.predictedAtLoad != null).map((r) => ({ predicted: r.predictedAtLoad, actual: r.achieved, lower: r.lower, upper: r.upper }))),
    incrementEffect: rows.some((r) => r.incrementEffect != null) ? { meanAbs: mean(rows.filter((r) => r.incrementEffect != null).map((r) => Math.abs(r.incrementEffect))),
      note: 'How far the velocity expected at the rounded, programme-limited load is from the target: the part of the miss caused by weight steps.' } : null,
  };
}

/**
 * Replayed prescriptions (no log needed): for the first set at each load in a later session, the velocity the
 * latest earlier profile expected at that load (one-set interval) against the velocity achieved. Only loads inside
 * the profile's calibrated range; calibration sets are left to evaluateProfiles.
 */
export function replayLoadPrescriptions(sets, { level = LEVEL } = {}) {
  const sessions = calibrationSessions(calibrationPoints(sets).points), rows = [], fitted = new Map();
  const profileOf = (c) => { const id = JSON.stringify([c.key, c.sessionId]); if (!fitted.has(id)) fitted.set(id, fitProfile(c, { level })); return fitted.get(id); };
  let noProfile = 0, outsideRange = 0;
  for (const x of firstSetsAtLoad(sets)) {
    if (x.set.calibration?.protocol === 'load-velocity') continue;
    const prior = sessions.filter((c) => c.key === x.key && c.sessionId !== sessionIdOf(x.set) && Math.max(...c.points.map((p) => p.at)) < x.set.at);
    const profile = prior.map(profileOf).filter((p) => p.status === 'available' && p.intervals).at(-1);
    if (!profile) { noProfile++; continue; }
    if (x.set.loadKg < profile.loadRange[0] - 1e-9 || x.set.loadKg > profile.loadRange[1] + 1e-9) { outsideRange++; continue; }
    const pi = profile.fit.predictionInterval(x.set.loadKg, level);
    rows.push({ key: x.key, setId: x.set.setId, sessionId: sessionIdOf(x.set), loadKg: x.set.loadKg, setNumber: x.set.setNumber, restSec: x.set.restSec,
      predicted: pi.estimate, lower: pi.lower, upper: pi.upper, actual: x.velocity, daysSinceCalibration: (x.set.at - profile.calibratedAt) / DAY });
  }
  return { method: 'the latest earlier profile’s expected velocity at each later training load, against the velocity achieved', definition: ACHIEVED_DEFINITION, level,
    rows, noProfile, outsideRange, metrics: errorMetrics(rows), bySetNumber: metricsBy(rows, (r) => r.setNumber ?? null),
    byWeeksSinceCalibration: metricsBy(rows, (r) => `${Math.floor(r.daysSinceCalibration / 7)} wk`) };
}

/** Consecutive-difference trend check (Hopkins 2000): a systematic change between sessions biases the typical error. */
export function trendCheck(values) {
  const d = values.slice(1).map((v, i) => v - values[i]), k = d.length;
  if (k < 2) return null;
  const m = mean(d), s = sd(d);
  if (!(s > 0)) return { meanDiff: m, t: null, df: k - 1, p: null, flagged: false };
  const t = m / (s / Math.sqrt(k)), p = 2 * (1 - tCdf(Math.abs(t), k - 1));
  return { meanDiff: m, t, df: k - 1, p, flagged: p < 0.05,
    note: 'Two-sided t-test of the mean consecutive difference at the conventional 5% level: a flagged trend (learning, training, a changing setup) means the usual-variation band is not a stable baseline.' };
}

/**
 * Readiness (spec §50, §32): repeated-measurement reliability per setup and load, and how often a session landed
 * outside the person's own usual-variation band when judged only from earlier sessions (the real readiness()).
 */
export function evaluateReadiness(sets) {
  const firsts = firstSetsAtLoad(sets), replays = [];
  for (const x of firsts) {
    const r = readiness(x.set, sets.filter((s) => finite(s.at) && s.at < x.set.at));
    if (r.status === 'ok') replays.push({ key: x.key, loadKg: x.set.loadKg, sessionId: sessionIdOf(x.set), at: x.set.at, today: r.today, baseline: r.baseline, sdc95: r.sdc95,
      diffPct: r.diffPct, classification: r.classification, sessions: r.sessions });
  }
  // Reliability: each setup and load's full series (latest session's first set plus its comparable history).
  const groups = [];
  for (const x of [...firsts].reverse()) {
    if (groups.some((g) => g.key === x.key && sameLoad(g.loadKg, x.set.loadKg))) continue;
    const series = [...readinessHistory(x.set, sets, { windowDays: Infinity }).map((o) => ({ sessionId: o.sessionId, at: o.at, value: o.value })),
      { sessionId: sessionIdOf(x.set), at: x.set.at, value: x.velocity }].sort((a, b) => a.at - b.at);
    const base = readinessBaseline(series);
    groups.push({ key: x.key, loadKg: x.set.loadKg, sessions: series.length, median: base.baseline, sd: base.sd, typicalError: base.typicalError,
      typicalErrorPct: base.typicalErrorPct, sdc95: base.sdc95, trend: trendCheck(series.map((o) => o.value)), enough: series.length >= MIN_VARIABILITY_SESSIONS });
  }
  const judged = replays.filter((r) => r.classification !== 'insufficient');
  const count = (c) => replays.filter((r) => r.classification === c).length;
  return {
    method: 'reliability from each setup and load’s comparable sessions; each session classified only from the sessions before it', groups,
    replays, classifications: { above: count('above'), within: count('within'), below: count('below'), insufficient: count('insufficient') },
    withinBand: judged.length ? count('within') / judged.length : null,
    note: 'With no real change in performance, almost every session should fall within the band (it is built for the difference of two single measurements, so a median baseline makes it conservative). Readiness makes no strength prediction, so there is no same-day strength outcome to compare.',
  };
}

/** Performance recovery (spec §37–§38, §50): observations collected; no recovery prediction exists to evaluate. */
export function evaluateRecovery(sets) {
  const bySession = new Map();
  for (const s of sets) { const id = sessionIdOf(s); if (id == null) continue; if (!bySession.has(id)) bySession.set(id, []); bySession.get(id).push(s); }
  const rows = [];
  for (const list of bySession.values()) {
    const byKey = new Map();
    for (const s of list) { const k = comparabilityKey(s); if (!k) continue; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(s); }
    for (const [key, group] of byKey) rows.push(...recoveryObservations(group).map((r) => ({ key, ...r })));
  }
  const rest = modelById('rest-duration');
  return { status: 'unsupported', modelId: rest.id, reasons: [reason('unsupported-model', rest.limitations[0])], observations: rows.length,
    withRest: rows.filter((r) => finite(r.restSec)).length, rows,
    note: 'Rest duration is not predicted, so nothing is evaluated: these are the observed starting-velocity comparisons kept for future research.' };
}

/**
 * Repetition models (spec §50–§51): the walk-forward evaluation, reported for the model chosen on the selection
 * sessions only. The other candidates' final-test results stay sealed so they cannot steer the choice.
 */
export function summariseRepetitions(sets) {
  const result = repetitionModels(sets);
  const entries = result.models.map((e) => {
    const chosen = e.selection.rir, rtf = 'rtf-first';
    const rows = (name, phase) => e.rows[name].filter((r) => r.phase === phase);
    const ci = (name) => {
      const f = rows(name, 'final');
      return f.length ? clusterBootstrap(f, { clusterOf: (r) => r.setId, statistic: maeOf }) : null;
    };
    const deployed = e.selection.rirDirect === 'rir-quadratic' ? e.models.quadratic : e.models.linear;
    return {
      modelKey: e.modelKey, key: e.key, endpoint: e.endpoint, sessions: e.sessions, setsLabelled: e.setsLabelled, trainedOnSessions: e.trainedOnSessions, finalTestSession: e.finalTestSession,
      selection: e.selection,
      rir: { modelId: chosen, selection: e.evaluation[chosen].selection, final: e.evaluation[chosen].final, finalMaeCi: ci(chosen), gate: e.gates.rir },
      rtf: { modelId: rtf, selection: e.evaluation[rtf].selection, final: e.evaluation[rtf].final, gate: e.gates.rtf, note: e.gates.rtfTargetNote },
      sealed: Object.keys(e.evaluation).filter((n) => n !== chosen && n !== rtf),
      fingerprint: fingerprint(JSON.stringify([REPETITIONS_VERSION, chosen, deployed?.fit?.coefficients ?? null, e.models.first?.fit?.coefficients ?? null])),
    };
  });
  return { entries, skipped: result.skipped, provisionalTarget: result.provisionalTarget };
}

const tally = (reasonsList) => {
  const out = {};
  for (const rs of reasonsList) for (const r of rs) out[r.code] = (out[r.code] || 0) + 1;
  return out;
};
/**
 * Measurement and prediction coverage (spec §51): for each prediction family, how many sets could feed it and why
 * the rest could not. Accuracy is never reported without this beside it.
 */
export function predictionCoverage(sets) {
  const { points, skipped } = calibrationPoints(sets);
  const labelled = sets.filter((s) => s?.calibration?.protocol === 'load-velocity').length;
  const fail = failureLabels(sets);
  const confirmed = sets.filter((s) => s?.failure?.confirmed).length;
  const speedWhy = sets.map((s) => {
    const why = checkMeasurement(s, { units: ['m/s'], maximalIntent: true, load: true });
    if (s.synthetic) why.push(reason('synthetic'));
    if (!standardVelocity(s) && !why.some((r) => r.code === 'no-valid-reps')) why.push(reason('no-valid-reps'));
    return why;
  });
  return {
    sets: sets.length,
    loadVelocity: { labelled, used: points.length, skipped: skipped.length, reasons: tally(skipped.map((x) => x.reasons)) },
    repetitions: { confirmedFailureSets: confirmed, used: fail.sets.length, skipped: fail.skipped.length, reasons: tally(fail.skipped.map((x) => x.reasons)) },
    speedComparisons: { eligible: speedWhy.filter((w) => !w.length).length, ineligible: speedWhy.filter((w) => w.length).length, reasons: tally(speedWhy.filter((w) => w.length)) },
  };
}

// ── Release review (spec §52, §68) ───────────────────────────────────────────────────────────────────────────
/**
 * What each model's evaluation allows. Never 'release-eligible': the most an evaluation can earn is
 * 'ready-for-review' (a person checks bias, coverage, individual errors and failure modes and records a decision).
 */
export function releaseReview({ e1rm, profiles, targets, replayed, repetitions, readinessEval, recovery, ledger = [], scaleChecked = false }) {
  const state = (id) => modelById(id)?.status ?? null;
  const row = (modelId, decision, detail) => ({ modelId, registryState: state(modelId), decision, ...detail });
  const out = [];
  const under = (ev) => ev?.coverageCheck?.undercovers === true;
  const widen = (ev) => (ev?.conformal?.available ? ` Later outcomes say intervals need ${ev.conformal.factor.toFixed(2)}× their width.` : ` ${ev?.conformal?.reason ?? ''}`);
  out.push(row('lv-profile-ols', !profiles.rows.length ? 'not-evaluated' : under(profiles) ? 'stays-experimental' : 'ready-for-review', {
    evaluatedOn: profiles.rows.length, metrics: profiles.metrics.n ? profiles.metrics : null, coverageCheck: profiles.coverageCheck ?? null, conformal: profiles.conformal ?? null,
    nextStep: !profiles.rows.length ? 'A second calibration session on the same setup.'
      : under(profiles) ? `Intervals cover fewer later sets than they state (day-to-day variation is not in one session’s scatter).${widen(profiles)}` : 'Review the cross-session error and interval coverage.' }));
  out.push(row('e1rm-individual-lv', !e1rm.rows.length ? 'not-evaluated' : e1rm.meetsProvisionalTarget && !under(e1rm) ? 'ready-for-review' : 'stays-experimental', {
    evaluatedOn: e1rm.rows.length, mape: e1rm.metrics.mape ?? null, biasPct: e1rm.metrics.biasPct ?? null, coverage: e1rm.metrics.coverage ?? null,
    provisionalTarget: `MAPE ≤ ${PROVISIONAL_E1RM_MAPE}% (spec §52, an engineering objective)`,
    coverageCheck: e1rm.coverageCheck ?? null,
    nextStep: !e1rm.rows.length ? 'A directly measured 1RM after a calibration, with an earlier 1RM speed on the same setup.'
      : under(e1rm) ? 'Intervals covered fewer measured maxima than they state: keep experimental.'
        : e1rm.meetsProvisionalTarget ? `Review bias, interval coverage and each of the ${e1rm.rows.length} individual error${e1rm.rows.length === 1 ? '' : 's'} before release.` : 'The provisional target was not met: keep experimental and collect more calibration and test data.' }));
  const tEvaluated = targets.rows.length || replayed.rows.length;
  out.push(row('target-load-velocity', !tEvaluated ? 'not-evaluated' : under(replayed) || !scaleChecked ? 'stays-experimental' : 'ready-for-review', {
    evaluatedOn: targets.rows.length, replayedOn: replayed.rows.length, prescription: targets.prescription.n ? targets.prescription : null, replayed: replayed.metrics.n ? replayed.metrics : null,
    coverageCheck: replayed.coverageCheck ?? null, conformal: replayed.conformal ?? null, scaleChecked,
    nextStep: !tEvaluated ? 'Calibrate, then train at loads inside the calibrated range on later days.'
      : !scaleChecked ? 'Needs this camera setup’s speed checked against a reference device (target speeds come from programmes in real units).'
        : under(replayed) ? `The expected-velocity intervals cover fewer later sets than they state.${widen(replayed)}` : 'Review the achieved-against-target error with the weight steps and the normal set-to-set scatter.' }));
  for (const e of repetitions.entries) {
    const look = ledger.filter((l) => l.key === e.modelKey).at(-1);
    out.push(row(e.rir.modelId, e.rir.gate === 'passed' && look?.independent !== false ? 'ready-for-review' : e.rir.gate === 'passed' ? 'stays-experimental' : e.sessions < 2 ? 'not-evaluated' : 'stays-experimental', {
      key: e.key, endpoint: e.endpoint, finalTestSession: e.finalTestSession, finalMae: e.rir.final?.overall?.mae ?? null, overestimates: e.rir.final?.overall?.overestimates ?? null,
      coverage: e.rir.final?.overall?.coverage ?? null, independent: look ? look.independent : null, provisionalTarget: `MAE ≤ ${PROVISIONAL_RIR_MAE} repetitions (spec §52)`,
      nextStep: e.sessions < 2 ? 'A later session with confirmed failure sets on this setup.' : e.rir.gate === 'passed' ? 'Review overestimation (the dangerous direction), coverage and errors near failure.' : 'Collect more confirmed failure sets; the model stays experimental.' }));
    out.push(row(e.rtf.modelId, e.rtf.gate === 'passed' && look?.independent !== false ? 'ready-for-review' : e.sessions < 2 ? 'not-evaluated' : 'stays-experimental', {
      key: e.key, endpoint: e.endpoint, finalMae: e.rtf.final?.overall?.mae ?? null, overestimates: e.rtf.final?.overall?.overestimates ?? null, note: e.rtf.note,
      nextStep: e.sessions < 2 ? 'A later session with confirmed failure sets on this setup.' : e.rtf.gate === 'passed' ? 'Review overestimation and errors by load and set number.' : 'Collect more confirmed failure sets; the model stays experimental.' }));
  }
  out.push(row('readiness-baseline', readinessEval.groups.some((g) => g.enough) ? 'reliability-reported' : 'not-evaluated', {
    groups: readinessEval.groups.length, withEnoughSessions: readinessEval.groups.filter((g) => g.enough).length, trendFlagged: readinessEval.groups.filter((g) => g.trend?.flagged).length,
    nextStep: `At least ${MIN_VARIABILITY_SESSIONS} comparable standardised warm-up sessions per setup and load.` }));
  out.push(row('rest-duration', 'unsupported', { observations: recovery.observations, nextStep: 'No reproducible model with inputs ARETE collects: observations only.' }));
  return out;
}

// ── The full report (spec §61: machine-readable) ─────────────────────────────────────────────────────────────
/** Replace person identifiers inside comparability keys with stable pseudonyms (spec §61: no unnecessary private data). */
export function pseudonymise(report) {
  const names = new Map();
  const swap = (key) => {
    try {
      const parts = JSON.parse(key);
      if (!Array.isArray(parts) || typeof parts[0] !== 'string') return key;
      if (!names.has(parts[0])) names.set(parts[0], parts[0] === 'local-device' ? 'local-device' : `person-${names.size + 1}`);
      parts[0] = names.get(parts[0]);
      return JSON.stringify(parts);
    } catch { return key; }
  };
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (k === 'key' || k === 'modelKey') && typeof x === 'string' ? swapModelKey(x) : k === 'userId' ? null : walk(x)]));
    return v;
  };
  const swapModelKey = (x) => {
    try { const p = JSON.parse(x); if (Array.isArray(p) && typeof p[0] === 'string' && p[0].startsWith('[')) return JSON.stringify([swap(p[0]), ...p.slice(1)]); } catch {}
    return swap(x);
  };
  return walk(report);
}

/**
 * Every evaluation over one dataset. sets: adapted sets; measuredMaxima: tests recorded without the camera;
 * predictions: logged results (store.js); ledger: earlier final-test looks. → { report, ledger }
 */
export function validationReport({ sets, measuredMaxima = [], predictions = [], ledger = [], source = 'unknown', synthetic = false, generatedAt = Date.now() } = {}) {
  const e1rm = evaluateOneRm(sets, measuredMaxima), profiles = evaluateProfiles(sets);
  const targets = evaluateTargetLoads(sets, predictions), replayed = replayLoadPrescriptions(sets);
  for (const ev of [e1rm, profiles, replayed]) ev.coverageCheck = coverageCheck(ev.rows);
  for (const ev of [profiles, replayed]) ev.conformal = conformalScale(ev.rows);
  const repetitions = summariseRepetitions(sets), readinessEval = evaluateReadiness(sets), recovery = evaluateRecovery(sets);
  let book = ledger;
  for (const e of repetitions.entries) {
    if (!e.finalTestSession) continue;
    const r = recordFinalLook(book, { family: 'rir', modelId: e.rir.modelId, key: e.modelKey, finalSessions: [e.finalTestSession], modelVersion: REPETITIONS_VERSION, fingerprint: e.fingerprint, at: generatedAt });
    book = r.ledger;
    e.finalLook = { independent: r.entry.independent, looks: r.entry.looks, note: r.entry.note };
  }
  const dated = sets.filter((s) => finite(s.at));
  const report = {
    tool: 'arete-predict-validation', version: VALIDATION_VERSION, generatedAt: new Date(generatedAt).toISOString(),
    dataset: { source, synthetic, sets: sets.length, sessions: new Set(sets.map(sessionIdOf).filter(Boolean)).size, setups: new Set(sets.map(comparabilityKey).filter(Boolean)).size,
      people: new Set(sets.map((s) => s.userId ?? 'local-device')).size, from: dated.length ? new Date(Math.min(...dated.map((s) => s.at))).toISOString() : null,
      to: dated.length ? new Date(Math.max(...dated.map((s) => s.at))).toISOString() : null, measuredMaxima: measuredMaxima.length, loggedPredictions: predictions.length },
    warning: synthetic ? 'SYNTHETIC DATA: these numbers check that the pipeline runs. They are not evidence of accuracy for anyone.' : null,
    partitions: 'Personal models: walk-forward by session (selection on middle sessions, final test on the latest). e1RM, profiles and target loads use one pre-declared method each, with no model selection, so every later outcome is an independent test.',
    coverage: predictionCoverage(sets),
    evaluations: { e1rm, loadVelocityProfiles: profiles, targetLoads: targets, replayedPrescriptions: replayed, repetitions, readiness: readinessEval, recovery },
    release: releaseReview({ e1rm, profiles, targets, replayed, repetitions, readinessEval, recovery, ledger: book,
      scaleChecked: calibrationPoints(sets).points.some((p) => p.scaleValidated) }),
    limitations: [
      'Results describe these people and setups only; personal models never transfer to anyone else.',
      'A provisional target met on average does not release a model: bias, coverage, individual errors and failure modes are reviewed too (spec §52).',
      'Repetitions within a set are not independent: repetition-level metrics are reported with set-clustered intervals and the set count.',
      'Camera speed has not been checked against a reference device for most setups; consistent scale errors cancel in the e1RM but not in absolute target speeds.',
    ],
  };
  return { report: pseudonymise(report), ledger: book };
}

/** Models by display category (for reports): which are consumer-facing today. */
export const consumerModels = () => MODELS.filter((m) => m.consumer !== false && m.status === 'release-eligible').map((m) => m.id);
