// Turns the lab's tables (as synced by the CLI or read by the lab page) into comparison pairs and the
// statistics the lab and the reports show. Pure. Only comparable quantities are paired; every set that
// can't be paired is listed with the reason, never silently dropped.

import { comparable, sessionCounts, LAB_EXERCISES, ATTACHMENTS } from './protocol.js';
import { agreement, detection, pairedMae, velocityLossError, byGroup, judgeTargets, speedBand } from './stats.js';
import { suggestMatches } from './matching.js';

const fin = Number.isFinite;
const exerciseOf = (key, list = LAB_EXERCISES) => list.find((x) => x.key === key) || null;

/** Indexes the synced tables by session. db: { sessions, reps, references, matches, annotations, assets, participants, exercises }. */
export function indexDb(db) {
  const by = (rows, k = 'session_id') => { const m = new Map(); for (const r of rows || []) { if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); } return m; };
  return {
    sessions: db.sessions || [], reps: by(db.reps), references: by(db.references), matches: by(db.matches), annotations: by(db.annotations), assets: by(db.assets),
    participants: new Map((db.participants || []).map((p) => [p.code, p])), exercises: db.exercises && db.exercises.length ? db.exercises.map(normExercise) : LAB_EXERCISES,
    partitions: db.partitions || {}, sealed: new Map((db.sealed || []).map((x) => [x.session_id, x.sealed])),
  };
}
const normExercise = (x) => ({ key: x.key, name: x.name, cameraPage: x.camera_page || x.cameraPage, cameraEx: x.camera_ex || x.cameraEx, method: x.method, point: x.point || (x.method === 'plate' ? 'bar' : 'hand'), part: x.part || null, how: x.how || null, quantity: x.quantity, week: x.week });

/**
 * Prediction reps for a session: the live rows (source live), or a replay's rows for that session.
 * Matches each reference to a prediction rep: through the live match (time overlap with the live rep it
 * was matched to), then the rest by order and speed. Returns [{ ref, rep|null }] plus unmatched reps.
 */
export function pairSession({ references, matches, live, predicted, allowSuggestions = false }) {
  const refs = [...references].sort((a, b) => a.ref_index - b.ref_index);
  const preds = [...predicted].filter((r) => r.classification === 'counted').sort((a, b) => (a.con_start ?? 0) - (b.con_start ?? 0));
  const liveById = new Map(live.map((r) => [r.id, r]));
  const matchOf = new Map(matches.map((m) => [m.reference_id, m]));
  const used = new Set(), out = new Map();
  const isLive = predicted === live;
  for (const ref of refs) {
    const m = matchOf.get(ref.id);
    if (!m || !m.rep_id) continue;
    const anchor = liveById.get(m.rep_id); if (!anchor) continue;
    if (isLive) {
      if (!used.has(anchor) && anchor.classification === 'counted') { out.set(ref.id, anchor); used.add(anchor); }
      continue;
    }
    let best = null, bo = 0;
    for (const p of preds) { if (used.has(p) || !fin(p.con_start) || !fin(anchor.con_start)) continue; const ov = Math.min(p.con_end, anchor.con_end) - Math.max(p.con_start, anchor.con_start); if (ov > bo) { bo = ov; best = p; } }
    if (best) { out.set(ref.id, best); used.add(best); }
  }
  // References the live match didn't place (a rep ARETE missed live, or no anchor): by order and speed among what's left.
  const restRefs = refs.filter((r) => !out.has(r.id) && !(isLive && matchOf.has(r.id)));
  const restPreds = preds.filter((p) => !used.has(p));
  if (allowSuggestions && restRefs.length && restPreds.length && !isLive) {
    const s = suggestMatches(restPreds, restRefs);
    for (const p of s.pairs) if (p.repIndex != null) { out.set(restRefs[p.refIndex].id, restPreds[p.repIndex]); used.add(restPreds[p.repIndex]); }
  }
  return { pairs: refs.map((ref) => ({ ref, rep: out.get(ref.id) || null })), extra: preds.filter((p) => !used.has(p)) };
}

/**
 * Pairs and per-set detection for a set of sessions. predictionsFor(session) → rows like val_reps (live or a replay).
 * quantityFor(session) → what the predictions measure (live body lifts: landmark-velocity).
 */
export function buildPairs(idx, { sessions = idx.sessions, predictionsFor = null, quantityFor = null, partitionOf = (s) => idx.partitions[s.id] || null } = {}) {
  const pairs = [], sets = [], excluded = [], perSession = [];
  for (const s of sessions) {
    const ex = idx.exercises.find((x) => x.key === s.exercise_key) || exerciseOf(s.exercise_key);
    const refs = (idx.references.get(s.id) || []);
    const live = (idx.reps.get(s.id) || []).filter((r) => r.source === 'live');
    const preds = predictionsFor ? predictionsFor(s) || [] : live;
    const sealed = idx.sealed.get(s.id) || 0;
    if (!refs.length) { excluded.push({ session: s.id, why: sealed ? `${sealed} final-test readings are sealed` : 'no reference readings' }); continue; }
    // A set typed in by hand holds Arete's numbers from its measuring page, which follows the part the
    // Vitruve is clipped to (plate, stack, handle or belt): the load's speed at that same point.
    const typed = (s.camera || {}).source === 'typed';
    const q = typed ? 'vertical-resistance-velocity' : quantityFor ? quantityFor(s, ex) : ex ? (ex.method === 'plate' ? ex.quantity : 'landmark-velocity') : null;
    const cmp = comparable({ areteQuantity: q, areteP: typed ? ATTACHMENTS[(s.reference || {}).attachment] ?? null : ex ? ex.point : null, reference: { ...(s.reference || {}), quantity: refs[0].quantity, device: refs[0].device } });
    const part = partitionOf(s), p = idx.participants.get(s.participant_code);
    const { pairs: ps, extra } = pairSession({ references: refs, matches: idx.matches.get(s.id) || [], live,
      predicted: preds, allowSuggestions: part === 'development' });
    const real = ps.length, matched = ps.filter((p) => p.rep && p.rep.classification === 'counted').length;
    const counted = preds.filter((r) => r.classification === 'counted').length;
    sets.push({ session: s.id, counted, matched, references: real, partition: part, exercise: s.exercise_key,
      camera: [s.camera?.angle_deg, s.camera?.distance_m, s.camera?.height_m, s.camera?.lens, s.body_orientation],
      measuredMatched: cmp.ok ? ps.filter(({ rep }) => rep?.units === 'm/s' && fin(rep.mcv) && rep.mcv > 0).length : 0 });
    const setPairs = [];
    for (const { ref, rep } of ps) {
      if (!rep) continue;
      const row = {
        session: s.id, participant: s.participant_code, exercise: s.exercise_key, condition: s.condition, partition: part,
        angle: s.camera?.angle_deg ?? null, distance: s.camera?.distance_m ?? null, cameraHeight: s.camera?.height_m ?? null, orientation: s.body_orientation,
        device: s.device?.model || s.device?.platform || null, lens: s.camera?.lens || null, algorithm: rep.algorithm_version || s.algorithm_version || null,
        arete: rep.units === 'm/s' ? rep.mcv : NaN, ref: ref.mcv, aretePeak: rep.pcv, refPeak: ref.pcv, areteRom: rep.rom_m, refRom: ref.rom_m,
        areteDur: rep.con_dur, refDur: ref.con_dur, view: rep.view_score, confidence: rep.confidence, refIndex: ref.ref_index, repIndex: rep.rep_index,
        speedBand: fin(ref.mcv) ? speedBand(ref.mcv) : 'unknown', height: p?.height_cm ?? null,
      };
      setPairs.push(row);
    }
    if (!cmp.ok) { excluded.push({ session: s.id, why: cmp.why, pairs: setPairs.length }); perSession.push({ session: s.id, comparable: false, why: cmp.why, ...sessionCounts({ reps: live, references: refs, matches: idx.matches.get(s.id) || [], annotations: idx.annotations.get(s.id) || [] }) }); continue; }
    pairs.push(...setPairs);
    perSession.push({ session: s.id, comparable: true, pairs: setPairs.length, extra: extra.length, missed: real - matched, ...agreement(setPairs) });
  }
  return { pairs, sets, excluded, perSession };
}

/** First live threshold crossing, with identical rep coverage required for both instruments. */
export function crossingAgreement(groups, threshold = 20) {
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold >= 100) return null;
  const first = (rows, key) => {
    let best = 0;
    return rows.findIndex(row => {
      best = Math.max(best,row[key]);
      return 100 * (best-row[key])/best >= threshold - 1e-9;
    });
  };
  let exact = 0, early = 0, late = 0, missed = 0, falseAlerts = 0, n = 0;
  for (const rows of groups) {
    if (rows.length < 2 || rows.some(p => !fin(p.arete) || !fin(p.ref) || p.arete <= 0 || p.ref <= 0)) continue;
    const a = first(rows,'arete'), r = first(rows,'ref');
    n++;
    if (a === r) exact++;
    else if (a < 0) missed++;
    else if (r < 0) falseAlerts++;
    else if (a < r) early++;
    else late++;
  }
  return { threshold, n, exact, early, late, missed, falseAlerts, accuracy: n ? exact/n : null };
}

/** The full summary a report or the lab shows. */
export const VELOCITY_GOALS = { mae: 0.03, absBias: 0.02, within05: 0.95, precision: 0.99,
  recall: 0.99, velocityLossMaePts: 5, coverage: 0.95 };

// Group from sessions, not matched pairs. A camera position with zero detections
// must still appear. These are validation diagnostics, never a final-test verdict.
function validationRows(sets, pairs, minPairs) {
  const groups = new Map();
  for (const s of sets) {
    if (s.partition !== 'validation') continue;
    const key = JSON.stringify([s.exercise, s.camera]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return [...groups.values()].map(group => {
    const ids = new Set(group.map(s => s.session));
    const subset = pairs.filter(p => ids.has(p.session));
    const result = summarise({ sets: group, pairs: subset, excluded: [] }, { detail: false });
    return { exercise: group[0].exercise, camera: group[0].camera, sessions: ids.size,
      agreement: result.agreement, detection: result.detection, direction: result.direction,
      targets: judgeTargets(result, VELOCITY_GOALS, minPairs) };
  });
}

export function summarise({ pairs, sets, excluded }, { targets, minPairs, detail = true } = {}) {
  const valid = pairs.filter((p) => fin(p.arete) && p.arete > 0 && fin(p.ref) && p.ref > 0);
  const bySet = new Map(); for (const p of valid) { if (!bySet.has(p.session)) bySet.set(p.session, []); bySet.get(p.session).push(p); }
  const rom = pairedMae(valid, 'areteRom', 'refRom', 100), timing = pairedMae(valid, 'areteDur', 'refDur', 1000), peak = pairedMae(valid, 'aretePeak', 'refPeak');
  const complete = sets.filter(s => s.counted === s.matched && s.references === s.matched && bySet.get(s.session)?.length === s.matched)
    .map(s => bySet.get(s.session).sort((a,b) => a.refIndex-b.refIndex))
    .filter(ps => ps.every((p,i) => p.arete > 0 && p.ref > 0 && (!i || p.repIndex > ps[i-1].repIndex)));
  const vl = velocityLossError(complete);
  const direction = { changes: 0, correct: 0, equalReference: 0, equalSpread: null };
  let spread = 0;
  for (const reps of complete) for (let i = 1; i < reps.length; i++) {
    const ref = reps[i].ref - reps[i-1].ref, observed = reps[i].arete - reps[i-1].arete;
    if (ref === 0) { direction.equalReference++; spread += Math.abs(observed); }
    else { direction.changes++; if (ref * observed > 0) direction.correct++; }
  }
  if (direction.equalReference) direction.equalSpread = spread / direction.equalReference;
  const summary = {
    agreement: agreement(valid), detection: detection(sets), direction,
    romMaeCm: rom.mae, romN: rom.n, timingMaeMs: timing.mae, timingN: timing.n, peakMae: peak.mae, peakN: peak.n,
    crossings: [10,20,30,40].map(t => crossingAgreement(complete,t)),
    velocityLossMaePts: vl.mae, velocityLossSets: vl.sets, excluded, pairsWithoutSpeed: pairs.length - valid.length,
  };
  if (!detail) return summary;
  summary.validationRows = validationRows(sets, pairs, minPairs);
  if (targets) summary.targets = { initial: judgeTargets(summary, targets.initial, minPairs), advanced: judgeTargets(summary, targets.advanced, minPairs) };
  summary.groups = Object.fromEntries(['exercise', 'condition', 'participant', 'angle', 'distance', 'cameraHeight', 'lens', 'orientation', 'device', 'speedBand', 'algorithm', 'partition'].map((k) => [k, byGroup(valid, k)]));
  summary.groups.view = byGroup(valid, (p) => (fin(p.view) ? (p.view >= 0.9 ? '≥ 0.90' : p.view >= 0.7 ? '0.70–0.90' : '< 0.70') : 'not recorded'));
  return summary;
}

/** Rows for CSV export: one per pair. */
export const PAIR_COLUMNS = ['session', 'participant', 'exercise', 'condition', 'partition', 'angle', 'distance', 'cameraHeight', 'orientation', 'device', 'lens', 'algorithm', 'refIndex', 'repIndex', 'ref', 'arete', 'refPeak', 'aretePeak', 'refRom', 'areteRom', 'refDur', 'areteDur', 'view', 'speedBand'];
export const toCsv = (rows, cols) => [cols.join(','), ...rows.map((r) => cols.map((c) => { const v = r[c] == null || (typeof r[c] === 'number' && !fin(r[c])) ? '' : String(r[c]); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(','))].join('\n') + '\n';
