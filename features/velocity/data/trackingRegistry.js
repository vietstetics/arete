// Exercise Tracking Registry: what the camera measures for each exercise, decided before recording starts.
//
// Source: docs/exercise-tracking-registry.md (the user's mapping of all 138 exercises in the logger's
// "Add exercise" list), with the VBT 2.0 override that squat, bench press and deadlift barbell variations
// are measured at the plate / bar axis, not at a body part.
//
// Every profile = a movement TEMPLATE (joint actions, phase angle, plane, quantity) + the exercise's own
// measurement point and setup. Where the point depends on equipment ("barbell or dumbbells", "pads or hand
// grips", "which part of the machine moves"), the profile lists VARIANTS and the variant must be chosen
// before recording: the tracker never picks whichever point moves fastest.
//
// Nothing here is validated against a reference device: validation is 'unverified' until the Validation
// Lab has comparable Vitruve (or reference video) pairs for that exercise and measurement quantity.

export const REGISTRY_VERSION = '1.0.0';

// MediaPipe Pose Landmarker indices (the model the camera pages load: tasks-vision 0.10.14,
// pose_landmarker_full). Checked against the pages' own BODY skeleton (11–16 arms, 23–28 legs).
export const POSE = {
  nose: 0, earL: 7, earR: 8, shoulderL: 11, shoulderR: 12, elbowL: 13, elbowR: 14, wristL: 15, wristR: 16,
  pinkyL: 17, pinkyR: 18, indexL: 19, indexR: 20, thumbL: 21, thumbR: 22, hipL: 23, hipR: 24,
  kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28, heelL: 29, heelR: 30, footL: 31, footR: 32,
};

// Measurement points. `side`: one per side (L/R, tracked separately); `mid`: the midpoint of both sides
// (only for one rigid implement or the body moving as one); `derive`: built from landmarks; `equipment`:
// not a body part at all (tracked by the plate / machine provider). `hand: true` needs the Hand Landmarker
// for a reliable reading (the pose model's hand points are coarse).
export const POINTS = {
  plate: { kind: 'equipment', label: 'Plate centre / bar axis', equipment: 'plate' },
  wrist: { kind: 'side', label: 'Wrist', L: [POSE.wristL], R: [POSE.wristR] },
  wristMid: { kind: 'mid', label: 'Wrist midpoint', L: [POSE.wristL], R: [POSE.wristR] },
  elbow: { kind: 'side', label: 'Elbow', L: [POSE.elbowL], R: [POSE.elbowR] },
  forearmContact: { kind: 'derive', label: 'Forearm pad contact', L: [POSE.elbowL, POSE.wristL], R: [POSE.elbowR, POSE.wristR], along: 0.25 },
  shoulder: { kind: 'side', label: 'Shoulder', L: [POSE.shoulderL], R: [POSE.shoulderR] },
  shoulderMid: { kind: 'mid', label: 'Shoulder midpoint', L: [POSE.shoulderL], R: [POSE.shoulderR] },
  hip: { kind: 'side', label: 'Hip', L: [POSE.hipL], R: [POSE.hipR] },
  hipMid: { kind: 'mid', label: 'Hip midpoint', L: [POSE.hipL], R: [POSE.hipR] },
  knee: { kind: 'side', label: 'Knee / thigh pad', L: [POSE.kneeL], R: [POSE.kneeR] },
  ankle: { kind: 'side', label: 'Ankle', L: [POSE.ankleL], R: [POSE.ankleR] },
  shinContact: { kind: 'derive', label: 'Lower-shin pad contact (ankle proxy)', L: [POSE.kneeL, POSE.ankleL], R: [POSE.kneeR, POSE.ankleR], along: 0.85 },
  heel: { kind: 'side', label: 'Heel', L: [POSE.heelL], R: [POSE.heelR] },
  forefoot: { kind: 'side', label: 'Forefoot / toes', L: [POSE.footL], R: [POSE.footR] },
  handCentre: { kind: 'derive', label: 'Hand centre', L: [POSE.wristL, POSE.indexL, POSE.pinkyL], R: [POSE.wristR, POSE.indexR, POSE.pinkyR], hand: true },
  fingers: { kind: 'side', label: 'Fingertips', L: [POSE.indexL, POSE.pinkyL], R: [POSE.indexR, POSE.pinkyR], hand: true },
  handTwist: { kind: 'angle', label: 'Hand orientation vs forearm', L: [POSE.elbowL, POSE.wristL, POSE.indexL, POSE.pinkyL], R: [POSE.elbowR, POSE.wristR, POSE.indexR, POSE.pinkyR], hand: true },
  head: { kind: 'derive', label: 'Head centre', L: [POSE.earL], R: [POSE.earR], extra: [POSE.nose] },
  shoulderLine: { kind: 'angle', label: 'Shoulder-line orientation', L: [POSE.shoulderL], R: [POSE.shoulderR] },
  pelvisLine: { kind: 'angle', label: 'Pelvis-line orientation', L: [POSE.hipL], R: [POSE.hipR] },
  bodyLine: { kind: 'derive', label: 'Shoulders, hips and ankles (position only)', L: [POSE.shoulderL, POSE.hipL, POSE.ankleL], R: [POSE.shoulderR, POSE.hipR, POSE.ankleR] },
};

// Joint angles used to recognise phases (three points: the angle at the middle one).
export const ANGLES = {
  elbow: ['shoulder', 'elbow', 'wrist'], shoulderElev: ['hip', 'shoulder', 'elbow'], knee: ['hip', 'knee', 'ankle'],
  hip: ['shoulder', 'hip', 'knee'], ankle: ['knee', 'ankle', 'forefoot'], wrist: ['elbow', 'wrist', 'fingers'],
  trunk: ['shoulder', 'hip', 'knee'], neck: ['shoulder', 'head', 'head'], thighGap: ['knee', 'hip', 'knee'],
};

export const MODES = ['equipment', 'linked', 'independent', 'unilateral', 'angular', 'isometric', 'unsupported'];

// What a speed value means. Never mixed in one history: a profile's quantity is stored with every record.
export const QUANTITIES = {
  'vertical-bar-velocity': { unit: 'm/s', what: 'Vertical velocity of the bar axis (plate centre)' },
  'landmark-velocity': { unit: 'm/s', what: 'Velocity of the body point along its movement line' },
  'path-speed': { unit: 'm/s', what: 'Speed of the body point along its curved path (path length / time)' },
  'angular-velocity': { unit: 'deg/s', what: 'Rate of change of the joint or segment angle' },
  'hold': { unit: 's', what: 'Hold duration and position; no velocity' },
  'travel-speed': { unit: 'm/s', what: 'Walking speed / distance covered; not rep velocity' },
};

const ALL_ORIENT = ['standing', 'seated', 'kneeling', 'supine', 'prone', 'inclined', 'declined', 'side-lying', 'leaning'];

// Movement templates. concentric / eccentric: joint actions; phaseAngle: the angle that tells the phases
// apart (or 'height' / 'gap' / 'reach' for movements read from distances); concentricAngle: whether that
// angle 'opens' or 'closes' while lifting, so "up the screen" is never assumed; start: which phase a set
// usually begins with (the rep machine also accepts the other); plane: where the camera must see the
// movement ('sagittal' side-on, 'frontal' front/back, 'vertical' any, 'transverse' from above/front).
const T = (o) => ({ quantity: 'landmark-velocity', axis: 'movement-line', start: 'concentric', orientations: ALL_ORIENT, ...o });
export const TEMPLATES = {
  barbellPress: T({ concentric: 'elbow extension + shoulder flexion', eccentric: 'elbow flexion', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'sagittal', quantity: 'vertical-bar-velocity', axis: 'vertical', start: 'eccentric', orientations: ['supine', 'inclined', 'declined'], secondary: ['wrist', 'elbow', 'shoulder'], reference: ['hip', 'head'] }),
  barbellSquat: T({ concentric: 'knee + hip extension', eccentric: 'knee + hip flexion', phaseAngle: 'knee', concentricAngle: 'opens', plane: 'sagittal', quantity: 'vertical-bar-velocity', axis: 'vertical', start: 'eccentric', orientations: ['standing'], secondary: ['shoulder', 'hip', 'knee', 'ankle'], reference: ['head', 'heel'] }),
  barbellHinge: T({ concentric: 'hip + knee extension', eccentric: 'hip flexion', phaseAngle: 'hip', concentricAngle: 'opens', plane: 'sagittal', quantity: 'vertical-bar-velocity', axis: 'vertical', start: 'concentric', orientations: ['standing'], secondary: ['wrist', 'hip', 'knee', 'shoulder'], reference: ['head', 'ankle'] }),
  press: T({ concentric: 'elbow extension + shoulder flexion', eccentric: 'elbow flexion + shoulder extension', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'sagittal', start: 'concentric', secondary: ['elbow', 'shoulder'], reference: ['hip', 'head'] }),
  overheadPress: T({ concentric: 'shoulder flexion/abduction + elbow extension', eccentric: 'shoulder adduction + elbow flexion', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'frontal', secondary: ['elbow', 'shoulder'], reference: ['hip', 'head'] }),
  shoulderAdduction: T({ concentric: 'horizontal shoulder adduction', eccentric: 'horizontal shoulder abduction', phaseAngle: 'gap', concentricAngle: 'closes', plane: 'frontal', quantity: 'path-speed', axis: 'arc', start: 'concentric', secondary: ['shoulder', 'elbow'], reference: ['hip', 'head'] }),
  shoulderAbduction: T({ concentric: 'shoulder abduction', eccentric: 'shoulder adduction', phaseAngle: 'shoulderElev', concentricAngle: 'opens', plane: 'frontal', quantity: 'path-speed', axis: 'arc', secondary: ['shoulder', 'elbow'], reference: ['hip', 'head'] }),
  shoulderFlexion: T({ concentric: 'shoulder flexion', eccentric: 'shoulder extension', phaseAngle: 'shoulderElev', concentricAngle: 'opens', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['shoulder', 'elbow'], reference: ['hip', 'head'] }),
  shoulderExtension: T({ concentric: 'shoulder extension', eccentric: 'shoulder flexion', phaseAngle: 'shoulderElev', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['shoulder', 'elbow'], reference: ['hip', 'head'] }),
  horizontalAbduction: T({ concentric: 'horizontal shoulder abduction', eccentric: 'horizontal shoulder adduction', phaseAngle: 'gap', concentricAngle: 'opens', plane: 'frontal', quantity: 'path-speed', axis: 'arc', secondary: ['shoulder', 'elbow'], reference: ['hip', 'head'] }),
  shoulderRotation: T({ concentric: 'shoulder rotation', eccentric: 'return rotation', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'transverse', quantity: 'angular-velocity', axis: 'rotation', secondary: ['shoulder', 'elbow', 'wrist'], reference: ['hip'] }),
  scapularElevation: T({ concentric: 'scapular elevation', eccentric: 'scapular depression', phaseAngle: 'height', concentricAngle: 'rises', plane: 'frontal', axis: 'vertical', orientations: ['standing', 'seated'], secondary: ['shoulder'], reference: ['head', 'hip'] }),
  elbowFlexion: T({ concentric: 'elbow flexion', eccentric: 'elbow extension', phaseAngle: 'elbow', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['elbow', 'shoulder'], reference: ['hip'] }),
  elbowExtension: T({ concentric: 'elbow extension', eccentric: 'elbow flexion', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['elbow', 'shoulder'], reference: ['hip'] }),
  pull: T({ concentric: 'shoulder extension/adduction + elbow flexion', eccentric: 'shoulder flexion/abduction + elbow extension', phaseAngle: 'elbow', concentricAngle: 'closes', plane: 'sagittal', secondary: ['elbow', 'shoulder'], reference: ['hip'] }),
  bodyweightPull: T({ concentric: 'shoulder adduction + elbow flexion (body rises past fixed hands)', eccentric: 'shoulder abduction + elbow extension', phaseAngle: 'elbow', concentricAngle: 'closes', plane: 'vertical', axis: 'vertical', orientations: ['hanging'], secondary: ['elbow', 'hip'], reference: ['wrist', 'ankle'] }),
  bodyweightPress: T({ concentric: 'elbow extension (body rises over fixed hands)', eccentric: 'elbow flexion', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'sagittal', start: 'eccentric', secondary: ['elbow', 'hip'], reference: ['wrist', 'ankle'] }),
  squat: T({ concentric: 'knee + hip extension', eccentric: 'knee + hip flexion', phaseAngle: 'knee', concentricAngle: 'opens', plane: 'sagittal', start: 'eccentric', secondary: ['knee', 'hip'], reference: ['ankle', 'shoulder', 'head'] }),
  legPress: T({ concentric: 'knee + hip extension', eccentric: 'knee + hip flexion', phaseAngle: 'knee', concentricAngle: 'opens', plane: 'sagittal', start: 'eccentric', orientations: ['seated', 'inclined', 'supine'], secondary: ['knee', 'hip'], reference: ['shoulder'] }),
  hinge: T({ concentric: 'hip extension', eccentric: 'hip flexion', phaseAngle: 'hip', concentricAngle: 'opens', plane: 'sagittal', start: 'eccentric', secondary: ['hip', 'knee'], reference: ['shoulder', 'ankle'] }),
  hipExtension: T({ concentric: 'hip extension', eccentric: 'hip flexion', phaseAngle: 'hip', concentricAngle: 'opens', plane: 'sagittal', secondary: ['hip', 'knee'], reference: ['shoulder'] }),
  hipFlexion: T({ concentric: 'hip flexion', eccentric: 'hip extension', phaseAngle: 'hip', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['hip', 'knee'], reference: ['shoulder'] }),
  kneeExtension: T({ concentric: 'knee extension', eccentric: 'knee flexion', phaseAngle: 'knee', concentricAngle: 'opens', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', orientations: ['seated', 'inclined'], secondary: ['knee', 'hip'], reference: ['shoulder'] }),
  kneeFlexion: T({ concentric: 'knee flexion', eccentric: 'knee extension', phaseAngle: 'knee', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['knee', 'hip'], reference: ['shoulder'] }),
  hipAbduction: T({ concentric: 'hip abduction', eccentric: 'hip adduction', phaseAngle: 'thighGap', concentricAngle: 'opens', plane: 'frontal', quantity: 'path-speed', axis: 'arc', secondary: ['hip', 'knee'], reference: ['ankle', 'shoulder'] }),
  hipAdduction: T({ concentric: 'hip adduction', eccentric: 'hip abduction', phaseAngle: 'thighGap', concentricAngle: 'closes', plane: 'frontal', quantity: 'path-speed', axis: 'arc', secondary: ['hip', 'knee'], reference: ['ankle', 'shoulder'] }),
  plantarFlexion: T({ concentric: 'ankle plantar flexion', eccentric: 'ankle dorsiflexion', phaseAngle: 'ankle', concentricAngle: 'opens', plane: 'sagittal', axis: 'vertical', start: 'concentric', secondary: ['ankle', 'forefoot', 'heel'], reference: ['knee'] }),
  dorsiflexion: T({ concentric: 'ankle dorsiflexion', eccentric: 'ankle plantar flexion', phaseAngle: 'ankle', concentricAngle: 'closes', plane: 'sagittal', secondary: ['ankle', 'heel'], reference: ['knee'] }),
  trunkFlexion: T({ concentric: 'trunk flexion', eccentric: 'trunk extension', phaseAngle: 'trunk', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['hip', 'shoulder'], reference: ['knee'] }),
  trunkExtension: T({ concentric: 'trunk / hip extension', eccentric: 'trunk / hip flexion', phaseAngle: 'trunk', concentricAngle: 'opens', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', start: 'eccentric', secondary: ['hip', 'knee'], reference: ['ankle'] }),
  pelvicCurl: T({ concentric: 'hip flexion / posterior pelvic tilt', eccentric: 'hip extension', phaseAngle: 'hip', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['hip', 'knee', 'shoulder'], reference: ['wrist'] }),
  trunkRotation: T({ concentric: 'trunk rotation', eccentric: 'return rotation', phaseAngle: 'rotation', concentricAngle: 'rotates', plane: 'transverse', quantity: 'angular-velocity', axis: 'rotation', secondary: ['shoulder', 'hip'], reference: ['knee'] }),
  antiRotation: T({ concentric: 'press out with a still torso', eccentric: 'return', phaseAngle: 'elbow', concentricAngle: 'opens', plane: 'frontal', secondary: ['shoulder', 'hip'], reference: ['ankle'] }),
  wrist: T({ concentric: 'wrist flexion / extension', eccentric: 'return', phaseAngle: 'wrist', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['wrist', 'elbow'], reference: ['shoulder'] }),
  forearmRotation: T({ concentric: 'forearm pronation / supination', eccentric: 'return', phaseAngle: 'rotation', concentricAngle: 'rotates', plane: 'transverse', quantity: 'angular-velocity', axis: 'rotation', secondary: ['wrist', 'elbow'], reference: ['shoulder'] }),
  fingers: T({ concentric: 'finger flexion', eccentric: 'finger extension', phaseAngle: 'wrist', concentricAngle: 'closes', plane: 'sagittal', quantity: 'path-speed', axis: 'arc', secondary: ['wrist'], reference: ['elbow'] }),
  neck: T({ concentric: 'cervical flexion / extension / lateral flexion (as selected)', eccentric: 'return', phaseAngle: 'neck', concentricAngle: 'rotates', plane: 'sagittal', quantity: 'angular-velocity', axis: 'rotation', orientations: ['seated'], secondary: ['shoulder'], reference: ['hip'] }),
  isometric: T({ concentric: 'none (hold)', eccentric: 'none', phaseAngle: 'held', concentricAngle: 'held', plane: 'sagittal', quantity: 'hold', axis: 'none', start: 'hold', secondary: [], reference: [] }),
  carry: T({ concentric: 'none (walking)', eccentric: 'none', phaseAngle: 'none', concentricAngle: 'none', plane: 'sagittal', quantity: 'travel-speed', axis: 'horizontal', start: 'hold', orientations: ['standing'], secondary: ['wrist'], reference: ['shoulder', 'ankle'] }),
};

// Variant helper: one way the exercise can be done, with its own point and mode.
const V = (id, label, primary, mode, extra = {}) => ({ id, label, primary, mode, ...extra });
const BAR_OR_DB = (bar, barMode = 'linked') => [V('barbell', 'Barbell', bar, barMode), V('dumbbell', 'Dumbbells', 'wrist', 'independent')];
const ONE_OR_TWO = [V('two-arm', 'Both arms', 'wrist', 'independent'), V('one-arm', 'One arm', 'wrist', 'unilateral')];
const BAR_OR_HANDLES = [V('bar', 'Straight bar', 'wristMid', 'linked'), V('handles', 'Separate handles', 'wrist', 'independent')];
const GRIPS_OR_PADS = [V('grips', 'Hand grips', 'wrist', 'independent'), V('pads', 'Elbow / forearm pads', 'forearmContact', 'independent')];
const SBD = { sbd: true };

// [name, group, template, primary, mode, extra]. Mode: equipment | linked | independent | unilateral |
// angular | isometric | unsupported. extra.variants: chosen before recording; extra.note: special handling.
const E = [
  // Chest (14)
  ['Bench Press', 'Chest', 'barbellPress', 'plate', 'equipment', { ...SBD, note: 'Plate centre / bar axis; wrists, elbows and shoulders only classify the movement.' }],
  ['Incline Bench', 'Chest', 'barbellPress', 'plate', 'equipment', { ...SBD, variants: [V('barbell', 'Barbell', 'plate', 'equipment'), V('dumbbell', 'Dumbbells', 'wrist', 'independent', { template: 'press', quantity: 'landmark-velocity' })] }],
  ['Flat Machine Chest Press', 'Chest', 'press', 'wrist', 'independent', { note: 'Handles may be linked; check the machine.' }],
  ['Incline Machine Press', 'Chest', 'press', 'wrist', 'independent'],
  ['Decline Machine Press', 'Chest', 'press', 'wrist', 'independent'],
  ['Converging Chest Press', 'Chest', 'press', 'wrist', 'independent', { note: 'Converging paths: never average the two wrists.' }],
  ['Low-Incline Smith Press', 'Chest', 'barbellPress', 'plate', 'equipment', { ...SBD, variants: [V('plates', 'Plates visible', 'plate', 'equipment'), V('no-plates', 'No plates in view', 'wristMid', 'linked', { quantity: 'landmark-velocity' })], note: 'Bar runs on the rail.' }],
  ['Cable Fly', 'Chest', 'shoulderAdduction', 'wrist', 'independent', { note: 'Shoulder adduction, not elbow extension. Handle-path proxy.' }],
  ['Dumbbell Fly', 'Chest', 'shoulderAdduction', 'wrist', 'independent'],
  ['Pec Deck', 'Chest', 'shoulderAdduction', 'wrist', 'independent', { variants: GRIPS_OR_PADS }],
  ['Push-Up', 'Chest', 'bodyweightPress', 'shoulderMid', 'linked', { note: 'Hands stay still; the body rises.' }],
  ['Dip', 'Chest', 'bodyweightPress', 'shoulderMid', 'linked'],
  ['Assisted Dip', 'Chest', 'bodyweightPress', 'shoulderMid', 'linked', { note: 'Body speed, not the assistance stack.' }],
  ['Chest-Biased Assisted Dip', 'Chest', 'bodyweightPress', 'shoulderMid', 'linked'],
  // Back (16)
  ['Assisted Pull-Up', 'Back', 'bodyweightPull', 'shoulderMid', 'linked', { note: 'Body speed, not the assistance stack.' }],
  ['Pull-Up', 'Back', 'bodyweightPull', 'shoulderMid', 'linked'],
  ['Barbell Row', 'Back', 'pull', 'wristMid', 'linked'],
  ['Cable Row', 'Back', 'pull', 'wrist', 'independent', { variants: [V('linked-handle', 'One handle (V-bar / bar)', 'wristMid', 'linked'), V('separate', 'Separate handles', 'wrist', 'independent')] }],
  ['Chest-Supported Upper-Back Row', 'Back', 'pull', 'wrist', 'independent'],
  ['Wide Chest-Supported Row', 'Back', 'pull', 'wrist', 'independent'],
  ['High Row', 'Back', 'pull', 'wrist', 'independent'],
  ['Machine Row', 'Back', 'pull', 'wrist', 'independent'],
  ['One-Arm Lat-Focused Row', 'Back', 'pull', 'wrist', 'unilateral'],
  ['T-Bar Row', 'Back', 'pull', 'wristMid', 'linked', { variants: [V('rigid', 'One rigid handle', 'wristMid', 'linked'), V('separate', 'Separate handles', 'wrist', 'independent')], note: 'Handle path may be curved.' }],
  ['Lat Pulldown', 'Back', 'pull', 'wristMid', 'linked', { variants: BAR_OR_HANDLES }],
  ['Medium-Grip Lat Pulldown', 'Back', 'pull', 'wristMid', 'linked', { variants: BAR_OR_HANDLES }],
  ['Neutral-Grip Lat Pulldown', 'Back', 'pull', 'wristMid', 'linked', { variants: [V('rigid', 'One neutral handle', 'wristMid', 'linked'), V('handles', 'Separate handles', 'wrist', 'independent')] }],
  ['Single-Arm Cable Lat Pulldown', 'Back', 'pull', 'wrist', 'unilateral'],
  ['Cable Pullover', 'Back', 'shoulderExtension', 'wrist', 'independent'],
  ['Machine Pullover', 'Back', 'shoulderExtension', 'elbow', 'independent', { variants: [V('pads', 'Upper-arm pads', 'elbow', 'independent'), V('hands', 'Hand-driven lever', 'wrist', 'independent')] }],
  // Shoulders (17)
  ['Cable Front Raise', 'Shoulders', 'shoulderFlexion', 'wrist', 'independent', { variants: ONE_OR_TWO }],
  ['Front Raise', 'Shoulders', 'shoulderFlexion', 'wrist', 'independent', { variants: [V('dumbbells', 'Dumbbells', 'wrist', 'independent'), V('plate-or-bar', 'One plate or bar', 'wristMid', 'linked')] }],
  ['Full-ROM Machine Shoulder Press', 'Shoulders', 'overheadPress', 'wrist', 'independent'],
  ['Machine Shoulder Press', 'Shoulders', 'overheadPress', 'wrist', 'independent'],
  ['Overhead Press', 'Shoulders', 'overheadPress', 'wristMid', 'linked', { variants: BAR_OR_DB('wristMid') }],
  ['Top-Half Shoulder Press', 'Shoulders', 'overheadPress', 'wrist', 'independent', { note: 'Intentional partial range: rep 1 sets it; not a failed full rep.' }],
  ['Cable Lateral Raise', 'Shoulders', 'shoulderAbduction', 'wrist', 'independent', { variants: ONE_OR_TWO }],
  ['Dumbbell Lateral Raise', 'Shoulders', 'shoulderAbduction', 'wrist', 'independent'],
  ['Lateral Raise', 'Shoulders', 'shoulderAbduction', 'wrist', 'independent', { variants: [V('hand-held', 'Hand-held weight', 'wrist', 'independent'), V('elbow-pads', 'Elbow-pad machine', 'elbow', 'independent')] }],
  ['Machine Lateral Raise', 'Shoulders', 'shoulderAbduction', 'elbow', 'independent', { variants: [V('pads', 'Elbow / forearm pads', 'elbow', 'independent'), V('grips', 'Hand grips', 'wrist', 'independent')] }],
  ['Upright Row', 'Shoulders', 'scapularElevation', 'wristMid', 'linked', { variants: BAR_OR_DB('wristMid') }],
  ['Cable Rear-Delt Fly', 'Shoulders', 'horizontalAbduction', 'wrist', 'independent'],
  ['Rear Delt Fly', 'Shoulders', 'horizontalAbduction', 'wrist', 'independent', { variants: [V('hand-held', 'Hand-held weight', 'wrist', 'independent'), V('elbow-pads', 'Elbow pads', 'elbow', 'independent')] }],
  ['Reverse Pec Deck', 'Shoulders', 'horizontalAbduction', 'wrist', 'independent', { variants: GRIPS_OR_PADS }],
  ['Face Pull', 'Shoulders', 'horizontalAbduction', 'wrist', 'independent'],
  ['Machine External Rotation', 'Shoulders', 'shoulderRotation', 'handCentre', 'angular', { note: 'If the contact point barely moves, report angular velocity only.' }],
  ['Machine Internal Rotation', 'Shoulders', 'shoulderRotation', 'handCentre', 'angular', { note: 'If the contact point barely moves, report angular velocity only.' }],
  // Biceps (12)
  ['Barbell Curl', 'Biceps', 'elbowFlexion', 'wristMid', 'linked'],
  ['Bayesian Cable Curl', 'Biceps', 'elbowFlexion', 'wrist', 'unilateral'],
  ['Hammer Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent', { note: 'Alternating: one rep machine per side.' }],
  ['Machine Biceps Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent'],
  ['Machine Preacher Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent'],
  ['Preacher Curl', 'Biceps', 'elbowFlexion', 'wristMid', 'linked', { variants: [V('bar', 'Bar', 'wristMid', 'linked'), V('dumbbell', 'Dumbbell(s)', 'wrist', 'independent')] }],
  ['Preacher Hammer Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent', { variants: ONE_OR_TWO }],
  ['Recline Cable Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent', { variants: ONE_OR_TWO }],
  ['Recline Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent', { variants: [V('dumbbells', 'Dumbbells', 'wrist', 'independent'), V('bar', 'Rigid bar', 'wristMid', 'linked')] }],
  ['Recline Dumbbell Curl', 'Biceps', 'elbowFlexion', 'wrist', 'independent'],
  ['Reverse Curl', 'Biceps', 'elbowFlexion', 'wristMid', 'linked', { variants: BAR_OR_DB('wristMid') }],
  ['Supinated Cable Curl', 'Biceps', 'elbowFlexion', 'wristMid', 'linked', { variants: [V('bar', 'Rigid bar', 'wristMid', 'linked'), V('one-arm', 'One handle', 'wrist', 'unilateral')] }],
  // Triceps (12)
  ['Cable Skull Crusher', 'Triceps', 'elbowExtension', 'wrist', 'independent'],
  ['Cable Triceps Pushdown', 'Triceps', 'elbowExtension', 'wrist', 'independent'],
  ['Close-Grip Machine Press', 'Triceps', 'press', 'wrist', 'independent'],
  ['JM Press', 'Triceps', 'elbowExtension', 'wristMid', 'linked', { variants: BAR_OR_DB('wristMid') }],
  ['Machine Dip', 'Triceps', 'elbowExtension', 'wrist', 'independent', { variants: [V('handles', 'Handles move', 'wrist', 'independent'), V('body', 'Body moves', 'shoulderMid', 'linked', { template: 'bodyweightPress' })] }],
  ['Machine Overhead Triceps Extension', 'Triceps', 'elbowExtension', 'wrist', 'independent'],
  ['Machine Triceps Extension', 'Triceps', 'elbowExtension', 'wrist', 'independent', { variants: [V('hands', 'Hand-driven', 'wrist', 'independent'), V('pads', 'Forearm pads', 'forearmContact', 'independent')] }],
  ['Overhead Cable Triceps Extension', 'Triceps', 'elbowExtension', 'wrist', 'independent'],
  ['Single-Arm Cross-Body Triceps Extension', 'Triceps', 'elbowExtension', 'wrist', 'unilateral'],
  ['Single-Arm Overhead Triceps Extension', 'Triceps', 'elbowExtension', 'wrist', 'unilateral'],
  ['Skull Crusher', 'Triceps', 'elbowExtension', 'wristMid', 'linked', { variants: BAR_OR_DB('wristMid') }],
  ['Tricep Pushdown', 'Triceps', 'elbowExtension', 'wrist', 'independent'],
  // Quads (12)
  ['Belt Squat', 'Quads', 'squat', 'hipMid', 'linked', { note: 'Pelvis movement stands in for the belt load.' }],
  ['Bulgarian Split Squat', 'Quads', 'squat', 'hipMid', 'linked', { note: 'Front leg named before the set; sides logged separately.' }],
  ['Hack Squat', 'Quads', 'squat', 'shoulderMid', 'linked', { note: 'Head supports the shoulders; never a mid-rep substitute.' }],
  ['Leg Extension', 'Quads', 'kneeExtension', 'shinContact', 'independent'],
  ['Reclined Leg Extension', 'Quads', 'kneeExtension', 'shinContact', 'independent'],
  ['Leg Press', 'Quads', 'legPress', 'ankle', 'linked', { variants: [V('footplate', 'Footplate moves', 'ankle', 'linked'), V('seat', 'Seat moves', 'hipMid', 'linked')] }],
  ['Lunge', 'Quads', 'squat', 'hipMid', 'linked', { note: 'Working leg named per rep; sides logged separately.' }],
  ['Machine Squat', 'Quads', 'squat', 'shoulderMid', 'linked', { variants: [V('shoulder-pads', 'Shoulder pads', 'shoulderMid', 'linked'), V('belt-or-seat', 'Belt or seat', 'hipMid', 'linked')] }],
  ['Pendulum Squat', 'Quads', 'squat', 'shoulderMid', 'linked', { note: 'Arc path: not vertical speed.' }],
  ['Smith Machine Squat', 'Quads', 'barbellSquat', 'plate', 'equipment', { ...SBD, variants: [V('plates', 'Plates visible', 'plate', 'equipment'), V('no-plates', 'No plates in view', 'shoulderMid', 'linked', { quantity: 'landmark-velocity' })] }],
  ['Squat', 'Quads', 'barbellSquat', 'plate', 'equipment', { ...SBD, variants: [V('barbell', 'Barbell', 'plate', 'equipment'), V('bodyweight', 'Bodyweight', 'hipMid', 'linked', { template: 'squat', quantity: 'landmark-velocity' }), V('hand-held', 'Dumbbell / kettlebell', 'wrist', 'independent', { template: 'squat', quantity: 'landmark-velocity' })] }],
  ['Sumo Squat', 'Quads', 'squat', 'hipMid', 'linked', { variants: [V('body', 'Body movement', 'hipMid', 'linked'), V('hand-held', 'Hand-held weight', 'wrist', 'independent')] }],
  // Hamstrings and posterior chain (14)
  ['45-Degree Back Extension', 'Hamstrings', 'trunkExtension', 'shoulderMid', 'linked'],
  ['Back Extension', 'Hamstrings', 'trunkExtension', 'shoulderMid', 'linked'],
  ['Deadlift', 'Hamstrings', 'barbellHinge', 'plate', 'equipment', { ...SBD, variants: [V('barbell', 'Barbell', 'plate', 'equipment'), V('dumbbell', 'Dumbbells', 'wrist', 'independent', { template: 'hinge', quantity: 'landmark-velocity', start: 'concentric' })] }],
  ['Glute-Ham Raise', 'Hamstrings', 'kneeFlexion', 'shoulderMid', 'linked'],
  ['Good Morning', 'Hamstrings', 'hinge', 'shoulderMid', 'linked', { note: 'Bar on the shoulders: the shoulders stand in for the bar.' }],
  ['Kneeling Leg Curl', 'Hamstrings', 'kneeFlexion', 'shinContact', 'unilateral'],
  ['Leg Curl', 'Hamstrings', 'kneeFlexion', 'shinContact', 'independent', { note: 'Seated, prone or standing: the knee angle reads all three.' }],
  ['Machine Deadlift', 'Hamstrings', 'hinge', 'wrist', 'independent', { start: 'concentric' }],
  ['Nordic Curl', 'Hamstrings', 'kneeFlexion', 'shoulderMid', 'linked', { note: 'Often eccentric-only: never invent a concentric phase.' }],
  ['Prone Leg Curl', 'Hamstrings', 'kneeFlexion', 'shinContact', 'independent'],
  ['Romanian Deadlift', 'Hamstrings', 'barbellHinge', 'plate', 'equipment', { ...SBD, start: 'eccentric', variants: [V('barbell', 'Barbell', 'plate', 'equipment'), V('dumbbell', 'Dumbbells', 'wrist', 'independent', { template: 'hinge', quantity: 'landmark-velocity' })] }],
  ['Seated Leg Curl', 'Hamstrings', 'kneeFlexion', 'shinContact', 'independent'],
  ['Standing Leg Curl', 'Hamstrings', 'kneeFlexion', 'shinContact', 'unilateral'],
  ['Stiff-Leg Deadlift', 'Hamstrings', 'barbellHinge', 'plate', 'equipment', { ...SBD, variants: [V('barbell', 'Barbell', 'plate', 'equipment'), V('dumbbell', 'Dumbbells', 'wrist', 'independent', { template: 'hinge', quantity: 'landmark-velocity' })] }],
  // Glutes, abductors, adductors, hip flexors (8)
  ['Cable Adduction', 'Glutes', 'hipAdduction', 'ankle', 'unilateral', { variants: [V('hip', 'Hip adduction (ankle cuff)', 'ankle', 'unilateral'), V('shoulder', 'Shoulder adduction (handle)', 'wrist', 'unilateral', { template: 'shoulderAdduction' })] }],
  ['Cable Hip Abduction', 'Glutes', 'hipAbduction', 'ankle', 'unilateral'],
  ['Hip Abduction Machine', 'Glutes', 'hipAbduction', 'knee', 'independent', { note: 'Thighs move apart: never average the two knees.' }],
  ['Hip Adduction Machine', 'Glutes', 'hipAdduction', 'knee', 'independent', { note: 'Thighs move together: never average the two knees.' }],
  ['Hip Thrust', 'Glutes', 'hipExtension', 'hipMid', 'linked'],
  ['Machine Hip Extension', 'Glutes', 'hipExtension', 'ankle', 'unilateral', { variants: [V('foot-pad', 'Foot / lower-leg pad', 'ankle', 'unilateral'), V('thigh-pad', 'Thigh pad', 'knee', 'unilateral'), V('pelvis', 'Pelvis-driven', 'hipMid', 'linked')] }],
  ['Machine Hip Flexion', 'Glutes', 'hipFlexion', 'knee', 'unilateral', { variants: [V('thigh-pad', 'Thigh pad', 'knee', 'unilateral'), V('ankle', 'Ankle contact', 'ankle', 'unilateral')] }],
  ['Reverse Hyperextension', 'Glutes', 'hipExtension', 'ankle', 'independent'],
  // Calves and tibialis (5)
  ['Calf Raise', 'Calves', 'plantarFlexion', 'heel', 'independent', { variants: [V('heel-rise', 'Heel rise', 'heel', 'independent'), V('shoulder-loaded', 'Shoulder-loaded (resistance proxy)', 'shoulderMid', 'linked')] }],
  ['Leg-Press Calf Raise', 'Calves', 'plantarFlexion', 'forefoot', 'linked', { note: 'Footplate speed; heel speed is not sled speed.' }],
  ['Seated Calf Raise', 'Calves', 'plantarFlexion', 'knee', 'independent', { variants: [V('pad', 'Thigh pad (pad-motion proxy)', 'knee', 'independent'), V('heel-rise', 'Heel rise', 'heel', 'independent')] }],
  ['Standing Calf Raise', 'Calves', 'plantarFlexion', 'heel', 'independent', { variants: [V('heel-rise', 'Heel rise', 'heel', 'independent'), V('shoulder-loaded', 'Shoulder-loaded (resistance proxy)', 'shoulderMid', 'linked')] }],
  ['Tibialis Raise', 'Calves', 'dorsiflexion', 'forefoot', 'independent', { note: 'Small movement: film close.' }],
  // Traps (2)
  ['Machine Shrug', 'Traps', 'scapularElevation', 'shoulder', 'independent', { variants: [V('shoulders', 'Shoulder elevation', 'shoulder', 'independent'), V('handles', 'Handle proxy', 'wrist', 'independent')] }],
  ['Shrug', 'Traps', 'scapularElevation', 'shoulder', 'independent', { variants: [V('shoulders', 'Shoulder elevation', 'shoulder', 'independent'), V('hand-held', 'Hand-held proxy', 'wrist', 'independent')], note: 'Head movement must not enter the measurement.' }],
  // Core (11)
  ['Cable Crunch', 'Core', 'trunkFlexion', 'shoulderMid', 'linked', { note: 'Shoulder travel is not cable travel.' }],
  ['Crunch', 'Core', 'trunkFlexion', 'shoulderMid', 'linked'],
  ['Hanging Knee Raise', 'Core', 'pelvicCurl', 'knee', 'independent'],
  ['Hanging Leg Raise', 'Core', 'pelvicCurl', 'ankle', 'independent'],
  ['Machine Abdominal Crunch', 'Core', 'trunkFlexion', 'shoulderMid', 'linked'],
  ['Pallof Press', 'Core', 'antiRotation', 'wristMid', 'linked', { note: 'Hold-only variants report duration.' }],
  ['Reverse Crunch', 'Core', 'pelvicCurl', 'hipMid', 'linked'],
  ['Rotary Torso', 'Core', 'trunkRotation', 'shoulderLine', 'angular', { variants: [V('torso', 'Torso moves', 'shoulderLine', 'angular'), V('pelvis', 'Pelvis moves', 'pelvisLine', 'angular')] }],
  ['Russian Twist', 'Core', 'trunkRotation', 'shoulderLine', 'angular', { note: 'Shoulder line relative to the pelvis, not the hands.' }],
  ['Plank', 'Core', 'isometric', 'bodyLine', 'isometric'],
  ['Side Plank', 'Core', 'isometric', 'bodyLine', 'isometric'],
  // Forearms and grip (7)
  ['Cable Wrist Curl', 'Forearms', 'wrist', 'handCentre', 'independent'],
  ['Cable Wrist Extension', 'Forearms', 'wrist', 'handCentre', 'independent'],
  ['Finger Curl', 'Forearms', 'fingers', 'fingers', 'independent', { note: 'Needs dedicated hand tracking.' }],
  ['Wrist Curl', 'Forearms', 'wrist', 'handCentre', 'independent', { note: 'Wrist position alone is not the measurement.' }],
  ['Wrist Extension', 'Forearms', 'wrist', 'handCentre', 'independent'],
  ['Wrist Pronation', 'Forearms', 'forearmRotation', 'handTwist', 'angular'],
  ['Wrist Supination', 'Forearms', 'forearmRotation', 'handTwist', 'angular'],
  // Neck (1)
  ['Neck Machine', 'Neck', 'neck', 'head', 'angular', { note: 'Direction chosen before the set; no force inferred.' }],
  // Isometric (6): handled by isometric.html (hold time and joint angle)
  ['Isometric Curl', 'Isometric', 'isometric', 'wrist', 'isometric'],
  ['Isometric Mid-Thigh Pull', 'Isometric', 'isometric', 'wrist', 'isometric', { note: 'Force needs a force sensor.' }],
  ['Isometric Pin Press', 'Isometric', 'isometric', 'wrist', 'isometric'],
  ['Isometric Pin Squat', 'Isometric', 'isometric', 'shoulderMid', 'isometric'],
  ['Isometric Split Squat', 'Isometric', 'isometric', 'hipMid', 'isometric'],
  ['Isometric Towel Curl', 'Isometric', 'isometric', 'wrist', 'isometric'],
  // Carries (1)
  ["Farmer's Carry", 'Carries', 'carry', 'hipMid', 'unsupported', { note: 'Walking speed needs a calibrated scene; not rep velocity.' }],
];

export const slug = (name) => String(name).toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Common spellings people type (the logger accepts custom names); matched after normalising.
const ALIASES = {
  'bench-press': ['barbell bench press', 'flat bench press', 'bench'],
  'incline-bench': ['incline bench press', 'incline barbell bench press', 'incline dumbbell press'],
  squat: ['back squat', 'barbell squat', 'barbell back squat', 'high bar squat', 'low bar squat'],
  deadlift: ['conventional deadlift', 'barbell deadlift', 'sumo deadlift'],
  'romanian-deadlift': ['rdl', 'barbell rdl', 'dumbbell rdl'],
  'pull-up': ['pullup', 'pull up', 'chin-up', 'chin up', 'chinup'],
  'tricep-pushdown': ['triceps pushdown', 'rope pushdown'],
  'lat-pulldown': ['pulldown', 'lat pull-down', 'wide-grip lat pulldown'],
  'hip-thrust': ['barbell hip thrust', 'glute bridge'],
  'leg-press': ['45-degree leg press', 'horizontal leg press'],
  'overhead-press': ['military press', 'barbell overhead press', 'ohp', 'standing shoulder press'],
};

export const REGISTRY = E.map(([name, group, template, primary, mode, extra = {}]) => {
  const id = slug(name);
  return { id, name, aliases: ALIASES[id] || [], group, template, primary, mode, sbd: !!extra.sbd, variants: extra.variants || null, start: extra.start || null, quantity: extra.quantity || null, note: extra.note || '', validation: 'unverified', version: REGISTRY_VERSION };
});
