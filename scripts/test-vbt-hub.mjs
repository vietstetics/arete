// VBT hub routes against the real dev server, with temp folders and a generated video (no gym footage):
//   node scripts/test-vbt-hub.mjs [sheetsDir]
// Password gate → status from the sheets → upload is byte-identical (SHA-256) with resolution and fps read
// back → a cut-off upload leaves nothing → bad names and paths refused. Needs ffmpeg and ffprobe.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { mkdtemp, mkdir, cp, readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const tmp = await mkdtemp(join(tmpdir(), 'arete-vbt-hub-'));
let sheets = process.argv[2];
if (!sheets) {
  sheets = join(tmp, 'sheets');
  await mkdir(join(sheets, 'Quads'), { recursive: true });
  await cp('VBT speeds/Quads/Back squat', join(sheets, 'Quads', 'Back squat'), { recursive: true });
}
const video = join(tmp, 'IMG_0001.MOV');
execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=60', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
const body = await readFile(video);
const sha = (b) => createHash('sha256').update(b).digest('hex');

const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const videos = join(tmp, 'videos');
const dev = spawn(process.execPath, ['scripts/dev-server.mjs'], { env: { ...process.env, PORT: String(port), DEV_VIDEOS_DIR: videos, VALIDATION_DIR: join(tmp, 'validation'), VBT_SHEETS_DIR: sheets }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; dev.stdout.on('data', (d) => { log += d; }); dev.stderr.on('data', (d) => { log += d; });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { try { await fetch(base + '/vbt-hub.html'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

try {
  assert.equal((await fetch(base + '/__vbt/status')).status, 401, 'status needs the password');
  const pass = /^Password: (.+)$/m.exec(await readFile(join(videos, 'VBT DASHBOARD.txt'), 'utf8'))[1].trim();
  const login = (password) => fetch(base + '/__vbt/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  assert.equal((await login('wrong-guess')).status, 401);
  const ok = await login(pass.toUpperCase() + ' ');
  assert.equal(ok.status, 200, 'password is not case sensitive and spaces are trimmed');
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/);
  const H = { cookie };

  const st = await (await fetch(base + '/__vbt/status', { headers: H })).json();
  const bsq = st.muscles.find((m) => m.name === 'Quads').exercises.find((e) => e.name === 'Back squat');
  assert.ok(bsq && !bsq.stats.error, 'sheet read');
  console.log(`status: Back squat ${bsq.stats.reps} reps, ${bsq.stats.sets} sets, ${bsq.stats.days} days, ${bsq.stats.checked} checked (${bsq.stats.missed} missed, ${bsq.stats.extra} extra)`);

  const up = (qs, data, headers = {}) => fetch(`${base}/__vbt/upload?${new URLSearchParams(qs)}`, { method: 'POST', headers: { ...H, ...headers }, body: data });
  const q = { muscle: 'Quads', exercise: 'Back squat', name: 'IMG_0001.MOV', code: 'bsq-1212-1', mtime: String(Date.UTC(2026, 11, 12, 9)) };
  const r1 = await (await up(q, body)).json();
  assert.equal(r1.name, 'BSQ-1212-1 - IMG_0001.MOV');
  const saved = await readFile(join(sheets, 'Quads', 'Back squat', 'videos', r1.name));
  assert.equal(sha(saved), sha(body), 'saved file is byte-identical');
  assert.equal(r1.info.width, 1920); assert.equal(r1.info.height, 1080); assert.equal(Math.round(r1.info.fps), 60);
  console.log(`upload: ${r1.bytes} bytes, SHA-256 identical, read back as ${r1.info.width}x${r1.info.height} ${r1.info.fps} fps ${r1.info.codec}`);
  assert.equal((await (await up(q, body)).json()).already, true, 'same file again is not duplicated');

  // A connection cut before the end: nothing is kept, not even a part file.
  await new Promise((done) => {
    const rq = request(`${base}/__vbt/upload?${new URLSearchParams({ ...q, code: 'BSQ-1212-2' })}`, { method: 'POST', headers: { ...H, 'Content-Length': body.length } });
    rq.on('error', () => {}); rq.on('response', () => done());
    rq.write(body.subarray(0, body.length >> 1), () => setTimeout(() => { rq.destroy(); done(); }, 100));
  });
  let left = [];
  for (let i = 0; i < 30; i++) { left = await readdir(join(sheets, 'Quads', 'Back squat', 'videos')); if (left.length === 1) break; await new Promise((r) => setTimeout(r, 100)); }
  assert.deepEqual(left, [r1.name], `cut-off upload left nothing (found ${left.join(', ')})`);

  assert.equal((await up({ ...q, muscle: '..', exercise: 'Back squat' }, body)).status, 400, 'path outside refused');
  assert.equal((await up({ ...q, name: 'notes.txt' }, body)).status, 400, 'non-video refused');
  assert.equal((await up({ ...q, code: '../x' }, body)).status, 400, 'bad code refused');
  assert.equal((await fetch(`${base}/__vbt/upload?${new URLSearchParams(q)}`, { method: 'POST', body })).status, 401, 'upload needs the password');
  assert.equal((await fetch(base + '/VBT%20speeds/Quads/Back%20squat/videos/' + encodeURIComponent(r1.name))).status, 404, 'videos are not served as files');

  const st2 = await (await fetch(base + '/__vbt/status', { headers: H })).json();
  const v = st2.muscles.find((m) => m.name === 'Quads').exercises.find((e) => e.name === 'Back squat').videos;
  assert.equal(v.length, 1); assert.equal(new Date(v[0].at).toISOString(), '2026-12-12T09:00:00.000Z', 'recording time kept');
  console.log('VBT hub: all checks passed');
} catch (e) {
  console.log(log); throw e;
} finally {
  dev.kill();
}
