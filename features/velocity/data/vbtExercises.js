// Every exercise to validate the camera's speed against a Vitruve (VBT dashboard, vbt-dashboard.html).
// One entry per exercise; variants are filmed under the same entry and noted on each pair.
//
// how: what the Vitruve's cable clips to, and so what speed is compared:
//   bar     a barbell, free or on Smith rails: the plate the camera follows is on it
//   stack   a pin-loaded weight stack (selectorized machines and every cable): the top plate
//   sled    a plate-loaded sled on rails (leg press, hack squat…): the carriage, base in line with the rails
//   lever   a plate-loaded lever arm: the plate horn (it moves in an arc, so keep the cable near vertical)
//   none    no straight-line load to clip to (bodyweight stations, rotations, holds): not judged by bar speed
// camera: the camera page mode (curl-lab.html?ex=…) for the exercise, or null if there isn't one yet.
// same: the camera already measures the same point as the Vitruve (the plate on the bar). Everything else
//   waits for the camera mode that watches the stack, sled or lever itself.

const CLIP = {
  bar: 'Clip to the bar next to the plates, on the side the phone films. Base right under it',
  stack: 'Clip to the top plate of the stack (or the pin). Base right under it, cable straight up',
  sled: 'Clip to the sled. Base in line with the rails, so the cable runs the same way the sled moves',
  lever: 'Clip to the plate horn. Base under the horn’s middle position; the arc tilts the cable, so read it as an estimate',
  free: 'Clip to the dumbbell or bar handle, base on the floor under the middle of its path. It moves in an arc, so camera and Vitruve both read mostly its up-and-down part: an estimate',
  body: 'Clip to a belt round your hips (or to what moves: your ankle strap, the weight you hold). Base on the floor under it, cable straight up',
  none: 'Nothing moves in a straight line to clip to: tracked by reps and range only',
};
export const VBT_CLIP = CLIP;

const e = (part, id, name, how, camera = null, variants = [], same = false) => ({ part, id, name, how, camera, variants, same: same || how === 'bar' && !!camera });

export const VBT_EXERCISES = [
  // Barbell (free): the plate the camera follows is on the bar the Vitruve is clipped to.
  e('Barbell', 'bb-back-squat', 'Back squat', 'bar', 'squat', ['High-bar', 'Low-bar', 'Pause', 'Box']),
  e('Barbell', 'bb-bench', 'Bench press', 'bar', 'bench', ['Flat', 'Close-grip', 'Pause']),
  e('Barbell', 'bb-deadlift', 'Deadlift', 'bar', 'deadlift', ['Conventional', 'Sumo']),
  // Chest
  e('Chest', 'chest-press', 'Chest press', 'stack', 'press', ['Seated (selectorized)', 'Iso-lateral (plate-loaded)', 'Incline', 'Decline', 'Converging']),
  e('Chest', 'pec-deck', 'Pec deck (fly and reverse)', 'stack', 'fly', ['Fly', 'Reverse (rear delt)']),
  e('Chest', 'upper-chest-fly', 'Upper chest fly', 'stack', 'fly', ['Low-to-high cable', 'Incline machine']),
  e('Chest', 'dip', 'Dip', 'body', null, ['Bodyweight', 'Weighted']),
  // Back
  e('Back', 'lat-pulldown', 'Lat pulldown', 'stack', 'pulldown', ['Wide', 'Close', 'Neutral', 'Underhand']),
  e('Back', 'pull-up', 'Pull-up', 'sled', 'pullUpShoulders', ['Bodyweight', 'Weighted']),
  e('Back', 'sagittal-row', 'Sagittal plane row', 'stack', 'row', ['Cable', 'Machine']),
  e('Back', 'tbar-row-machine', 'T-bar row', 'lever', 'tbar', ['Chest-supported', 'Lever']),

  // Shoulders
  e('Shoulders', 'lateral-raise-machine', 'Lateral raise', 'stack', 'lateral', ['Machine', 'Cable', 'Dumbbell']),
  e('Shoulders', 'shoulder-press-machine', 'Shoulder press', 'stack', 'shoulderPress', ['Seated (selectorized)', 'Iso-lateral (plate-loaded)', 'Converging', 'Smith']),
  e('Shoulders', 'dumbbell-lateral-raise', 'Dumbbell lateral raise', 'free', null, []),

  // Traps
  e('Traps', 'smith-shrug', 'Smith machine shrug', 'bar', null, []),

  // Biceps
  e('Biceps', 'cable-curl', 'Curl', 'stack', 'curl', ['Cable bar', 'Rope', 'Machine', 'Preacher', 'Bayesian']),
  e('Biceps', 'barbell-curl', 'Barbell curl', 'free', null, ['Straight bar', 'EZ bar']),

  // Triceps
  e('Triceps', 'triceps-pushdown', 'Triceps pushdown', 'stack', 'triceps', ['Rope', 'Bar', 'V-bar']),

  // Forearms
  e('Forearms', 'cable-wrist-curl', 'Wrist curl', 'stack', null, []),

  // Quads
  e('Quads', 'hack-squat', 'Hack squat machine', 'sled', 'hackSquat', []),
  e('Quads', 'leg-extension', 'Leg extension', 'stack', 'legExtension', ['Both legs', 'Single-leg']),

  // Hamstrings
  e('Hamstrings', 'seated-leg-curl', 'Leg curl machine', 'stack', 'legCurl', ['Seated', 'Lying', 'Standing']),

  // Glutes
  e('Glutes', 'smith-hip-thrust', 'Hip thrust', 'bar', 'hipThrust', [], true),

  // Adductors & abductors
  e('Adductors & abductors', 'hip-adduction', 'Hip adduction / abduction machine', 'stack', 'hipAdduction', ['Adduction', 'Abduction']),

  // Calves
  e('Calves', 'standing-calf-machine', 'Calf raise', 'stack', 'calfRaise', ['Standing', 'Seated', 'Smith', 'Leg press']),
  e('Calves', 'tibialis-raise', 'Tibialis raise', 'body', null, ['Wall', 'Machine']),

  // Core
  e('Core', 'cable-crunch', 'Cable crunch', 'stack', null, []),
  e('Core', 'hanging-leg-raise', 'Hanging leg raise', 'body', null, []),
];

// Each exercise's main muscle action (features/muscles/data/muscleActions.js ids); null where the muscle
// database has no entry (forearm flexors, abs).
export const VBT_ACTION = {
  'bb-back-squat': 'quadriceps-squat-pattern',
  'bb-bench': 'pectoralis-major-middle-chest',
  'bb-deadlift': 'gluteus-maximus-lower',
  'chest-press': 'pectoralis-major-middle-chest',
  'pec-deck': 'pectoralis-major-middle-chest',
  'upper-chest-fly': 'pectoralis-major-upper-chest',
  'lat-pulldown': 'latissimus-dorsi-lower',
  'pull-up': 'latissimus-dorsi-lower',
  'sagittal-row': 'latissimus-dorsi-upper',
  'tbar-row-machine': 'trapezius-middle-and-lower',
  'lateral-raise-machine': 'deltoid-middle',
  'shoulder-press-machine': 'deltoid-anterior',
  'smith-shrug': 'trapezius-upper',
  'cable-curl': 'elbow-flexors-biceps-brachii',
  'triceps-pushdown': 'triceps-brachii-long-head',
  'cable-wrist-curl': null,
  'hack-squat': 'quadriceps-squat-pattern',
  'leg-extension': 'quadriceps-two-joint-rectus-femoris-lower-region',
  'seated-leg-curl': 'hamstrings-lower',
  'smith-hip-thrust': 'gluteus-maximus-lower',
  'hip-adduction': 'adductors-hip-adduction',
  'standing-calf-machine': 'calves-gastrocnemius',
  'cable-crunch': null,
  'dip': 'pectoralis-major-lower-chest',
  'tibialis-raise': null,
  'hanging-leg-raise': 'quadriceps-two-joint-rectus-femoris-upper-region',
  'dumbbell-lateral-raise': 'deltoid-middle',
  'barbell-curl': 'elbow-flexors-biceps-brachii',
};
for (const x of VBT_EXERCISES) x.action = VBT_ACTION[x.id] ?? null;
// Everything the barbell plate tracker doesn't cover (weight stacks, sleds, plate horns, a pull-up belt, the
// Smith shrug's bar) uses the machine camera (machine-cam.html): it follows the tapped part the Vitruve is
// clipped to, so camera and Vitruve measure the same point.
for (const x of VBT_EXERCISES) if (!x.same && x.how !== 'none') { x.camera = 'machine'; x.same = true; }
/** The camera page for an exercise: the machine camera, or the barbell page's mode. */
export const cameraUrlFor = (x) => x?.camera === 'machine' ? `machine-cam.html?exercise=${encodeURIComponent(x.id)}` : x?.camera ? `curl-lab.html?ex=${encodeURIComponent(x.camera)}` : null;
export const VBT_PARTS = [...new Set(VBT_EXERCISES.map((x) => x.part))];
const BY_ID = new Map(VBT_EXERCISES.map((x) => [x.id, x]));
export const vbtExercise = (id) => BY_ID.get(id) || null;

/** Exercises the camera page offers for a mode (curl-lab.html?ex=…): the first is the default choice. */
export const vbtExercisesForCamera = (key) => VBT_EXERCISES.filter((x) => x.camera === key && x.how !== 'none');

/** Older lab comparisons (velocity-lab.html) only saved the lift's label. */
const LAB_LIFT = { 'Back squat': 'bb-back-squat', 'Bench press': 'bb-bench', Deadlift: 'bb-deadlift' };
export const exerciseIdForSession = (s) => s?.exerciseId && BY_ID.has(s.exerciseId) ? s.exerciseId : LAB_LIFT[s?.lift] || null;
