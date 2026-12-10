// ARETE Predict calibration workflows (spec §45): what each personal calibration is for, what to record, which
// exercises it applies to, the conditions and safety notes, and how the data is used. The exercises each workflow
// applies to are read from the support matrix (services/support.js), never listed twice.
//
// Every protocol line states its basis: 'research' (with the evidence ids it rests on), 'statistics' (a property of
// the fitting method) or 'arete' (ARETE's own practical instruction, such as repetitions per set: not a research
// threshold). Nothing here is a prediction coefficient.

/** The label a set carries (record.predictCalibration) when it was recorded for a calibration workflow. */
export const CALIBRATION_FLAG_VERSION = 1;

export const WORKFLOWS = [
  {
    id: 'load-velocity',
    title: 'Load–velocity strength profile',
    supportType: 'e1rm',
    why: 'ARETE measures speed with a phone camera, not with the devices used in published studies, so published equations and published 1RM speeds cannot be applied to it. A profile built from your own sets, measured the same way, can be: how fast the bar moves at each weight, for one exercise on one setup.',
    evidence: ['greig-2023', 'claassen-2026', 'marston-2022'],
    record: [
      'After your usual warm-up, sets at three or more clearly different weights, from light to heavy, all below your maximum.',
      'Every repetition as fast as you can lift it. ARETE uses the fastest repetition of each set.',
      'Mark each of these sets “Load–velocity calibration set” in the workout log, with the weight entered.',
    ],
    protocol: [
      { text: 'Spread the weights as widely as you can lift them well: the spread of loads matters more than the number of sets.', basis: 'research', evidence: ['greig-2023', 'claassen-2026'] },
      { text: 'Two weights can draw a line but cannot show how much your sets scatter around it, so they give no uncertainty range. Use three or more.', basis: 'statistics' },
      { text: '1–3 repetitions per set keeps fatigue out of the measurement.', basis: 'arete' },
      { text: 'Rest fully between sets; the rest time is recorded with each set.', basis: 'arete' },
      { text: 'Do all calibration sets in one session: a profile is built from one session, never stitched from several days.', basis: 'arete' },
    ],
    maximalIntent: true,
    conditions: [
      'Same exercise, equipment and camera setup each time: the plate in view and its size confirmed, the same lens.',
      'Tempo-controlled or deliberately slow repetitions are excluded.',
      'Start the session with the calibration, before other hard training.',
    ],
    safety: [
      'No maximal lift is required. Use weights you can lift with good technique, and stop a set if technique breaks down.',
      'Use safety arms or a spotter for the bench press and squat.',
    ],
    use: [
      'Your load–velocity chart: a straight line fitted to your sets, with the sets shown.',
      'An estimated 1RM, only if you have also recorded a successful 1RM single with the camera on the same setup, and only after ARETE has compared its estimate with a later measured 1RM.',
      'Loads for a target speed, only within the weights you calibrated, and only once your camera setup has been checked against a reference device.',
    ],
    optional: false,
  },
  {
    id: 'one-rm-velocity',
    title: 'Your 1RM speed (optional)',
    supportType: 'e1rm',
    why: 'An estimated 1RM needs the speed of your own successful maximal single, measured the same way as your profile. ARETE never assumes a published 1RM speed or a minimum speed.',
    evidence: ['greig-2023'],
    record: [
      'Only if you already test your 1RM in your training: track the successful single with the camera on your calibration setup.',
      'Mark the set “Successful maximal single (actual tested 1RM)”.',
    ],
    protocol: [
      { text: 'The 1RM speed must come from an earlier test than any 1RM it is used to estimate: reusing the same test’s speed is a known source of bias.', basis: 'research', evidence: ['greig-2023'] },
    ],
    maximalIntent: true,
    conditions: ['Same exercise, equipment and camera setup as the profile.'],
    safety: ['Never attempt a maximum because ARETE shows an estimate. Test maxima only within your programme, with spotters or safety arms.'],
    use: ['The speed at which your profile is read to give an estimated 1RM, and the measured 1RM itself, kept separate from every estimate.'],
    optional: true,
  },
  {
    id: 'repetition-capacity',
    title: 'Repetitions to failure',
    supportType: 'repetition-capacity',
    why: 'How many repetitions you can complete at a given first-repetition speed differs from person to person; group equations were not acceptable for individuals in the research.',
    evidence: ['garcia-ramos-2018', 'jukic-2023-fastest'],
    record: [
      'Sets taken to a failure endpoint you choose before the set: technical (the next repetition would break your standard) or momentary (no further full repetition is possible).',
      'Mark the endpoint and confirm it was reached for each such set.',
    ],
    protocol: [
      { text: 'Failure sets at several different weights, fully rested, every repetition as fast as possible.', basis: 'research', evidence: ['jukic-2023-fastest', 'garcia-ramos-2018'] },
      { text: 'Technical and momentary failure are different endpoints and are never mixed in one model.', basis: 'arete' },
    ],
    maximalIntent: true,
    conditions: ['Same exercise, equipment and camera setup.', 'Under fatigue (short rest) these predictions were less accurate, except in highly experienced lifters (Miras-Moreno 2025).'],
    safety: ['Training to failure is never required. Use safety arms or a spotter; skip failure sets on lifts you cannot fail safely.'],
    use: ['A personal repetitions-to-failure model, tested on your later sessions before any prediction is shown.'],
    optional: true,
  },
  {
    id: 'rir-velocity',
    title: 'Repetitions in reserve from speed',
    supportType: 'rir',
    why: 'The speed at which a given number of repetitions remains is individual and exercise-specific; ARETE learns yours only from sets whose failure endpoint you confirmed.',
    evidence: ['jukic-2024-rir'],
    record: [
      'The same confirmed failure sets as the repetitions-to-failure calibration: each repetition is labelled with how many repetitions remained before the endpoint.',
    ],
    protocol: [
      { text: 'Individual relationships predicted the next session acceptably where general ones did not.', basis: 'research', evidence: ['jukic-2024-rir'] },
      { text: 'Only confirmed failure sets give labels; your reported RIR is stored separately as a weaker label.', basis: 'arete' },
    ],
    maximalIntent: true,
    conditions: ['Same exercise, equipment, camera setup and failure endpoint.'],
    safety: ['You can opt out of failure-based calibration and keep every measured analytic.'],
    use: ['A personal RIR model, shown only after it predicts your later sessions acceptably, and never as a reason to attempt more repetitions.'],
    optional: true,
  },
  {
    id: 'readiness',
    title: 'Standardised warm-up for readiness',
    supportType: 'performance-readiness',
    why: 'A slower warm-up only means something once ARETE knows how much your speed normally varies between sessions.',
    evidence: ['hopkins-2000', 'weir-2005', 'hirsch-2025'],
    record: [
      'At the start of sessions, one warm-up set at the same weight, with the same number of repetitions, every repetition as fast as possible.',
    ],
    protocol: [
      { text: 'Your session-to-session variation (typical error) comes from the differences between consecutive comparable sessions, which removes slow trends.', basis: 'research', evidence: ['hopkins-2000'] },
      { text: 'The first estimate needs three sessions: two differences are the fewest that have a spread.', basis: 'statistics' },
    ],
    maximalIntent: true,
    conditions: ['Same weight, exercise, equipment and camera setup; full warm-up before it.'],
    safety: ['A submaximal warm-up weight is enough.'],
    use: ['Today’s warm-up speed compared with your own usual range at that weight; never a recovery or fatigue diagnosis.'],
    optional: true,
  },
  {
    id: 'progression',
    title: 'Historical progression',
    supportType: 'strength-progression',
    why: 'Progress is only visible between sets measured the same way.',
    evidence: ['hopkins-2000'],
    record: [
      'Comparable sets at the same weights over the weeks, and a new load–velocity calibration when your training block changes.',
    ],
    protocol: [
      { text: 'Changes within your usual session-to-session variation are labelled as within it, not as progress.', basis: 'research', evidence: ['hopkins-2000'] },
    ],
    maximalIntent: true,
    conditions: ['Same exercise, equipment and camera setup.'],
    safety: [],
    use: ['Speed at the same weight over time, profile comparisons and the estimated-strength history beside measured maxima.'],
    optional: true,
  },
];

export const workflowById = (id) => WORKFLOWS.find((w) => w.id === id) || null;

/** The exercises (support-matrix rows) a workflow applies to: those whose type reaches personal calibration or better. */
export function workflowExercises(workflow, matrix) {
  const usable = new Set(['personal-calibration-required', 'experimental-personal', 'independently-evaluated', 'release-eligible']);
  return matrix.filter((row) => usable.has(row.types[workflow.supportType]?.state))
    .map((row) => ({ id: row.id, name: row.name, variant: row.variant, variantLabel: row.variantLabel, state: row.types[workflow.supportType].state }));
}
