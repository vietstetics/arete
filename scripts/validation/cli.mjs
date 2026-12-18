// ARETE Validation Lab: command-line access to the calibration data, for Claude Code and developers.
// Read VALIDATION_README.md first. Every command signs in as the lab developer (.env.validation), so the
// database's rules apply: final-test reference readings can never be downloaded.
//
//   npm run validation:status                       what has been recorded, what's missing
//   npm run validation:sync                         pull rows + pose files into validation-data/, check videos, write manifest.json
//   npm run validation:analyse [-- --partition development|validation|all]   ARETE's live results vs the references
//   npm run validation:replay [-- --mode landmark|video|trace --session S-… --partition …]
//   npm run validation:benchmark [-- --run <id> --partition validation --method auto|<name> --local]
//   npm run validation:compare -- <runA> <runB>
//   npm run validation:regression [-- --run <id>]
//   npm run validation:tune                         method + bias-correction study: fitted on development, judged on validation
//   npm run validation:freeze                       freeze the current algorithm version (before the final test)
//   npm run validation:final -- --confirm           the one-off independent final test (totals only)
import { readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises';
import { createReadStream, existsSync, readFileSync, chmodSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve, join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLabClient, signInPassword } from '../../features/validation/rest.js';
import { gunzipJson } from '../../features/validation/landmarks.js';
import { replayLandmarks, replayTrace, repRowsFor, METHODS, REPLAY_VERSION } from '../../features/validation/replay.js';
import { indexDb, buildPairs, summarise, PAIR_COLUMNS, toCsv } from '../../features/validation/dataset.js';
import { defaultProject, upgradeConfig, progress, sessionCounts, countsTowardPlan, LAB_PARTS, PROJECT_ID, TARGETS, MIN_PAIRS_FOR_VERDICT } from '../../features/validation/protocol.js';
import { agreement } from '../../features/validation/stats.js';
import { algorithmVersion } from '../../features/validation/version.js';
import { BUCKET } from '../../features/validation/upload.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fin = Number.isFinite;
const LIFT_OF = { lateral: 'lateralRaise', tbar: 'row', pullup: 'pullUp' };
/** Default speed method per exercise quantity (what the reference measures). */
const METHOD_FOR_QUANTITY = { 'vertical-resistance-velocity': 'world-vertical', '3d-resistance-speed': 'world-axis', 'landmark-velocity': 'arete-path' };

// ── Settings ─────────────────────────────────────────────────────────────────
function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv(join(ROOT, '.env.validation'));
const DIR = resolve(process.env.VALIDATION_DIR || join(ROOT, 'validation-data'));
function appConfig() {
  // The app's public Supabase URL and publishable key (js/auth.js); env vars override them.
  const src = readFileSync(join(ROOT, 'js/auth.js'), 'utf8');
  return { url: process.env.SUPABASE_URL || /url:\s*'([^']+)'/.exec(src)?.[1], anonKey: process.env.SUPABASE_ANON_KEY || /anonKey:\s*'([^']+)'/.exec(src)?.[1] };
}
const args = process.argv.slice(2);
const cmd = args.shift();
const opt = (name, def = null) => { const i = args.indexOf(`--${name}`); if (i < 0) return def; const v = args[i + 1]; return v && !v.startsWith('--') ? v : true; };
const has = (name) => args.includes(`--${name}`);
const P = (...p) => join(DIR, ...p);
const readJson = async (f, def = null) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return def; } };
const writeJson = async (f, v) => { await mkdir(dirname(f), { recursive: true }); await writeFile(f, JSON.stringify(v, null, 2)); };
const sha256File = (f) => new Promise((ok, bad) => { const h = createHash('sha256'); createReadStream(f).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad); });
const gitCommit = () => { try { const c = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).toString().trim(); const dirty = execFileSync('git', ['status', '--porcelain', '--', 'features', 'js', 'curl-lab.html'], { cwd: ROOT }).toString().trim(); return { commit: c, dirty: !!dirty }; } catch { return { commit: null, dirty: null }; } };
const currentVersion = () => algorithmVersion((f) => readFile(join(ROOT, f), 'utf8'));
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');

async function client() {
  const { url, anonKey } = appConfig();
  if (!url || !anonKey) fail('No Supabase URL or key: set SUPABASE_URL and SUPABASE_ANON_KEY in .env.validation.');
  const cache = P('.session.json');
  let session = await readJson(cache);
  const save = async (s) => { await writeJson(cache, s); try { chmodSync(cache, 0o600); } catch {} };
  if (!session || !session.refresh_token || session.url !== url) {
    const email = process.env.VALIDATION_EMAIL, password = process.env.VALIDATION_PASSWORD;
    if (!email || !password) fail('Not signed in. Put VALIDATION_EMAIL and VALIDATION_PASSWORD (your Arete developer account) in .env.validation — see VALIDATION_README.md.');
    session = { ...(await signInPassword({ url, anonKey, email, password })), url };
    await save(session);
  }
  const c = createLabClient({ url, anonKey, session, onSession: (s) => save({ ...s, url }) });
  let dev;
  try { dev = await c.rpc('val_is_developer'); } catch (e) {
    if (/JWT|401|expired/i.test(e.message)) { await writeJson(cache, {}); fail('The saved sign-in expired: run the command again to sign in afresh.'); }
    if (/val_is_developer|404|Could not find/i.test(e.message)) fail('The lab tables are not in Supabase yet: run supabase/validation.sql in the Supabase SQL Editor (VALIDATION_README.md, step 1).');
    throw e;
  }
  if (dev !== true) fail('This account is not a lab developer: run the last line of supabase/validation.sql with your email.');
  return c;
}
function fail(msg) { console.error(`\n✖ ${msg}\n`); process.exit(1); }

// ── Sync ─────────────────────────────────────────────────────────────────────
const TABLES = { project: 'val_projects', participants: 'val_participants', exercises: 'val_exercises', protocol: 'val_protocol_items', sessions: 'val_sessions', reps: 'val_reps', references: 'val_references', matches: 'val_matches', annotations: 'val_annotations', assets: 'val_assets', algorithms: 'val_algorithm_versions', runs: 'val_benchmark_runs', regression: 'val_regression_cases' };
async function pullRows(c, { live = true } = {}) {
  const db = {};
  for (const [k, t] of Object.entries(TABLES)) db[k] = await c.select(t, k === 'reps' && live ? { source: 'eq.live' } : {});
  db.sealed = await c.rpc('val_sealed_counts');
  db.partitions = Object.fromEntries((await c.rpc('val_session_partitions')).map((x) => [x.session_id, x.partition]));
  return db;
}
async function sync() {
  const c = await client();
  console.log('Pulling the lab tables…');
  const db = await pullRows(c);
  for (const [k, v] of Object.entries(db)) await writeJson(P('db', `${k}.json`), v);
  const assets = new Map(); for (const a of db.assets) assets.set(`${a.session_id}|${a.kind}|${a.location}`, a);
  const sessions = [];
  let fetched = 0, bad = 0;
  for (const s of db.sessions) {
    const files = {};
    for (const kind of ['landmarks', 'trace']) {
      const a = assets.get(`${s.id}|${kind}|storage`); if (!a) continue;
      const local = P(kind === 'landmarks' ? 'landmarks' : 'traces', `${s.id}.json.gz`);
      let ok = existsSync(local) && (await sha256File(local)) === a.sha256;
      if (!ok) {
        const bytes = await c.download(BUCKET, a.path);
        const got = createHash('sha256').update(bytes).digest('hex');
        await mkdir(dirname(local), { recursive: true }); await writeFile(local, bytes);
        ok = got === a.sha256; fetched++; if (!ok) bad++;
      }
      files[kind] = { path: relative(DIR, local).replace(/\\/g, '/'), sha256: a.sha256, bytes: a.bytes, ok };
    }
    const v = assets.get(`${s.id}|video|laptop`);
    if (v) {
      const local = join(DIR, v.path);
      const exists = existsSync(local);
      const ok = exists && (await sha256File(local)) === v.sha256;
      files.video = { path: v.path, sha256: v.sha256, bytes: v.bytes, ok, missing: !exists };
    }
    const live = db.reps.filter((r) => r.session_id === s.id);
    const refs = db.references.filter((r) => r.session_id === s.id);
    const sealed = db.sealed.find((x) => x.session_id === s.id)?.sealed || 0;
    sessions.push({ id: s.id, participant: s.participant_code, exercise: s.exercise_key, condition: s.condition, partition: db.partitions[s.id], status: s.status, typed: (s.camera || {}).source === 'typed', recordedAt: s.recorded_at,
      algorithmVersion: s.algorithm_version, files, live: { reps: live.length, counted: live.filter((r) => r.classification === 'counted').length },
      references: { open: refs.length, sealed, device: refs[0]?.device || (s.reference || {}).device || null, quantity: refs[0]?.quantity || s.quantity } });
  }
  const datasetVersion = 'ds-' + createHash('sha256').update(JSON.stringify(sessions.map((x) => [x.id, x.partition, x.files, x.live, x.references]))).digest('hex').slice(0, 12);
  const manifest = { schema: 'arete-validation-manifest/1', generatedAt: new Date().toISOString(), project: db.project[0]?.id || PROJECT_ID, datasetVersion,
    finalIndependent: db.project[0] ? db.project[0].final_independent : true,
    layout: { db: 'db/<table>.json', landmarks: 'landmarks/<session>.json.gz (arete-landmarks/1)', traces: 'traces/<session>.json.gz', videos: 'videos/<session>.<ext> (sent from the phone over home Wi-Fi)', replays: 'replays/<run>/<session>.json', reports: 'reports/' },
    partitions: Object.fromEntries(['development', 'validation', 'final'].map((p) => [p, sessions.filter((x) => x.partition === p).length])),
    sessions };
  await writeJson(P('manifest.json'), manifest);
  // Sets typed in by hand have no video or pose file; removed sets are kept but not expected to have one.
  const filmed = sessions.filter((x) => !x.typed && x.status !== 'discarded');
  const missingVideos = filmed.filter((x) => x.files.video?.missing).length, noVideo = filmed.filter((x) => !x.files.video).length;
  console.log(`✔ ${sessions.length} sessions (${sessions.filter((x) => x.typed).length} typed in by hand, ${sessions.filter((x) => x.status === 'discarded').length} removed), ${db.reps.length} live reps, ${db.references.length} open reference readings (${db.sealed.reduce((a, x) => a + x.sealed, 0)} sealed).`);
  console.log(`  Files: ${fetched} pose/trace files downloaded${bad ? `, ${bad} FAILED their checksum` : ''}. Videos: ${filmed.length - noVideo - missingVideos} on this laptop, ${missingVideos} listed but missing here, ${noVideo} not sent from the phone yet.`);
  console.log(`  Manifest: ${relative(ROOT, P('manifest.json'))} (dataset ${datasetVersion})`);
  return manifest;
}

async function localDb() {
  const m = await readJson(P('manifest.json'));
  if (!m) fail('No synced data yet: run npm run validation:sync first.');
  const db = {};
  for (const k of Object.keys(TABLES)) db[k] = await readJson(P('db', `${k}.json`), []);
  db.sealed = await readJson(P('db', 'sealed.json'), []); db.partitions = await readJson(P('db', 'partitions.json'), {});
  return { manifest: m, db };
}
const projectOf = (db) => upgradeConfig({ ...defaultProject(), ...(db.project[0]?.config || {}) });
const pickSessions = (db, manifest, { partition = 'development,validation', session = null, exercise = null } = {}) => {
  const parts = partition === 'all' ? ['development', 'validation'] : String(partition).split(',');
  if (parts.includes('final')) fail('The final test is only run with npm run validation:final.');
  return db.sessions.filter((s) => (!session || s.id === session) && (!exercise || s.exercise_key === exercise) && parts.includes(db.partitions[s.id]) && s.status !== 'discarded');
};

// ── Status ───────────────────────────────────────────────────────────────────
async function status() {
  if (!has('offline')) await sync();
  const { manifest, db } = await localDb();
  const project = projectOf(db);
  const idx = indexDb(db);
  const rows = db.sessions.map((s) => ({ ...s, counts: sessionCounts({ reps: idx.reps.get(s.id) || [], references: idx.references.get(s.id) || [], matches: idx.matches.get(s.id) || [], annotations: idx.annotations.get(s.id) || [] }) }));
  const prog = progress(project, rows);
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '—');
  console.log(`\nARETE Validation Lab — ${project.name}`);
  const planned = prog.target - prog.remaining.reduce((a, r) => a + r.need, 0);
  console.log(`Plan (VBT tracker): ${planned} / ${prog.target} paired reps of main sets (${pct(planned, prog.target)})`);
  console.log(`All sets: reps attempted ${prog.total.attempted} · measured ${prog.total.measured} · rejected ${prog.total.rejected} · paired ${prog.total.withReference} · ${rows.filter((s) => s.status !== 'discarded' && !countsTowardPlan(s)).length} variation, calibration or handle sets`);
  for (const part of LAB_PARTS) { const ks = project.exercises.filter((x) => x.part === part).map((x) => x.key); const a = ks.reduce((n, k) => n + (prog.byExercise[k]?.withReference || 0), 0); if (a) console.log(`  ${part}: ${a} paired`); }
  console.log('By participant: ' + (Object.entries(prog.byParticipant).map(([k, v]) => `${k} ${v.attempted}`).join(' · ') || 'none yet'));
  console.log('By exercise: ' + (Object.entries(prog.byExercise).map(([k, v]) => `${k} ${v.attempted}`).join(' · ') || 'none yet'));
  console.log(`Partitions (sessions): development ${manifest.partitions.development}, validation ${manifest.partitions.validation}, final ${manifest.partitions.final}${manifest.finalIndependent ? '' : '  ⚠ final test no longer independent'}`);
  const next = prog.remaining.slice(0, 8);
  if (next.length) { console.log('Next to record:'); for (const r of next) console.log(`  ${r.participant} · ${r.exercise}: ${r.need} more paired reps`); }
  const problems = manifest.sessions.filter((s) => s.status !== 'discarded').filter((s) => s.files.video?.missing || (!s.typed && !s.files.video) || (s.files.landmarks && !s.files.landmarks.ok) || (!s.references.open && !s.references.sealed));
  if (problems.length) { console.log('Needs attention:'); for (const s of problems.slice(0, 15)) console.log(`  ${s.id} ${s.exercise}: ${[!s.typed && !s.files.video && 'video not sent from the phone', s.files.video?.missing && 'video missing on this laptop', s.files.landmarks && !s.files.landmarks.ok && 'pose file checksum failed', !s.references.open && !s.references.sealed && 'no reference readings'].filter(Boolean).join(', ')}`); }
  const today = new Date().toISOString().slice(0, 10);
  const expired = db.participants.filter((p) => p.retention_until && p.retention_until < today);
  if (expired.length) console.log(`Retention passed: ${expired.map((p) => p.code).join(', ')} — delete their recordings in the lab (Data management).`);
}

// ── Analyse (ARETE's live results) ───────────────────────────────────────────
async function report(name, summary, pairs, extra = {}) {
  const base = P('reports', name);
  await writeJson(`${base}.json`, { ...extra, summary, pairs });
  await mkdir(dirname(base), { recursive: true });
  await writeFile(`${base}.csv`, toCsv(pairs, PAIR_COLUMNS));
  await writeFile(`${base}.md`, markdown(name, summary, extra));
  return base;
}
const f3 = (v) => (fin(v) ? v.toFixed(3) : '—'), f1 = (v) => (fin(v) ? v.toFixed(1) : '—'), pc = (v) => (fin(v) ? `${(100 * v).toFixed(1)}%` : '—');
function markdown(title, s, extra) {
  const a = s.agreement || {}, d = s.detection || {};
  const L = [`# ${title}`, '', `Generated ${new Date().toISOString()} · algorithm ${extra.algorithmVersion || '—'} · git ${extra.gitCommit || '—'} · dataset ${extra.datasetVersion || '—'} · partition ${extra.partition || '—'} · mode ${extra.mode || '—'}`, '',
    'Errors are ARETE minus the reference. The reference has its own error; it is not ground truth.', '',
    '| Measure | Value |', '|---|---|',
    `| Pairs (reps with both speeds) | ${a.n || 0} |`, `| Mean bias (m/s) | ${f3(a.bias)} |`, `| MAE (m/s) | ${f3(a.mae)} |`, `| Median abs. error (m/s) | ${f3(a.medianAE)} |`, `| RMSE (m/s) | ${f3(a.rmse)} |`,
    `| 95% limits (m/s) | ${a.loa ? `${f3(a.loa[0])} to ${f3(a.loa[1])}` : '—'} |`, `| 95% limits, repeated measures (m/s) | ${a.repeated ? `${f3(a.repeated.loa[0])} to ${f3(a.repeated.loa[1])} (${a.repeated.participants} participants)` : 'needs 2+ participants'} |`,
    `| Proportional bias (slope of error vs speed) | ${f3(a.proportional?.slope)} |`,
    `| Rep precision / recall | ${pc(d.precision)} / ${pc(d.recall)} (${d.counted || 0} counted, ${d.references || 0} real) |`, `| False reps / missed reps | ${d.falseReps ?? '—'} / ${d.missedReps ?? '—'} |`, `| Measurement coverage | ${pc(d.coverage)} |`,
    `| ROM MAE (cm) | ${f1(s.romMaeCm)} (n ${s.romN}) |`, `| Concentric timing MAE (ms) | ${f1(s.timingMaeMs)} (n ${s.timingN}) |`, `| Peak velocity MAE (m/s) | ${f3(s.peakMae)} (n ${s.peakN}) |`, `| Velocity loss MAE (points) | ${f1(s.velocityLossMaePts)} (${s.velocityLossSets} sets) |`, ...(s.crossings || []).map(c => `| First crossing at ${c.threshold}% loss | ${c.exact}/${c.n} exact, ${c.early} early, ${c.late} late, ${c.missed} missed, ${c.falseAlerts} false |`), ''];
  L.push('## Held-out validation by exercise and camera', '',
    'Only validation sessions appear here. Direction and repeatability use adjacent reps in complete sets. A dash means insufficient data. These results do not certify calibration.', '',
    '| Exercise | Angle / distance / height / lens / orientation | Sets | Pairs | MAE | Bias | Within ±0.05 | Precision | Recall | Coverage | Loss error (pp) | Direction correct | Mean difference at equal speed |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const row of s.validationRows || []) {
    const { agreement: a, detection: d, direction: trend } = row;
    const loss = row.targets.find(t => t.key === 'velocityLossMaePts');
    L.push('| ' + [row.exercise, row.camera.map(x => x ?? '?').join(' / '), row.sessions, a.n,
      f3(a.mae), f3(a.bias), pc(a.within05), pc(d.precision), pc(d.recall), pc(d.coverage),
      f1(loss?.value), trend.changes ? trend.correct + '/' + trend.changes : '—', f3(trend.equalSpread)].join(' | ') + ' |');
  }
  if (!s.validationRows?.length) L.push('', 'No held-out sessions with reference readings.');
  L.push('');
  if (s.targets) {
    L.push('## Provisional targets', '', `A verdict needs ${extra.minPairs || MIN_PAIRS_FOR_VERDICT}+ pairs; below that it says "not enough data". These are engineering targets, not validation thresholds.`, '', '| Target | Value | Initial | Advanced |', '|---|---|---|---|');
    for (const t of s.targets.initial) { const adv = s.targets.advanced.find((x) => x.key === t.key); const v = (r) => (r == null ? '—' : r.met == null ? 'not enough data' : r.met ? 'met' : 'not met'); L.push(`| ${t.label} | ${t.value == null ? '—' : t.value.toFixed(3)} | ${t.target} → ${v(t)} | ${adv ? `${adv.target} → ${v(adv)}` : '—'} |`); }
    L.push('');
  }
  for (const [k, rows] of Object.entries(s.groups || {})) {
    if (!rows.length) continue;
    L.push(`## Error by ${k}`, '', '| Group | n | Bias | MAE | RMSE |', '|---|---|---|---|---|', ...rows.map((g) => `| ${g.group} | ${g.n} | ${f3(g.bias)} | ${f3(g.mae)} | ${f3(g.rmse)} |`), '');
  }
  if (s.excluded?.length) L.push('## Not paired', '', ...s.excluded.map((e) => `- ${e.session}: ${e.why}${e.pairs ? ` (${e.pairs} reps)` : ''}`), '');
  if (extra.changes) L.push('## Compared with the previous run', '', ...changeLines(extra.changes), '');
  return L.join('\n');
}
async function analyse() {
  const { manifest, db } = await localDb();
  const idx = indexDb(db); const project = projectOf(db);
  const partition = opt('partition', 'development,validation');
  const sessions = pickSessions(db, manifest, { partition, exercise: opt('exercise') });
  const built = buildPairs(idx, { sessions });
  const summary = summarise(built, { targets: project.targets || TARGETS, minPairs: project.minPairs });
  const base = await report(`analysis-live-${stamp()}`, summary, built.pairs, { partition, mode: 'live', datasetVersion: manifest.datasetVersion, minPairs: project.minPairs });
  printSummary('ARETE live results', summary);
  console.log(`Report: ${relative(ROOT, base)}.md (.json, .csv)`);
}
function printSummary(title, s) {
  const a = s.agreement || {}, d = s.detection || {};
  console.log(`\n${title}: ${a.n || 0} pairs · bias ${f3(a.bias)} · MAE ${f3(a.mae)} · RMSE ${f3(a.rmse)} m/s · precision ${pc(d.precision)} · recall ${pc(d.recall)} · coverage ${pc(d.coverage)}`);
  if (s.excluded?.length) console.log(`  ${s.excluded.length} sets not paired (reasons in the report).`);
}

// ── Replay ───────────────────────────────────────────────────────────────────
async function replay({ partition = opt('partition', 'development,validation'), mode = opt('mode', 'landmark'), session = opt('session'), quiet = false, finalSessions = null } = {}) {
  const { manifest, db } = await localDb();
  const sessions = finalSessions || pickSessions(db, manifest, { partition, session, exercise: opt('exercise') });
  const version = await currentVersion(), git = gitCommit();
  const run = `run-${stamp()}-${version.slice(4, 10)}`;
  const parts = new Map((db.participants || []).map((p) => [p.code, p]));
  const exercises = indexDb(db).exercises;
  const out = { run, algorithmVersion: version, replayVersion: REPLAY_VERSION, gitCommit: git.commit, gitDirty: git.dirty, mode, createdAt: new Date().toISOString(), datasetVersion: manifest.datasetVersion, partition: finalSessions ? 'final' : partition, sessions: [] };
  for (const s of sessions) {
    const ex = exercises.find((x) => x.key === s.exercise_key);
    const ms = manifest.sessions.find((x) => x.id === s.id) || { files: {} };
    let result = null, why = '';
    try {
      if (ex?.method === 'plate') {
        if (!ms.files.trace?.ok) why = 'no bar trace'; else {
          const tr = await gunzipJson(await readFile(P(ms.files.trace.path)));
          const live = db.reps.filter((r) => r.session_id === s.id && r.source === 'live');
          const reps = replayTrace(tr.heights.map(([t, y]) => ({ t, y })), live.filter((r) => fin(r.con_start)).map((r) => ({ rep_index: r.rep_index, start: r.con_start, end: r.con_end, classification: r.classification })));
          result = { mode: 'trace', reps };
        }
      } else {
        let data = null;
        if (mode === 'video') {
          if (!ms.files.video?.ok) why = 'video not on this laptop (or checksum failed)'; else {
            const lmFile = P('replays', run, 'poses', `${s.id}.json`);
            const lm = ms.files.landmarks?.ok ? await gunzipJson(await readFile(P(ms.files.landmarks.path))) : null;
            const times = lm ? P('replays', run, 'poses', `${s.id}.times.json`) : null;
            if (times) await writeJson(times, lm.frames.map((f) => f.t));
            const r = spawnSync(process.execPath, [join(ROOT, 'scripts/extract-poses.mjs'), '--out', lmFile, ...(times ? ['--times', times] : ['--fps', '60']), join(DIR, ms.files.video.path)], { cwd: ROOT, stdio: quiet ? 'ignore' : 'inherit' });
            if (r.status !== 0 || !existsSync(lmFile)) why = 'the pose model could not read the video'; else data = await readJson(lmFile);
          }
        } else if (!ms.files.landmarks?.ok) why = 'no pose file'; else data = await gunzipJson(await readFile(P(ms.files.landmarks.path)));
        if (data) {
          const heightCm = s.calibration?.heightCm ?? parts.get(s.participant_code)?.height_cm ?? null;
          const r = replayLandmarks(data, { lift: LIFT_OF[ex?.cameraEx] || ex?.cameraEx, heightCm });
          result = { mode, reps: r.reps, unit: r.unit, trackerMode: r.mode, seen: r.seen, frames: r.frames };
        }
      }
    } catch (e) { why = e.message; }
    await writeJson(P('replays', run, `${s.id}.json`), { session: s.id, exercise: s.exercise_key, ...(result || { failed: why }) });
    out.sessions.push({ id: s.id, ok: !!result, why, reps: result ? result.reps.length : 0 });
    if (!quiet) console.log(`  ${s.id} ${s.exercise_key}: ${result ? `${result.reps.filter((r) => r.classification === 'counted').length} counted of ${result.reps.length}` : `not replayed — ${why}`}`);
  }
  await writeJson(P('replays', run, 'run.json'), out);
  if (!quiet) console.log(`✔ Replay ${run}: ${out.sessions.filter((x) => x.ok).length}/${out.sessions.length} sessions (algorithm ${version}). Predictions in ${relative(ROOT, P('replays', run))}. Original results untouched.`);
  return out;
}

// ── Benchmark ────────────────────────────────────────────────────────────────
function methodFor(ex, choice) {
  if (ex?.method === 'plate') return 'plate-trace';
  if (choice && choice !== 'auto') return choice;
  return METHOD_FOR_QUANTITY[ex?.quantity] || 'arete-path';
}
async function predictionsOfRun(run, db, exercises, choice) {
  const byS = new Map();
  for (const s of db.sessions) {
    const f = await readJson(P('replays', run, `${s.id}.json`)); if (!f || !f.reps) continue;
    const ex = exercises.find((x) => x.key === s.exercise_key), m = methodFor(ex, typeof choice === 'object' ? choice[s.exercise_key] : choice);
    byS.set(s.id, { method: m, quantity: METHODS[m]?.quantity, rows: repRowsFor(f.reps, m).map((r) => ({ ...r, algorithm_version: run })) });
  }
  return byS;
}
async function benchmark({ run = opt('run'), partition = opt('partition', 'validation'), method = opt('method', 'auto'), local = has('local') } = {}) {
  const { manifest, db } = await localDb();
  const idx = indexDb(db); const project = projectOf(db);
  if (!run) run = (await replay({ partition, quiet: true })).run;
  const runInfo = run === 'live' ? { run: 'live', algorithmVersion: 'live', mode: 'live' } : await readJson(P('replays', run, 'run.json'));
  if (!runInfo) fail(`No replay ${run} in ${relative(ROOT, P('replays'))}.`);
  const sessions = pickSessions(db, manifest, { partition });
  const preds = run === 'live' ? null : await predictionsOfRun(run, db, idx.exercises, method);
  const built = buildPairs(idx, { sessions, ...(preds ? { predictionsFor: (s) => preds.get(s.id)?.rows || [], quantityFor: (s) => preds.get(s.id)?.quantity || null } : {}) });
  const summary = summarise(built, { targets: project.targets || TARGETS, minPairs: project.minPairs });
  const byExercise = Object.fromEntries((summary.groups.exercise || []).map((g) => [g.group, g]));
  const index = await readJson(P('reports', 'benchmarks.json'), []);
  const prev = [...index].reverse().find((r) => r.partition === partition && r.id !== `${run}@${partition}`);
  const changes = prev ? compareSummaries(prev, { summary, byExercise }) : null;
  const id = `${run}@${partition}`.slice(0, 80);
  const git = gitCommit();
  const extra = { id, run, partition, mode: runInfo.mode, algorithmVersion: runInfo.algorithmVersion, gitCommit: runInfo.gitCommit || git.commit, datasetVersion: manifest.datasetVersion, method, minPairs: project.minPairs, comparedTo: prev?.id || null, changes };
  const base = await report(`benchmark-${id.replace(/[@:]/g, '_')}`, summary, built.pairs, extra);
  index.push({ id, run, partition, createdAt: new Date().toISOString(), algorithmVersion: extra.algorithmVersion, datasetVersion: extra.datasetVersion, summary: slim(summary), byExercise: Object.fromEntries(Object.entries(byExercise).map(([k, g]) => [k, slimA(g)])) });
  await writeJson(P('reports', 'benchmarks.json'), index);
  if (!local) {
    const c = await client();
    await c.insert('val_benchmark_runs', { id, algorithm_version: extra.algorithmVersion, git_commit: extra.gitCommit, dataset_version: extra.datasetVersion, partition, mode: runInfo.mode === 'trace' ? 'trace' : runInfo.mode, reference_definitions: { compared: 'mean concentric velocity', rule: 'only comparable quantities (features/validation/protocol.js comparable())', method }, summary: slim(summary), by_exercise: Object.fromEntries(Object.entries(byExercise).map(([k, g]) => [k, slimA(g)])), compared_to: extra.comparedTo, changes }, { onConflict: 'id', mode: 'merge' });
    await c.insert('val_benchmark_results', built.perSession.map((p) => ({ run_id: id, session_id: p.session, metrics: slimA(p) })), { onConflict: 'run_id,session_id', mode: 'merge' });
    if (preds) {
      const rows = [];
      for (const [sid, v] of preds) if (sessions.some((s) => s.id === sid)) rows.push(...v.rows.map((r) => ({ session_id: sid, source: 'replay', run_key: run.slice(0, 80), ...r, algorithm_version: runInfo.algorithmVersion })));
      for (let i = 0; i < rows.length; i += 500) await c.insert('val_reps', rows.slice(i, i + 500), { onConflict: 'session_id,run_key,rep_index', mode: 'merge' });
    }
  }
  printSummary(`Benchmark ${id}`, summary);
  if (changes) for (const l of changeLines(changes)) console.log('  ' + l);
  console.log(`Report: ${relative(ROOT, base)}.md (.json, .csv)${local ? '' : ' · saved to the lab'}`);
  return { id, summary };
}
const slimA = (a) => { const o = {}; for (const k of ['n', 'bias', 'sd', 'mae', 'medianAE', 'rmse', 'loa', 'biasPct', 'maePct', 'session', 'comparable', 'why', 'pairs', 'extra', 'missed']) if (a[k] !== undefined) o[k] = a[k]; if (a.proportional) o.proportionalSlope = a.proportional.slope; if (a.repeated) o.repeatedLoa = a.repeated.loa; return o; };
const slim = (s) => ({ agreement: slimA(s.agreement || {}), detection: s.detection, romMaeCm: s.romMaeCm, timingMaeMs: s.timingMaeMs, peakMae: s.peakMae, velocityLossMaePts: s.velocityLossMaePts, excluded: s.excluded?.length || 0, targets: s.targets });

/** Improvements and regressions between two benchmark summaries (lower error / higher detection = better). */
function compareSummaries(a, b) {
  const rows = [], A = a.summary, B = b.summary;
  const add = (label, va, vb, better) => { if (!fin(va) || !fin(vb)) return; const d = vb - va; if (Math.abs(d) < 1e-9) return; rows.push({ label, before: va, after: vb, delta: d, improved: better === 'lower' ? d < 0 : d > 0 }); };
  add('MAE (m/s)', A.agreement?.mae, B.agreement?.mae, 'lower');
  add('RMSE (m/s)', A.agreement?.rmse, B.agreement?.rmse, 'lower');
  add('|bias| (m/s)', Math.abs(A.agreement?.bias), Math.abs(B.agreement?.bias), 'lower');
  add('Precision', A.detection?.precision, B.detection?.precision, 'higher');
  add('Recall', A.detection?.recall, B.detection?.recall, 'higher');
  add('Coverage', A.detection?.coverage, B.detection?.coverage, 'higher');
  for (const [ex, g] of Object.entries(b.byExercise || {})) { const p = (a.byExercise || {})[ex]; if (p) add(`${ex} MAE (m/s)`, p.mae, g.mae, 'lower'); }
  return { improvements: rows.filter((r) => r.improved), regressions: rows.filter((r) => !r.improved) };
}
const changeLines = (c) => [`Improved: ${c.improvements.map((r) => `${r.label} ${r.before.toFixed(3)} → ${r.after.toFixed(3)}`).join('; ') || 'nothing'}`, `Worse: ${c.regressions.map((r) => `${r.label} ${r.before.toFixed(3)} → ${r.after.toFixed(3)}`).join('; ') || 'nothing'}`];

async function compare() {
  const [a, b] = args.filter((x) => !x.startsWith('--'));
  const index = await readJson(P('reports', 'benchmarks.json'), []);
  const find = (id) => index.find((r) => r.id === id || r.run === id) || fail(`No benchmark ${id} (see ${relative(ROOT, P('reports', 'benchmarks.json'))}).`);
  const A = find(a), B = find(b);
  if (A.datasetVersion !== B.datasetVersion) console.log(`⚠ Different datasets (${A.datasetVersion} vs ${B.datasetVersion}): new recordings may explain part of the change.`);
  if (A.partition !== B.partition) console.log(`⚠ Different partitions (${A.partition} vs ${B.partition}).`);
  const c = compareSummaries(A, B);
  console.log(`${A.id} (${A.algorithmVersion}) → ${B.id} (${B.algorithmVersion})`);
  for (const l of changeLines(c)) console.log('  ' + l);
  await writeJson(P('reports', `compare-${stamp()}.json`), { a: A.id, b: B.id, ...c });
}

// ── Regression ───────────────────────────────────────────────────────────────
async function regression() {
  console.log('1. Known tracking bugs (features/standard/__tests__/regressions.test.js):');
  const t = spawnSync(process.execPath, ['--test', join(ROOT, 'features/standard/__tests__/regressions.test.js')], { cwd: ROOT, encoding: 'utf8' });
  const pass = /ℹ pass (\d+)/.exec(t.stdout)?.[1], failN = /ℹ fail (\d+)/.exec(t.stdout)?.[1];
  console.log(`   ${pass ?? '?'} passed, ${failN ?? '?'} failed${t.status ? ' ✖' : ' ✔'}`);
  console.log('2. Recorded sets (every development and validation set with reference readings):');
  const { manifest, db } = await localDb();
  const idx = indexDb(db);
  const run = opt('run') || (await replay({ quiet: true })).run;
  const preds = await predictionsOfRun(run, db, idx.exercises, 'auto');
  const prevRuns = (await readJson(P('reports', 'regression.json'), [])) || [];
  const prev = prevRuns[prevRuns.length - 1] || null;
  const cases = [];
  for (const s of pickSessions(db, manifest, {})) {
    const refs = idx.references.get(s.id) || []; if (!refs.length) continue;
    const real = refs.length, live = (idx.reps.get(s.id) || []).filter((r) => r.source === 'live' && r.classification === 'counted').length;
    const p = preds.get(s.id); const counted = p ? p.rows.filter((r) => r.classification === 'counted').length : null;
    const expect = db.regression.find((r) => r.session_id === s.id && r.active)?.expect || { counted: real };
    const ok = counted != null && counted === expect.counted;
    cases.push({ session: s.id, exercise: s.exercise_key, real, live, replay: counted, expect, ok, before: prev?.cases.find((c) => c.session === s.id)?.ok ?? null });
  }
  const fixed = cases.filter((c) => c.ok && c.before === false), broke = cases.filter((c) => !c.ok && c.before === true);
  console.log(`   ${cases.filter((c) => c.ok).length}/${cases.length} sets count exactly the real reps (run ${run}).`);
  console.log(`   Fixed since the last check: ${fixed.map((c) => c.session).join(', ') || 'none'}`);
  console.log(`   Broken since the last check: ${broke.map((c) => c.session).join(', ') || 'none'}`);
  for (const c of cases.filter((x) => !x.ok).slice(0, 20)) console.log(`   ✖ ${c.session} ${c.exercise}: ${c.replay ?? 'no replay'} counted, expected ${c.expect.counted} (live counted ${c.live})`);
  prevRuns.push({ at: new Date().toISOString(), run, cases }); await writeJson(P('reports', 'regression.json'), prevRuns);
  if (t.status || broke.length) process.exitCode = 1;
}

// ── Tune (development → validation) ──────────────────────────────────────────
async function tune() {
  const { manifest, db } = await localDb();
  const idx = indexDb(db);
  const run = opt('run') || (await replay({ partition: 'development,validation', quiet: true })).run;
  const dev = pickSessions(db, manifest, { partition: 'development' }), val = pickSessions(db, manifest, { partition: 'validation' });
  const out = { run, fittedOn: 'development', judgedOn: 'validation', exercises: {} };
  for (const ex of idx.exercises) {
    const cands = ex.method === 'plate' ? ['plate-trace'] : Object.keys(METHODS).filter((m) => m !== 'plate-trace');
    const res = {};
    for (const m of cands) {
      const preds = await predictionsOfRun(run, db, idx.exercises, { [ex.key]: m });
      const mk = (ss) => buildPairs(idx, { sessions: ss.filter((s) => s.exercise_key === ex.key), predictionsFor: (s) => preds.get(s.id)?.rows || [], quantityFor: () => METHODS[m].quantity });
      const d = mk(dev), v = mk(val);
      const dp = d.pairs.filter((p) => fin(p.arete) && fin(p.ref)), vp = v.pairs.filter((p) => fin(p.arete) && fin(p.ref));
      // A straight-line correction ref ≈ a + b·arete, fitted on development only; kept only if it helps validation.
      let fit = null;
      if (dp.length >= 10) { const mx = dp.reduce((s, p) => s + p.arete, 0) / dp.length, my = dp.reduce((s, p) => s + p.ref, 0) / dp.length; const sxx = dp.reduce((s, p) => s + (p.arete - mx) ** 2, 0); const b = sxx > 0 ? dp.reduce((s, p) => s + (p.arete - mx) * (p.ref - my), 0) / sxx : 1; fit = { a: my - b * mx, b }; }
      const corrected = fit ? agreement(vp.map((p) => ({ ...p, arete: fit.a + fit.b * p.arete }))) : null;
      res[m] = { comparable: d.excluded.length === 0 || d.pairs.length > 0, development: slimA(agreement(dp)), validation: slimA(agreement(vp)), correction: fit, validationCorrected: corrected ? slimA(corrected) : null };
    }
    const ranked = Object.entries(res).filter(([, r]) => r.development.n >= 10).sort((a, b) => a[1].development.mae - b[1].development.mae);
    const best = ranked[0]?.[0] || null;
    const keepCorrection = best && res[best].validationCorrected && res[best].validation.n >= 10 && res[best].validationCorrected.mae < res[best].validation.mae;
    out.exercises[ex.key] = { candidates: res, chosenOnDevelopment: best, validationMae: best ? res[best].validation.mae : null, correctionHelpsValidation: !!keepCorrection, note: !best ? 'fewer than 10 development pairs: nothing to choose yet' : '' };
    console.log(`${ex.key}: ${best ? `best on development = ${best} (MAE ${f3(res[best].development.mae)}), on validation MAE ${f3(res[best].validation.mae)} (n ${res[best].validation.n})${keepCorrection ? `; a linear correction fitted on development lowers validation MAE to ${f3(res[best].validationCorrected.mae)}` : ''}` : 'not enough development pairs'}`);
  }
  const f = P('reports', `tune-${stamp()}.json`); await writeJson(f, out);
  console.log(`Recommendation written to ${relative(ROOT, f)}. Nothing in the app was changed: review, then change the code by hand.`);
}

// ── Freeze and the final test ────────────────────────────────────────────────
async function freeze() {
  const c = await client(); const version = await currentVersion(), git = gitCommit();
  if (git.dirty) fail('The tracking code has uncommitted changes: commit them first, so the frozen version can be found again.');
  await c.insert('val_algorithm_versions', { version, git_commit: git.commit, frozen: true, frozen_at: new Date().toISOString(), config: { methods: METHOD_FOR_QUANTITY, replay: REPLAY_VERSION } }, { onConflict: 'version', mode: 'merge' });
  console.log(`✔ Frozen ${version} at ${git.commit}. Run the final test with: npm run validation:final -- --confirm`);
}
async function finalTest() {
  if (!has('confirm')) fail('The final test can be run once per frozen version and spends its independence if a second version is evaluated. Add --confirm to run it.');
  const c = await client(); const version = await currentVersion();
  const frozen = (await c.select('val_algorithm_versions', { version: `eq.${version}` }))[0];
  if (!frozen?.frozen) fail(`The current code (${version}) is not frozen: npm run validation:freeze first.`);
  const m = await sync();
  const { db } = await localDb();
  const finals = db.sessions.filter((s) => db.partitions[s.id] === 'final' && s.status !== 'discarded');
  if (!finals.length) fail('No final-test sessions recorded yet.');
  const r = await replay({ finalSessions: finals, quiet: true });
  const preds = await predictionsOfRun(r.run, { ...db, sessions: finals }, indexDb(db).exercises, 'auto');
  const rows = [];
  for (const [sid, v] of preds) rows.push(...v.rows.filter((x) => fin(x.con_start)).map((x) => ({ run_id: r.run, session_id: sid, rep_index: x.rep_index, con_start: x.con_start, con_end: x.con_end, mcv: x.mcv, classification: x.classification })));
  await c.insert('val_final_predictions', rows, { onConflict: 'run_id,session_id,rep_index', mode: 'ignore' });
  const res = await c.rpc('val_final_evaluate', { p_run: r.run, p_version: version });
  await writeJson(P('reports', `final-${stamp()}.json`), { run: r.run, version, result: res, datasetVersion: m.datasetVersion });
  console.log(`Final test (${finals.length} sessions, frozen ${version}): ${res.pairs} pairs · bias ${f3(res.bias)} · MAE ${f3(res.mae)} · RMSE ${f3(res.rmse)} m/s · ${res.unmatched_references} reference reps with no ARETE rep · ${res.predictions} ARETE reps.`);
  if (!m.finalIndependent) console.log('⚠ This final test had already been used to choose between algorithm versions: it is no longer independent.');
}

const COMMANDS = { sync, status, analyse, analyze: analyse, replay, benchmark, compare, regression, tune, freeze, final: finalTest };
if (!COMMANDS[cmd]) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 15).join('\n')); process.exit(cmd ? 1 : 0); }
await mkdir(DIR, { recursive: true });
await COMMANDS[cmd]();
