// Exercise prediction support matrix (spec §42–§44): for every exercise (and tracking variant) in the registry,
// the state each prediction type can reach today, the models behind it and why. Tracking coverage is not
// prediction validity: a state above 'research-candidate' needs exercise-specific evidence AND a velocity quantity
// that matches the evidence. Per-person states (experimental-personal and above) are decided at run time.
import { REGISTRY } from '../../velocity/data/trackingRegistry.js';
import { profileFor } from '../../velocity/services/trackingProfile.js';
import { TYPE_IDS, STATES, DYNAMIC_QUANTITIES, LINEAR_QUANTITIES } from '../data/models.js';

export const SUPPORT_VERSION = '1.0.0';

// Exercise-specific evidence reviewed for this registry (features/predict/data/evidence.js). Only barbell setups
// tracked at the plate (vertical bar velocity) match the evidence's velocity definition.
const LOAD_VELOCITY = {
  'bench-press': ['greig-2023', 'marston-2022', 'claassen-2026'],
  squat: ['greig-2023', 'marston-2022', 'claassen-2026'],
  'smith-machine-squat': ['greig-2023', 'marston-2022', 'claassen-2026'],
  deadlift: ['greig-2023', 'marston-2022', 'claassen-2026'],
};
const REPETITIONS = {
  'bench-press': ['martinez-rubio-2025', 'garcia-ramos-2018', 'mansfield-2023', 'qin-2025'],
  squat: ['jukic-2024-rir', 'jukic-2023-fastest', 'haischer-2023', 'miras-moreno-2025'],
};
const REPETITION_CAUTION = { deadlift: ['chen-2026'] };
const CAUTIONS = {
  deadlift: 'Deadlift load–velocity 1RM estimates were less stable in the research (Greig 2023; Claassen 2026).',
  squat: 'Squat 1RM estimates had the largest point errors in the meta-analysis (Greig 2023).',
  'bench-press': 'Bench press RIR velocities were unreliable across successive sets in one study (Mansfield 2023).',
};
export const PRIORITY_NOT_IN_REGISTRY = ['Smith machine bench press (spec §43): not an exercise in the tracking registry; Low-Incline Smith Press is a different lift.'];

const cell = (state, models, evidence = [], why = '') => ({ state, models, evidence, why });
const ANATOMICAL = 'Measured at a body point, not the resistance: published load–velocity and RIR evidence does not transfer (spec §44). Needs its own validated quantity first.';

function cellsFor(id, quantity) {
  const out = {}, dynamic = DYNAMIC_QUANTITIES.includes(quantity), linear = LINEAR_QUANTITIES.includes(quantity), bar = quantity === 'vertical-bar-velocity';
  const none = quantity === 'hold' ? 'An isometric hold has no concentric velocity.' : quantity === 'travel-speed' ? 'Travel speed is not a lifting velocity.' : 'No velocity quantity is tracked.';
  out['velocity-loss'] = dynamic ? cell('release-eligible', ['velocity-loss', 'vl-threshold-alert'], ['sanchez-medina-2011', 'jukic-2023-thresholds'], 'Calculated within one set from the same measured point.') : cell('unsupported', [], [], none);
  out['performance-recovery'] = linear ? cell('release-eligible', ['start-velocity-change', 'recovery-ratio'], ['sanchez-medina-2011'], 'Calculated between comparable sets in m/s; rest-duration prediction stays unsupported.')
    : cell('unsupported', [], [], dynamic ? 'Angular speeds are recorded relative to each set; sets cannot be compared.' : none);
  out['strength-progression'] = linear ? cell('release-eligible', ['same-load-progression', 'lv-profile-comparison', 'e1rm-trend'], ['hopkins-2000'], 'Same-load velocity history is calculated; the e1RM trend follows the e1RM state.')
    : cell('unsupported', [], [], dynamic ? 'Angular speeds are recorded relative to each set.' : none);
  out['performance-readiness'] = linear ? cell('personal-calibration-required', ['readiness-baseline'], ['hopkins-2000', 'weir-2005', 'hirsch-2025'], 'Needs comparable standardised warm-up sessions to estimate the person’s own variability.')
    : cell('unsupported', [], [], dynamic ? 'Angular speeds are recorded relative to each set.' : none);

  const lv = bar && LOAD_VELOCITY[id];
  const strength = (models) => lv ? cell('personal-calibration-required', models, lv, `Individual load–velocity calibration (experimental until evaluated).${CAUTIONS[id] && id !== 'bench-press' ? ' ' + CAUTIONS[id] : ''}`)
    : bar ? cell('research-candidate', [], ['greig-2023', 'marston-2022'], 'No exercise-specific load–velocity 1RM evidence has been reviewed for this lift.')
      : dynamic ? cell('research-candidate', [], ['marston-2022'], ANATOMICAL) : cell('unsupported', [], [], none);
  out.e1rm = strength(['lv-profile-ols', 'e1rm-individual-lv']);
  out['relative-intensity'] = strength(['relative-intensity']);
  out['target-load'] = strength(['lv-profile-ols', 'target-load-velocity', 'target-load-percent', 'next-set-load']);

  const reps = bar && REPETITIONS[id];
  const repetition = (models) => reps ? cell('personal-calibration-required', models, reps, `Individual calibration from confirmed failure sets (optional, experimental).${id === 'bench-press' ? ' ' + CAUTIONS['bench-press'] : ''}`)
    : bar && REPETITION_CAUTION[id] ? cell('research-candidate', [], REPETITION_CAUTION[id], 'Velocity-based RIR failed accuracy and applicability criteria in the hexagonal bar deadlift (Chen 2026); no deadlift RIR evidence supports release.')
      : bar ? cell('research-candidate', [], ['jukic-2024-rir'], 'No exercise-specific RIR–velocity evidence has been reviewed for this lift.')
        : dynamic ? cell('research-candidate', [], [], ANATOMICAL) : cell('unsupported', [], [], none);
  out['repetition-capacity'] = repetition(['rtf-individual-first', 'rtf-individual-fastest']);
  out.rir = repetition(['rir-individual-linear', 'rir-individual-quadratic', 'rir-from-rtf']);
  out['rpe-equivalent'] = repetition(['rpe-equivalent']);
  return out;
}

/** One row per exercise, or per tracking variant when the variant changes what is measured. */
export function supportMatrix() {
  const rows = [];
  for (const entry of REGISTRY) {
    const variants = entry.variants?.length ? entry.variants.map((v) => v.id) : [null];
    for (const variant of variants) {
      const p = profileFor(entry.id, { variant, useDefault: variant == null });
      const quantity = p?.quantity ?? null;
      rows.push({ id: entry.id, name: entry.name, variant, variantLabel: entry.variants?.find((v) => v.id === variant)?.label ?? null, group: entry.group,
        quantity, mode: p?.mode ?? entry.mode, point: p?.primary ?? entry.primary, sbd: entry.sbd === true, measurementValidation: entry.validation ?? 'unverified',
        types: cellsFor(entry.id, quantity) });
    }
  }
  return rows;
}

/** The row for an exercise id (and variant). */
export function supportFor(registryId, variant = null, matrix = supportMatrix()) {
  return matrix.find((r) => r.id === registryId && (r.variant === variant || (variant == null && r === matrix.find((x) => x.id === registryId)))) || null;
}

/** Counts per type and state. */
export function supportSummary(matrix = supportMatrix()) {
  return Object.fromEntries(TYPE_IDS.map((t) => [t, Object.fromEntries(STATES.map((s) => [s, matrix.filter((r) => r.types[t].state === s).length]))]));
}
