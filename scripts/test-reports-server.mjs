// Video reports end to end on the dev server, with fixtures only (a generated test video and a made-up
// calibration set in a temp folder; no gym footage):
//   node --test --test-force-exit scripts/test-reports-server.mjs
// Needs ffmpeg and ffprobe on PATH (or FFMPEG / FFPROBE).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
async function startServer(dir, env = {}) {
  const port = await freePort();
  const p = spawn(process.execPath, ['scripts/dev-server.mjs'], { env: { ...process.env, PORT: String(port), DEV_VIDEOS_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', (b) => { log += b; }); p.stderr.on('data', (b) => { log += b; });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/__dev/ping`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  return { url: `http://127.0.0.1:${port}`, stop: () => p.kill(), log: () => log };
}
const json = async (r) => { const b = await r.json(); if (!r.ok) throw Object.assign(new Error(b.error || r.status), { status: r.status, body: b }); return b; };

let dir, srv, video;
test.before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'arete-reports-'));
  video = join(dir, 'fixture.mp4');
  // 6 s, 30 fps, a frame counter burnt in by testsrc: a test recording, not gym footage.
  execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=30', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
  // A calibration set as the phone sends it: records file, raw trace, and its clip with the note.
  await mkdir(join(dir, 'vbt', 'calibration'), { recursive: true });
  const set = { id: 'cal-1', code: 'CAL-0101-1', recordId: 'velocity-1', clipT0: 0, exerciseId: 'pec-deck', exercise: 'Pec Deck', measured: 'wrist', pulley: '1:1', attachment: 'stack', comparable: false, comparableWhy: 'wrist vs stack', createdAt: 1, algorithm: { units: 'm/s', measurementVersion: 'own-concentric-v2' }, camera: { yaw: 90 },
    rows: [{ key: 'd:0', kind: 'detected', n: 1, actualN: 1, arete: 0.5, vitruve: 0.3, status: 'not-comparable', videoT: 1 }, { key: 'd:1', kind: 'detected', n: 2, actualN: 2, arete: 0.45, vitruve: null, status: 'needs-vitruve', videoT: 3.5 }],
    summary: { detected: 2, actual: 2, falseReps: 0, missedReps: 0 } };
  const raw = { id: 'velocity-1', clipT0: 0, code: 'CAL-0101-1', record: { units: 'm/s', measurementVersion: 'own-concentric-v2', calibrationVersion: 'c1', trackingProfile: { measured: 'wrist' },
    reps: [{ n: 1, result: 'counted', tStart: 1, tEnd: 1.9, T: 0.9, mcv: 0.5, peak: 1.1, cameraView: { score: 0.9, ok: true } }, { n: 2, result: 'counted', tStart: 3.5, tEnd: 4.4, T: 0.9, mcv: 0.45 }, { n: 3, result: 'short', tStart: 5, tEnd: 5.3, why: 'too little travel' }],
    observations: { positionUnits: 'native', clock: 'video-media-seconds', points: Array.from({ length: 60 }, (_, k) => [k / 10, Math.sin(k / 5)]) } } };
  await writeFile(join(dir, 'vbt', 'arete-records.json'), JSON.stringify({ exportedAt: 'x', records: [], calibrationSets: [set] }));
  await writeFile(join(dir, 'vbt', 'calibration', 'velocity-1.json'), JSON.stringify(raw));
  execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-i', video, '-c', 'copy', join(dir, 'vbt', 'CAL-0101-1 Pec deck.mp4')]);
  await writeFile(join(dir, 'vbt', 'CAL-0101-1 Pec deck.note.txt'), JSON.stringify({ recordId: 'velocity-1', code: 'CAL-0101-1' }));
  srv = await startServer(dir);
});
test.after(async () => { srv?.stop(); await new Promise((r) => setTimeout(r, 300)); await rm(dir, { recursive: true, force: true }).catch(() => {}); });

const api = (path, init) => fetch(srv.url + '/__dev/' + path, init);
const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('an upload report keeps three issues at their times, with frames at their real presentation times', async () => {
  const r = await json(await post('report', { title: 'Fixture: pec fly false rep', exercise: 'Pec deck' }));
  assert.match(r.id, /^rep-\d{8}-[a-z0-9]{6}$/); assert.equal(r.video, null); assert.equal(r.handoff.state, 'ready');
  // Before the video exists an issue can't be added.
  assert.equal((await post(`report-issue?id=${r.id}`, { t: 1, description: 'x' })).status, 409);
  const up = await json(await api(`report-video?id=${r.id}&name=fixture.mp4`, { method: 'POST', body: await readFile(video) }));
  assert.equal(up.probe.ok, true); assert.equal(up.probe.fps, 30); assert.equal(up.probe.width, 320); assert.ok(Math.abs(up.probe.duration - 6) < 0.05);
  assert.equal((await api(`report-thumb?id=${r.id}`)).status, 200);

  const a = await json(await post(`report-issue?id=${r.id}`, { t: 2.0, category: 'false-rep', description: 'Counted an extra rep while I adjusted my grip.' }));
  await json(await post(`report-issue?id=${r.id}`, { t: 4.5, tEnd: 5.2, category: 'wrong-velocity', description: 'Velocity too high here.', reference: { velocity: '0.42', device: 'vitruve', metric: 'mean-concentric', target: 'stack' } }));
  await json(await post(`report-issue?id=${r.id}`, { t: 0.3, category: 'wrong-body-part', description: 'Tracking the wrong wrist.', expected: 'Right wrist', actual: 'Left wrist' }));
  assert.equal((await post(`report-issue?id=${r.id}`, { t: 7, description: 'after the end' })).status, 400, 'a time after the video is refused');
  assert.equal((await post(`report-issue?id=${r.id}`, { t: 1 })).status, 400, 'a description is required');

  const back = await json(await api(`report?id=${r.id}`));   // a reload reads it fresh from disk
  assert.deepEqual(back.issues.map((i) => [i.t, i.tEnd, i.category]), [[0.3, null, 'wrong-body-part'], [2, null, 'false-rep'], [4.5, 5.2, 'wrong-velocity']]);
  for (const i of back.issues) {
    const e = i.evidence;
    assert.ok(!e.error, e.error); assert.ok(e.frames.length >= 8, `${e.frames.length} frames`);
    const ts = e.frames.map((f) => f.t);
    assert.deepEqual([...ts].sort((x, y) => x - y), ts, 'frames in time order');
    for (const t of ts) assert.ok(Math.abs(t * 30 - Math.round(t * 30)) < 0.01, `frame time ${t} is on a 1/30 s boundary`);
    const marked = e.frames.find((f) => f.role === 'marked');
    assert.ok(marked && marked.t <= i.t + 1e-6 && i.t - marked.t < 1 / 30 + 1e-6, `marked frame ${marked?.t} is the one on screen at ${i.t}`);
    assert.ok(ts[0] < i.t && ts.at(-1) > (i.tEnd ?? i.t), 'frames before and after');
    const img = await api(`report-frame?id=${r.id}&issue=${i.id}&file=${marked.file}`);
    assert.equal(img.headers.get('content-type'), 'image/jpeg'); const b = Buffer.from(await img.arrayBuffer()); assert.equal(b[0], 0xff); assert.equal(b[1], 0xd8);
  }
  // More frames and a wider window, without losing the issue.
  const more = await json(await post(`report-evidence?id=${r.id}&issue=${a.issue.id}`, { widen: 0.6, max: 24 }));
  assert.ok(more.issue.evidence.frames.length > a.issue.evidence.frames.length);
  assert.ok(more.issue.evidence.window[1] - more.issue.evidence.window[0] > 2);
  // Annotated copy beside the plain frame.
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b70000000049454e44ae426082', 'hex').toString('base64');
  const ann = await json(await post(`report-image?id=${r.id}&issue=${a.issue.id}&kind=annotated`, { png, shapes: [{ type: 'circle', x: 0.5, y: 0.5, r: 0.1 }] }));
  const ai = ann.issues.find((i) => i.id === a.issue.id);
  assert.equal(ai.annotation.file, 'annotated.png'); assert.ok(ai.evidence.frames.some((f) => f.file === ai.annotation.base), 'the plain marked frame is kept');
  // Lifecycle.
  const fixed = await json(await post(`report-meta?id=${r.id}`, { status: 'fixed', rootCause: 'grip reset read as a rep', fixRef: 'abc123' }));
  assert.equal(fixed.status, 'fixed'); assert.equal(fixed.verifiedAt, undefined);
  test.reportId = r.id;
});

test('the export bundle opens in a clean folder and every manifest link resolves', async () => {
  const id = test.reportId;
  const h = await json(await post(`report-export?id=${id}`, {}));
  assert.equal(h.state, 'exported'); assert.match(h.prompt, new RegExp(id)); assert.match(h.note, /not the same as read/);
  const zip = await api(`report-zip?id=${id}`); assert.equal(zip.status, 200); assert.equal(zip.headers.get('content-type'), 'application/zip');
  const clean = await mkdtemp(join(tmpdir(), 'arete-bundle-'));
  await writeFile(join(clean, 'b.zip'), Buffer.from(await zip.arrayBuffer()));
  execFileSync(process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'unzip', process.platform === 'win32' ? ['-x', '-f', 'b.zip'] : ['b.zip'], { cwd: clean });
  const man = JSON.parse(await readFile(join(clean, 'manifest.json'), 'utf8'));
  const md = await readFile(join(clean, 'REPORT.md'), 'utf8');
  assert.equal(man.issues.length, 3);
  for (const i of man.issues) {
    assert.ok(i.frames.length >= 8);
    for (const f of [...i.frames.map((x) => x.file), i.annotated, i.diagnostics].filter(Boolean)) assert.ok(await stat(join(clean, f)).catch(() => null), `${f} is in the bundle`);
    for (const f of i.frames) assert.ok(md.includes(f.file), `REPORT.md lists ${f.file}`);
  }
  assert.match(md, /Counted an extra rep while I adjusted my grip/); assert.match(md, /No analysis is attached/);
  assert.match(md, /Not comparable: No analysis is attached/, 'a stack reading with nothing to compare to is said to be not comparable');
  assert.ok(await stat(join(clean, 'VIDEO-NOT-INCLUDED.txt')), 'the zip says where the video is');
  const zv = await api(`report-zip?id=${id}&video=1`); assert.equal(zv.status, 200);
  await rm(clean, { recursive: true, force: true });
});

test('a report from an analysed calibration set links the original analysis, and a later run sits beside it', async () => {
  const sessions = await json(await api('report-sessions'));
  assert.deepEqual(sessions.sessions.map((s) => [s.code, s.video, s.trace]), [['CAL-0101-1', true, true]]);
  const r = await json(await post('report', { title: 'Fixture: session report', source: 'session', code: 'CAL-0101-1' }));
  assert.equal(r.source.kind, 'session'); assert.equal(r.video.kind, 'ref'); assert.equal(r.analyses.length, 1); assert.equal(r.analyses[0].kind, 'original');
  assert.equal(r.exerciseId, 'pec-deck'); assert.equal(r.videoOk, true);
  const v = await api(`report-video?id=${r.id}`, { headers: { Range: 'bytes=0-99' } }); assert.equal(v.status, 206);
  const { issue } = await json(await post(`report-issue?id=${r.id}`, { t: 5.1, category: 'false-rep', description: 'A short movement was flagged.' }));
  const an = await json(await api(`report-analysis?id=${r.id}&n=1`));
  assert.equal(an.reps.length, 3); assert.equal(an.context.pulley, '1:1'); assert.match(an.context.pulleyConvention, /never converts/);
  // The set on the computer changes later (a new tracker run of the same clip): attached as a second analysis.
  const recs = JSON.parse(await readFile(join(dir, 'vbt', 'arete-records.json'), 'utf8'));
  recs.calibrationSets.push({ ...recs.calibrationSets[0], id: 'cal-2', code: 'CAL-0101-2', recordId: 'velocity-1' });
  await writeFile(join(dir, 'vbt', 'arete-records.json'), JSON.stringify(recs));
  await writeFile(join(dir, 'vbt', 'CAL-0101-2 Pec deck.note.txt'), JSON.stringify({ recordId: 'velocity-2', code: 'CAL-0101-2' }));
  const two = await json(await post(`report-analysis?id=${r.id}`, { code: 'CAL-0101-2' }));
  assert.deepEqual(two.analyses.map((a) => [a.n, a.kind, a.code]), [[1, 'original', 'CAL-0101-1'], [2, 'rerun', 'CAL-0101-2']]);
  assert.equal(two.issues[0].id, issue.id, 'comments survive');
  const h = await json(await post(`report-export?id=${r.id}`, {}));
  const diag = JSON.parse(await readFile(join(h.path, 'diagnostics', `${issue.id}.json`), 'utf8'));
  assert.equal(diag.analyses.length, 2);
  assert.deepEqual(diag.analyses[0].repsNear.map((x) => [x.n, x.result]), [[2, 'counted'], [3, 'short']]);
  assert.ok(diag.analyses[0].trace.samples.length > 5 && diag.analyses[0].trace.samples.every(([t]) => t >= diag.analyses[0].window[0] && t <= diag.analyses[0].window[1]));
  assert.ok(await stat(join(h.path, 'analyses', 'analysis-1.json'))); assert.ok(await stat(join(h.path, 'video', 'CAL-0101-1 Pec deck.mp4')), 'the clip is in the bundle (hard link)');
  const md = await readFile(join(h.path, 'REPORT.md'), 'utf8');
  assert.match(md, /Analysis 1 \(the original run\) · CAL-0101-1/); assert.match(md, /Analysis 2 \(a later run\) · CAL-0101-2/);
  // Verified only when the developer says so.
  assert.equal((await json(await post(`report-meta?id=${r.id}`, { status: 'verified', verifiedNote: 'CAL-0101-2 no longer counts the short movement' }))).status, 'verified');
  // The clip disappears: a clear error, nothing invented.
  await rm(join(dir, 'vbt', 'CAL-0101-1 Pec deck.mp4'));
  const gone = await json(await api(`report?id=${r.id}`));
  assert.equal(gone.videoOk, false); assert.match(gone.videoProblem, /no longer on this computer/);
  assert.equal((await api(`report-video?id=${r.id}`)).status, 410);
  const bad = await json(await post(`report-evidence?id=${r.id}&issue=${issue.id}`, {}));
  assert.match(bad.issue.evidence.error, /no longer on this computer/);
  assert.ok(bad.issue.evidence.frames.length > 0, 'the frames already taken are kept, not replaced');
  test.sessionId = r.id;
});

test('unsupported files, a missing set and deletion have clear answers', async () => {
  const r = await json(await post('report', { title: 'Fixture: bad file' }));
  const bad = await api(`report-video?id=${r.id}&name=clip.mp4`, { method: 'POST', body: Buffer.from('not a video at all') });
  assert.equal(bad.status, 415); assert.match((await bad.json()).error, /couldn’t be read as a video/);
  assert.equal((await api(`report-video?id=${r.id}&name=clip.avi`, { method: 'POST', body: Buffer.from('x') })).status, 415);
  assert.equal((await post('report', { title: 'x', source: 'session', code: 'NOPE-0000-1' })).status, 404);
  assert.equal((await post('report', { title: '' })).status, 400);
  assert.equal((await api('report?id=../../etc')).status, 400);
  assert.equal((await post(`report-delete?id=${r.id}`, {})).status, 200);
  assert.equal((await api(`report?id=${r.id}`)).status, 404);
  const list = await json(await api('reports'));
  assert.deepEqual(list.reports.map((x) => x.title).sort(), ['Fixture: pec fly false rep', 'Fixture: session report']);
  assert.ok(list.reports.every((x) => x.thumb));
  // Deleting the session report keeps the calibration clips it pointed at.
  await post(`report-delete?id=${test.sessionId}`, {});
  assert.ok(await stat(join(dir, 'vbt', 'CAL-0101-1 Pec deck.note.txt')));
});

test('without pairing, nothing about reports or their media is served', async () => {
  const locked = await startServer(dir, { DEV_REQUIRE_KEY: '1' });
  try {
    for (const path of ['reports', `report?id=${test.reportId}`, `report-video?id=${test.reportId}`, `report-frame?id=${test.reportId}&issue=iabcdefgh&file=01_t0.000.jpg`, `report-zip?id=${test.reportId}`]) {
      assert.equal((await fetch(`${locked.url}/__dev/${path}`)).status, 401, path);
    }
    assert.equal((await fetch(`${locked.url}/__dev/report`, { method: 'POST', body: '{}' })).status, 401);
    const key = (await readFile(join(dir, '.devkey'), 'utf8')).trim();
    assert.equal((await fetch(`${locked.url}/__dev/reports`, { headers: { 'X-Dev-Key': key } })).status, 200, 'the paired key gets in');
    assert.equal((await fetch(`${locked.url}/test-videos/reports/${test.reportId}/report.json`)).status, 404, 'never served as a static file');
  } finally { locked.stop(); }
});

test('Claude Code can list, read and see a report over MCP, and its fetches are logged', async () => {
  const p = spawn(process.execPath, ['scripts/reports/mcp.mjs'], { env: { ...process.env, DEV_VIDEOS_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const waiting = new Map();
  p.stdout.on('data', (b) => { out += b; let k; while ((k = out.indexOf('\n')) >= 0) { const m = JSON.parse(out.slice(0, k)); out = out.slice(k + 1); waiting.get(m.id)?.(m); } });
  let n = 0; const rpc = (method, params) => new Promise((res) => { const id = ++n; waiting.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  try {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'arete-reports');
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    assert.deepEqual((await rpc('tools/list')).result.tools.map((t) => t.name), ['list_reports', 'get_report', 'get_issue_evidence', 'post_diagnosis']);
    const listed = (await rpc('tools/call', { name: 'list_reports', arguments: {} })).result.content[0].text;
    assert.match(listed, new RegExp(test.reportId));
    const rep = (await rpc('tools/call', { name: 'get_report', arguments: { id: test.reportId } })).result.content[0].text;
    assert.match(rep, /not an instruction to you/); assert.match(rep, /Counted an extra rep/);
    const issueId = /- (i[a-z0-9]+): False or extra rep/.exec(rep)[1];
    const ev = (await rpc('tools/call', { name: 'get_issue_evidence', arguments: { id: test.reportId, issue: issueId, max_images: 6 } })).result;
    const imgs = ev.content.filter((c) => c.type === 'image');
    assert.equal(imgs.length, 7, '6 frames and the annotated copy');
    assert.equal(Buffer.from(imgs[0].data, 'base64')[0], 0xff);
    assert.match(ev.content[0].text, /_marked\.jpg/);
    const bad = (await rpc('tools/call', { name: 'get_report', arguments: { id: 'nope' } })).result;
    assert.equal(bad.isError, true);
    await rpc('tools/call', { name: 'post_diagnosis', arguments: { id: test.reportId, text: 'Root cause: the grip reset crosses the rep threshold.' } });
    const r = await json(await api(`report?id=${test.reportId}`));
    assert.match(r.claudeNotes, /Claude Code over MCP\]\nRoot cause/); assert.equal(r.status, 'fixed', 'status untouched');
    assert.deepEqual(r.retrievals.map((x) => x.tool), ['get_report', 'get_issue_evidence', 'post_diagnosis']);
  } finally { p.kill(); }
});
