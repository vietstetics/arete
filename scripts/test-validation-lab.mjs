// End to end, without a phone: a lab recording is uploaded as the lab page does, then the CLI pulls it,
// replays it, benchmarks it and reports, all against the local Supabase stand-in running the real
// supabase/validation.sql. The recording is the camera page's demo curl (synthetic): this checks the
// plumbing and the rules, never the tracker's accuracy.
//
//   node --test scripts/test-validation-lab.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { startFakeSupabase } from './validation/fake-supabase.mjs';
import { createLabClient, signInPassword } from '../features/validation/rest.js';
import { setupProject, addParticipant, deleteParticipant } from '../features/validation/labdb.js';
import { defaultProject } from '../features/validation/protocol.js';
import { uploadPackage, pendingParts } from '../features/validation/upload.js';
import { createLandmarkRecorder, gzipJson, sha256Hex } from '../features/validation/landmarks.js';
import { replayLandmarks } from '../features/validation/replay.js';
import { suggestMatches } from '../features/validation/matching.js';
import { demoLiftPose, demoPlan, DEMO_RANGE } from '../features/standard/services/liftDemo.js';

const ROOT = resolve('.');
const EMAIL = 'lab-dev@example.test', PASSWORD = 'correct horse battery staple';

function demoCurl(fps = 60, slow = 0) {
  const [s, f] = DEMO_RANGE.curl, plan = demoPlan(s, f), vals = [];
  const hold = (a, secs) => { for (let i = 0; i < secs * fps; i++) vals.push(a); };
  const move = (a0, a1, secs) => { const n = Math.round(secs * fps); for (let i = 1; i <= n; i++) vals.push(a0 + (a1 - a0) * (1 - Math.cos((Math.PI * i) / n)) / 2); };
  hold(plan[0][0], 0.5);
  plan.forEach(([b, top], i) => { hold(b, 0.25); move(b, top, 0.9 + slow + i * 0.15); hold(top, 0.2); move(top, plan[i + 1] ? plan[i + 1][0] : plan[0][0], 1.1); });
  hold(plan[0][0], 1.5);
  const rec = createLandmarkRecorder(); rec.setOffset(50);
  vals.forEach((v, i) => { const d = demoLiftPose('curl', v); rec.record(50 + i / fps, [d.pose], [d.world], null, { inferMs: 15, vw: 1280, vh: 720 }); });
  return rec.data();
}

/** A package as the camera page + lab build it: live reps from ARETE, Vitruve readings typed after the set. */
async function makePackage(id, participant, landmarks, { refsFrom = 'world-vertical', scale = 1.03 } = {}) {
  const live = replayLandmarks(landmarks, { lift: 'curl', heightCm: 178 }).reps.map((r) => ({ id: randomUUID(), rep_index: r.rep_index, side: r.side, classification: r.classification, con_start: r.con_start, con_end: r.con_end,
    mcv: r.methods['arete-path']?.mcv ?? null, pcv: r.methods['arete-path']?.pcv ?? null, rom_m: r.methods['arete-path']?.rom ?? null, con_dur: r.methods['arete-path']?.dur ?? null, units: 'm/s', view_score: r.view_score, algorithm_version: 'alg-test' }));
  const real = replayLandmarks(landmarks, { lift: 'curl', heightCm: 178 }).reps.filter((r) => r.classification === 'counted');
  // The "Vitruve": the hand's vertical speed, a little faster, for the 5 full reps (it doesn't count part reps).
  const references = real.map((r, i) => ({ id: randomUUID(), device: 'vitruve', quantity: 'cable-extension-velocity', ref_index: i, mcv: +(r.methods[refsFrom].mcv * scale).toFixed(3), rom_m: +r.methods[refsFrom].rom.toFixed(3) }));
  const counted = live.filter((r) => r.classification === 'counted');
  const sug = suggestMatches(counted, references);
  const matches = sug.pairs.map((p) => ({ id: randomUUID(), reference_id: references[p.refIndex].id, rep_id: p.repIndex == null ? null : counted[p.repIndex].id, method: 'auto' }));
  const gz = await gzipJson(landmarks);
  const video = new TextEncoder().encode(`fake video bytes for ${id}`);
  return {
    pkg: { id, session: { project_id: 'arete-30', participant_code: participant, exercise_key: 'cable-curl', condition: 'light', set_number: 1, load: 12, load_unit: 'kg', target_reps: 7,
      camera: { distance_m: 2.5, angle_deg: 90, height_m: 1.0, lens: '1x' }, body_orientation: 'standing', reference: { device: 'vitruve', attachment: 'dumbbell', cableAligned: true }, quantity: 'vertical-resistance-velocity',
      calibration: { heightCm: 178 }, device: { model: 'test' }, fps_requested: 60, fps_effective: 60, frames: landmarks.frames.length, algorithm_version: 'alg-test', recorded_at: new Date().toISOString(), status: 'recorded' },
      live, references, matches, annotations: [{ id: randomUUID(), kind: 'note', note: 'demo set' }],
      files: { landmarks: { sha256: await sha256Hex(gz), bytes: gz.length, format: 'arete-landmarks/1' }, video: { sha256: await sha256Hex(video), bytes: video.length, ext: 'mp4', type: 'video/mp4' } } },
    blobs: { landmarks: gz, video },
  };
}

test('record → upload → sync → replay → benchmark → report, with the database rules intact', { timeout: 240000 }, async () => {
  const fake = await startFakeSupabase({ users: [{ email: EMAIL, password: PASSWORD, developer: true }, { email: 'other@example.test', password: 'x', developer: false }] });
  const dir = await mkdtemp(join(tmpdir(), 'arete-lab-'));
  try {
    const session = await signInPassword({ url: fake.url, anonKey: fake.anonKey, email: EMAIL, password: PASSWORD });
    const c = createLabClient({ url: fake.url, anonKey: fake.anonKey, session });
    assert.equal(await c.rpc('val_is_developer'), true);
    // A project saved under the old plan (8 lab exercises, condition steps), as the first lab version made it.
    const old = { ...defaultProject(), schemaVersion: 1, exercises: [{ key: 'bb-squat', name: 'Barbell squat', cameraPage: 'curl-lab', cameraEx: 'squat', method: 'plate', quantity: 'vertical-resistance-velocity', week: 1 }] };
    await c.insert('val_projects', { id: old.id, name: 'old', config: old });
    await c.insert('val_exercises', { project_id: old.id, key: 'bb-squat', name: 'Barbell squat', camera_page: 'curl-lab', camera_ex: 'squat', method: 'plate', quantity: 'vertical-resistance-velocity', week: 1 });
    await c.insert('val_protocol_items', { id: 'arete-30:w1:P01:bb-squat:light', project_id: old.id, week: 1, participant_code: 'P01', exercise_key: 'bb-squat', condition: 'light', rep_target: 10 });
    await setupProject(c);
    await setupProject(c); // twice: no duplicates
    const exRows = await c.select('val_exercises');
    assert.equal(exRows.filter((x) => x.active).length, 28, 'the VBT tracker’s 28 exercises');
    assert.deepEqual(exRows.filter((x) => !x.active).map((x) => x.key), ['bb-squat'], 'the old exercise stays (sets may point at it) but is switched off');
    assert.equal((await c.select('val_projects'))[0].config.schemaVersion, 2);
    const items = await c.select('val_protocol_items');
    assert.ok(items.every((it) => it.exercise_key !== 'bb-squat') && items.length === 28 * 6, 'old plan lines replaced: 28 exercises × 6 participants');
    await assert.rejects(addParticipant(c, { code: 'P01', partition: 'mixed', weekJoined: 1 }), /consent/);
    await assert.rejects(addParticipant(c, { code: 'Jane', partition: 'development', weekJoined: 3, consent: { at: new Date().toISOString(), version: 'v1' } }), /no names/);
    const consent = { at: new Date().toISOString(), version: 'lab-consent-v1' };
    await addParticipant(c, { code: 'P01', partition: 'development', weekJoined: 1, heightCm: 178, consent });
    await addParticipant(c, { code: 'P04', partition: 'validation', weekJoined: 3, heightCm: 170, consent });
    await addParticipant(c, { code: 'P05', partition: 'final', weekJoined: 4, consent });

    const lm = demoCurl();
    const videosDir = join(dir, 'videos'); await mkdir(videosDir, { recursive: true });
    const sendVideo = async (blob, meta) => { const bytes = Buffer.from(blob); const path = `videos/${meta.session}.${meta.ext}`; await writeFile(join(dir, path), bytes); return { ok: true, path, sha256: createHash('sha256').update(bytes).digest('hex') }; };
    const sessions = [['S-20261210-dev001', 'P01', demoCurl()], ['S-20261210-dev002', 'P01', demoCurl(60, 0.2)], ['S-20261211-val001', 'P04', demoCurl(60, 0.1)], ['S-20261218-fin001', 'P05', lm]];
    for (const [id, who, data] of sessions) {
      const { pkg, blobs } = await makePackage(id, who, data);
      let sent = await uploadPackage(c, pkg, { blobs, sendVideo: null });
      assert.deepEqual(pendingParts({ ...pkg, sent }), ['video'], 'without the laptop only the video waits');
      sent = await uploadPackage(c, { ...pkg, sent }, { blobs, sendVideo });
      assert.deepEqual(pendingParts({ ...pkg, sent }), []);
      await uploadPackage(c, { ...pkg, sent: {} }, { blobs, sendVideo }); // everything again: nothing duplicated
    }
    assert.equal((await c.select('val_reps', { session_id: 'eq.S-20261210-dev001' })).length, 7);
    assert.equal((await c.select('val_references', { session_id: 'eq.S-20261218-fin001' })).length, 0, 'final-test readings are sealed');
    assert.equal((await c.rpc('val_sealed_counts'))[0].sealed, 5);
    const other = createLabClient({ url: fake.url, anonKey: fake.anonKey, session: await signInPassword({ url: fake.url, anonKey: fake.anonKey, email: 'other@example.test', password: 'x' }) });
    assert.equal((await other.select('val_sessions')).length, 0, 'a non-developer account sees nothing');
    await assert.rejects(other.download('validation', `landmarks/S-20261210-dev001-x.json.gz`));

    const env = { ...process.env, SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: fake.anonKey, VALIDATION_EMAIL: EMAIL, VALIDATION_PASSWORD: PASSWORD, VALIDATION_DIR: dir };
    // (Not spawnSync: the stand-in server runs in this process and must keep answering while the CLI runs.)
    const cli = (...a) => new Promise((ok, bad) => {
      const p = spawn(process.execPath, [join(ROOT, 'scripts/validation/cli.mjs'), ...a], { cwd: ROOT, env });
      let out = '', err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
      p.on('close', (code) => (code === 0 ? ok(out) : bad(new Error(`cli ${a.join(' ')} failed:\n${out}\n${err}`))));
    });

    const syncOut = await cli('sync');
    assert.match(syncOut, /4 sessions/);
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 'arete-validation-manifest/1');
    assert.deepEqual(manifest.partitions, { development: 2, validation: 1, final: 1 });
    for (const s of manifest.sessions) { assert.equal(s.files.landmarks.ok, true); assert.equal(s.files.video.ok, true); assert.match(s.files.landmarks.sha256, /^[0-9a-f]{64}$/); }
    const localRefs = JSON.parse(await readFile(join(dir, 'db', 'references.json'), 'utf8'));
    assert.equal(localRefs.filter((r) => r.session_id === 'S-20261218-fin001').length, 0, 'final-test readings never reach the laptop');
    assert.equal(manifest.sessions.find((s) => s.id === 'S-20261218-fin001').references.sealed, 5);

    const st1 = await cli('status', '--offline');
    assert.match(st1, /Plan \(VBT tracker\): \d+ \/ 6720 paired reps of main sets/);
    assert.match(st1, /All sets: reps attempted 20 /);
    const analyse = await cli('analyse');
    assert.match(analyse, /ARETE live results: 0 pairs/, 'ARETE live curl speed is along the arc: never paired with the encoder');
    const reports = await readdir(join(dir, 'reports'));
    const md = await readFile(join(dir, 'reports', reports.find((f) => f.startsWith('analysis-live') && f.endsWith('.md'))), 'utf8');
    assert.match(md, /not comparable with landmark-velocity/);

    const rep = await cli('replay', '--partition', 'all');
    const run = /Replay (run-\S+):/.exec(rep)[1];
    assert.match(rep, /3\/3 sessions/);
    assert.doesNotMatch(rep, /fin001/, 'replay never touches the final test');
    const bench = await cli('benchmark', '--run', run, '--partition', 'development');
    assert.match(bench, /Benchmark .*: 10 pairs/);
    const b = JSON.parse(await readFile(join(dir, 'reports', (await readdir(join(dir, 'reports'))).find((f) => f.startsWith('benchmark-') && f.endsWith('.json'))), 'utf8'));
    // The made-up Vitruve read 3% faster than the hand's vertical speed: the benchmark must find ≈ −3%.
    assert.ok(Math.abs(b.summary.agreement.biasPct + 100 * (1 - 1 / 1.03)) < 0.6, `bias ${b.summary.agreement.biasPct}%`);
    assert.equal(b.summary.detection.precision, 1); assert.equal(b.summary.detection.recall, 1);
    assert.ok(b.summary.targets.initial.find((t) => t.key === 'mae').met === null, '10 pairs: no verdict');
    assert.equal(b.gitCommit?.length > 0 || b.gitCommit === null, true);
    const runs = await c.select('val_benchmark_runs');
    assert.equal(runs.length, 1); assert.equal(runs[0].partition, 'development');
    assert.equal((await c.select('val_reps', { source: 'eq.replay' })).length, 14, 'replay reps stored apart from the live ones');
    assert.equal((await c.select('val_reps', { source: 'eq.live', session_id: 'eq.S-20261210-dev001' })).length, 7, 'live results untouched');
    const bench2 = await cli('benchmark', '--run', run, '--partition', 'development', '--method', 'arete-path', '--local');
    assert.match(bench2, /0 pairs/);
    const cmp = await cli('compare', `${run}@development`, `${run}@development`);
    assert.match(cmp, /Improved: nothing/);
    await assert.rejects(cli('replay', '--partition', 'final'), /final/);

    const del = await deleteParticipant(c, 'P04');
    assert.equal(del.sessions, 1); assert.deepEqual(del.laptopVideos, ['videos/S-20261211-val001.mp4']);
    assert.equal((await c.select('val_sessions', { participant_code: 'eq.P04' })).length, 0);
  } finally {
    await fake.close();
    await rm(dir, { recursive: true, force: true });
  }
});
