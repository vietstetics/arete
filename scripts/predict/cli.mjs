// ARETE Predict command line (spec §61), for Claude Code and developers. Reads only the signed-in person's own data
// (the account database's row rules apply; no service key, ever), writes machine-readable reports to
// validation-data/predict/ (never committed) and keeps the final-test ledger there.
//
//   npm run predict:sync                          pull your own workouts and camera records (the Validation Lab sign-in in .env.validation)
//   npm run predict:validate [-- --input f.json | --synthetic]      every evaluation → report JSON + summary
//   npm run predict:benchmark                     NIST certified regressions, closed-form checks, timing, Python parity
//   npm run predict:compare-models [-- --input f.json | --synthetic] [--against old-report.json]
//   npm run predict:exercise-support [-- --json]  the exercise prediction support matrix
//   npm run predict:science-audit                 registry checks + the integrity test suite (non-zero exit on failure)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createLabClient, signInPassword } from '../../features/validation/rest.js';
import { adaptSet } from '../../features/predict/services/measurement.js';
import { predictionDataset, storageFromRow } from '../../features/predict/services/history.js';
import { validationReport, VALIDATION_VERSION } from '../../features/predict/services/validation.js';
import { repetitionModels } from '../../features/predict/services/repetitions.js';
import { evaluateProfiles } from '../../features/predict/services/strength.js';
import { polyFit, tQuantile, tCdf, inversePrediction, errorMetrics, outlierTest } from '../../features/predict/services/stats.js';
import { readinessBaseline } from '../../features/predict/services/readiness.js';
import { supportMatrix, supportSummary, PRIORITY_NOT_IN_REGISTRY, SUPPORT_VERSION } from '../../features/predict/services/support.js';
import { MODELS, PROHIBITED, PREDICTION_TYPES, STATES, EXPERIMENTAL_FLAG, MEASUREMENT, REGISTRY_VERSION } from '../../features/predict/data/models.js';
import { EVIDENCE, EVIDENCE_FIELDS, EVIDENCE_VERSION, evidenceById } from '../../features/predict/data/evidence.js';
import { METRIC_FIELDS } from '../../features/predict/services/measurement.js';
import { experimentalEnabled } from '../../features/predict/services/eligibility.js';
import { RPE_SCALE } from '../../features/predict/data/rpeScale.js';
import { agreement } from '../../features/validation/stats.js';
import { NORRIS, PONTIUS, lre } from '../../features/predict/__tests__/reference/nist-strd.js';
import { syntheticRecords } from './synthetic.mjs';
import { scienceDocument, SCIENCE_DOC } from './science-doc.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(process.env.VALIDATION_DIR || join(ROOT, 'validation-data'), 'predict');
const args = process.argv.slice(2), cmd = args.shift();
const opt = (name, def = null) => { const i = args.indexOf(`--${name}`); if (i < 0) return def; const v = args[i + 1]; return v && !v.startsWith('--') ? v : true; };
const has = (name) => args.includes(`--${name}`);
const fail = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1); };
const readJson = async (f, def = null) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return def; } };
const writeJson = async (f, v) => { await mkdir(dirname(f), { recursive: true }); await writeFile(f, JSON.stringify(v, null, 2)); return f; };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const fmt = (x, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const pct = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(0)}%` : '—');
const rel = (f) => f.replace(ROOT, '.').replace(/\\/g, '/');

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// ── Data ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** The dataset: --synthetic, --input <file>, or the last `predict:sync`. → { sets, measuredMaxima, predictions, source, synthetic } */
async function dataset() {
  if (has('synthetic')) {
    const { records } = syntheticRecords({ seed: +(opt('seed', 1)) || 1 });
    return { sets: records.map((r) => adaptSet(r)), measuredMaxima: [], predictions: [], source: 'synthetic simulation (scripts/predict/synthetic.mjs)', synthetic: true };
  }
  const file = opt('input') && opt('input') !== true ? resolve(opt('input')) : join(OUT, 'dataset.json');
  const d = await readJson(file);
  if (!d) fail(`No dataset at ${rel(file)}. Run npm run predict:sync first, or pass -- --input <file> or -- --synthetic.`);
  return { sets: (d.records || []).map((r) => adaptSet(r)), measuredMaxima: d.measuredMaxima || [], predictions: d.predictions || [], source: d.source || rel(file), synthetic: d.synthetic === true };
}

async function sync() {
  loadEnv(join(ROOT, '.env.validation'));
  const src = readFileSync(join(ROOT, 'js/auth.js'), 'utf8');
  const url = process.env.SUPABASE_URL || /url:\s*'([^']+)'/.exec(src)?.[1], anonKey = process.env.SUPABASE_ANON_KEY || /anonKey:\s*'([^']+)'/.exec(src)?.[1];
  if (!url || !anonKey) fail('No Supabase URL or key: set SUPABASE_URL and SUPABASE_ANON_KEY in .env.validation.');
  const cache = resolve(process.env.VALIDATION_DIR || join(ROOT, 'validation-data'), '.session.json');
  let session = await readJson(cache);
  const save = async (s) => { await writeJson(cache, s); try { chmodSync(cache, 0o600); } catch {} };
  if (!session?.refresh_token || session.url !== url) {
    const email = process.env.VALIDATION_EMAIL, password = process.env.VALIDATION_PASSWORD;
    if (!email || !password) fail('Not signed in: put VALIDATION_EMAIL and VALIDATION_PASSWORD (your own Arete account) in .env.validation.');
    try { session = { ...(await signInPassword({ url, anonKey, email, password })), url }; } catch (e) { fail(`Sign-in failed (${e.message}). Check the password in .env.validation.`); }
    await save(session);
  }
  const c = createLabClient({ url, anonKey, session, onSession: (s) => save({ ...s, url }) });
  const uid = c.session?.user?.id;
  if (!uid) fail('The saved sign-in has no user: delete validation-data/.session.json and run again.');
  const rows = await c.select('user_data', { user_id: `eq.${uid}` }, { columns: 'data,updated_at' });
  if (!rows.length) fail('Your account has no synced app data yet.');
  const d = predictionDataset(storageFromRow(rows[0].data), { userId: uid });
  const file = await writeJson(join(OUT, 'dataset.json'), { version: 1, source: 'own account (user_data, row-level security)', pulledAt: new Date().toISOString(), accountUpdatedAt: rows[0].updated_at,
    records: d.records, measuredMaxima: d.measuredMaxima, predictions: d.predictions });
  console.log(`\nPulled ${d.records.length} set records, ${d.measuredMaxima.length} tested maxima and ${d.predictions.length} logged predictions → ${rel(file)}`);
  console.log('Only Predict’s inputs are kept (the rest of the account’s data is not written). validation-data/ is never committed.\n');
}

// ── validate ─────────────────────────────────────────────────────────────────────────────────────────────────
async function validate() {
  const d = await dataset();
  const ledgerFile = join(OUT, d.synthetic ? 'final-ledger.synthetic.json' : 'final-ledger.json');
  const { report, ledger } = validationReport({ ...d, ledger: (await readJson(ledgerFile)) || [] });
  await writeJson(ledgerFile, ledger);
  const file = await writeJson(join(OUT, 'reports', `validate-${stamp()}${d.synthetic ? '-synthetic' : ''}.json`), report);
  const ev = report.evaluations, ds = report.dataset;
  console.log(`\nARETE Predict validation ${VALIDATION_VERSION} — ${ds.source}`);
  if (report.warning) console.log(`  ${report.warning}`);
  console.log(`  ${ds.sets} sets, ${ds.sessions} sessions, ${ds.setups} setups, ${ds.measuredMaxima} logged maxima, ${ds.loggedPredictions} logged predictions`);
  const c = report.coverage;
  console.log(`\nCoverage: calibration sets used ${c.loadVelocity.used}/${c.loadVelocity.labelled} · confirmed failure sets used ${c.repetitions.used}/${c.repetitions.confirmedFailureSets} · sets eligible for speed comparisons ${c.speedComparisons.eligible}/${c.sets}`);
  const m = ev.e1rm.metrics;
  console.log(`\ne1RM vs measured 1RM: ${ev.e1rm.rows.length} tests${ev.e1rm.rows.length ? ` · MAPE ${fmt(m.mape, 1)}% · bias ${fmt(m.biasPct, 1)}% · interval coverage ${pct(m.coverage)} (provisional target ${ev.e1rm.provisionalTarget.mape}%)` : ''}${ev.e1rm.unavailable.length ? ` · ${ev.e1rm.unavailable.length} without a prediction` : ''}`);
  const p = ev.loadVelocityProfiles.metrics;
  console.log(`Profiles on the next calibration session: ${p.n || 0} sets${p.n ? ` · MAE ${fmt(p.mae)} m/s · bias ${fmt(p.bias)} · coverage ${pct(p.coverage)}` : ''}`);
  const r = ev.replayedPrescriptions.metrics;
  const cf = ev.replayedPrescriptions.conformal;
  console.log(`Replayed load prescriptions: ${r.n || 0} sets${r.n ? ` · MAE ${fmt(r.mae)} m/s · bias ${fmt(r.bias)} · coverage ${pct(r.coverage)}${cf?.available ? ` (intervals need ${cf.factor.toFixed(2)}× their width)` : ''}` : ''} (${ev.replayedPrescriptions.outsideRange} outside the calibrated range)`);
  console.log(`Logged target loads: ${ev.targetLoads.rows.length} matched, ${ev.targetLoads.unmatched.length} unmatched`);
  for (const e of ev.repetitions.entries) {
    const f = e.rir.final?.overall, t = e.rtf.final?.overall;
    console.log(`RIR (${e.rir.modelId}, ${e.endpoint}): ${e.sessions} sessions${f ? ` · final MAE ${fmt(f.mae, 2)} · overestimates ${pct(f.overestimates)} · within 1 ${pct(f.withinOne)} · coverage ${pct(f.coverage)}` : ''} · ${e.rir.gate}${e.finalLook && !e.finalLook.independent ? ' · NOT INDEPENDENT' : ''}`);
    if (t) console.log(`RTF (first repetition): final MAE ${fmt(t.mae, 2)} · overestimates ${pct(t.overestimates)} · ${e.rtf.gate}`);
  }
  const rd = ev.readiness;
  console.log(`Readiness: ${rd.groups.length} setup/load series · within the band ${pct(rd.withinBand)} of judged sessions · trend flagged in ${rd.groups.filter((g) => g.trend?.flagged).length}`);
  console.log(`Recovery: ${ev.recovery.observations} observations collected (rest duration not predicted)`);
  console.log('\nRelease review (nothing is released automatically):');
  for (const x of report.release) console.log(`  ${x.modelId.padEnd(26)} ${x.decision.padEnd(20)} ${x.nextStep || ''}`);
  console.log(`\nReport → ${rel(file)}\n`);
}

// ── compare-models ───────────────────────────────────────────────────────────────────────────────────────────
async function compareModels() {
  const d = await dataset();
  console.log(`\nModel comparison on selection data only — ${d.source}${d.synthetic ? ' (SYNTHETIC: pipeline check, not evidence)' : ''}`);
  const reps = repetitionModels(d.sets);
  const out = { tool: 'arete-predict-compare', generatedAt: new Date().toISOString(), synthetic: d.synthetic, repetitions: [], profiles: null, against: null };
  for (const e of reps.models) {
    console.log(`\n${JSON.parse(e.key)[1]} (${e.endpoint} failure, ${e.sessions} sessions): selection-session MAE by candidate`);
    const rows = Object.entries(e.evaluation).map(([name, ev]) => ({ name, n: ev.selection?.overall?.n ?? 0, mae: ev.selection?.overall?.mae ?? null, overestimates: ev.selection?.overall?.overestimates ?? null }));
    for (const r of rows) console.log(`  ${r.name.padEnd(16)} n=${String(r.n).padEnd(4)} MAE ${fmt(r.mae, 2)}  overestimates ${pct(r.overestimates)}${r.name === e.selection.rir ? '   ← chosen (rule fixed in advance)' : ''}`);
    console.log(`  Final test: ${e.finalTestSession ?? 'none yet'} — shown only for the chosen model (validate), the rest stay sealed.`);
    out.repetitions.push({ endpoint: e.endpoint, sessions: e.sessions, chosen: e.selection.rir, candidates: rows });
  }
  // Two-point against all calibration loads (spec §12–§13: the literature compares both), walk-forward.
  const full = evaluateProfiles(d.sets);
  const twoPoint = evaluateProfiles(d.sets.filter((s) => {
    if (s.calibration?.protocol !== 'load-velocity') return true;
    const same = d.sets.filter((o) => o.calibration?.protocol === 'load-velocity' && o.sessionId === s.sessionId && o.exercise.registryId === s.exercise.registryId);
    const loads = same.map((o) => o.loadKg).filter(Number.isFinite);
    return s.loadKg === Math.min(...loads) || s.loadKg === Math.max(...loads);
  }), { requireIntervals: false });
  console.log('\nLoad–velocity profile on the next calibration session (walk-forward):');
  console.log(`  all calibration loads   n=${full.metrics.n || 0} MAE ${fmt(full.metrics.mae)} m/s  bias ${fmt(full.metrics.bias)}  coverage ${pct(full.metrics.coverage)}`);
  console.log(`  two loads (min and max) n=${twoPoint.metrics.n || 0} MAE ${fmt(twoPoint.metrics.mae)} m/s  (a two-point line has no interval: coverage not available)`);
  out.profiles = { all: full.metrics, twoPoint: twoPoint.metrics };
  if (opt('against') && opt('against') !== true) {
    const old = await readJson(resolve(opt('against')));
    if (!old) fail(`Cannot read ${opt('against')}`);
    const now = validationReport({ ...d }).report;
    const pick = (r) => ({ e1rmMape: r.evaluations.e1rm.metrics.mape ?? null, profileMae: r.evaluations.loadVelocityProfiles.metrics.mae ?? null,
      replayMae: r.evaluations.replayedPrescriptions.metrics.mae ?? null, rirFinalMae: r.evaluations.repetitions.entries.map((e) => e.rir.final?.overall?.mae ?? null) });
    out.against = { previous: { version: old.version, generatedAt: old.generatedAt, ...pick(old) }, current: { version: now.version, ...pick(now) } };
    console.log(`\nAgainst ${old.version} (${old.generatedAt}):`, JSON.stringify(out.against, null, 1));
  }
  const file = await writeJson(join(OUT, 'reports', `compare-${stamp()}${d.synthetic ? '-synthetic' : ''}.json`), out);
  console.log(`\nReport → ${rel(file)}\n`);
}

// ── benchmark ────────────────────────────────────────────────────────────────────────────────────────────────
function nistRow(name, d) {
  const fit = polyFit(d.data.map(([, x]) => x), d.data.map(([y]) => y), d.degree);
  const coef = d.degree === 1 ? [fit.coefficients.a, fit.coefficients.b] : [fit.coefficients.a, fit.coefficients.b, fit.coefficients.c];
  return { dataset: name, source: d.source, coefficientLre: coef.map((b, i) => +lre(b, d.certified.b[i]).toFixed(2)), residualSdLre: +lre(fit.s, d.certified.residualSd).toFixed(2), r2Lre: +lre(fit.r2, d.certified.r2).toFixed(2) };
}

/** Cases and the JavaScript results for the Python reference (scripts/predict/python/test_parity.py). */
export function parityCases() {
  const lineData = [
    ['norris', NORRIS.data.map(([, x]) => x), NORRIS.data.map(([y]) => y)],
    ['calibration-4', [40, 60, 80, 100], [1.22, 0.98, 0.78, 0.62]],
    ['calibration-3', [50, 80, 110], [1.05, 0.74, 0.46]],
    ['outlier-8', [30, 40, 50, 60, 70, 80, 90, 100], [1.313, 1.179, 1.104, 1.018, 0.889, 0.794, 0.722, 0.733 + 0.15]],
  ];
  const lines = lineData.map(([name, xs, ys]) => {
    const f = polyFit(xs, ys, 1), xq = [Math.min(...xs), (Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...xs) * 1.1];
    const o = outlierTest(f, xs, ys);
    return { name, degree: 1, xs, ys, level: 0.95, xq, js: { coef: [f.coefficients.a, f.coefficients.b], s: f.s, r2: f.r2,
      pi: xq.map((x) => { const p = f.predictionInterval(x, 0.95); return [p.lower, p.upper]; }), ci: xq.map((x) => { const p = f.meanInterval(x, 0.95); return [p.lower, p.upper]; }),
      outliers: o ? { alpha: o.alpha, critical: o.critical, t: o.rows.map((r) => r.t), flagged: o.rows.map((r) => r.flagged) } : null } };
  });
  const quadData = [
    ['pontius', PONTIUS.data.map(([, x]) => x), PONTIUS.data.map(([y]) => y)],
    ['rir-velocity', [0.25, 0.31, 0.37, 0.43, 0.49, 0.55, 0.27, 0.33, 0.39, 0.45, 0.3, 0.36, 0.42], [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 0, 1, 3]],
  ];
  const quadratics = quadData.map(([name, xs, ys]) => {
    const f = polyFit(xs, ys, 2), xq = [Math.min(...xs), (Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...xs)];
    return { name, degree: 2, xs, ys, level: 0.95, xq, js: { coef: [f.coefficients.a, f.coefficients.b, f.coefficients.c], s: f.s, r2: f.r2,
      pi: xq.map((x) => { const p = f.predictionInterval(x, 0.95); return [p.lower, p.upper]; }) } };
  });
  const t = { quantiles: [], cdf: [] };
  for (const df of [1, 2, 3, 5, 8, 17, 30, 120]) for (const p of [0.6, 0.9, 0.975, 0.995, 0.9995]) t.quantiles.push({ p, df, js: tQuantile(p, df) });
  for (const df of [1, 4, 11, 40]) for (const x of [-3.2, -0.7, 0, 0.4, 2.1, 6.5]) t.cdf.push({ t: x, df, js: tCdf(x, df) });
  const fieller = [];
  for (const ln of lines.filter((l) => l.name.startsWith('calibration') || l.name === 'outlier-8')) {
    const f = polyFit(ln.xs, ln.ys, 1);
    for (const y0 of [0.3, 0.7, 1.0]) for (const m of [0, 1]) {
      const r = inversePrediction(f, y0, { level: 0.95, m });
      fieller.push({ line: ln.name, y0, m, level: 0.95, js: r });
    }
  }
  const series = [[0.81, 0.79, 0.8, 0.82, 0.8, 0.79], [0.7, 0.72, 0.74, 0.761, 0.779, 0.8], [1.02, 0.97, 1.05, 0.99, 1.01]];
  const reliability = series.map((values) => {
    const b = readinessBaseline(values.map((value) => ({ value })));
    const d = values.slice(1).map((v, i) => v - values[i]), k = d.length, m = d.reduce((s, x) => s + x, 0) / k;
    const s = Math.sqrt(d.reduce((a, x) => a + (x - m) ** 2, 0) / (k - 1)), tt = m / (s / Math.sqrt(k));
    return { values, js: { te: b.typicalError, sdc95: b.sdc95, trendP: 2 * (1 - tCdf(Math.abs(tt), k - 1)) } };
  });
  const rows = [[3.2, 3, 2, 4], [1.1, 2, 0, 3], [0.4, 0, -1, 1], [5.6, 4, 4.5, 7], [2.2, 2, null, null], [6.1, 7, 5, 6.5], [0, 1, -1, 2]].map(([predicted, actual, lower, upper]) => ({ predicted, actual, lower, upper }));
  const metrics = [{ rows, js: errorMetrics(rows) }];
  const pairs = rows.map((r) => ({ predicted: r.predicted, actual: r.actual }));
  const ag = agreement(pairs.map((p) => ({ arete: p.predicted, ref: p.actual })));
  return { tool: 'arete-predict-parity', version: VALIDATION_VERSION, lines, quadratics, t, fieller, reliability, metrics, agreement: [{ rows: pairs, js: { bias: ag.bias, sd: ag.sd, loa: ag.loa } }] };
}

function pythonParity(file) {
  const py = join(ROOT, 'scripts/predict/python/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (!existsSync(py)) return { status: 'not-run', reason: 'No Python reference environment: see scripts/predict/python/README.md (python -m venv scripts/predict/python/.venv; pip install -r requirements.txt).' };
  const r = spawnSync(py, ['-I', '-m', 'pytest', join(ROOT, 'scripts/predict/python'), '-q', '-p', 'no:cacheprovider'], { env: { ...process.env, PREDICT_PARITY_FILE: file }, encoding: 'utf8' });
  const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split(/\r?\n/).slice(-15).join('\n');
  return { status: r.status === 0 ? 'passed' : 'failed', exitCode: r.status, output: tail };
}

async function benchmark() {
  const out = { tool: 'arete-predict-benchmark', version: VALIDATION_VERSION, generatedAt: new Date().toISOString(), nist: [], closedForm: [], timing: {}, parity: null };
  out.nist = [nistRow('Norris', NORRIS), nistRow('Pontius', PONTIUS)];
  console.log('\nNIST StRD certified regressions (LRE ≈ correct significant digits; 15 = exact to double precision):');
  for (const r of out.nist) console.log(`  ${r.dataset.padEnd(8)} coefficients ${r.coefficientLre.join(' / ')} · residual SD ${r.residualSdLre} · R² ${r.r2Lre}`);
  // Closed forms independent of the incomplete beta function.
  const checks = [
    ['t quantile df=1 (Cauchy: tan(π(p − ½)))', tQuantile(0.975, 1), Math.tan(Math.PI * 0.475)],
    ['t quantile df=2 ((2p − 1)·√(2 / (4p(1 − p))))', tQuantile(0.975, 2), (2 * 0.975 - 1) * Math.sqrt(2 / (4 * 0.975 * 0.025))],
    ['t CDF df=1 (½ + atan(t)/π)', tCdf(1.7, 1), 0.5 + Math.atan(1.7) / Math.PI],
  ];
  out.closedForm = checks.map(([name, got, want]) => ({ name, got, want, lre: +lre(got, want).toFixed(2) }));
  console.log('\nClosed-form checks:');
  for (const c of out.closedForm) console.log(`  ${c.name.padEnd(50)} LRE ${c.lre}`);
  // Timing on the synthetic person (pipeline speed only).
  const { records } = syntheticRecords({ seed: 1 });
  const sets = records.map((r) => adaptSet(r));
  let t0 = performance.now(); for (let i = 0; i < 20000; i++) polyFit([40, 60, 80, 100, 120], [1.13, 0.92, 0.71, 0.5, 0.29 + (i % 7) * 1e-4], 1);
  out.timing.polyFitPerSecond = Math.round(20000 / ((performance.now() - t0) / 1000));
  t0 = performance.now(); const runs = 5; for (let i = 0; i < runs; i++) validationReport({ sets, synthetic: true });
  out.timing.fullValidationMs = +((performance.now() - t0) / runs).toFixed(1);
  out.timing.sets = sets.length;
  console.log(`\nTiming: ${out.timing.polyFitPerSecond.toLocaleString()} straight-line fits per second · full validation of ${sets.length} synthetic sets in ${out.timing.fullValidationMs} ms`);
  const parityFile = await writeJson(join(OUT, 'parity', 'js-results.json'), parityCases());
  out.parity = pythonParity(parityFile);
  console.log(`\nJavaScript ↔ Python reference parity: ${out.parity.status}${out.parity.reason ? ` — ${out.parity.reason}` : ''}`);
  if (out.parity.output) console.log(out.parity.output.split('\n').map((l) => `  ${l}`).join('\n'));
  const file = await writeJson(join(OUT, 'reports', `benchmark-${stamp()}.json`), out);
  console.log(`\nReport → ${rel(file)}\n`);
  const nistOk = out.nist.every((r) => [...r.coefficientLre, r.residualSdLre, r.r2Lre].every((x) => x >= 10)), closedOk = out.closedForm.every((c) => c.lre >= 12);
  if (!nistOk || !closedOk || out.parity.status === 'failed') process.exit(1);
}

// ── exercise-support ─────────────────────────────────────────────────────────────────────────────────────────
async function exerciseSupport() {
  const matrix = supportMatrix(), summary = supportSummary(matrix);
  const short = { unsupported: '·', 'research-candidate': 'R', 'personal-calibration-required': 'P', 'experimental-personal': 'X', 'independently-evaluated': 'I', 'release-eligible': '✓' };
  console.log(`\nARETE Predict exercise support matrix ${SUPPORT_VERSION} — ${matrix.length} exercise setups`);
  console.log('States: ✓ release-eligible (calculated analytics) · P personal calibration required · R research candidate · · unsupported\n');
  const types = PREDICTION_TYPES.map((t) => t.id);
  console.log(`${'Exercise'.padEnd(34)}${'Quantity'.padEnd(22)}${types.map((t) => t.slice(0, 4).padEnd(5)).join('')}`);
  for (const r of matrix) console.log(`${`${r.name}${r.variantLabel ? ` (${r.variantLabel})` : ''}`.slice(0, 33).padEnd(34)}${String(r.quantity).slice(0, 21).padEnd(22)}${types.map((t) => short[r.types[t].state].padEnd(5)).join('')}`);
  console.log('\nCounts per prediction type:');
  for (const t of types) console.log(`  ${t.padEnd(22)} ${STATES.map((s) => `${short[s]} ${summary[t][s]}`).join('  ')}`);
  console.log(`\nNot in the registry: ${PRIORITY_NOT_IN_REGISTRY.join(' ')}`);
  const file = await writeJson(join(OUT, 'reports', `exercise-support-${stamp()}.json`), { tool: 'arete-predict-exercise-support', version: SUPPORT_VERSION, generatedAt: new Date().toISOString(), summary, matrix });
  console.log(`\nReport → ${rel(file)}\n`);
}

// ── science-audit ────────────────────────────────────────────────────────────────────────────────────────────
/** Spec §60 integrity requirements → the permanent tests that cover them, by exact test title (each must exist and pass). */
export const INTEGRITY_TESTS = [
  ['No unsupported exercise can access a published model', [['foundation.test.js', 'unsupported exercises can never reach a published model'],
    ['engine.test.js', 'the support matrix decides: a lift without exercise-specific evidence never shows an estimate']]],
  ['Wrist-path speed cannot use a barbell vertical velocity model', [['foundation.test.js', 'eligibility: each missing condition is a reason, never a silent default']]],
  ['Mean and peak velocity cannot be interchanged', [['foundation.test.js', 'measurement adapter keeps every definition, never fills a missing value']]],
  ['Mean propulsive velocity is not treated as mean concentric velocity', [['foundation.test.js', 'measurement adapter keeps every definition, never fills a missing value']]],
  ['Unconfirmed failure sets cannot create exact RIR labels', [['repetitions.test.js', 'labels: N − i from confirmed failure sets only; a failed attempt is not a repetition; endpoints never mix']]],
  ['Future repetitions cannot influence earlier live predictions', [['repetitions.test.js', 'live features use only repetitions up to i; later repetitions never change an earlier prediction'],
    ['analytics.test.js', 'future repetitions cannot change an earlier live velocity loss'], ['validation.test.js', 'live inputs drop future repetitions and every outcome; predictions are identical with or without them'],
    ['engine.test.js', 'a set’s predictions use only earlier sessions: same-session labels and later data change nothing']]],
  ['Invalid velocity measurements cannot generate predictions', [['strength.test.js', 'invalid inputs never become plausible-looking strength numbers (spec §59)'],
    ['analytics.test.js', 'velocity loss skips invalid and partial reps, and refuses meaningless sets']]],
  ['Experimental models remain behind appropriate feature flags', [['foundation.test.js', 'model state gate: experimental personal models need the setting; research and unsupported never show'],
    ['engine.test.js', 'with the experimental setting off, estimates stay UNAVAILABLE while calculations show as CALCULATED'],
    ['engine.test.js', 'nothing is PREDICTED today: no estimate model is release-eligible, and decide() never promotes one'],
    ['dashboard.test.js', 'mounting reads storage, keeps the experimental setting off by default, logs estimates once and saves targets']]],
  ['Historical predictions retain their original model version', [['strength.test.js', 'personal models are versioned, never overwritten, and a flagged model needs review (spec §47)'],
    ['store.test.js', 'Historical predictions retain their original model version']]],
  ['User-reported RPE remains separate from estimated RPE', [['repetitions.test.js', 'RPE equivalent: the verified scale, widened to whole repetitions, nothing past 6 RIR, never the user’s RPE']]],
  ['Final-test data cannot influence model fitting', [['validation.test.js', 'final-test data cannot influence model fitting or selection'],
    ['validation.test.js', 'final-test ledger: repeat looks by one model stay independent; a second model spends the test']]],
  ['Unsupported recovery and fatigue predictions remain unavailable', [['foundation.test.js', 'model state gate: experimental personal models need the setting; research and unsupported never show'],
    ['validation.test.js', 'recovery: observations are collected, no prediction is evaluated'], ['engine.test.js', 'rest duration is never predicted; observed recovery is']]],
  ['Least squares matches NIST certified results (spec §59)', [['nist.test.js', 'NIST StRD ${name}: coefficients, standard errors, residual SD and R² match the certified values']]],
];

async function scienceAudit() {
  const checks = [], warnings = [];
  const check = (name, ok, detail = null) => { checks.push({ name, ok: !!ok, detail }); };
  const warn = (name, detail) => warnings.push({ name, detail });
  // Evidence registry.
  const ids = new Set(EVIDENCE.map((e) => e.id));
  check('Evidence ids are unique', ids.size === EVIDENCE.length);
  check('Every evidence record has every registry field', EVIDENCE.every((e) => EVIDENCE_FIELDS.every((f) => f in e)), EVIDENCE.filter((e) => !EVIDENCE_FIELDS.every((f) => f in e)).map((e) => e.id));
  const verified = (e) => ['full-text', 'abstract', 'metadata'].includes(e.verification?.accessed) && typeof e.verification?.methodologyVerified === 'boolean' && !!e.verification?.via;
  check('Every evidence record states how it was verified (full text, abstract or metadata; methodology read or not)', EVIDENCE.every(verified), EVIDENCE.filter((e) => !verified(e)).map((e) => e.id));
  check('No record claims a methodology it did not read (an abstract or metadata never counts)', EVIDENCE.every((e) => e.verification?.accessed === 'full-text' || e.verification?.methodologyVerified === false),
    EVIDENCE.filter((e) => e.verification?.accessed !== 'full-text' && e.verification?.methodologyVerified !== false).map((e) => e.id));
  check('No evidence record claims ARETE validation it has not had', EVIDENCE.every((e) => !/validated/i.test(String(e.areteValidation?.status ?? e.areteValidation ?? '')) || /not/i.test(String(e.areteValidation?.status ?? e.areteValidation))));
  // Model registry.
  const missing = MODELS.flatMap((m) => (m.evidence || []).filter((id) => !evidenceById(id)).map((id) => `${m.id} → ${id}`));
  check('Every model cites only registered evidence', !missing.length, missing);
  check('Model ids are unique', new Set(MODELS.map((m) => m.id)).size === MODELS.length);
  check('Published (research-derived) models never reach users', MODELS.filter((m) => m.kind === 'research-derived').every((m) => m.consumer === false && STATES.indexOf(m.status) <= STATES.indexOf('research-candidate')),
    MODELS.filter((m) => m.kind === 'research-derived' && (m.consumer !== false || STATES.indexOf(m.status) > 1)).map((m) => m.id));
  const fullText = (m) => (m.evidence || []).some((id) => evidenceById(id)?.verification?.accessed === 'full-text');
  const reachable = (m) => m.consumer !== false && STATES.indexOf(m.status) > STATES.indexOf('research-candidate');
  const withCoefficients = MODELS.filter((m) => m.coefficients != null);
  check('Published coefficients that can reach users were read in a full text', withCoefficients.filter(reachable).every(fullText), withCoefficients.filter((m) => reachable(m) && !fullText(m)).map((m) => m.id));
  for (const m of withCoefficients.filter((x) => !reachable(x) && !fullText(x))) {
    warn(`${m.id}: coefficients backed only by ${m.evidence.map((id) => `${id} (${evidenceById(id)?.verification?.accessed})`).join(', ')}`, 'research-only and never shown; verify from a full text before any use');
  }
  check('Coefficients appear only with a cited source', MODELS.every((m) => m.coefficients == null || (m.coefficientSource && m.coefficientSource !== 'none' && (m.evidence || []).length)), MODELS.filter((m) => m.coefficients != null && (!m.coefficientSource || m.coefficientSource === 'none')).map((m) => m.id));
  check('Only direct calculations are release-eligible today (no prediction was released without review)', MODELS.filter((m) => m.status === 'release-eligible').every((m) => m.kind === 'direct-calculation'),
    MODELS.filter((m) => m.status === 'release-eligible' && m.kind !== 'direct-calculation').map((m) => m.id));
  check('Individually fitted models stay behind personal calibration', MODELS.filter((m) => m.kind === 'individually-fitted').every((m) => STATES.indexOf(m.status) <= STATES.indexOf('personal-calibration-required')),
    MODELS.filter((m) => m.kind === 'individually-fitted' && STATES.indexOf(m.status) > 2).map((m) => m.id));
  const prohibited = PROHIBITED.map((p) => p.toLowerCase());
  check('No prohibited prediction (spec §62) is a model or prediction type', !MODELS.some((m) => prohibited.includes(m.name.toLowerCase())) && !PREDICTION_TYPES.some((t) => prohibited.includes(t.label.toLowerCase())));
  check('Experimental predictions are off by default', experimentalEnabled({ getItem: () => null }) === false && experimentalEnabled({ getItem: (k) => (k === EXPERIMENTAL_FLAG ? '1' : null) }) === true);
  check('Velocity definitions map to distinct fields (never interchanged)', new Set(Object.values(METRIC_FIELDS)).size === Object.keys(METRIC_FIELDS).length && METRIC_FIELDS['mean-propulsive-velocity'] !== METRIC_FIELDS['mean-concentric-velocity']);
  check('Models consume ARETE’s mean concentric velocity definition', MEASUREMENT.metric === 'mean-concentric-velocity');
  check('RPE scale matches the verified table (RPE 10 = 0 RIR … 7 = 3 RIR; 5–6 = 4–6 RIR)', JSON.stringify(RPE_SCALE.slice(0, 5).map((r) => [r.rpe, r.rir])) === JSON.stringify([[[10, 10], [0, 0]], [[9, 9], [1, 1]], [[8, 8], [2, 2]], [[7, 7], [3, 3]], [[5, 6], [4, 6]]]), RPE_SCALE.slice(0, 5));
  // Support matrix.
  const matrix = supportMatrix();
  const anatomicalLeak = matrix.filter((r) => r.quantity !== 'vertical-bar-velocity' && ['e1rm', 'rir', 'repetition-capacity', 'target-load'].some((t) => STATES.indexOf(r.types[t].state) > STATES.indexOf('research-candidate')));
  check('Body-point and path speeds never reach a strength or RIR model (spec §44)', !anatomicalLeak.length, anatomicalLeak.map((r) => r.id));
  const withoutEvidence = matrix.filter((r) => Object.values(r.types).some((c) => STATES.indexOf(c.state) >= STATES.indexOf('personal-calibration-required') && !c.evidence.length));
  check('Every state above research candidate cites evidence', !withoutEvidence.length, withoutEvidence.map((r) => r.id));
  // Integrity tests exist and pass.
  const testDir = join(ROOT, 'features/predict/__tests__');
  const titled = (file, title) => { try { return readFileSync(join(testDir, file), 'utf8').includes(title); } catch { return false; } };
  let doc = ''; try { doc = readFileSync(join(ROOT, SCIENCE_DOC), 'utf8').replace(/\r\n/g, '\n'); } catch {}
  check(`${SCIENCE_DOC} matches the evidence and model registries`, doc === scienceDocument(), doc ? 'out of date: npm run predict:science-doc' : 'missing');
  const missingTests = INTEGRITY_TESTS.filter(([, tests]) => !tests.length || tests.some(([file, title]) => !titled(file, title)));
  check('Every spec §60 integrity requirement has a permanent test', !missingTests.length, missingTests.map(([name]) => name));
  const files = [...new Set(INTEGRITY_TESTS.flatMap(([, tests]) => tests.map(([f]) => f)))];
  const run = spawnSync(process.execPath, ['--test', ...files.map((f) => join(testDir, f))], { encoding: 'utf8' });
  const counts = Object.fromEntries([...(run.stdout || '').matchAll(/^ℹ (tests|pass|fail) (\d+)/gm)].map((m) => [m[1], +m[2]]));
  check('The integrity test suite passes', run.status === 0, counts);
  const failed = checks.filter((c) => !c.ok);
  console.log(`\nARETE Predict science audit — ${checks.length - failed.length}/${checks.length} checks pass, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`);
  for (const c of checks) console.log(`  ${c.ok ? '✔' : '✖'} ${c.name}${!c.ok && c.detail ? ` — ${JSON.stringify(c.detail)}` : c.name.startsWith('The integrity') ? ` (${counts.pass ?? 0}/${counts.tests ?? 0} tests)` : ''}`);
  for (const w of warnings) console.log(`  ⚠ ${w.name} — ${w.detail}`);
  console.log('\nTraceability (spec §60 → tests):');
  for (const [name, tests] of INTEGRITY_TESTS) {
    console.log(`  ${name}`);
    for (const [f, t] of tests) console.log(`      ${f}: ${t}`);
  }
  const file = await writeJson(join(OUT, 'reports', `science-audit-${stamp()}.json`), { tool: 'arete-predict-science-audit', generatedAt: new Date().toISOString(), checks, warnings, integrityTests: INTEGRITY_TESTS, testCounts: counts,
    evidence: EVIDENCE.length, models: MODELS.length, prohibited: PROHIBITED });
  console.log(`\nReport → ${rel(file)}\n`);
  if (failed.length) process.exit(1);
}

// ── registry-sql ─────────────────────────────────────────────────────────────────────────────────────────────
const sqlText = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const sqlJson = (v) => `${sqlText(JSON.stringify(v))}::jsonb`;
const sqlArray = (xs) => (xs?.length ? `array[${xs.map(sqlText).join(', ')}]::text[]` : `'{}'::text[]`);
/** The read-only registry snapshot for supabase/predict.sql's reference tables, generated from the code registries. */
export function registrySql() {
  const lines = [
    '-- ARETE Predict registry snapshot: generated by `npm run predict:registry-sql` from features/predict/data and',
    '-- features/predict/services/support.js. Do not edit by hand; regenerate after a registry change. Run after predict.sql.',
    `-- Evidence ${EVIDENCE.length} records, models ${MODELS.length}, support matrix ${SUPPORT_VERSION}.`,
    '',
  ];
  for (const e of EVIDENCE) {
    lines.push(`insert into public.predict_evidence (id, registry_version, title, year, doi, accessed, methodology_verified, record) values (${[sqlText(e.id), sqlText(EVIDENCE_VERSION), sqlText(e.title), Number.isInteger(e.year) ? e.year : 'null', sqlText(e.doi), sqlText(e.verification.accessed), e.verification.methodologyVerified ? 'true' : 'false', sqlJson(e)].join(', ')})`
      + ' on conflict (id) do update set registry_version = excluded.registry_version, title = excluded.title, year = excluded.year, doi = excluded.doi, accessed = excluded.accessed, methodology_verified = excluded.methodology_verified, record = excluded.record;');
  }
  for (const m of MODELS) {
    lines.push(`insert into public.predict_models (id, version, registry_version, type, kind, status, category, consumer, evidence, record) values (${[sqlText(m.id), sqlText(m.version), sqlText(REGISTRY_VERSION), sqlText(m.type), sqlText(m.kind), sqlText(m.status), sqlText(m.category), m.consumer === false ? 'false' : 'true', sqlArray(m.evidence), sqlJson(m)].join(', ')})`
      + ' on conflict (id, version) do update set registry_version = excluded.registry_version, type = excluded.type, kind = excluded.kind, status = excluded.status, category = excluded.category, consumer = excluded.consumer, evidence = excluded.evidence, record = excluded.record;');
  }
  for (const r of supportMatrix()) for (const [type, c] of Object.entries(r.types)) {
    lines.push(`insert into public.predict_exercise_support (registry_id, variant, support_version, type, quantity, state, models, evidence, why) values (${[sqlText(r.id), sqlText(r.variant ?? ''), sqlText(SUPPORT_VERSION), sqlText(type), sqlText(r.quantity), sqlText(c.state), sqlArray(c.models), sqlArray(c.evidence), sqlText(c.why)].join(', ')})`
      + ' on conflict (registry_id, variant, type, support_version) do update set quantity = excluded.quantity, state = excluded.state, models = excluded.models, evidence = excluded.evidence, why = excluded.why;');
  }
  return `${lines.join('\n')}\n`;
}
/** docs/ARETE_PREDICTION_SCIENCE.md from the registries; --check exits 1 when the file on disk is out of date. */
async function scienceDoc() {
  const file = join(ROOT, SCIENCE_DOC), text = scienceDocument();
  if (args.includes('--check')) {
    let now = ''; try { now = readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); } catch {}
    if (now !== text) { console.error(`${SCIENCE_DOC} is out of date: run npm run predict:science-doc`); process.exitCode = 1; return; }
    console.log(`${SCIENCE_DOC} is up to date`); return;
  }
  await writeFile(file, text);
  console.log(`Wrote ${SCIENCE_DOC}: ${MODELS.length} models, ${EVIDENCE.length} evidence records, ${supportMatrix().length} exercise rows`);
}

async function writeRegistrySql() {
  const file = join(ROOT, 'supabase/predict-registry.sql');
  await writeFile(file, registrySql());
  console.log(`\nRegistry snapshot → ${rel(file)} (run it in the Supabase SQL Editor after predict.sql)\n`);
}

const COMMANDS = { sync, validate, benchmark, 'compare-models': compareModels, 'exercise-support': exerciseSupport, 'science-audit': scienceAudit, 'registry-sql': writeRegistrySql, 'science-doc': scienceDoc };
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!COMMANDS[cmd]) fail(`Unknown command "${cmd ?? ''}". Commands: ${Object.keys(COMMANDS).join(', ')}.`);
  await COMMANDS[cmd]();
}
