// docs/ARETE_PREDICTION_SCIENCE.md, generated from the machine-readable registries (spec §5): every model with its
// version, kind, status, equation and evidence, and every evidence record with every registry field, so a prediction
// can be traced to its evidence and model version. Generated, so the document and the code never drift:
//   npm run predict:science-doc              write the file
//   npm run predict:science-doc -- --check   exit 1 if the file on disk is out of date (the science audit checks it)
import { MODELS, PROHIBITED, PREDICTION_TYPES, STATES, STATE_LABELS, KINDS, CATEGORIES, EXPERIMENTAL_FLAG, MEASUREMENT, REGISTRY_VERSION } from '../../features/predict/data/models.js';
import { EVIDENCE, EVIDENCE_FIELDS, EVIDENCE_VERSION } from '../../features/predict/data/evidence.js';
import { RPE_SCALE } from '../../features/predict/data/rpeScale.js';
import { supportMatrix, supportSummary, PRIORITY_NOT_IN_REGISTRY, SUPPORT_VERSION } from '../../features/predict/services/support.js';
import { PASS_RULES, ENGINE_VERSION } from '../../features/predict/services/engine.js';
import { PROVISIONAL_E1RM_MAPE } from '../../features/predict/services/strength.js';
import { PROVISIONAL_RIR_MAE } from '../../features/predict/services/repetitions.js';

export const SCIENCE_DOC = 'docs/ARETE_PREDICTION_SCIENCE.md';
const cell = (v) => String(v ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const row = (cells) => `| ${cells.map(cell).join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const list = (xs) => (xs?.length ? xs.map((x) => `- ${x}`).join('\n') : '- None recorded.');
const anchor = (id) => `ev-${id}`;
const KIND_MEANING = {
  'research-derived': 'An equation, coefficients or thresholds published in a study. Kept for research and comparison; never shown in training views.',
  'individually-fitted': 'Fitted to the person’s own sets. No published coefficient is used.',
  'direct-calculation': 'Exact arithmetic on measured or estimated values; no fitted coefficient.',
  engineering: 'A method chosen by ARETE for software reasons, not a published finding.',
  'experimental-hypothesis': 'An idea to test. Kept out of training views until evidence and ARETE data support it.',
  unsupported: 'Not predicted.',
};
const STATE_MEANING = {
  unsupported: 'Not predicted, for any exercise.',
  'research-candidate': 'Kept for research. Never shown in training views.',
  'personal-calibration-required': 'Needs the person’s own data first. Calculations from it (readiness deviation, profile comparison) are then shown as CALCULATED; estimates also need a passed later-session test and are shown as EXPERIMENTAL, only with the experimental setting on.',
  'experimental-personal': 'A personal model that passed the person’s later-session test (shown as EXPERIMENTAL with the setting on).',
  'independently-evaluated': 'Evaluated on independent outcome data. No ARETE model has reached this state.',
  'release-eligible': 'Shown without the experimental setting: estimates as PREDICTED, calculations as CALCULATED.',
};
const CATEGORY_MEANING = {
  MEASURED: 'A speed the tracker measured, or a 1RM the person tested and logged.',
  CALCULATED: 'Exact arithmetic on measured inputs: velocity loss, starting-velocity change, readiness deviation, same-load progression, a profile line drawn over its own calibration sets.',
  PREDICTED: 'An estimate from a release-eligible model. None today.',
  EXPERIMENTAL: 'A personal estimate that passed the person’s later-session test, for an exercise the support matrix allows, with no gate, while the experimental setting is on.',
  UNAVAILABLE: 'Everything else, always with the reasons. A value that was computed but not shown is still logged for later evaluation.',
};

function value(field, v) {
  if (v == null || (Array.isArray(v) && !v.length)) return '—';
  if (field === 'doi') return `[${v}](https://doi.org/${v})`;
  if (field === 'url') return /^https:\/\//.test(v) ? `[${v}](${v})` : v;
  if (field === 'pmid') return `[${v}](https://pubmed.ncbi.nlm.nih.gov/${v}/)`;
  if (field === 'verification') return `${v.accessed === 'full-text' ? 'Full text' : v.accessed === 'abstract' ? 'Abstract only' : 'Metadata only'} (${v.via}), checked ${v.verifiedOn}. Methodology verified: ${v.methodologyVerified ? 'yes' : 'no'}.${v.notes ? ` ${v.notes}` : ''}`;
  if (field === 'areteValidation') return typeof v === 'object' ? `${v.status}${v.note ? `: ${v.note}` : ''}` : String(v);
  if (Array.isArray(v)) return v.every((x) => /[.!?)]$/.test(String(x))) ? v.join(' ') : v.join('; ');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${Array.isArray(x) ? x.join(', ') : typeof x === 'object' && x ? JSON.stringify(x) : x}`).join('; ');
  return String(v);
}
const inputs = (i) => (i ? Object.entries(i).map(([k, x]) => `${k}: ${Array.isArray(x) ? x.join(', ') : x}`).join('; ') : '—');
const shortName = (e) => `${e.authors?.[0]?.split(' ')[0] ?? e.id} ${e.year}`;

/** The whole document, deterministic for a given registry. */
export function scienceDocument() {
  const L = [];
  const consumer = MODELS.filter((m) => m.consumer !== false), research = MODELS.filter((m) => m.consumer === false);
  L.push('# ARETE Predict: prediction science', '',
    `Generated from the evidence registry (\`features/predict/data/evidence.js\`, ${EVIDENCE_VERSION}) and the model registry (\`features/predict/data/models.js\`, ${REGISTRY_VERSION}) by \`npm run predict:science-doc\`, for engine ${ENGINE_VERSION}. Edit the registries, then regenerate: \`npm run predict:science-audit\` fails when this file is out of date.`, '',
    '## What ARETE Predict is', '',
    'ARETE Predict (`features/predict/`) is a separate system downstream of the velocity tracker. It reads the tracker’s saved set records and the workout log and never changes how speed is measured.', '',
    `- **Measurement.** Every model uses ${MEASUREMENT.metric.replace(/-/g, ' ')} in ${MEASUREMENT.units} (measurement version \`${MEASUREMENT.version}\`) at the point the exercise tracking registry names. Sets measured differently are not compared.`,
    '- **No published coefficients on camera data.** Published equations, coefficients and velocity thresholds were derived with other devices and protocols. They are recorded below as evidence and kept out of training views; personal models are fitted to the person’s own sets.',
    `- **Nothing is released.** No estimate model is release-eligible, so nothing is shown as PREDICTED. A personal estimate is shown only as EXPERIMENTAL: with the experimental setting on (\`${EXPERIMENTAL_FLAG}\`, off by default), after passing the person’s own later-session test, for an exercise the support matrix allows.`,
    '- **No ARETE accuracy is claimed.** No ARETE prediction has been evaluated against independent outcome data, and the camera’s speed has not yet been checked against a reference device in the Validation Lab.', '');

  L.push('## Display categories', '', table(['Category', 'Meaning'], CATEGORIES.map((c) => [c, CATEGORY_MEANING[c]])), '');
  L.push('## Model kinds', '', table(['Kind', 'Meaning', 'Models'], KINDS.map((k) => [k, KIND_MEANING[k], MODELS.filter((m) => m.kind === k).map((m) => `\`${m.id}\``).join(', ') || '—'])), '');
  L.push('## Validation states', '', table(['State', 'Label', 'Meaning', 'Models'], STATES.map((s) => [s, STATE_LABELS[s], STATE_MEANING[s], MODELS.filter((m) => m.status === s).map((m) => `\`${m.id}\``).join(', ') || '—'])), '');

  L.push('## When a personal estimate may be shown', '',
    'Each rule is tested on the person’s own sets, predicting later data only from earlier data. The numeric thresholds are the spec’s provisional engineering objectives (§52), not research findings.', '',
    list([`**1RM:** ${PASS_RULES.e1rm}`, `**Loads from the profile:** ${PASS_RULES.load}`, `**Repetitions and RIR:** ${PASS_RULES.repetitions}`]), '',
    `Provisional objectives: estimated-1RM mean absolute percentage error ≤ ${PROVISIONAL_E1RM_MAPE}%; RIR and repetition mean absolute error ≤ ${PROVISIONAL_RIR_MAE} repetitions.`, '');

  L.push('## Uncertainty', '',
    list([
      '**Ranges.** Ordinary least-squares prediction intervals (t distribution) for a new set; the estimated 1RM uses the Fieller interval for the load at a new single-repetition speed (classical calibration). Two calibration weights give no range.',
      '**Checked on the person’s data.** An exact one-sided binomial test asks whether ranges contained later outcomes less often than stated (5% level; repeated measurements make it indicative).',
      '**Widened when needed.** When ranges contained too few outcomes, a split-conformal factor is learned from earlier held-out outcomes and tested on the latest ones. If the widened ranges pass, the shown range is widened by that factor (never narrowed). Results derived from a widened range (relative intensity, target %1RM, RPE equivalent) use the shown range and are not widened again.',
      '**Readiness and same-load progression** use the person’s typical error between comparable sessions (SD of consecutive differences ÷ √2) and the smallest detectable change, SDC95 = 1.96 × √2 × typical error, from 3 or more earlier sessions.',
      '**Calculations** (velocity loss, starting-velocity change) carry the measurement’s precision, not a statistical range.',
      '**No confidence score.** No percentage confidence is shown for any result.',
    ]), '');

  L.push('## Models', '', `${MODELS.length} models: ${consumer.length} that can reach training views once their state allows, ${research.length} kept for research only.`, '');
  for (const t of PREDICTION_TYPES) {
    const own = MODELS.filter((m) => m.type === t.id);
    if (!own.length) continue;
    L.push(`### ${t.label}`, '');
    for (const m of own) {
      L.push(`#### ${m.name} (\`${m.id}\` v${m.version})`, '',
        table(['Field', 'Value'], [
          ['Kind', m.kind], ['State', `${STATE_LABELS[m.status]} (\`${m.status}\`)`], ['Result class', m.category === 'PREDICTED' ? 'Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that' : 'Calculation: shown as CALCULATED'],
          ['Training views', m.consumer === false ? 'Never (research only)' : m.flag === 'experimental' ? 'Only as EXPERIMENTAL, with the setting on, after the person’s test' : 'Yes, when its inputs are valid'],
          ['Equation', m.equation ?? '—'], ['Inputs', inputs(m.inputs)],
          ['Coefficients', m.coefficients ? JSON.stringify(m.coefficients) : m.coefficientSource === 'individual-calibration' ? 'Fitted per person (none stored here)' : 'None'],
          ['Coefficient source', m.coefficientSource], ['Needs further evidence', m.requiresFurtherEvidence ? 'Yes' : 'No'],
          ['Evidence', (m.evidence ?? []).map((id) => `[${id}](#${anchor(id)})`).join(', ') || '—'],
        ]), '', '**Assumptions**', '', list(m.assumptions), '', '**Limitations**', '', list(m.limitations), '');
    }
  }

  L.push('## Evidence registry', '',
    `${EVIDENCE.length} records. Each was checked against its source on the date shown; “Methodology verified: no” means only the abstract or metadata could be read, so its methods are not relied on. “—” means the registry holds no value for that field.`, '');
  for (const e of EVIDENCE) {
    L.push(`<a id="${anchor(e.id)}"></a>`, '', `### ${shortName(e)}: ${e.title}`, '',
      table(['Field', 'Value'], EVIDENCE_FIELDS.filter((f) => f !== 'title').map((f) => [f, value(f, e[f])])), '');
  }

  const matrix = supportMatrix(), summary = supportSummary(matrix);
  L.push('## Exercise support matrix', '',
    `Support matrix ${SUPPORT_VERSION}: ${matrix.length} exercise rows (one per tracking variant that changes what is measured). Counts of rows in each state per prediction type:`, '',
    table(['Prediction type', ...STATES.map((s) => STATE_LABELS[s])], PREDICTION_TYPES.map((t) => [t.label, ...STATES.map((s) => summary[t.id][s])])), '',
    '**Priority lifts not in the tracking registry**', '', list(PRIORITY_NOT_IN_REGISTRY), '',
    'Per exercise (Cal = personal calibration required, Rel = release-eligible calculation, Res = research candidate, — = unsupported):', '');
  const code = { unsupported: '—', 'research-candidate': 'Res', 'personal-calibration-required': 'Cal', 'experimental-personal': 'Exp', 'independently-evaluated': 'Eval', 'release-eligible': 'Rel' };
  L.push(table(['Exercise', 'Measured as', ...PREDICTION_TYPES.map((t) => t.label)],
    matrix.map((r) => [r.variantLabel ? `${r.name} (${r.variantLabel})` : r.name, r.quantity ?? '—', ...PREDICTION_TYPES.map((t) => code[r.types[t.id].state])])), '');

  L.push('## RIR-based RPE scale', '', 'The only source of ARETE’s RPE equivalents (Zourdos et al. 2016; Table 1 of Helms et al. 2016). An RPE equivalent is converted from an estimated RIR range and is never the person’s own RPE.', '',
    table(['RPE', 'Repetitions in reserve', 'Description'], RPE_SCALE.map((r) => [r.rpe[0] === r.rpe[1] ? r.rpe[0] : `${r.rpe[0]}–${r.rpe[1]}`, r.rir ? (r.rir[0] === r.rir[1] ? r.rir[0] : `${r.rir[0]}–${r.rir[1]}`) : 'No repetition anchor', r.label])), '');

  L.push('## What ARETE does not predict', '', list(PROHIBITED), '',
    '**Models kept out of training views**', '', table(['Model', 'State', 'Why'], research.concat(MODELS.filter((m) => m.consumer !== false && STATES.indexOf(m.status) <= STATES.indexOf('research-candidate')))
      .filter((m, i, all) => all.indexOf(m) === i).map((m) => [`\`${m.id}\``, STATE_LABELS[m.status], m.limitations.join(' ')])), '');
  return L.join('\n');
}
