// npm run validation:360 [-- --quick] [--out <dir>] [--lifts=curl,row]
// The 360° validation suite (ARETE_360_Velocity_Validation.md): every exercise setup in the tracking registry ×
// camera yaw × condition, with separate target-identification, rep-detection, velocity and repeatability
// outcomes, each labelled by its evidence. Nothing in production tracking is changed or tuned here.
//   Evidence: software-sim (made-up lifter through the real lift session: sim.mjs; plate: plate.mjs),
//   software-stress (stress-reps.mjs), real-video (cached landmarks of real clips vs by-eye rep times:
//   evaluate-trackers.mjs; rep/identification only, no velocity truth), physical (Vitruve calibration sets:
//   reported, never a PASS without held-out, quantity-matched reference data).
// Writes <out>/matrix.csv, matrix.json, cells.json, run-log.txt, then REPORT.md (report.mjs).
// Criteria and grids: config.json (predeclared). --quick: a small grid for checking the runner itself.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGISTRY, REGISTRY_VERSION } from '../../features/velocity/data/trackingRegistry.js';
import { coverageRows } from '../../features/velocity/services/trackingCoverage.js';
import { agreement, detection } from '../../features/validation/stats.js';
import { LIFTS } from '../../features/standard/services/liftTrackers.js';
import { plateSet, plateOffAxis } from './plate.mjs';
import { writeReport } from './report.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const outAt = args.indexOf('--out'), OUT = resolve(root, outAt >= 0 ? args[outAt + 1] : QUICK ? 'validation-data/360-quick' : 'docs/validation-360');
const onlyLifts = (args.find((a) => a.startsWith('--lifts=')) || '').slice(8).split(',').filter(Boolean);
const cfgText = await readFile(join(here, 'config.json'), 'utf8'), cfg = JSON.parse(cfgText), C = cfg.criteria;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const started = new Date();
const log = [];
const say = (s) => { log.push(s); console.log(s); };

// ── 1. Inventory: every exercise and variant setup, and the tracker its camera plan uses ──
const EX_LIFT = { lateral: 'lateralRaise', lateralWrist: 'lateralRaiseWrist', pullup: 'pullUp' };
const PLATE = new Set(['bench', 'squat', 'deadlift']);
const QUANTITY = {
  plate: 'Bar vertical velocity at the plate centre (m/s)',
  wrist: 'Wrist path speed along its measured direction (m/s)', wristMid: 'Mid-wrist path speed (m/s)', elbow: 'Elbow path speed (m/s)',
  shoulder: 'Shoulder travel speed (m/s)', shoulderMid: 'Mid-shoulder travel speed (m/s)', shoulders: 'Shoulder travel speed (m/s)',
  hipMid: 'Hip travel speed (m/s)', hips: 'Hip travel speed (m/s)', knee: 'Knee path speed (m/s)', ankle: 'Ankle path speed (m/s)', heel: 'Heel rise speed (m/s)',
};
// How the speed is formed from the tracker's reading (liftTrackers.js): an angle or a ratio × a body segment
// from the lifter's height. Shown as the assumption behind each software result.
const formOf = (lift) => { const d = LIFTS[lift]; if (!d) return ''; const per = d.per === Math.PI / 180 ? 'joint angle (rad)' : d.travel ? 'travel in body lengths' : 'position in % of a body length';
  return `${per} × ${d.unit} × height (${d.end}; plane ${d.plane})`; };
const setups = coverageRows(REGISTRY.map((e) => e.name)).map((r) => {
  const tracker = r.ex ? (PLATE.has(r.ex) ? 'plate' : EX_LIFT[r.ex] || r.ex) : null;
  const def = tracker && LIFTS[tracker];
  const reg = REGISTRY.find((e) => e.id === r.id) || {};
  const sideRule = r.mode === 'unilateral' ? 'One side, chosen by the lifter (or the side seen best)' : r.mode === 'independent' ? 'Each side followed on its own; a rep per side' : r.mode === 'linked' ? 'Both sides as one (their mean)' : r.mode === 'equipment' ? 'The plate nearer the phone' : r.mode || '–';
  return { key: `${r.id}${r.variant ? '/' + r.variant : ''}`, name: r.name, variant: r.variantLabel || null, group: r.group, mode: r.mode, status: r.status, why: r.why || '',
    target: r.target, measured: r.measured, quantity: QUANTITY[r.measured] || r.quantity || '–', registryQuantity: r.quantity || null, tracker: tracker && (tracker === 'plate' || def) ? tracker : null,
    plane: tracker === 'plate' ? 'sagittal (plate face to the phone)' : def?.plane || null, sideRule, form: tracker === 'plate' ? 'plate outline → 3D centre (plate diameter for scale)' : formOf(tracker), note: reg.note || '' };
});
const lifts = [...new Set(setups.filter((s) => s.tracker && s.tracker !== 'plate').map((s) => s.tracker))].filter((l) => !onlyLifts.length || onlyLifts.includes(l)).filter((l) => !QUICK || cfg.quick.lifts.includes(l)).sort();
say(`ARETE 360° validation · registry ${REGISTRY_VERSION} · ${setups.length} setups · ${lifts.length} body trackers + plate · ${QUICK ? 'QUICK grid' : 'full grid'}`);

// ── 2. Harness jobs, in parallel ──
const G = QUICK ? { ...cfg.grid, ...cfg.quick, boundaryYaws: {} } : cfg.grid;
const tmp = await mkdtemp(join(tmpdir(), 'arete-360-'));
const jobs = [];
const yawsFor = (lift) => [...new Set([...G.yaws, ...((G.boundaryYaws || {})[LIFTS[lift].plane] || [])])].sort((a, b) => a - b);
for (const lift of lifts) {
  jobs.push({ id: `sim:${lift}:base`, file: join(tmp, `sim-${lift}-base.json`), argv: ['scripts/velocity-angles.mjs', lift, `--yaws=${yawsFor(lift)}`, `--pitches=${G.pitches}`, `--dists=${G.dists}`, `--seeds=${G.seeds}`, `--depth=${G.depth}`] });
  for (const [cond, flags] of Object.entries(QUICK ? { mirror: ['--mirror'] } : cfg.secondary.conditions))
    jobs.push({ id: `sim:${lift}:${cond}`, file: join(tmp, `sim-${lift}-${cond}.json`), argv: ['scripts/velocity-angles.mjs', lift, `--yaws=${G.yaws}`, '--pitches=0', '--dists=2.6', `--seeds=${G.seeds}`, `--depth=${G.depth}`, ...flags] });
  jobs.push({ id: `stress:${lift}`, file: join(tmp, `stress-${lift}.json`), argv: ['scripts/stress-reps.mjs', lift, ...(QUICK ? ['--scen=clean,swaps,bystander,far,lost'] : [])] });
}
// Determinism: the same small run twice must give identical output.
const detLift = lifts[0];
for (const k of [1, 2]) jobs.push({ id: `det:${k}`, file: join(tmp, `det-${k}.json`), argv: ['scripts/velocity-angles.mjs', detLift, '--yaws=0,90,135', '--pitches=0', '--dists=2.6', '--seeds=2', `--depth=${G.depth}`] });
jobs.push({ id: 'real', file: join(tmp, 'real.json'), argv: ['scripts/evaluate-trackers.mjs'] });
jobs.push({ id: 'unit:plate', argv: ['--test', 'features/velocity/__tests__/plate3d.test.js', 'features/velocity/__tests__/lab3d.test.js', 'features/velocity/__tests__/geometry3d.test.js', 'features/velocity/__tests__/vision.test.js'] });

function runJob(j) {
  return new Promise((done) => {
    const t0 = Date.now(), argv = j.file ? [...j.argv, `--json=${j.file}`] : j.argv;
    const p = spawn(process.execPath, argv, { cwd: root, env: { ...process.env, NODE_OPTIONS: '' } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => { j.code = code; j.secs = (Date.now() - t0) / 1000; j.out = out; done(j); });
  });
}
const workers = Math.max(1, Math.min(cpus().length - 1, 11));
say(`${jobs.length} harness jobs on ${workers} workers…`);
const queue = [...jobs].sort((a, b) => (a.id.endsWith(':base') ? -1 : 0) - (b.id.endsWith(':base') ? -1 : 0));
let doneN = 0;
await Promise.all(Array.from({ length: workers }, async () => { for (let j; (j = queue.shift());) { await runJob(j); doneN++; if (j.code) say(`  ! ${j.id} exited ${j.code}`); else if (doneN % 10 === 0) console.log(`  ${doneN}/${jobs.length} done`); } }));
const readJob = async (id) => { const j = jobs.find((x) => x.id === id); return j?.file && !j.code ? JSON.parse(await readFile(j.file, 'utf8')) : null; };
for (const j of jobs) log.push(`\n### ${j.id} (exit ${j.code}, ${j.secs.toFixed(1)} s)\n$ node ${j.argv.join(' ')}\n${j.out.trimEnd().split('\n').slice(-40).join('\n')}`);

// ── 3. Scoring ──
const fin = Number.isFinite;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const r3 = (x) => (fin(x) ? Math.round(x * 1000) / 1000 : null);
const wilson = (k, n) => { if (!n) return [null, null]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + z * z / (4 * n * n))) / d; return [r3(c - h), r3(c + h)]; };
const RANK = { FAIL: 3, 'NOT TESTED': 2, UNSUPPORTED: 1, PASS: 0 };
const worst = (xs) => xs.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'PASS');

/** One simulated spot (3 seeds): the four outcomes against the predeclared criteria. */
function simCell(row, truthReps, det) {
  const nTruth = 5 * row.runs.length;
  let counted = 0, matched = 0, idS = [], valid = [], flagged = 0, measured = 0, errsAll = [];
  for (const reps of row.runs) {
    counted += reps.length;
    const seen = new Set();
    for (const r of reps) {
      if (r.truth != null && !seen.has(r.truth)) { seen.add(r.truth); matched++; }
      if (r.targetSeen != null) idS.push(r.targetSeen);
      if (!Number.isFinite(r.mv) || r.truth == null || !Number.isFinite(truthReps[r.truth])) continue;
      measured++;
      const e = r.mv - truthReps[r.truth];
      errsAll.push({ e, ok: r.viewOk });
      if (r.viewOk) valid.push(e); else flagged++;
    }
  }
  const P = counted ? matched / counted : NaN, R = matched / nTruth;
  const id = mean(idS), abs = valid.map(Math.abs), mae = mean(abs), bias = mean(valid), within = abs.length ? abs.filter((x) => x <= 0.1).length / abs.length : NaN;
  const avail = valid.length / nTruth, falseValid = errsAll.filter((x) => x.ok && Math.abs(x.e) > 0.1).length, falseReject = errsAll.filter((x) => !x.ok && Math.abs(x.e) <= C.maeMps).length;
  const out = { n: nTruth, counted, matched, precision: r3(P), recall: r3(R), idShare: r3(id), mae: r3(mae), bias: r3(bias), within010: r3(within), availability: r3(avail), flagged, measured, falseValid, falseReject, setSd: r3(row.sd), view: r3(row.view) };
  out.ident = !idS.length ? ['NOT TESTED', 'no counted reps to judge'] : id >= C.identificationShare ? ['PASS', ''] : ['FAIL', `target landmark hidden in ${Math.round(100 * (1 - id))}% of rep frames`];
  out.reps = P >= C.repPrecision && R >= C.repRecall ? ['PASS', ''] : ['FAIL', `${matched}/${nTruth} reps found, ${counted - matched} extra`];
  if (measured && flagged / measured >= 0.95 && !valid.length) out.vel = ['UNSUPPORTED', 'the view check flags this spot (the page marks speeds as estimates and asks to move)'];
  else if (avail >= C.availability && mae <= C.maeMps && Math.abs(bias) <= C.absBiasMps && within >= C.within010Share) out.vel = ['PASS', ''];
  else {
    const why = [];
    if (!(avail >= C.availability)) why.push(`${Math.round(100 * avail)}% of reps with a valid speed`);
    if (fin(mae) && mae > C.maeMps) why.push(`MAE ${mae.toFixed(3)} m/s`);
    if (fin(bias) && Math.abs(bias) > C.absBiasMps) why.push(`bias ${bias >= 0 ? '+' : ''}${bias.toFixed(3)} m/s`);
    if (falseValid) why.push(`${falseValid} rep(s) off by >0.10 m/s yet not flagged`);
    out.vel = ['FAIL', why.join('; ') || 'no valid speed'];
  }
  out.repeat = det === false ? ['FAIL', 'not deterministic'] : out.vel[0] === 'UNSUPPORTED' ? ['UNSUPPORTED', 'no speed shown from this spot'] : !fin(row.sd) ? ['NOT TESTED', 'one set'] : row.sd <= C.typicalErrorMps ? ['PASS', ''] : ['FAIL', `set-to-set SD ${row.sd.toFixed(3)} m/s`];
  return out;
}

const det = await Promise.all([readJob('det:1'), readJob('det:2')]);
const deterministic = det[0] && det[1] ? JSON.stringify(det[0].lifts) === JSON.stringify(det[1].lifts) : null;
say(`Determinism (${detLift}, same run twice): ${deterministic === null ? 'not run' : deterministic ? 'identical' : 'DIFFERENT'}`);

const cells = {}; // tracker → condition → [cell]
for (const lift of lifts) {
  cells[lift] = {};
  for (const cond of ['base', ...Object.keys(QUICK ? { mirror: 1 } : cfg.secondary.conditions)]) {
    const d = await readJob(`sim:${lift}:${cond}`);
    if (!d) continue;
    const L = d.lifts[0];
    cells[lift][cond] = L.rows.map((row) => ({ yaw: row.yaw, pitch: row.pitch, dist: row.dist, ...simCell(row, L.truthReps, deterministic === false ? false : true) }));
  }
}

// Plate: the live path's reconstruction and gate from every spot (in-process, fast).
const plateYaws = QUICK ? G.yaws : [...new Set([...G.yaws, ...cfg.grid.boundaryYaws.sagittal])].sort((a, b) => a - b);
cells.plate = { base: [] };
for (const dist of G.dists) for (const pitch of G.pitches) for (const yaw of plateYaws) {
  const sets = Array.from({ length: G.seeds }, (_, k) => plateSet({ yaw, pitch, dist, seed: 11 + k }));
  const nTruth = sets.reduce((a, s) => a + s.truthReps, 0), found = sets.reduce((a, s) => a + s.found, 0), extra = sets.reduce((a, s) => a + s.extra, 0);
  const gated = sets.filter((s) => s.gateOk);
  const errs = gated.flatMap((s) => s.reps.filter((x) => x.err != null).map((x) => x.err)), abs = errs.map(Math.abs);
  const setMeans = gated.map((s) => mean(s.reps.filter((x) => x.err != null).map((x) => x.err))).filter(fin);
  const sd = setMeans.length > 1 ? Math.sqrt(setMeans.reduce((a, x) => a + (x - mean(setMeans)) ** 2, 0) / (setMeans.length - 1)) : NaN;
  const P = found + extra ? found / (found + extra) : NaN, R = found / nTruth, mae = mean(abs), bias = mean(errs), within = abs.length ? abs.filter((x) => x <= 0.1).length / abs.length : NaN, avail = errs.length / nTruth;
  const c = { yaw, pitch, dist, offAxis: plateOffAxis(yaw), n: nTruth, counted: found + extra, matched: found, precision: r3(P), recall: r3(R), mae: r3(mae), bias: r3(bias), within010: r3(within), availability: r3(avail), gateOk: gated.length, setSd: r3(sd) };
  c.ident = ['NOT TESTED', 'one plate, nothing else in the picture: plate identity against other plates or objects is not simulated'];
  c.reps = !found && !gated.length ? ['UNSUPPORTED', 'plate edge-on: no outline to follow'] : P >= C.repPrecision && R >= C.repRecall ? ['PASS', ''] : ['FAIL', `${found}/${nTruth} reps found, ${extra} extra`];
  if (!gated.length) c.vel = ['UNSUPPORTED', Math.abs(c.offAxis) >= 89.9 ? 'plate edge-on to the phone: refused (no speed)' : 'the live quality gate refuses this view'];
  else if (avail >= C.availability && mae <= C.maeMps && Math.abs(bias) <= C.absBiasMps && within >= C.within010Share) c.vel = ['PASS', ''];
  else c.vel = ['FAIL', [`${Math.round(100 * avail)}% valid`, fin(mae) ? `MAE ${mae.toFixed(3)}` : '', fin(bias) ? `bias ${bias.toFixed(3)}` : ''].filter(Boolean).join('; ')];
  c.repeat = c.vel[0] === 'UNSUPPORTED' ? ['UNSUPPORTED', 'no speed shown from this spot'] : !fin(sd) ? ['NOT TESTED', 'fewer than 2 gated sets'] : sd <= C.typicalErrorMps ? ['PASS', ''] : ['FAIL', `set-to-set SD ${sd.toFixed(3)} m/s`];
  cells.plate.base.push(c);
}

// Stress (software): per tracker, every trouble scenario.
const stress = {};
for (const lift of lifts) {
  const d = await readJob(`stress:${lift}`);
  for (const r of d?.rows || []) if (r.lift === lift) (stress[lift] ||= []).push({ ...r, status: r.ok === r.runs && !r.wrongSide ? 'PASS' : 'FAIL' });
}

// Real video: cached landmarks of real clips against by-eye rep times; camera spot from views.json (drafted from notes).
const real = await readJob('real');
const realRows = (real?.clips || []).map((c) => ({ ...c, yaw: c.view?.yawFolded ?? null, viewSource: c.view?.source || 'unannotated' }));

// Physical: Vitruve calibration sets saved by calibrate.html and exported to the computer.
let calib = [];
try { calib = JSON.parse(await readFile(join(root, 'test-videos/vbt/arete-records.json'), 'utf8')).calibrationSets || []; } catch {}
const { calibrationPlan } = await import('../../features/velocity/services/calibration.js');
const { vbtExercise } = await import('../../features/velocity/data/vbtExercises.js');
// The registry entry a calibration set's exercise resolves to (by name or alias).
const regName = (n) => { const k = String(n || '').toLowerCase(); return REGISTRY.find((e) => e.name.toLowerCase() === k || (e.aliases || []).includes(k))?.name || n; };
const physical = calib.filter((s) => !s.synthetic).map((s) => {
  const plan = calibrationPlan(vbtExercise(s.exerciseId));
  const pairs = (s.rows || []).filter((r) => fin(r.arete) && fin(r.vitruve) && r.status === 'valid').map((r) => ({ arete: r.arete, ref: r.vitruve }));
  const compatible = s.measured === 'plate' && s.attachment === 'bar';
  return { code: s.code, exerciseId: s.exerciseId, name: regName(plan?.name || s.exercise || s.exerciseId), measured: s.measured, attachment: s.attachment, pulley: s.pulley, camera: s.camera || null,
    compatible, why: compatible ? '' : `${s.measured || '?'} speed against a Vitruve on the ${s.attachment || '?'}${s.pulley ? ` (${s.pulley})` : ''}: different physical quantities; the mapping between them is unvalidated, so these are never pooled with linear bar pairs`,
    pairs, summary: s.summary || null };
});

// ── 4. Matrix: setup × yaw × condition × evidence ──
const rows = [];
const outcome = (st) => ({ status: st[0], reason: st[1] || '' });
const aggregate = (list) => {
  const pick = (k) => { const ss = list.map((c) => c[k][0]); const w = worst(ss); const bad = list.find((c) => c[k][0] === w && c[k][1]); return { status: w, pass: ss.filter((x) => x === 'PASS').length, of: ss.length, reason: bad ? `${bad[k][1]} (worst: pitch ${bad.pitch}°, ${bad.dist} m)` : '' }; };
  const m = (k, f = Math.max) => { const v = list.map((c) => c[k]).filter(fin); return v.length ? r3(f(...v)) : null; };
  return { ident: pick('ident'), reps: pick('reps'), vel: pick('vel'), repeat: pick('repeat'), n: list.reduce((a, c) => a + c.n, 0),
    precisionMin: m('precision', Math.min), recallMin: m('recall', Math.min), idShareMin: m('idShare', Math.min), maeMax: m('mae'), biasMaxAbs: (() => { const v = list.map((c) => c.bias).filter(fin); return v.length ? r3(v.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))) : null; })(),
    availabilityMin: m('availability', Math.min), setSdMax: m('setSd'), falseValid: list.reduce((a, c) => a + (c.falseValid || 0), 0) };
};
const repro = (s, cond, yaw) => (s.tracker === 'plate' ? `node -e "import('./scripts/validation-360/plate.mjs').then(m=>console.log(JSON.stringify(m.plateSet({yaw:${yaw},seed:11}),null,1)))"` : `node scripts/velocity-angles.mjs ${s.tracker} --all --yaws=${yaw} --depth=${G.depth}${cond === 'base' ? ` --pitches=${G.pitches} --dists=${G.dists}` : ' --pitches=0 ' + (cfg.secondary.conditions[cond] || ['--mirror']).join(' ')}`);
for (const s of setups) {
  const base = { setup: s.key, exercise: s.name, variant: s.variant, group: s.group, tracker: s.tracker, quantity: s.quantity, target: s.measured || s.target, sideRule: s.sideRule, plane: s.plane };
  if (s.status !== 'speed' && s.status !== 'reps-only') {
    const st = s.status === 'unsupported' || s.status === 'isometric' ? 'UNSUPPORTED' : 'NOT TESTED';
    const why = s.status === 'isometric' ? 'a hold: time and joint angle, no velocity' : s.status === 'no-camera' ? `no camera setup yet${s.why ? ': ' + s.why : ''}` : s.why || s.status;
    rows.push({ ...base, yaw: '*', condition: '–', evidence: 'none', n: 0, ident: { status: st, reason: why }, reps: { status: st, reason: why }, vel: { status: st, reason: why }, repeat: { status: st, reason: why } });
    continue;
  }
  const tc = s.tracker && cells[s.tracker];
  if (!tc) { rows.push({ ...base, yaw: '*', condition: '–', evidence: 'none', n: 0, ident: outcome(['NOT TESTED', 'tracker not in this run']), reps: outcome(['NOT TESTED', 'tracker not in this run']), vel: outcome(['NOT TESTED', '']), repeat: outcome(['NOT TESTED', '']) }); continue; }
  for (const [cond, list] of Object.entries(tc)) {
    for (const yaw of [...new Set(list.map((c) => c.yaw))]) {
      const a = aggregate(list.filter((c) => c.yaw === yaw));
      if (s.status === 'reps-only') a.vel = { status: 'UNSUPPORTED', pass: 0, of: 0, reason: `reps only: the camera measures ${s.measured}, not the registry's ${s.target}` };
      rows.push({ ...base, yaw, condition: cond === 'base' ? `base (pitch ${G.pitches.join('/')}°, ${G.dists.join('/')} m, depth model ${G.depth})` : cond, evidence: 'software-sim', ...a, repro: repro(s, cond, yaw), cellRef: `${s.tracker}/${cond}/${yaw}` });
    }
  }
  // Real clips for this tracker, by annotated yaw (folded 0–180; side unknown unless a near side is set).
  const clips = realRows.filter((c) => c.lift === s.tracker);
  for (const yaw of [...new Set(clips.map((c) => c.yaw))]) {
    const cs = clips.filter((c) => c.yaw === yaw), d = detection(cs.map((c) => ({ counted: c.hit + c.extra, matched: c.hit, references: c.visible })));
    const sc = cs.reduce((a, c) => a + c.sideChecked, 0), sw = cs.reduce((a, c) => a + c.sideWrong, 0);
    const enough = d.references >= C.minRepsReal;
    const repSt = !enough ? ['NOT TESTED', `insufficient: ${d.matched}/${d.references} reps found, ${d.falseReps} extra, over ${cs.length} clip(s) (needs ${C.minRepsReal}+ labelled reps)`] : d.precision >= C.repPrecision && d.recall >= C.repRecall ? ['PASS', ''] : ['FAIL', `precision ${d.precision.toFixed(3)}, recall ${d.recall.toFixed(3)}`];
    rows.push({ ...base, yaw: yaw ?? 'unannotated', condition: `real clips (${cs.map((c) => c.key).join(', ')}); view ${[...new Set(cs.map((c) => c.viewSource))].join('/')}`, evidence: 'real-video', n: d.references,
      precisionMin: r3(d.precision), recallMin: r3(d.recall), precisionCi: wilson(d.matched, d.counted), recallCi: wilson(d.matched, d.references),
      ident: sc ? outcome(sw ? ['FAIL', `${sw}/${sc} reps put on the wrong side`] : sc >= C.minRepsReal ? ['PASS', ''] : ['NOT TESTED', `insufficient: ${sc} side-checked reps, none wrong`]) : outcome(['NOT TESTED', 'no near/far side annotated for these clips']),
      reps: outcome(repSt), vel: outcome(['NOT TESTED', 'no velocity reference recorded with these clips']), repeat: outcome(['NOT TESTED', 'one recording per condition']), repro: `node scripts/evaluate-trackers.mjs -v ${cs[0].key.split('/')[0]}` });
  }
  // Physical reference sets for this exercise.
  const ps = physical.filter((p) => p.name === s.name && !s.variant);
  if (ps.length) {
    const pairs = ps.flatMap((p) => p.pairs), a = agreement(pairs), compat = ps.every((p) => p.compatible);
    rows.push({ ...base, yaw: ps.some((p) => p.camera?.yaw != null) ? [...new Set(ps.map((p) => p.camera?.yaw ?? '?'))].join('/') : 'unrecorded', condition: `Vitruve sets ${ps.map((p) => p.code).join(', ')}`, evidence: compat ? 'physical' : 'physical (different quantity)', n: a.n,
      maeMax: r3(a.mae), biasMaxAbs: r3(a.bias), loa: a.loa ? a.loa.map(r3) : null,
      ident: outcome(['NOT TESTED', 'not annotated independently']),
      reps: outcome(['NOT TESTED', `development data: ${ps.reduce((x, p) => x + (p.summary?.truePositives || 0), 0)} reps matched by the user while reviewing ARETE's output (not independent)`]),
      vel: outcome(['NOT TESTED', compat ? (a.n >= C.minPairsPhysical ? 'development data only: no held-out partition yet' : `insufficient: ${a.n} pairs (needs ${C.minPairsPhysical}+, held out)`) : ps[0].why]),
      repeat: outcome(['NOT TESTED', 'no repeated synchronized trials']) });
  }
}

// ── 5. Provenance and outputs ──
const git = async (...a) => new Promise((ok) => { const p = spawn('git', a, { cwd: root }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.on('close', () => ok(o.trim())); });
const harness = {};
for (const f of ['scripts/velocity-angles.mjs', 'scripts/stress-reps.mjs', 'scripts/evaluate-trackers.mjs', 'scripts/validation-360/sim.mjs', 'scripts/validation-360/plate.mjs', 'scripts/validation-360/run.mjs', 'scripts/validation-360/report.mjs', 'features/standard/services/liftSession.js', 'features/standard/services/liftTrackers.js', 'features/velocity/services/vision/plate3d.js', 'features/velocity/services/live/plateSession.js'])
  harness[f] = sha(await readFile(join(root, f), 'utf8')).slice(0, 16);
const clipHashes = {};
for (const c of realRows) { try { clipHashes[c.key] = sha(await readFile(join(root, 'test-videos/.poses', c.key + '.json'))).slice(0, 16); } catch {} }
const unitJob = jobs.find((j) => j.id === 'unit:plate');
const unitSummary = (unitJob.out.match(/ℹ (tests|pass|fail) \d+/g) || []).join(', ');
const provenance = {
  generatedAt: started.toISOString(), secs: Math.round((Date.now() - started) / 1000), quick: QUICK, git: { sha: await git('rev-parse', 'HEAD'), dirty: !!(await git('status', '--porcelain')) },
  node: process.version, platform: `${process.platform} ${process.arch}`, configVersion: cfg.version, configSha: sha(cfgText).slice(0, 16), registry: REGISTRY_VERSION,
  harness, clips: clipHashes, viewsFile: 'test-videos/.poses/views.json (drafted from truth notes; unverified unless source "checked")', deterministic, unitTests: { files: unitJob.argv.slice(1), code: unitJob.code, summary: unitSummary },
  physicalSets: physical.map((p) => p.code), grid: G,
};
await mkdir(OUT, { recursive: true });
const matrix = { provenance, criteria: C, setups, rows, stress, physical: physical.map(({ pairs, ...p }) => ({ ...p, n: pairs.length, agreement: agreement(pairs) })), real: realRows };
await writeFile(join(OUT, 'matrix.json'), JSON.stringify(matrix, null, 1));
await writeFile(join(OUT, 'cells.json'), JSON.stringify(cells));
const CSV = ['setup', 'exercise', 'variant', 'group', 'tracker', 'quantity', 'target', 'side_rule', 'plane', 'yaw_deg', 'condition', 'evidence', 'n',
  'ident_status', 'ident_reason', 'id_share_min', 'rep_status', 'rep_reason', 'precision_min', 'recall_min', 'vel_status', 'vel_reason', 'mae_max_mps', 'bias_maxabs_mps', 'availability_min', 'false_valid',
  'repeat_status', 'repeat_reason', 'set_sd_max_mps', 'repro'];
const q = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = [CSV.join(',')].concat(rows.map((r) => [r.setup, r.exercise, r.variant, r.group, r.tracker, r.quantity, r.target, r.sideRule, r.plane, r.yaw, r.condition, r.evidence, r.n,
  r.ident.status, r.ident.reason, r.idShareMin, r.reps.status, r.reps.reason, r.precisionMin, r.recallMin, r.vel.status, r.vel.reason, r.maeMax, r.biasMaxAbs, r.availabilityMin, r.falseValid,
  r.repeat.status, r.repeat.reason, r.setSdMax, r.repro].map(q).join(',')));
await writeFile(join(OUT, 'matrix.csv'), csv.join('\n') + '\n');
await writeFile(join(OUT, 'run-log.txt'), log.join('\n') + '\n');
await writeReport(join(OUT, 'REPORT.md'), matrix, cells);
say(`Wrote ${relative(root, OUT)}/: matrix.csv (${rows.length} rows), matrix.json, cells.json, run-log.txt, REPORT.md · ${provenance.secs} s`);
