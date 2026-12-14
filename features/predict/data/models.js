// ARETE Predict model registry: every prediction, calculation and refused prediction, with its evidence, inputs,
// assumptions and implementation state. Nothing here is a coefficient invented for ARETE: published coefficients
// are copied with their source and kept in research mode; every other model is fitted to one person's own data.
//
// kind (spec §5):   research-derived | individually-fitted | direct-calculation | engineering | experimental-hypothesis | unsupported
// status (spec §42): unsupported | research-candidate | personal-calibration-required | experimental-personal
//                    | independently-evaluated | release-eligible
//   A model's status is its ceiling today. Personal models reach 'experimental-personal' per person only after
//   passing that person's later-session evaluation, and stay behind the experimental setting. Promotion to
//   'independently-evaluated' or 'release-eligible' is a reviewed change to this file with an evaluation report.
// category (spec §56): what the dashboard calls the output: MEASURED | CALCULATED | PREDICTED.
//   Experimental and unavailable are display states decided at run time.
export const REGISTRY_VERSION = '1.0.0';

export const PREDICTION_TYPES = [
  { id: 'e1rm', label: 'Estimated 1RM' },
  { id: 'relative-intensity', label: 'Relative intensity' },
  { id: 'target-load', label: 'Target load' },
  { id: 'repetition-capacity', label: 'Repetition capacity' },
  { id: 'rir', label: 'RIR' },
  { id: 'rpe-equivalent', label: 'RPE equivalent' },
  { id: 'performance-readiness', label: 'Performance readiness' },
  { id: 'velocity-loss', label: 'Velocity loss' },
  { id: 'performance-recovery', label: 'Performance recovery' },
  { id: 'strength-progression', label: 'Strength progression' },
];
export const TYPE_IDS = PREDICTION_TYPES.map((t) => t.id);

export const STATES = ['unsupported', 'research-candidate', 'personal-calibration-required', 'experimental-personal', 'independently-evaluated', 'release-eligible'];
export const STATE_LABELS = { unsupported: 'Unsupported', 'research-candidate': 'Research candidate', 'personal-calibration-required': 'Personal calibration required',
  'experimental-personal': 'Experimental personal model', 'independently-evaluated': 'Independently evaluated', 'release-eligible': 'Release eligible' };
export const KINDS = ['research-derived', 'individually-fitted', 'direct-calculation', 'engineering', 'experimental-hypothesis', 'unsupported'];
export const CATEGORIES = ['MEASURED', 'CALCULATED', 'PREDICTED', 'EXPERIMENTAL', 'UNAVAILABLE'];

/** The experimental setting: personal predictions are shown (labelled EXPERIMENTAL) only while it is on. */
export const EXPERIMENTAL_FLAG = 'arete_predict_experimental';

/** ARETE's velocity measurement definition these models consume (features/velocity/services/record.js). */
export const MEASUREMENT = { metric: 'mean-concentric-velocity', version: 'own-concentric-v2', units: 'm/s' };

/** Velocity quantities with a concentric velocity (trackingRegistry QUANTITIES); hold and travel have none. */
export const DYNAMIC_QUANTITIES = ['vertical-bar-velocity', 'landmark-velocity', 'path-speed', 'angular-velocity'];
/** Quantities recorded in metres per second, so sets can be compared with each other. */
export const LINEAR_QUANTITIES = ['vertical-bar-velocity', 'landmark-velocity', 'path-speed'];

const M = (m) => Object.freeze({ version: '1.0.0', coefficients: null, coefficientSource: 'none', requiresFurtherEvidence: false, consumer: true, flag: null, ...m });

export const MODELS = [
  // ── Direct calculations (spec Part K, L, M): measured inputs, exact arithmetic ─────────────────────────────
  M({ id: 'velocity-loss', name: 'Within-set velocity loss', type: 'velocity-loss', kind: 'direct-calculation', status: 'release-eligible', category: 'CALCULATED',
    evidence: ['sanchez-medina-2011', 'jukic-2023-thresholds', 'jukic-2023-vl'],
    equation: 'VL% = (reference − current) / reference × 100; live reference = fastest valid repetition so far, completed-set reference = fastest valid repetition of the set',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s', 'relative'], quantities: DYNAMIC_QUANTITIES, sameSet: true },
    assumptions: ['All repetitions measured at the same point, with the same quantity and load, within one set.', 'Slow repetitions were not deliberately slowed.'],
    limitations: ['A calculated decline in lifting velocity, not a percentage of muscular fatigue.', 'Does not equal any specific RIR.'] }),
  M({ id: 'vl-threshold-alert', name: 'Velocity-loss threshold alert', type: 'velocity-loss', kind: 'direct-calculation', status: 'release-eligible', category: 'CALCULATED',
    evidence: ['jukic-2023-thresholds'], equation: 'Alert once, the first time live VL% ≥ prescribed threshold',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s', 'relative'], quantities: DYNAMIC_QUANTITIES, threshold: 'from the programme or coach' },
    assumptions: ['The threshold is prescribed by the user’s programme or coach.'],
    limitations: ['No threshold is optimal for every goal; reaching it does not mean a specific RIR.'] }),
  M({ id: 'start-velocity-change', name: 'Between-set starting velocity change', type: 'performance-recovery', kind: 'direct-calculation', status: 'release-eligible', category: 'CALCULATED',
    evidence: ['sanchez-medina-2011'], equation: 'Change% = (current start − reference start) / reference start × 100; start = first valid repetition',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: LINEAR_QUANTITIES, sameLoad: true, maximalIntent: true },
    assumptions: ['Sets compared at the same load, exercise, equipment, point and measurement method, with maximal intent.'],
    limitations: ['An observed change in lifting performance, not muscle fatigue.'] }),
  M({ id: 'recovery-ratio', name: 'Relative starting-velocity performance', type: 'performance-recovery', kind: 'direct-calculation', status: 'release-eligible', category: 'CALCULATED',
    evidence: ['panagiotopoulos-2025'], equation: 'Ratio% = current comparable start / reference start × 100',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: LINEAR_QUANTITIES, sameLoad: true, maximalIntent: true },
    assumptions: ['As start-velocity-change.'], limitations: ['Not the percentage of physiological recovery; a return to baseline does not mean full recovery.'] }),
  M({ id: 'rest-duration', name: 'Predicted rest duration', type: 'performance-recovery', kind: 'research-derived', status: 'unsupported', category: 'PREDICTED', consumer: false,
    evidence: ['panagiotopoulos-2025'], requiresFurtherEvidence: true,
    equation: 'Power-curve recovery model from MNRslope and Vo (not reproduced)', inputs: { requires: ['MNRslope from a test to exhaustion', 'maximal theoretical velocity Vo', 'optimal-load test'] },
    assumptions: [], limitations: ['ARETE does not collect the model’s inputs; no substitutes are invented. Only observed recovery comparisons are shown.'] }),
  M({ id: 'same-load-progression', name: 'Velocity at the same load over time', type: 'strength-progression', kind: 'direct-calculation', status: 'release-eligible', category: 'CALCULATED',
    evidence: ['hopkins-2000'], equation: 'Change% = (current comparable − previous comparable) / previous comparable × 100',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: LINEAR_QUANTITIES, sameLoad: true, maximalIntent: true },
    assumptions: ['Comparable sets only (same exercise, equipment, point, method, load).'],
    limitations: ['May indicate improved lifting performance; not a measure of muscle size or a specific strength gain.', 'Within the person’s typical error it is not a detectable change.'] }),
  M({ id: 'e1rm-trend', name: 'Estimated strength trend', type: 'strength-progression', kind: 'direct-calculation', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['greig-2023'], equation: 'Stored e1RM estimates over time, measured 1RMs kept separate', inputs: { from: 'e1rm-individual-lv' },
    assumptions: [], limitations: ['A history, not a forecast: no future strength is projected.'], flag: 'experimental' }),
  M({ id: 'lv-profile-comparison', name: 'Load–velocity profile comparison', type: 'strength-progression', kind: 'direct-calculation', status: 'personal-calibration-required', category: 'CALCULATED',
    evidence: ['greig-2023', 'marston-2022'], equation: 'Two fitted profiles (a, b) with their calibration points and uncertainty',
    inputs: { from: 'lv-profile-ols', sameMeasurement: true }, assumptions: ['Profiles share measurement definition and calibration method.'],
    limitations: ['A change in slope or intercept is not a specific physiological adaptation.'] }),
  M({ id: 'readiness-baseline', version: '2.0.0', name: 'Performance readiness (standardised warm-up deviation)', type: 'performance-readiness', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'CALCULATED',
    evidence: ['hopkins-2000', 'weir-2005', 'weakley-2021', 'hirsch-2025'],
    equation: 'Deviation% = (today − baseline) / baseline × 100; baseline = median of earlier comparable sessions; TE = SD(consecutive differences)/√2; SDC95 = 1.96 × √2 × TE',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: LINEAR_QUANTITIES, sameLoad: true, maximalIntent: true, comparableSessions: 'five or more for the median and variability estimate' },
    assumptions: ['Comparable warm-up conditions, maximal intent, same load and point.', 'No trend within the window beyond what consecutive differences remove.', 'Errors similar in size across sessions.'],
    limitations: ['An observed velocity deviation, not physiological readiness, recovery or nervous-system fatigue.', 'No score out of 100; no diagnosis.'] }),

  // ── Strength (spec Part D–F) ────────────────────────────────────────────────────────────────────────────────
  M({ id: 'lv-profile-ols', name: 'Individual load–velocity profile', type: 'target-load', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['greig-2023', 'marston-2022', 'claassen-2026', 'weakley-2021'], coefficientSource: 'individual-calibration',
    equation: 'v = a + b·L by ordinary least squares on the fastest valid repetition of each rested calibration set (distinct loads); b < 0',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], maximalIntent: true, load: true, calibration: 'load-velocity' },
    assumptions: ['Linear relationship over the calibrated load range.', 'Rested sets with maximal intent; same exercise, equipment, point and measurement.'],
    limitations: ['Valid only inside the calibrated load and velocity range.', 'Two loads give no residual variance or goodness of fit.'], flag: 'experimental' }),
  M({ id: 'e1rm-individual-lv', name: 'Estimated 1RM from the individual profile', type: 'e1rm', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['greig-2023', 'marston-2022', 'claassen-2026'], coefficientSource: 'individual-calibration',
    equation: 'e1RM = (v1RM − a) / b, v1RM = the person’s own measured velocity of a successful maximal single (same profile)',
    inputs: { from: 'lv-profile-ols', v1rm: 'individual measured maximal lift' },
    assumptions: ['The measured v1RM still applies (same technique, equipment and measurement).'],
    limitations: ['Load–velocity 1RM estimates tend to overestimate measured 1RM (Greig 2023).', 'Not a recommendation to attempt the predicted maximum.'], flag: 'experimental' }),
  M({ id: 'e1rm-published-v1rm', name: 'e1RM at a published 1RM velocity', type: 'e1rm', kind: 'research-derived', status: 'unsupported', category: 'PREDICTED', consumer: false, requiresFurtherEvidence: true,
    evidence: ['greig-2023'], equation: 'e1RM = (v1RM_published − a) / b', inputs: { v1rm: 'verified, exercise-specific and measurement-compatible published threshold' },
    assumptions: [], limitations: ['No published 1RM velocity compatible with ARETE’s camera measurement has been verified; no threshold is invented.'] }),
  M({ id: 'e1rm-last-rep-velocity', name: 'e1RM at the last-repetition velocity of failure sets', type: 'e1rm', kind: 'experimental-hypothesis', status: 'research-candidate', category: 'PREDICTED', consumer: false,
    evidence: ['greig-2023'], equation: 'e1RM = (v_last − a) / b, v_last = mean last-repetition velocity of the person’s confirmed failure sets',
    inputs: { from: 'lv-profile-ols', v1rm: 'last repetition of confirmed failure sets' },
    assumptions: ['That the last repetition of a set to failure moves like a 1RM: unproven, a separate candidate.'], limitations: ['Research comparison only.'] }),
  M({ id: 'e1rm-daily-intercept', name: 'Daily e1RM from fresh warm-ups (slope kept)', type: 'e1rm', kind: 'experimental-hypothesis', status: 'research-candidate', category: 'PREDICTED', consumer: false,
    evidence: ['greig-2023'], equation: 'Refit a with b fixed from today’s standardised fresh warm-ups, then e1RM = (v1RM − a′) / b',
    inputs: { from: 'lv-profile-ols' }, assumptions: ['Slope stable between days: untested.'],
    limitations: ['A single slow warm-up does not prove strength declined; must be separately tested before any use.'] }),
  M({ id: 'relative-intensity', name: 'Estimated relative intensity', type: 'relative-intensity', kind: 'direct-calculation', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['greig-2023'], equation: '%1RM = load / e1RM × 100; range = load / U … load / L from the e1RM bounds', inputs: { from: 'e1rm-individual-lv', load: true },
    assumptions: ['A credible e1RM exists.'], limitations: ['Derived from an estimate; not a measured physiological variable.'], flag: 'experimental' }),
  M({ id: 'target-load-velocity', name: 'Load for a target velocity', type: 'target-load', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['weakley-2021', 'cowley-2025', 'hirsch-2025'], coefficientSource: 'individual-calibration',
    equation: 'L = (v_target − a) / b, rounded to the equipment’s increments; predicted v at the rounded load', inputs: { from: 'lv-profile-ols', targetVelocity: 'from the programme or coach' },
    assumptions: ['Target velocity inside the calibrated velocity range.'], limitations: ['A suggestion; the user or coach chooses the load.', 'Velocity data may not regulate intensity precisely (Hirsch 2025).'], flag: 'experimental' }),
  M({ id: 'target-load-percent', name: 'Load for a target %1RM', type: 'target-load', kind: 'direct-calculation', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['greig-2023'], equation: 'L = e1RM × target fraction (bounds from the e1RM bounds), rounded to equipment increments', inputs: { from: 'e1rm-individual-lv' },
    assumptions: [], limitations: ['Not an exact requirement; inherits the e1RM’s uncertainty.'], flag: 'experimental' }),
  M({ id: 'next-set-load', name: 'Next-set load adjustment', type: 'target-load', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['weakley-2021', 'cowley-2025', 'hirsch-2025'], equation: 'Compare the set’s first valid repetition with the target velocity; if outside the profile’s prediction interval, L_next = (v_target − a) / b',
    inputs: { from: 'lv-profile-ols', targetVelocity: 'from the programme or coach' },
    assumptions: ['First repetitions of comparable sets; no adjustment multipliers.'],
    limitations: ['States: maintain, consider lower, consider higher within the programme, retest after rest, insufficient information.'], flag: 'experimental' }),
  M({ id: 'epley', name: 'Epley repetition-based 1RM', type: 'e1rm', kind: 'research-derived', status: 'research-candidate', category: 'PREDICTED', consumer: false, requiresFurtherEvidence: true,
    evidence: ['lesuer-1997'], coefficientSource: 'publication', equation: '1RM = load × (1 + reps/30), reps = completed + reported RIR (≤ 10)', coefficients: { divisor: 30 },
    assumptions: ['Reported RIR is accurate.'], limitations: ['Source methodology not verified (metadata only); kept out of consumer views.'] }),

  // ── Repetitions (spec Part G–I) ─────────────────────────────────────────────────────────────────────────────
  M({ id: 'rtf-individual-first', name: 'Repetitions to failure from the first repetition', type: 'repetition-capacity', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['jukic-2023-fastest', 'garcia-ramos-2018', 'miras-moreno-2025', 'haischer-2023'], coefficientSource: 'individual-calibration',
    equation: 'RTF = a + b·v₁, v₁ = first valid repetition (available live after repetition 1); fitted on confirmed failure sets',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], maximalIntent: true, failure: 'confirmed' },
    assumptions: ['Rest, load range and freshness like the calibration sets.'], limitations: ['Accuracy compromised under accumulated fatigue (Miras-Moreno 2025).', 'Never a reason to attempt more repetitions.'], flag: 'experimental' }),
  M({ id: 'rtf-individual-fastest', name: 'Repetitions to failure from the fastest repetition so far', type: 'repetition-capacity', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['jukic-2023-fastest', 'garcia-ramos-2018', 'miras-moreno-2025', 'haischer-2023'], coefficientSource: 'individual-calibration',
    equation: 'RTF = a + b·v_max(≤i), v_max(≤i) = fastest valid repetition among those completed; fitted and evaluated under that live condition',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], maximalIntent: true, failure: 'confirmed' },
    assumptions: ['As rtf-individual-first.'], limitations: ['Published accuracy used the fastest repetition of the whole set; ARETE never does live.'], flag: 'experimental' }),
  M({ id: 'rir-individual-linear', name: 'Individual RIR–velocity (linear)', type: 'rir', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['jukic-2024-rir', 'martinez-rubio-2025', 'mansfield-2023', 'chen-2026'], coefficientSource: 'individual-calibration',
    equation: 'RIR = a + b·v, v = the current valid repetition; labels N − i from confirmed failure sets only',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], maximalIntent: true, failure: 'confirmed' },
    assumptions: ['Same failure endpoint as the calibration sets.'], limitations: ['Errors near 2 repetitions cannot separate 1 from 2 RIR.', 'Never labels a lifter at failure from a low velocity alone.'], flag: 'experimental' }),
  M({ id: 'rir-individual-quadratic', name: 'Individual RIR–velocity (quadratic)', type: 'rir', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['jukic-2024-rir'], coefficientSource: 'individual-calibration', equation: 'RIR = a + b·v + c·v²; chosen over linear only if better on later sessions and monotonic in range',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], maximalIntent: true, failure: 'confirmed' },
    assumptions: ['As linear.'], limitations: ['Higher training R² is never a reason to choose it.'], flag: 'experimental' }),
  M({ id: 'rir-from-rtf', name: 'RIR from repetition capacity', type: 'rir', kind: 'individually-fitted', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['jukic-2023-fastest', 'miras-moreno-2025'], equation: 'RIR = RTF − completed repetitions (interval from the RTF interval)', inputs: { from: 'rtf-individual-first' },
    assumptions: [], limitations: ['Evaluated separately from the direct RIR model; not assumed better under fatigue.'], flag: 'experimental' }),
  M({ id: 'rir-from-velocity-loss', name: 'RIR from velocity loss', type: 'rir', kind: 'experimental-hypothesis', status: 'research-candidate', category: 'PREDICTED', consumer: false, requiresFurtherEvidence: true,
    evidence: ['rodriguez-rosell-2020', 'jukic-2023-vl', 'haischer-2023'], equation: 'p = f(VL) completed fraction; total = completed / p; RIR = total − completed (requires a verified, compatible f)',
    inputs: { from: 'velocity-loss' }, assumptions: [],
    limitations: ['No compatible published f was verified (equations paywalled); individual agreement was unacceptable in Jukic 2023. No VL → RIR table exists in ARETE.'] }),
  M({ id: 'rir-bench-thresholds', name: 'Published Smith bench press RIR thresholds', type: 'rir', kind: 'research-derived', status: 'research-candidate', category: 'PREDICTED', consumer: false, requiresFurtherEvidence: true,
    evidence: ['qin-2025', 'moran-navarro-2019'], coefficientSource: 'publication',
    coefficients: { thresholds: [{ rir: 4, meanVelocity: 0.36 }, { rir: 2, meanVelocity: 0.27 }], crossing: 'the first repetition whose MV passes the threshold ("exceeded for the first time", Qin 2025)' },
    equation: 'Intended RIR 4 when MV first crosses 0.36 m/s; RIR 2 when it first crosses 0.27 m/s; no interpolation',
    inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], equipment: 'smith-machine', exercise: 'smith-machine-bench-press', device: 'T-Force linear velocity transducer (1000 Hz)', referenceValidated: true },
    domain: { population: '19 physically active men, ≥ 2 years training', loads: '60% and 80% 1RM' },
    assumptions: [], limitations: ['Smith machine, T-Force, men only. Never applied to free-weight bench press, machines, curls, extensions or anatomical speeds. Research mode only.'] }),
  M({ id: 'rtf-bench-garcia-ramos', name: 'Published bench press RTF equation', type: 'repetition-capacity', kind: 'research-derived', status: 'research-candidate', category: 'PREDICTED', consumer: false, requiresFurtherEvidence: true,
    evidence: ['qin-2025', 'garcia-ramos-2018'], coefficientSource: 'publication',
    coefficients: { slope: 37.01, intercept: -7.95, r2: 0.774, seeReps: 3.57, input: 'fastest MV of the first two repetitions (m/s)' },
    equation: 'RTF = 37.01·MV − 7.95', inputs: { metric: 'mean-concentric-velocity', units: ['m/s'], quantities: ['vertical-bar-velocity'], equipment: 'smith-machine', exercise: 'smith-machine-bench-press', device: 'T-Force linear velocity transducer (1000 Hz)', referenceValidated: true },
    domain: { population: '21 men (original); tested by Qin 2025 in 19 men', loads: '60–90% 1RM' },
    assumptions: [], limitations: ['Its own authors found group equations unacceptable for individuals; overestimated RIR by ~5.7 repetitions at 60% 1RM (Qin 2025). Research mode only.'] }),
  M({ id: 'rpe-equivalent', name: 'Estimated RPE equivalent', type: 'rpe-equivalent', kind: 'direct-calculation', status: 'personal-calibration-required', category: 'PREDICTED',
    evidence: ['zourdos-2016', 'helms-2016'], equation: 'RIR interval → RPE interval on the RIR-based scale (0→10, 1→9, 2→8, 3→7, 4–6→5–6; none past 6 RIR)',
    inputs: { from: 'rir' }, assumptions: ['The RIR prediction it converts is valid.'],
    limitations: ['An estimated RPE equivalent, not a measured RPE; the user’s own RPE is stored separately.'], flag: 'experimental' }),
];

/** Spec §62: never predicted from ARETE’s current data. */
export const PROHIBITED = [
  'Exact muscle hypertrophy from velocity loss', 'Muscle growth percentages per set', 'Exact effective repetitions from velocity alone',
  'Percentage of muscle fibres recruited', 'Muscle fibre type distribution', 'Testosterone response', 'Growth hormone response', 'Cortisol concentration',
  'Creatine phosphate depletion', 'Glycogen depletion', 'Blood lactate concentration', 'Central nervous system fatigue percentage',
  'Exact physiological recovery time', 'Injury probability', 'Overtraining diagnosis', 'Exact future strength gains', 'Exact optimal weekly training volume',
  'Exact calories burned during lifting', 'Force from velocity alone', 'Joint stress from velocity alone', 'Muscle-specific mechanical tension from velocity alone',
];

export const modelById = (id) => MODELS.find((m) => m.id === id) || null;
export const modelsOfType = (type) => MODELS.filter((m) => m.type === type);
