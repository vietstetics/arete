// Camera plan (VBT 2.0 stage 3): the exercise tracking registry decides which camera setup runs and which
// point its speed is measured at. Before this, the logger picked a setup from name patterns alone
// (workout.js trackerModeFor), which is kept only for custom names the registry doesn't know.
//
// A plan's `speed` is true only when the setup measures the registry's point for this exercise (and
// variant). Otherwise the camera still counts reps, but gives no m/s, and says why: a velocity from a
// different point is a different measurement and is never stored as this exercise's speed.

import { profileFor, registryEntry } from './trackingProfile.js';
import { trackerModeFor } from './workout.js';
import { LIFTS } from '../../standard/services/liftTrackers.js';
import { POINTS } from '../data/trackingRegistry.js';

// liftTrackers.js `end` → registry point names.
const END_POINT = { wrist: 'wrist', elbow: 'elbow', ankle: 'ankle', heel: 'heel', knee: 'knee', shoulder: 'shoulderMid', shoulders: 'shoulderMid', hips: 'hipMid' };
// The same physical target for this purpose: a midpoint of the wrists is the wrists, the shin pad contact
// is read near the ankle, the forearm pad near the elbow.
const SAME = { wristMid: 'wrist', shinContact: 'ankle', forearmContact: 'elbow' };
export const samePoint = (a, b) => !!a && !!b && (a === b || SAME[a] === b || SAME[b] === a || (!!SAME[a] && SAME[a] === SAME[b]));

// curl-lab ?ex keys whose lift tracker has another name.
const EX_LIFT = { lateral: 'lateralRaise', lateralWrist: 'lateralRaiseWrist', pullup: 'pullUp' };
// Squat, bench and deadlift pages: the plate's centre when the plate is tracked; with `hand` (no plate:
// dumbbells), the body point the page reads instead.
const HEIGHT = { squat: 'hipMid', bench: 'wrist', deadlift: 'wrist' };

/** The point a curl-lab setup measures speed at. */
export function pointOfEx(ex, { hand = false } = {}) {
  if (HEIGHT[ex]) return hand ? HEIGHT[ex] : 'plate';
  return END_POINT[LIFTS[EX_LIFT[ex] || ex]?.end] || null;
}

// Where the registry needs something other than the name match. Key: profile id, or id/variant.
// ex: the curl-lab setup; measured: the point when the setup's own `end` doesn't say it (the leg press
// reads hip→ankle travel, which is the footplate's travel with the seat fixed and the seat's with the
// plate fixed); hand: squat/bench/deadlift page without the plate; null: no camera setup yet (why).
const PLAN = {
  'incline-bench/barbell': { ex: 'bench' },
  'incline-bench/dumbbell': { ex: 'press' },
  'low-incline-smith-press/plates': { ex: 'bench' },
  'low-incline-smith-press/no-plates': { ex: 'press' },
  'squat/barbell': { ex: 'squat' },
  'squat/bodyweight': { ex: 'hackSquat' },
  'squat/hand-held': { ex: 'hackSquat' },
  'smith-machine-squat/plates': { ex: 'squat' },
  'smith-machine-squat/no-plates': { ex: 'hackSquatShoulders' },
  'deadlift/barbell': { ex: 'deadlift' },
  'deadlift/dumbbell': { ex: 'deadlift', hand: true },
  'hack-squat': { ex: 'hackSquatShoulders' },
  'pendulum-squat': { ex: 'hackSquatShoulders' },
  'machine-squat/shoulder-pads': { ex: 'hackSquatShoulders' },
  'machine-squat/belt-or-seat': { ex: 'hackSquat' },
  'leg-press/footplate': { ex: 'hackSquat', measured: 'ankle' },
  'leg-press/seat': { ex: 'hackSquat', measured: 'hipMid' },
  'pull-up': { ex: 'pullUpShoulders' },
  'assisted-pull-up': { ex: 'pullUpShoulders' },
  'dumbbell-lateral-raise': { ex: 'lateralWrist' },
  'cable-lateral-raise/two-arm': { ex: 'lateralWrist' },
  'cable-lateral-raise/one-arm': { ex: 'lateralWrist' },
  'lateral-raise/hand-held': { ex: 'lateralWrist' },
  'lateral-raise/elbow-pads': { ex: 'lateral' },
  'machine-lateral-raise/pads': { ex: 'lateral' },
  'machine-lateral-raise/grips': { ex: 'lateralWrist' },
  'machine-dip/handles': { ex: 'triceps' },
  'machine-dip/body': { ex: 'dip' },
  // The old name match sent these to a tracker for a different movement: no setup until one is built.
  'seated-calf-raise': null, // calfRaise reads the whole body rising; seated, only the knees do
  'cable-hip-abduction': null, // hip machine trackers read both knees apart; this is one standing leg
  'cable-adduction': null,
  'romanian-deadlift': null, // the deadlift page starts from the floor; an RDL starts at the top
  'stiff-leg-deadlift': null,
};
const WHY_NONE = {
  'seated-calf-raise': 'No seated calf raise setup yet (the standing one reads the whole body rising)',
  'cable-hip-abduction': 'No one-leg cable setup yet (the hip machine setup reads both knees)',
  'cable-adduction': 'No one-leg cable setup yet (the hip machine setup reads both knees)',
  'romanian-deadlift': 'No top-down deadlift setup yet (the deadlift page starts from the floor)',
  'stiff-leg-deadlift': 'No top-down deadlift setup yet (the deadlift page starts from the floor)',
};

const label = (p) => (p === 'plate' ? 'the plate' : POINTS[p] ? POINTS[p].label.toLowerCase() : String(p));

/**
 * The camera plan for an exercise (name, id or { name }). options.variant: the chosen variant id;
 * useDefault: take the first variant when none is chosen (reports, button visibility).
 * → null for names outside the registry; else { profile, ready, ask, page, ex, hand, measured, speed, why }.
 * ready: the variant is settled (each side of a two-sided lift is already tracked on its own by the lift
 * session, so the working side is not asked).
 */
export function cameraPlanFor(exercise, { variant = null, useDefault = false } = {}) {
  const profile = profileFor(exercise, { variant, useDefault, side: 'L' });
  if (!profile) return null;
  const base = { profile, ready: !profile.variants || !!profile.variant, ask: profile.variants && !profile.variant ? profile.ask : null };
  if (profile.mode === 'isometric') return { ...base, page: 'isometric.html', ex: null, hand: false, measured: 'hold', speed: false, why: 'A hold: time and joint angle, no velocity' };
  if (!profile.supported) return { ...base, page: null, ex: null, hand: false, measured: null, speed: false, why: 'No velocity for this exercise' };
  const key = profile.variant ? `${profile.id}/${profile.variant}` : profile.id;
  const o = key in PLAN ? PLAN[key] : profile.id in PLAN ? PLAN[profile.id] : { ex: trackerModeFor({ name: profile.name }) };
  if (!o || !o.ex) return { ...base, page: null, ex: null, hand: false, measured: null, speed: false, why: WHY_NONE[profile.id] || 'No camera setup for this exercise yet' };
  const measured = o.measured || pointOfEx(o.ex, o);
  const speed = samePoint(profile.primary, measured);
  return {
    ...base, page: 'curl-lab.html', ex: o.ex, hand: !!o.hand, measured, speed,
    why: speed ? '' : `This setup measures ${label(measured)}; ${profile.name}${profile.variant ? ` (${profile.variants.find((v) => v.id === profile.variant).label.toLowerCase()})` : ''} is measured at ${label(profile.primary)}. Reps are counted; speed stays off until that point is tracked.`,
  };
}

/** Can the camera open for this logger exercise? Registry exercises by their plan; custom names as before. */
export function cameraAvailable(exercise) {
  const name = typeof exercise === 'string' ? exercise : exercise?.name;
  if (!registryEntry(name)) return !!trackerModeFor({ name });
  const entry = registryEntry(name);
  const ids = entry.variants ? entry.variants.map((v) => v.id) : [null];
  return ids.some((v) => cameraPlanFor(name, { variant: v })?.page === 'curl-lab.html');
}

// Choices remembered per exercise on this phone, so the question is asked once (changeable on the setup page).
export const CHOICE_KEY = 'arete_tracking_choices';
export function savedChoice(storage, exercise) {
  try { const all = JSON.parse(storage.getItem(CHOICE_KEY) || '{}'); const id = registryEntry(exercise)?.id; return id && all[id] ? all[id] : null; } catch { return null; }
}
export function saveChoice(storage, exercise, choice) {
  const id = registryEntry(exercise)?.id; if (!id) return;
  try { const all = JSON.parse(storage.getItem(CHOICE_KEY) || '{}'); all[id] = { variant: choice.variant || null, at: Date.now() }; storage.setItem(CHOICE_KEY, JSON.stringify(all)); } catch {}
}
