// The 30-day calibration project: exercises, participants, the week plan and progress against it.
// Pure: the Validation Lab page, the CLI and the tests share it. Everything here is a default the lab can
// edit (and save to val_projects.config); nothing is a measured result.

export const PROJECT_ID = 'arete-30';
export const SCHEMA_VERSION = 1;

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

/**
 * The eight starting exercises. point: what ARETE follows (bar = the plate on the bar, hand = the wrist).
 * The barbell lifts come first: the camera follows the same bar the Vitruve is clipped to, so week 1
 * tests distance, timing and rep detection without the body model in the way.
 */
export const LAB_EXERCISES = [
  { key: 'bb-bench', name: 'Barbell bench press', cameraPage: 'curl-lab', cameraEx: 'bench', method: 'plate', point: 'bar', quantity: 'vertical-resistance-velocity', orientation: 'lying', week: 1 },
  { key: 'smith-bench', name: 'Smith machine bench press', cameraPage: 'curl-lab', cameraEx: 'bench', method: 'plate', point: 'bar', quantity: 'vertical-resistance-velocity', orientation: 'lying', week: 1 },
  { key: 'bb-squat', name: 'Barbell squat', cameraPage: 'curl-lab', cameraEx: 'squat', method: 'plate', point: 'bar', quantity: 'vertical-resistance-velocity', orientation: 'standing', week: 1 },
  { key: 'deadlift', name: 'Deadlift', cameraPage: 'curl-lab', cameraEx: 'deadlift', method: 'plate', point: 'bar', quantity: 'vertical-resistance-velocity', orientation: 'standing', week: 1 },
  { key: 'standing-curl', name: 'Standing bicep curl', cameraPage: 'curl-lab', cameraEx: 'curl', method: 'body', point: 'hand', quantity: 'vertical-resistance-velocity', orientation: 'standing', week: 2 },
  { key: 'incline-curl', name: 'Incline bicep curl', cameraPage: 'curl-lab', cameraEx: 'curl', method: 'body', point: 'hand', quantity: 'vertical-resistance-velocity', orientation: 'incline', week: 2 },
  { key: 'triceps-pushdown', name: 'Tricep pushdown', cameraPage: 'curl-lab', cameraEx: 'triceps', method: 'body', point: 'hand', quantity: 'vertical-resistance-velocity', orientation: 'standing', week: 2 },
  { key: 'machine-chest-press', name: 'Machine chest press', cameraPage: 'curl-lab', cameraEx: 'press', method: 'body', point: 'hand', quantity: '3d-resistance-speed', orientation: 'seated', week: 2 },
];

/** Initial personal calibration: 60 reps per exercise. */
export const PERSONAL_PROTOCOL = [
  { condition: 'light', reps: 10 }, { condition: 'moderate', reps: 10 }, { condition: 'heavy', reps: 10 },
  { condition: 'camera-angle', reps: 12 }, { condition: 'camera-distance', reps: 12 }, { condition: 'unusual', reps: 6 },
];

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
  { week: 1, reps: 240, focus: 'Initial personal calibration: physical displacement, timing and rep detection (4 exercises)' },
  { week: 2, reps: 240, focus: 'Four more exercises: camera angle, distance and movement robustness' },
  { week: 3, reps: 480, focus: 'Three more participants, 20 reps per exercise each: multi-user calibration and model selection' },
  { week: 4, reps: 240, focus: 'Two unseen participants, 15 reps per exercise each: independent test with a frozen algorithm' },
];

/** The default project config (stored in val_projects.config; every number editable). */
export function defaultProject() {
  return {
    id: PROJECT_ID, name: 'ARETE 30-day calibration', schemaVersion: SCHEMA_VERSION,
    targetReps: 1200, weeks: WEEKS, targets: TARGETS, minPairs: MIN_PAIRS_FOR_VERDICT,
    exercises: LAB_EXERCISES, participants: DEFAULT_PARTICIPANTS,
    personal: PERSONAL_PROTOCOL, week3RepsPerExercise: 20, week4RepsPerExercise: 15,
  };
}

/** Every protocol line of the project: week, who (null = each of that week's new participants), exercise, condition, reps. */
export function protocolItems(project = defaultProject()) {
  const items = [];
  const add = (week, participant, ex, condition, reps) => items.push({ id: `${project.id}:w${week}:${participant || 'all'}:${ex}:${condition}`, week, participant, exercise: ex, condition, reps, position: items.length });
  const first = project.participants.filter((p) => p.weekJoined === 1).map((p) => p.code);
  for (const ex of project.exercises) {
    if (ex.week !== 1 && ex.week !== 2) continue;
    for (const who of first) for (const step of project.personal) add(ex.week, who, ex.key, step.condition, step.reps);
  }
  for (const p of project.participants) {
    const per = p.weekJoined === 3 ? project.week3RepsPerExercise : p.weekJoined === 4 ? project.week4RepsPerExercise : 0;
    if (!per) continue;
    for (const ex of project.exercises) add(p.weekJoined, p.code, ex.key, 'standard', per);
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
 * Progress against the plan. sessions: [{ participant_code, exercise_key, condition, week?, counts }].
 * Returns totals, by week, by participant, by exercise, and the protocol lines still short of target.
 */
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
    const key = `${s.participant_code}|${s.exercise_key}|${s.condition}`;
    done.set(key, (done.get(key) || 0) + c.attempted);
  }
  const remaining = [];
  for (const it of items) {
    const whos = it.participant ? [it.participant] : project.participants.filter((p) => p.weekJoined === it.week).map((p) => p.code);
    for (const who of whos) {
      const key = `${who}|${it.exercise}|${it.condition}`;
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
  if (refQ === areteQuantity) return { ok: true, why: '' };
  if (refQ === 'cable-extension-velocity' && (areteQuantity === 'vertical-resistance-velocity' || areteQuantity === '3d-resistance-speed')) {
    const at = ATTACHMENTS[reference.attachment];
    if (!at) return { ok: false, why: 'where the reference was attached is not recorded' };
    if (at !== areteP) return { ok: false, why: `the reference was on the ${reference.attachment}, ARETE follows the ${areteP}` };
    if (reference.cableAligned !== true) return { ok: false, why: 'the cable was not confirmed to run along the movement' };
    return { ok: true, why: '' };
  }
  return { ok: false, why: `${refQ} is not comparable with ${areteQuantity}` };
}
