// The calibration project: exercises, participants, the plan and progress against it.
// Pure: the Validation Lab page, the CLI and the tests share it. Everything here is a default the lab can
// edit (and save to val_projects.config); nothing is a measured result.
//
// The exercises and the plan are the VBT tracker's (the claude.ai "VBT tracker" the user built first): the
// 28 exercises of features/velocity/data/vbtExercises.js grouped by body part, each covering others measured
// the same way, filmed in 6 sessions of 5 videos from the tracker's camera spots, done at 150+ pairs.

import { VBT_EXERCISES } from '../velocity/data/vbtExercises.js';

export const PROJECT_ID = 'arete-30';
/** 2: the tracker's 28 exercises and plan (1 was eight lab exercises with light/medium/heavy steps). */
export const SCHEMA_VERSION = 2;

/** What each system measures. Agreement statistics only pair readings of the same kind (comparable()). */
export const QUANTITIES = {
  'vertical-resistance-velocity': 'Up-and-down speed of the load (bar, dumbbell, handle)',
  '3d-resistance-speed': 'Speed of the load along its path in 3D',
  'landmark-velocity': 'Speed of a body point (e.g. the wrist) along its path',
  'joint-angular-velocity': 'How fast a joint angle changes (°/s)',
  'cable-extension-velocity': 'How fast an encoder cable pays out (Vitruve, GymAware, T-Force)',
};
export const REFERENCE_DEVICES = ['vitruve', 'gymaware', 't-force', 'high-speed-video', 'kinovea', 'motion-capture', 'other'];
export const DEVICE_QUANTITY = { vitruve: 'cable-extension-velocity', gymaware: 'cable-extension-velocity', 't-force': 'cable-extension-velocity', 'high-speed-video': 'vertical-resistance-velocity', kinovea: 'vertical-resistance-velocity', 'motion-capture': '3d-resistance-speed', other: 'vertical-resistance-velocity' };
/** Where a reference can be attached, and which ARETE point each one stands for. */
export const ATTACHMENTS = { bar: 'bar', dumbbell: 'hand', handle: 'hand', stack: 'stack', belt: 'hips', other: null };
export const CONDITIONS = ['light', 'moderate', 'heavy', 'camera-angle', 'camera-distance', 'unusual', 'standard'];
export const ORIENTATIONS = ['standing', 'seated', 'incline', 'decline', 'lying', 'prone', 'hanging', 'kneeling', 'other'];
export const PARTITIONS = ['development', 'validation', 'final', 'mixed'];

/** The tracker's "covers" list: movements measured the same way, so a result transfers to them. */
export const COVERS = {
  'bb-back-squat': ['Lunge (barbell)', 'Bulgarian split squat (barbell)', 'Good morning'], 'bb-bench': ['Overhead press'], 'bb-deadlift': ['Romanian deadlift', 'Barbell row'],
  'tbar-row-machine': ['Chest-supported row'], 'shoulder-press-machine': ['Top-half shoulder press'], 'smith-shrug': ['Barbell shrug', 'Upright row'],
  'cable-wrist-curl': ['Wrist supination', 'Wrist pronation'], 'hack-squat': ['Pendulum squat'], 'smith-hip-thrust': ['Machine hip extension'],
  'standing-calf-machine': ['Seated calf raise'], 'cable-crunch': ['Crunch', 'Reverse crunch'], 'dip': ['Push-up', 'Back extension'],
  'dumbbell-lateral-raise': ['Dumbbell fly', 'Hammer curl', 'Recline dumbbell curl'], 'barbell-curl': ['Skull crusher', 'Finger curl'],
};
/** The barbell page's lab-mode lift for each exercise (pose recording, replays); null: no lab recording mode. */
const LAB_MODE = {
  'bb-back-squat': 'squat', 'bb-bench': 'bench', 'bb-deadlift': 'deadlift', 'smith-hip-thrust': 'hipThrust',
  'chest-press': 'press', 'pec-deck': 'fly', 'upper-chest-fly': 'fly', 'lat-pulldown': 'pulldown', 'pull-up': 'pullUp', 'sagittal-row': 'row',
  'tbar-row-machine': 'tbar', 'lateral-raise-machine': 'lateral', 'shoulder-press-machine': 'shoulderPress', 'dumbbell-lateral-raise': 'lateral',
  'cable-curl': 'curl', 'barbell-curl': 'curl', 'triceps-pushdown': 'triceps', 'hack-squat': 'hackSquat', 'leg-extension': 'legExtension',
  'seated-leg-curl': 'legCurl', 'hip-adduction': 'hipAdduction', 'standing-calf-machine': 'calfRaise', 'dip': 'dip',
};
/** Where the Vitruve clips by default (the tracker's clipDefault). */
export const CLIP_OF_HOW = { bar: 'bar', body: 'belt', free: 'handle', stack: 'stack', sled: 'stack', lever: 'stack' };
/** What the tracker's clip choice means as an attachment. */
export const CLIP_ATTACHMENT = { stack: 'stack', handle: 'handle', bar: 'bar', belt: 'belt' };

/**
 * The 28 exercises, in the tracker's order. how: where the Vitruve clips (bar, stack, sled, lever, free, body).
 * cameraPage: Arete's measuring page (curl-lab follows the plate; machine-cam follows the tapped part).
 * method 'plate': the barbell page follows the plate on the bar (traces, plate replays); 'body': lab
 * recordings follow the body. point: what a lab recording follows.
 */
export const LAB_EXERCISES = VBT_EXERCISES.filter((x) => x.how !== 'none').map((x) => {
  const plate = x.how === 'bar' && x.camera && x.camera !== 'machine';
  return { key: x.id, name: x.name, part: x.part, how: x.how, variants: x.variants || [], covers: COVERS[x.id] || [],
    cameraPage: x.camera === 'machine' ? 'machine-cam' : 'curl-lab', cameraEx: LAB_MODE[x.id] || 'none', labMode: LAB_MODE[x.id] || null,
    method: plate ? 'plate' : 'body', point: plate ? 'bar' : 'hand', quantity: 'vertical-resistance-velocity', orientation: null, week: 1 };
});
export const LAB_PARTS = [...new Set(LAB_EXERCISES.map((x) => x.part))];

// ── The tracker's plan ──
/** Camera spots: filming from everywhere is what proves "wherever you put the camera". */
export const CAMERA_SPOTS = [
  { k: 'angle', name: 'Angle', opts: [['side', 'Side-on'], ['20-40', '20–40° off'], ['45+', '45°+'], ['front', 'Front']] },
  { k: 'distance', name: 'Distance', opts: [['near', 'Near ~1.5 m'], ['mid', 'Mid 2–3 m'], ['far', 'Far ~4 m']] },
  { k: 'height', name: 'Height', opts: [['low', 'Low'], ['bar', 'Bar height'], ['high', 'High']] },
  { k: 'side', name: 'Side', opts: [['left', 'Left'], ['right', 'Right']] },
  { k: 'lens', name: 'Lens', opts: [['1x', '1×'], ['0.5x', '0.5×']] },
];
/** The same spots as numbers (for the statistics): degrees from side-on, metres. */
export const SPOT_NUMBERS = { angle: { side: 0, '20-40': 30, '45+': 50, front: 90 }, distance: { near: 1.5, mid: 2.5, far: 4 }, height: { low: 0.5, bar: 1.0, high: 1.6 } };
const SESSION_SPOTS = [
  { angle: 'side', distance: 'mid', height: 'bar', side: 'right' },
  { angle: '20-40', distance: 'mid', height: 'low', side: 'left' },
  { angle: 'side', distance: 'far', height: 'high', side: 'right' },
  { angle: '45+', distance: 'near', height: 'bar', side: 'left', wide: 2 },
  { angle: '20-40', distance: 'far', height: 'bar', side: 'right' },
  { angle: 'front', distance: 'mid', height: 'high', side: 'left' },
];
export const VIDEOS_PER_SESSION = 5;
/** 30 videos per exercise: 6 sessions × 5, one camera spot per session (session 4's first 2 on the 0.5× lens). */
export const PLAN_SLOTS = SESSION_SPOTS.flatMap((s, si) => Array.from({ length: VIDEOS_PER_SESSION }, (_, i) => ({ id: `s${si + 1}-${i + 1}`, session: si + 1, n: i + 1, angle: s.angle, distance: s.distance, height: s.height, side: s.side, lens: i < (s.wide || 0) ? '0.5x' : '1x' })));
/** Set types, the visit of the day (a 2nd visit counts as a session only after a full re-set), where the Vitruve was clipped. */
export const SET_KINDS = [['speed', 'Fast (RPE 5–6)'], ['work', 'Normal workout'], ['heavy', 'Heavy (RPE 8)'], ['calibration', 'Calibration']];
export const KIND_CONDITION = { speed: 'light', work: 'moderate', heavy: 'heavy', calibration: 'standard' };
export const VISITS = [['1', '1st'], ['2', '2nd (fully re-set)'], ['3', '3rd (fully re-set)']];
export const CLIPS = [['stack', 'Weight stack'], ['handle', 'Handle (tripod)'], ['bar', 'Bar'], ['belt', 'Belt']];
export const SET_CHECKS = [
  ['rom', 'Taped 50 cm check today: the Vitruve read it within 0.5 cm'],
  ['cable', 'Vitruve cable straight up, on the side the phone films'],
  ['view', 'Whole set filmed, plate or stack in view throughout'],
  ['reps', 'The Vitruve and the camera counted the same reps'],
];
/** Done = 150+ paired reps, |bias| ≤ 1%, |bias| + 95% CI ≤ 1.5%, from 6+ sessions on 3+ days, no session over 20%. */
export const DONE_RULE = { reps: 150, bias: 1, ci: 1.5, sessions: 6, days: 3, sessionShare: 0.2 };
/** A variation transfers when its one check set averages within this many % of the Vitruve. */
export const VARIATION_TRANSFER_PCT = 2;
export const SPEED_ZONES = [['fast', 'Fast', 'above 0.8 m/s'], ['medium', 'Medium', '0.5–0.8 m/s'], ['slow', 'Slow', 'below 0.5 m/s']];
export const zoneOf = (v) => (v > 0.8 ? 'fast' : v >= 0.5 ? 'medium' : 'slow');

/**
 * The tracker's numbers for one exercise. sets: [{ date (YYYY-MM-DD), visit, kind, clip, variation, rows: [{ vit, are }] }].
 * Main pairs leave out variation checks, calibration sets and handle-clipped sets (each shown on its own).
 * Returns { n, bias (%), sd, ci, needed, sessions, days, maxShare, zones, status, variations, hand, calibration }.
 */
export function exerciseSummary(sets, rule = DONE_RULE) {
  const pairsOf = (list) => list.flatMap((s) => (s.rows || []).filter((r) => r.vit > 0 && r.are > 0).map((r) => ({ ref: r.vit, ours: r.are, day: s.date || '', session: `${s.date || ''}#${s.visit || '1'}` })));
  const st = (p) => {
    const n = p.length, pct = p.map((x) => (x.ours / x.ref - 1) * 100);
    const bias = n ? pct.reduce((a, b) => a + b, 0) / n : NaN;
    const sd = n > 1 ? Math.sqrt(pct.reduce((s, x) => s + (x - bias) ** 2, 0) / (n - 1)) : NaN;
    const ci = n > 1 ? (1.96 * sd) / Math.sqrt(n) : NaN;
    const per = {}; for (const x of p) per[x.session] = (per[x.session] || 0) + 1;
    const zones = { fast: 0, medium: 0, slow: 0 }; for (const x of p) zones[zoneOf(x.ref)]++;
    return { n, bias, sd, ci, sessions: Object.keys(per).length, days: new Set(p.map((x) => x.day)).size, maxShare: n ? Math.max(...Object.values(per)) / n : 0, zones,
      needed: Math.max(rule.reps, Number.isFinite(sd) && n >= 20 ? Math.ceil(((1.96 * sd) / 0.5) ** 2) : rule.reps) };
  };
  const main = st(pairsOf(sets.filter((s) => !s.variation && s.kind !== 'calibration' && s.clip !== 'handle')));
  const ok = main.n >= main.needed && Math.abs(main.bias) <= rule.bias && Math.abs(main.bias) + main.ci <= rule.ci && main.sessions >= rule.sessions && main.days >= rule.days && main.maxShare <= rule.sessionShare;
  main.status = ok ? 'validated' : main.n >= 100 && Number.isFinite(main.ci) && Math.abs(main.bias) - main.ci > rule.bias ? 'fixing' : main.n ? 'collecting' : 'ready';
  const variations = {};
  for (const s of sets.filter((x) => x.variation)) { const v = st(pairsOf([s])); const prev = variations[s.variation]; if (!prev || v.n >= prev.n) variations[s.variation] = { ...v, transfers: v.n ? Math.abs(v.bias) <= VARIATION_TRANSFER_PCT : null }; }
  main.variations = variations;
  main.hand = st(pairsOf(sets.filter((s) => !s.variation && s.clip === 'handle' && s.kind !== 'calibration')));
  main.calibration = sets.filter((s) => s.kind === 'calibration').length;
  return main;
}

/** Six pseudonymous participants. P01 is you (sessions split by a fixed hash); P05–P06 are the unseen final test. */
export const DEFAULT_PARTICIPANTS = [
  { code: 'P01', partition: 'mixed', weekJoined: 1 },
  { code: 'P02', partition: 'development', weekJoined: 3 },
  { code: 'P03', partition: 'development', weekJoined: 3 },
  { code: 'P04', partition: 'validation', weekJoined: 3 },
  { code: 'P05', partition: 'final', weekJoined: 4 },
  { code: 'P06', partition: 'final', weekJoined: 4 },
];

/** Provisional engineering targets (not universal validation thresholds). Units beside each. */
export const TARGETS = {
  initial: { mae: 0.05, rmse: 0.07, absBias: 0.025, romMaeCm: 2, timingMaeMs: 50, precision: 0.98, recall: 0.98, coverage: 0.95, velocityLossMaePts: 5 },
  advanced: { mae: 0.02, rmse: 0.03, absBias: 0.01, romMaeCm: null, timingMaeMs: null, precision: 0.99, recall: 0.99, coverage: 0.98, velocityLossMaePts: 3 },
};
/** Fewer pairs than this and a target is shown as "not enough data", never met or missed. */
export const MIN_PAIRS_FOR_VERDICT = 30;

export const WEEKS = [
  { week: 1, focus: 'You (P01): the tracker’s plan on every exercise, 150+ paired reps each from 6 camera-spot sessions' },
  { week: 2, focus: 'You (P01), continued' },
  { week: 3, focus: 'Three more participants: multi-user calibration and model selection' },
  { week: 4, focus: 'Two unseen participants: independent test with a frozen algorithm' },
];

/** The default project config (stored in val_projects.config; every number editable). */
export function defaultProject() {
  return {
    id: PROJECT_ID, name: 'ARETE calibration (VBT tracker plan)', schemaVersion: SCHEMA_VERSION,
    weeks: WEEKS, targets: TARGETS, minPairs: MIN_PAIRS_FOR_VERDICT, done: DONE_RULE,
    exercises: LAB_EXERCISES, participants: DEFAULT_PARTICIPANTS,
    personalReps: DONE_RULE.reps, week3RepsPerExercise: 20, week4RepsPerExercise: 15,
  };
}

/** A stored config from an older plan takes the new exercises and plan, keeping the edited targets. */
export function upgradeConfig(config) {
  if (!config || (config.schemaVersion || 1) >= SCHEMA_VERSION) return config;
  const d = defaultProject();
  return { ...d, targets: config.targets || d.targets, minPairs: config.minPairs || d.minPairs, week3RepsPerExercise: config.week3RepsPerExercise ?? d.week3RepsPerExercise, week4RepsPerExercise: config.week4RepsPerExercise ?? d.week4RepsPerExercise };
}

/** Every protocol line: who, exercise, paired reps needed. You (week 1): the tracker's 150 per exercise. */
export function protocolItems(project = defaultProject()) {
  const items = [];
  const add = (week, participant, ex, reps) => items.push({ id: `${project.id}:w${week}:${participant || 'all'}:${ex}`, week, participant, exercise: ex, condition: 'standard', reps, position: items.length });
  for (const p of project.participants) {
    const per = p.weekJoined === 1 ? project.personalReps ?? DONE_RULE.reps : p.weekJoined === 3 ? project.week3RepsPerExercise : p.weekJoined === 4 ? project.week4RepsPerExercise : 0;
    if (!per) continue;
    for (const ex of project.exercises) if (ex.active !== false) add(p.weekJoined, p.code, ex.key, per);
  }
  return items;
}

/**
 * Rep counts for one session. Attempted = reps actually performed (the reference's count when there is
 * one; otherwise ARETE's counted reps, plus reps marked missed, minus reps marked false). Measured = ARETE
 * counted it with a speed. Rejected = ARETE saw it but gave no usable speed (short, unclear, rejected, or
 * no speed). With reference = ARETE's speed and a matched reference speed both exist. Nothing is hidden:
 * a failed set still counts its attempts.
 */
export function sessionCounts({ reps = [], references = [], matches = [], annotations = [] }) {
  const live = reps.filter((r) => r.source === 'live');
  const counted = live.filter((r) => r.classification === 'counted');
  const measured = counted.filter((r) => Number.isFinite(r.mcv));
  const rejected = live.length - measured.length;
  const missed = annotations.filter((a) => a.kind === 'missed-rep').length;
  const falseReps = annotations.filter((a) => a.kind === 'false-rep').length;
  const refCount = references.length;
  const attempted = refCount || Math.max(0, counted.length + missed - falseReps);
  const byId = new Map(live.map((r) => [r.id, r]));
  const refById = new Map(references.map((r) => [r.id, r]));
  const withReference = matches.filter((m) => m.rep_id && byId.has(m.rep_id) && Number.isFinite(byId.get(m.rep_id).mcv) && Number.isFinite(refById.get(m.reference_id)?.mcv)).length;
  return { attempted, measured: measured.length, rejected, withReference, detected: live.length, references: refCount };
}

/**
 * Progress against the plan (paired reps of main sets). sessions: [{ participant_code, exercise_key, condition, week?, counts }].
 * Returns totals, by week, by participant, by exercise, and the protocol lines still short of target.
 */
/** Whether a set counts toward the plan's paired reps (main sets only). */
export const countsTowardPlan = (s) => !s.variation && (s.camera || {}).kind !== 'calibration' && (s.reference || {}).clip !== 'handle';

export function progress(project, sessions, items = protocolItems(project)) {
  const zero = () => ({ attempted: 0, measured: 0, rejected: 0, withReference: 0, sessions: 0 });
  const addTo = (a, c) => { a.attempted += c.attempted; a.measured += c.measured; a.rejected += c.rejected; a.withReference += c.withReference; a.sessions++; };
  const total = zero(), byWeek = {}, byParticipant = {}, byExercise = {};
  const done = new Map();
  const weekOf = (s) => {
    const p = project.participants.find((x) => x.code === s.participant_code);
    if (p && p.weekJoined >= 3) return p.weekJoined;
    return project.exercises.find((x) => x.key === s.exercise_key)?.week || 1;
  };
  for (const s of sessions) {
    if (s.status === 'discarded') continue;
    const c = s.counts || { attempted: 0, measured: 0, rejected: 0, withReference: 0 };
    const w = s.week || weekOf(s);
    addTo(total, c);
    addTo(byWeek[w] ||= zero(), c);
    addTo(byParticipant[s.participant_code] ||= zero(), c);
    addTo(byExercise[s.exercise_key] ||= zero(), c);
    // Toward the plan: paired reps of main sets (the tracker leaves out variation checks, calibration sets
    // and sets with the Vitruve on the handle: each is shown on its own).
    if (countsTowardPlan(s)) { const key = `${s.participant_code}|${s.exercise_key}`; done.set(key, (done.get(key) || 0) + c.withReference); }
  }
  const remaining = [];
  for (const it of items) {
    const whos = it.participant ? [it.participant] : project.participants.filter((p) => p.weekJoined === it.week).map((p) => p.code);
    for (const who of whos) {
      const key = `${who}|${it.exercise}`;
      const have = done.get(key) || 0;
      if (have < it.reps) remaining.push({ ...it, participant: who, have, need: it.reps - have });
      done.set(key, Math.max(0, have - it.reps));
    }
  }
  const target = items.reduce((a, it) => a + it.reps * (it.participant ? 1 : project.participants.filter((p) => p.weekJoined === it.week).length), 0);
  return { target, total, byWeek, byParticipant, byExercise, remaining };
}

/** A session id the database accepts: S-YYYYMMDD-xxxxxx. */
export function newSessionId(at = new Date(), rand = () => Math.random()) {
  const d = `${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, '0')}${String(at.getDate()).padStart(2, '0')}`;
  let s = ''; for (let i = 0; i < 6; i++) s += 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(rand() * 32)];
  return `S-${d}-${s}`;
}

/**
 * Whether ARETE's reading and the reference measure the same thing. Returns { ok, why }.
 * The same quantity always compares. An encoder cable compares with a load speed (vertical, or along a
 * straight line) only when it was attached to the point ARETE follows and the cable ran along the
 * movement (straight up and down for a vertical lift). A body point's speed along its arc never
 * compares with an encoder.
 */
export function comparable({ areteQuantity, areteP, reference = {} }) {
  const refQ = reference.quantity || DEVICE_QUANTITY[reference.device] || null;
  if (!refQ) return { ok: false, why: 'the reference quantity is not recorded' };
  if (refQ === areteQuantity) {
    const at = ATTACHMENTS[reference.attachment];
    if (!at || !areteP) return { ok: false, why: 'the measured point must be known for both systems' };
    if (at !== areteP) return { ok: false, why: `the reference was on the ${reference.attachment}, ARETE follows the ${areteP}` };
    return { ok: true, why: '' };
  }
  if (refQ === 'cable-extension-velocity' && (areteQuantity === 'vertical-resistance-velocity' || areteQuantity === '3d-resistance-speed')) {
    const at = ATTACHMENTS[reference.attachment];
    if (!at) return { ok: false, why: 'where the reference was attached is not recorded' };
    if (at !== areteP) return { ok: false, why: `the reference was on the ${reference.attachment}, ARETE follows the ${areteP}` };
    if (reference.cableAligned !== true) return { ok: false, why: 'the cable was not confirmed to run along the movement' };
    return { ok: true, why: '' };
  }
  return { ok: false, why: `${refQ} is not comparable with ${areteQuantity}` };
}
