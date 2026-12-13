// Vitruve calibration sets (calibrate.html): one set's reps as ARETE detected them, against the Vitruve's
// readings, with the lifter's corrections (false reps, missed reps).
//
// What ARETE produced is copied in once (`detected`, `uncounted`) and never changed. Everything the lifter
// types (Vitruve readings, false-rep flags, missed reps) lives beside it in `annotations`, so the original
// algorithm output and the manual corrections can always be told apart. The set record itself
// (arete_velocity_sets) and its raw trace (calibrationRaw.js) are never edited here.
//
// Velocity on both sides is mean concentric velocity (m/s). No conversion is ever applied for a pulley.
//
// What the camera measures comes from the exercise's tracking profile (trackingRegistry.js via cameraPlan.js),
// never from a tap or a body-part choice: the plate on the bar for the barbell lifts, otherwise the registry's
// body point (wrist, ankle, shoulders, knees, heel, hips), on the body/barbell camera page (curl-lab.html).

import { VALIDATION_KEY, listSessions } from './vbtProgress.js';
import { cameraPlanFor } from './cameraPlan.js';
import { applyPlan } from './workout.js';
import { vbtExercise } from '../data/vbtExercises.js';

export const CALIBRATION_KEY = 'arete_calibration_sets';   // synced through user_data (arete_ prefix)
export const CALIBRATION_VERSION = 1;
export const SETUP_KEY = 'arete.calib.setup';               // remembered setup per exercise (this phone)
export const DRAFT_KEY = 'arete.calib.draft';               // the set being reviewed, saved on every change
const COUNTER_KEY = 'arete.calib.counter';
const KEEP = 2000;

export const PULLEYS = [
  { id: '1:1', label: '1:1' }, { id: '2:1', label: '2:1' }, { id: '4:1', label: '4:1' },
  { id: 'other', label: 'Other' }, { id: 'unknown', label: 'Unknown' }, { id: 'na', label: 'Not applicable' },
];
export const ATTACHMENTS = [
  { id: 'bar', label: 'Bar' }, { id: 'stack', label: 'Weight stack' }, { id: 'handle', label: 'Handle' },
  { id: 'sled', label: 'Sled' }, { id: 'lever', label: 'Plate horn' }, { id: 'belt', label: 'Hip belt' }, { id: 'other', label: 'Other' },
];
// Where the phone stood (for the 360° validation report: scripts/validation-360). Yaw is round the lifter:
// 0 = in front of them, 90 = their left side, 180 = behind, 270 = their right side.
export const CAMERA_YAWS = [
  { id: '0', label: 'Front' }, { id: '45', label: '45° left' }, { id: '90', label: 'Left side' }, { id: '135', label: 'Behind left' },
  { id: '180', label: 'Behind' }, { id: '225', label: 'Behind right' }, { id: '270', label: 'Right side' }, { id: '315', label: '45° right' },
];
export const CAMERA_HEIGHTS = [{ id: 'low', label: 'Low' }, { id: 'level', label: 'Level' }, { id: 'high', label: 'High' }];
export const CAMERA_DISTANCES = [{ id: 'near', label: 'Near (~1.5 m)' }, { id: 'normal', label: '2–3 m' }, { id: 'far', label: 'Far (~4 m)' }];
export const CAMERA_ORIENTATIONS = [{ id: 'portrait', label: 'Portrait' }, { id: 'landscape', label: 'Landscape' }];
/** The set's camera provenance: the chosen spot, the phone, and the frame rate the camera page recorded. */
export function cameraOf(setup = {}, record = null, previous = null) {
  const c = { ...(previous?.camera || {}), ...(setup.camera || {}) };
  const yaw = c.yaw == null || c.yaw === '' ? null : Number(c.yaw);
  return { yaw: Number.isFinite(yaw) ? yaw : null, height: c.height || null, distance: c.distance || null, orientation: c.orientation || null,
    device: c.device || null, fps: record?.fps ?? previous?.camera?.fps ?? null };
}
export const FALSE_REASONS = [
  { id: 'rapid-eccentric', label: 'Rapid eccentric movement' }, { id: 'static-hold', label: 'Static hold' },
  { id: 'setup', label: 'Setup movement' }, { id: 'jitter', label: 'Tracking jitter' },
  { id: 'racking', label: 'Racking or unracking' }, { id: 'other', label: 'Other' }, { id: 'unknown', label: 'Unknown' },
];
export const STATUS_TEXT = {
  'bad-view': 'Camera angle', 'bad-speed': 'Speed excluded',
  valid: 'Valid', 'needs-vitruve': 'Enter Vitruve', 'bad-reference': 'Vitruve 0', 'no-arete': 'No ARETE speed',
  'not-comparable': 'Not comparable', false: 'False rep', missed: 'Missed rep', 'not-counted': 'Not counted',
};

const fin = Number.isFinite;
const r3 = (v) => (fin(v) ? Math.round(v * 1000) / 1000 : null);
const r2 = (v) => (fin(v) ? Math.round(v * 100) / 100 : null);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const num = (v) => (v === '' || v == null ? null : fin(+v) ? +v : null);

/** The registry's name for a Vitruve exercise where the two lists name it differently. */
export const REGISTRY_NAME = {
  'chest-press': 'Flat Machine Chest Press', 'upper-chest-fly': 'Cable Fly', 'sagittal-row': 'Machine Row',
  'shoulder-press-machine': 'Machine Shoulder Press', 'cable-curl': 'Supinated Cable Curl', 'hack-squat': 'Hack Squat',
  'seated-leg-curl': 'Seated Leg Curl', 'hip-adduction': 'Hip Adduction Machine', 'pec-deck': 'Pec Deck',
};
const POINT_LABEL = { plate: 'the plate on the bar', wrist: 'the wrists', ankle: 'the ankles', shoulderMid: 'the shoulders', knee: 'the knees', heel: 'the heels', hipMid: 'the hips' };
export const pointLabel = (p) => POINT_LABEL[p] || p || '';
/**
 * The exercise's camera plan from its tracking profile: { plan, name } when ARETE can measure its speed
 * automatically, else { plan: null, why }. No taps, no body-part choice.
 */
// Setups whose tracker depends on where the phone is: a dip's elbow angle reads side-on only; filmed from
// behind or in front (or at a diagonal) its shoulders' height is read instead (liftTrackers.js dipShoulders).
const FRONT_BACK_EX = { dip: 'dipShoulders' };
const sideOn = (yaw) => yaw === 90 || yaw === 270;
export function calibrationPlan(ex, { yaw = null } = {}) {
  if (!ex) return { plan: null, why: 'Pick an exercise' };
  const name = REGISTRY_NAME[ex.id] || ex.name;
  let plan = cameraPlanFor(name, { useDefault: true });
  if (plan && FRONT_BACK_EX[plan.ex] && Number.isFinite(yaw) && !sideOn(yaw)) plan = { ...plan, ex: FRONT_BACK_EX[plan.ex] };
  if (!plan) return { plan: null, name, why: 'Not in the tracking registry yet' };
  if (plan.page !== 'curl-lab.html' || !plan.ex) return { plan: null, name, why: plan.why || 'No automatic tracking for this exercise yet' };
  if (!plan.speed) return { plan: null, name, why: plan.why || 'Speed isn’t measured for this exercise yet' };
  return { plan, name };
}
/** Where the Vitruve's cable usually clips for an exercise (vbtExercises.js `how`). */
export function defaultAttachment(ex) {
  return { bar: 'bar', stack: 'handle', sled: 'sled', lever: 'lever', free: 'handle', body: 'belt' }[ex?.how] || 'other';
}
/** Cable and selectorized exercises have a pulley worth recording. */
export const needsPulley = (ex) => ex?.how === 'stack';
/** 'plate' (the plate on the bar is the ruler), 'body' (a body point, scaled by height), or null (no automatic tracking). */
export function cameraKind(ex) { const { plan } = calibrationPlan(ex); return !plan ? null : plan.measured === 'plate' ? 'plate' : 'body'; }
/** The camera page for a calibration set: the registry's plan, in calibration mode (yaw: the chosen camera spot, °). */
export function calibrationUrl(ex, { code, weightKg = null, clipKey = null, yaw = null } = {}) {
  const { plan, name } = calibrationPlan(ex, { yaw });
  if (!plan) return null;
  const q = applyPlan(new URLSearchParams(), plan);
  q.set('exerciseName', name); q.set('calib', '1'); q.set('code', code); q.set('vbt', ex.id);
  if (weightKg != null) q.set('loadKg', String(weightKg));
  if (clipKey) q.set('clip', clipKey);
  return `curl-lab.html?${q}`;
}

/**
 * Whether ARETE's speed and the Vitruve's are compared. The plate is compared with a Vitruve on the bar. A body
 * point is compared with the Vitruve wherever it's clipped: the pulley ratio and attachment are stored with
 * every set (so any effect shows in the data, per pulley), but never convert a speed or keep a rep out.
 */
export function comparability(ex, setup = {}) {
  const { plan, why } = calibrationPlan(ex), at = setup.attachment || defaultAttachment(ex);
  if (!plan) return { ok: false, measured: null, why: `ARETE can’t measure this exercise automatically yet (${why}).` };
  const measured = plan.measured, where = label(ATTACHMENTS, at).toLowerCase();
  if (measured === 'plate') {
    return at === 'bar' ? { ok: true, measured, why: null }
      : { ok: false, measured, why: `ARETE measures the plate on the bar, but the Vitruve is on the ${where}. No conversion is applied, so these reps are kept but not compared.` };
  }
  return { ok: true, measured, why: null };
}
const label = (list, id) => list.find((x) => x.id === id)?.label || id || '';

/** The reps ARETE counted (frozen copy) and the movements it saw but didn't count. Times are seconds into the video. */
export function detectedFromRecord(record, { clipT0 = 0 } = {}) {
  const rows = Array.isArray(record?.reps) ? record.reps : [];   // set records keep their rep rows in `reps` (record.js)
  const mps = record?.units === 'm/s';
  const at = (t) => (fin(t) ? r3(Math.max(0, t - clipT0)) : null);
  const item = (r) => ({ n: r.n, tStart: r3(r.tStart), tEnd: r3(r.tEnd), videoT: at(r.tStart), mcv: mps && fin(r.mcv) && r.mcv > 0 ? r3(r.mcv) : null, velocity: r.velocity || null, why: r.why || '',
    view: fin(r.cameraView?.score) ? r.cameraView.score : null, viewOk: r.cameraView ? r.cameraView.ok !== false : null,
    excluded: record.trackingProfile?.matches === false || record.trackingProfile?.speedOff === true ||
      ['unsupported', 'rejected'].includes(r.measurementQuality?.class) });
  const detected = rows.filter((r) => r.result === 'counted').map((r, i) => ({ idx: i, ...item(r) }));
  const uncounted = rows.filter((r) => r.result !== 'counted').map((r, i) => ({ uidx: i, ...item(r), result: r.result || 'unclear' }));
  return { detected, uncounted, units: record?.units || null };
}

export const emptyAnnotations = () => ({ vitruve: {}, falseReps: {}, missed: [], uncountedReps: {} });

/** Where a movement ARETE didn't count sits among the counted reps: after every counted rep that started before it. */
const slotOf = (u, detected) => (fin(u.tStart) ? detected.filter((d) => fin(d.tStart) && d.tStart <= u.tStart).length : detected.length);

/**
 * The table: detected reps in order, with missed reps and the movements ARETE saw but didn't count (short or
 * unclear) placed between them. `actualN` numbers the reps that really happened (false reps excluded, missed
 * reps and uncounted movements marked as reps included), which is the order the Vitruve lists them in.
 * Each Vitruve reading belongs to its row (a detected rep's index, a missed rep's id or an uncounted movement's
 * index), so flagging or adding reps never shifts the readings already typed. An uncounted movement marked as a
 * rep counts as a rep ARETE missed; its own speed (`seen`) is kept for reference, never compared.
 */
export function buildRows(detected, ann = emptyAnnotations(), { comparable = true, uncounted = [] } = {}) {
  const missedAt = (k) => (ann.missed || []).filter((m) => (m.afterDetected ?? detected.length) === k);
  const unc = (uncounted || []).map((u, i) => ({ ...u, uidx: u.uidx ?? i }));
  const uncAt = (k) => unc.filter((u) => slotOf(u, detected) === k);
  const rows = [];
  for (let k = 0; k <= detected.length; k++) {
    for (const u of uncAt(k)) {
      const mark = ann.uncountedReps?.[u.uidx];
      rows.push({ key: `u:${u.uidx}`, kind: 'uncounted', uidx: u.uidx, n: u.n, arete: null, seen: u.mcv ?? null, result: u.result, why: u.why || '', vitruve: mark ? num(mark.vitruve) : null, videoT: u.videoT, isRep: !!mark, afterDetected: k });
    }
    for (const m of missedAt(k)) rows.push({ key: `m:${m.id}`, kind: 'missed', missedId: m.id, arete: null, vitruve: num(m.vitruve), videoT: num(m.videoT), afterDetected: k });
    if (k < detected.length) {
      const d = detected[k], flag = ann.falseReps?.[d.idx];
      rows.push({ key: `d:${d.idx}`, kind: 'detected', detIdx: d.idx, n: d.n, arete: d.mcv, vitruve: flag ? null : num(ann.vitruve?.[d.idx]), videoT: d.videoT, isFalse: !!flag, reason: flag?.reason || null });
    }
  }
  let n = 0;
  for (const row of rows) {
    const genuine = !row.isFalse && (row.kind !== 'uncounted' || row.isRep);
    row.actualN = genuine ? ++n : null;
    row.diff = genuine && fin(row.arete) && fin(row.vitruve) ? r3(row.arete - row.vitruve) : null;
    row.errPct = row.diff != null && row.vitruve > 0 ? r2(Math.abs(row.diff) / row.vitruve * 100) : null;
    row.status = row.isFalse ? 'false' : row.kind === 'uncounted' ? (row.isRep ? 'missed' : 'not-counted') : row.kind === 'missed' ? 'missed' : !fin(row.arete) ? 'no-arete'
      : row.vitruve == null ? 'needs-vitruve' : !(row.vitruve > 0) ? 'bad-reference' : !comparable ? 'not-comparable'
      : detected[row.detIdx]?.viewOk === false ? 'bad-view' : detected[row.detIdx]?.excluded ? 'bad-speed' : 'valid';
  }
  return rows;
}

/**
 * Fills Vitruve readings, in the Vitruve's order, into the reps that happened (missed reps and uncounted
 * movements marked as reps included). Readings beyond the last row are kept as missed reps after the last
 * detected rep, so every reading the Vitruve gave is saved.
 */
export function fillInOrder(rows, values, ann, { now = Date.now() } = {}) {
  const next = { ...ann, vitruve: { ...ann.vitruve }, missed: (ann.missed || []).map((m) => ({ ...m })), uncountedReps: { ...(ann.uncountedReps || {}) } };
  const genuine = rows.filter((r) => r.actualN != null);
  genuine.forEach((r, i) => {
    if (i >= values.length) return;
    const v = num(values[i]);
    if (r.kind === 'detected') next.vitruve[r.detIdx] = v;
    else if (r.kind === 'uncounted') next.uncountedReps[r.uidx] = { ...next.uncountedReps[r.uidx], vitruve: v };
    else { const m = next.missed.find((x) => x.id === r.missedId); if (m) m.vitruve = v; }
  });
  const afterDetected = rows.filter((r) => r.kind === 'detected').length;
  values.slice(genuine.length).forEach((val, j) => {
    next.missed.push({ id: `p${now.toString(36)}${j}`, afterDetected, vitruve: num(val), videoT: null, at: now, pasted: true });
  });
  return next;
}
/** Numbers from pasted text: one per line or separated by commas/spaces; a decimal comma is accepted. */
export function parseReadings(text) {
  // A dot-decimal CSV such as 0.62,0.58 must keep both reps. A single comma in a
  // whitespace-delimited number is a decimal separator.
  return String(text || '').split(/[\s;]+/).filter(Boolean)
    .flatMap((s) => /^\d+,\d+$/.test(s) ? [s.replace(',', '.')] : s.split(','))
    .filter(Boolean).map(Number).filter(fin);
}

/**
 * The set's numbers. Detection counts every detected and missed rep; velocity agreement uses only reps that
 * happened, were detected, have both speeds and a usable Vitruve reading, measured at the same point.
 */
export function summary(rows) {
  const detected = rows.filter((r) => r.kind === 'detected');
  const falseN = detected.filter((r) => r.isFalse).length, missedN = rows.filter((r) => r.kind === 'missed' || (r.kind === 'uncounted' && r.isRep)).length;
  const tp = detected.length - falseN, actual = tp + missedN;
  const matched = rows.filter((r) => r.status === 'valid');
  const d = matched.map((r) => r.arete - r.vitruve), pct = matched.map((r) => Math.abs(r.arete - r.vitruve) / r.vitruve * 100);
  return {
    actual, detected: detected.length, truePositives: tp, matched: matched.length, falseReps: falseN, missedReps: missedN,
    maeMs: d.length ? r3(mean(d.map(Math.abs))) : null,
    mapePct: pct.length ? r2(mean(pct)) : null,
    rmseMs: d.length ? r3(Math.sqrt(mean(d.map((x) => x * x)))) : null,
    biasMs: d.length ? r3(mean(d)) : null,
    precision: detected.length ? r3(tp / detected.length) : null,
    recall: actual ? r3(tp / actual) : null,
  };
}

/**
 * The set to save: original detections, annotations, computed rows and summary, and every version needed to
 * replay it. Editing a saved set (previous) keeps what ARETE produced exactly as it was first saved: its
 * detections, algorithm versions, tracking profile and links to the record and video; only the setup and the
 * annotations change, and the revision counts up.
 */
export function buildCalibrationSet({ id = null, previous = null, setup, ex, record, raw = {}, detected, uncounted, annotations, now = Date.now() }) {
  const comp = comparability(ex, setup);
  if (previous) { detected = previous.detected; uncounted = previous.uncounted; }
  const rows = buildRows(detected, annotations, { comparable: comp.ok, uncounted });
  const frozen = previous ? { synthetic: !!previous.synthetic, code: previous.code, recordId: previous.recordId, clipKey: previous.clipKey, clipT0: previous.clipT0, page: previous.page, source: previous.source, algorithm: previous.algorithm, trackingProfile: previous.trackingProfile } : null;
  return {
    id: id || previous?.id || `cal-${now}-${Math.random().toString(36).slice(2, 8)}`,
    version: CALIBRATION_VERSION,
    createdAt: previous?.createdAt ?? now, updatedAt: now, revision: (previous?.revision ?? 0) + 1,
    exerciseId: ex?.id ?? setup.exerciseId, exercise: ex?.name ?? null, weightKg: num(setup.weightKg),
    pulley: needsPulley(ex) ? setup.pulley || 'unknown' : 'na', attachment: setup.attachment || defaultAttachment(ex), notes: setup.notes || '',
    camera: cameraOf(setup, record, previous),
    code: raw.code ?? record?.code ?? null, recordId: record?.id ?? raw.id ?? null, clipKey: raw.clipKey ?? null, clipT0: raw.clipT0 ?? 0,
    page: raw.page ?? cameraKind(ex), source: raw.source ?? null, measured: comp.measured, comparable: comp.ok, comparableWhy: comp.why,
    algorithm: { measurementVersion: record?.measurementVersion ?? null, recordVersion: record?.v ?? record?.version ?? null,
      lift: record?.lift ?? null, heightCm: record?.calibration?.heightCm ?? null, diameterM: record?.calibration?.diameterM ?? null,
      tracker: record?.tracker ?? null, source: record?.source ?? null, fps: record?.fps ?? null, units: record?.units ?? null, flags: record?.quality?.flags ?? [] },
    trackingProfile: record?.trackingProfile ?? null,
    synthetic: !!record?.synthetic,   // the camera page's demo (synthetic poses): never real data
    ...frozen,
    detected, uncounted, annotations,
    rows: slimRows(rows),
    summary: summary(rows),
  };
}

const slimRows = (rows) => rows.map(({ key, kind, detIdx, missedId, uidx, n, actualN, arete, seen, vitruve, diff, errPct, status, videoT, reason }) => ({ key, kind, detIdx, missedId, uidx, n, actualN, arete, seen, vitruve, diff, errPct, status, videoT, reason }));

/**
 * Saved sets recomputed with the current comparison rules: the rows, summary and comparability are derived
 * from ARETE's frozen output and the annotations, so nothing typed or detected changes, and the revision
 * stays. Their pairs then reach Speed accuracy. Returns how many sets changed.
 */
export function refreshCalibrationSets(storage) {
  let changed = 0;
  for (const set of listCalibrationSets(storage)) {
    if (!set?.detected || !set.annotations) continue;
    const comp = comparability(vbtExercise(set.exerciseId), set);
    const full = buildRows(set.detected, set.annotations, { comparable: comp.ok, uncounted: set.uncounted || [] }), rows = slimRows(full);
    if (set.comparable === comp.ok && JSON.stringify(rows) === JSON.stringify(set.rows)) continue;
    if (saveCalibrationSet(storage, { ...set, comparable: comp.ok, comparableWhy: comp.why, rows, summary: summary(full) })) changed++;
  }
  return changed;
}

// ── Storage ──
const read = (s, k, d) => { try { const v = JSON.parse(s.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
const write = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const listCalibrationSets = (storage) => { const v = read(storage, CALIBRATION_KEY, []); return Array.isArray(v) ? v : []; };
/** Saves (or replaces, by id) a set; also keeps its comparable pairs in the Speed accuracy store. Returns false if storage is full. */
export function saveCalibrationSet(storage, set) {
  const all = listCalibrationSets(storage).filter((x) => x && x.id !== set.id);
  all.push(set);
  if (!write(storage, CALIBRATION_KEY, all.slice(-KEEP))) return false;
  const sessions = listSessions(storage).filter((s) => s.calibrationSetId !== set.id);
  const reps = set.rows.filter((r) => r.status === 'valid').map((r) => ({ oursMv: r.arete, refMv: r.vitruve }));
  if (reps.length && !set.synthetic) sessions.push({ exerciseId: set.exerciseId, at: set.createdAt, setId: set.recordId, code: set.code, lens: '1x', loadKg: set.weightKg, reps, kind: 'speed', source: 'calibrate', calibrationSetId: set.id });
  write(storage, VALIDATION_KEY, sessions);
  return true;
}
export function loadSetup(storage, exerciseId) { const all = read(storage, SETUP_KEY, {}); return (exerciseId ? all[exerciseId] : null) || null; }
export function lastExerciseId(storage) { return read(storage, SETUP_KEY, {})._last || null; }
export function saveSetup(storage, setup) {
  const all = read(storage, SETUP_KEY, {});
  const { device, ...spot } = setup.camera || {}; // the spot is remembered per exercise; the phone is read each time
  all[setup.exerciseId] = { weightKg: setup.weightKg ?? null, pulley: setup.pulley ?? null, attachment: setup.attachment ?? null, notes: setup.notes ?? '', ...(Object.keys(spot).length ? { camera: spot } : {}) };
  all._last = setup.exerciseId;
  write(storage, SETUP_KEY, all);
}
/** A video code for the next calibration set: CAL-MMDD-n (n counts up through the day). */
export function nextCode(storage, now = Date.now()) {
  const d = new Date(now), day = `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const c = read(storage, COUNTER_KEY, {}); const n = c.day === day ? (c.n || 0) + 1 : 1;
  write(storage, COUNTER_KEY, { day, n });
  return `CAL-${day}-${n}`;
}
