// Dev server: serves the app on your Wi-Fi so the phone can send gym clips straight into test-videos/
// on this computer, where the heavy pose analysis runs (scripts/extract-poses.mjs) instead of on the phone.
//
//   npm run dev                 then open the printed link on the phone (same Wi-Fi)
//   PORT=8790 npm run dev       another port
//
// The app shows a Dev button (top right) only when it is loaded from this server. The printed link carries
// a pairing key; without it nothing can be listed, uploaded or analysed. Videos never leave this computer:
// test-videos/ is gitignored and is not served to the browser.
import { createServer } from 'node:http';
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, readdir, stat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve, join, extname, basename, sep, relative } from 'node:path';
import { networkInterfaces, hostname } from 'node:os';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { validateAreas, bodyMapModule, recoveryBlock, homeBlock, replaceBlock } from '../features/muscles/services/bodyMap.js';
import { labVideoRoutes } from './validation/lab-videos.mjs';
import { reportRoutes } from './reports/server.mjs';
import { vbtHubRoutes } from './vbt-hub/server.mjs';

const root = resolve('.'), videosDir = resolve(process.env.DEV_VIDEOS_DIR || 'test-videos'), posesDir = join(videosDir, '.poses');
const PORT = +process.env.PORT || 8787;
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const MAX_UPLOAD = 4 * 1024 ** 3; // 4 GB: a long 4K clip
const GUIDE = 'WHAT TO RECORD.txt';
// Validation Lab videos (validation-data/videos, gitignored): sent by the lab page, checksum-checked.
const labVideos = labVideoRoutes({ dir: resolve(process.env.VALIDATION_DIR || 'validation-data'), root });
// Video reports (reports.html): test-videos/reports/, behind the same pairing check as everything else here.
let reports = null;

// One key per computer, kept with the videos, so the phone stays paired across restarts.
await mkdir(videosDir, { recursive: true });
const keyFile = join(videosDir, '.devkey');
let KEY = (await readFile(keyFile, 'utf8').catch(() => '')).trim();
if (!/^[a-f0-9]{24}$/.test(KEY)) { KEY = randomBytes(12).toString('hex'); await writeFile(keyFile, KEY); }
// The link that never changes: the computer's own name on the Wi-Fi (answered by Windows and macOS over
// mDNS), so it keeps working when the Wi-Fi hands out a new address.
// No code needed from the home network: any phone or computer on this Wi-Fi (private addresses only) is let
// in, so the links below are all there is. DEV_REQUIRE_KEY=1 brings the pairing code back (e.g. on a
// shared or public Wi-Fi, where everyone on it could otherwise add videos).
const OPEN = process.env.DEV_REQUIRE_KEY !== '1';
const HOST = `http://${hostname().toLowerCase()}.local:${PORT}`;
const LINK = OPEN ? `${HOST}/` : `${HOST}/?devkey=${KEY}`;
const keyOk =(k) => typeof k === 'string' && k.length === KEY.length && timingSafeEqual(Buffer.from(k), Buffer.from(KEY));
const onHomeNetwork = (addr) => {
  const a = String(addr || '').replace(/^::ffff:/, '');
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(a) || a === '::1' || /^f[cde]/i.test(a);
};

// ---- Static app files (never the videos, sources of the server functions, or anything private) ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2', '.task': 'application/octet-stream', '.tflite': 'application/octet-stream', '.onnx': 'application/octet-stream', '.bin': 'application/octet-stream', '.wasm': 'application/wasm' };
const BLOCKED_FILES = new Set(['package.json', 'package-lock.json', 'vercel.json', 'tsconfig.json', 'tsconfig.health.json']);
const BLOCKED_DIRS =new Set(['test-videos', 'validation-data', 'node_modules', 'api', 'scripts', 'docs', 'backups', 'native', 'ios', 'android', 'www', 'VBT speeds']);

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
  const parts = rel.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '') || BLOCKED_DIRS.has(parts[0]) || BLOCKED_FILES.has(rel) || !TYPES[extname(rel).toLowerCase()]) return send(res, 404, 'Not found');
  const file = resolve(root, rel);
  if (!file.startsWith(root + sep)) return send(res, 404, 'Not found');
  const s = await stat(file).catch(() => null);
  if (!s || !s.isFile()) return send(res, 404, 'Not found');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()], 'Content-Length': s.size, 'Cache-Control': 'no-store' });
  createReadStream(file).pipe(res);
}

// ---- Folders and clips ----
const safeName = (n) => typeof n === 'string' && n.length > 0 && n.length <= 120 && !n.startsWith('.') && !/[\\/:*?"<>|\x00-\x1f]/.test(n) && n.trim() === n;
async function folderPath(name) {
  if (!safeName(name)) return null;
  const p = join(videosDir, name);
  return (await stat(p).catch(() => null))?.isDirectory() ? p : null;
}
const posesFor = (folder, clip) => join(posesDir, folder, basename(clip, extname(clip)) + '.json');
const sheetFor = (folder, clip) => join(posesDir, 'sheets', `${folder} - ${basename(clip, extname(clip))}.jpg`);
const coverFor = (folder, clip) => join(videosDir, '.covers', folder, basename(clip, extname(clip)) + '.jpg');
const noteFor = (dir, clip) => join(dir, basename(clip, extname(clip)) + '.note.txt');

async function listFiles() {
  const folders = [];
  for (const d of (await readdir(videosDir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(videosDir, d.name);
    const names = await readdir(dir);
    const clips = [];
    for (const n of names.filter((n) => VIDEO.has(extname(n).toLowerCase())).sort()) {
      const s = await stat(join(dir, n));
      clips.push({
        name: n, size: s.size, added: s.mtimeMs,
        analysed: !!(await stat(posesFor(d.name, n)).catch(() => null)),
        sheet: !!(await stat(sheetFor(d.name, n)).catch(() => null)),
        cover: !!(await stat(coverFor(d.name, n)).catch(() => null)),
        note: (await readFile(noteFor(dir, n), 'utf8').catch(() => '')).trim(),
      });
    }
    const guide = names.includes(GUIDE) ? (await readFile(join(dir, GUIDE), 'utf8')).trim() : '';
    folders.push({ name: d.name, guide, clips });
  }
  return folders;
}

// ---- Pose analysis on this computer, one clip at a time ----
const jobs = []; // { id, folder, clip, state: queued|running|done|failed, log: [], started, ended }
let running = false;
function queueAnalysis(folder, clip) {
  const live = jobs.find((j) => j.folder === folder && j.clip === clip && (j.state === 'queued' || j.state === 'running'));
  if (live) return live;
  const job = { id: randomBytes(4).toString('hex'), folder, clip, state: 'queued', log: [] };
  jobs.push(job); if (jobs.length > 50) jobs.splice(0, jobs.length - 50);
  runNext();
  return job;
}
function runNext() {
  if (running) return;
  const job = jobs.find((j) => j.state === 'queued'); if (!job) return;
  running = true; job.state = 'running'; job.started = Date.now();
  const p = spawn(process.execPath, ['scripts/extract-poses.mjs', '--force', join(videosDir, job.folder, job.clip)], { cwd: root });
  const take = (b) => { for (const line of String(b).split(/\r?\n/)) if (line.trim()) { job.log.push(line.trim()); console.log(`  [${job.clip}] ${line.trim()}`); } if (job.log.length > 40) job.log.splice(0, job.log.length - 40); };
  p.stdout.on('data', take); p.stderr.on('data', take);
  // A clip deleted mid-analysis would leave the job running for ever.
  const gone = setInterval(async () => { if (!(await stat(join(videosDir, job.folder, job.clip)).catch(() => null))) { job.log.push('error: the video was deleted'); p.kill(); } }, 5000);
  p.on('close', (code) => {
    clearInterval(gone);
    job.ended = Date.now();
    job.state = code === 0 && !job.log.some((l) => l.startsWith('error:')) ? 'done' : 'failed';
    running = false;
    // A rename asked for while it was being analysed (the file is open until now).
    const to = job.renameTo; job.renameTo = null;
    (to ? moveClip(job.folder, job.clip, to).then(() => { job.clip = to; }).catch((e) => console.log(`  rename failed: ${e.message}`)) : Promise.resolve()).then(runNext);
  });
}
// Renames a clip with everything that belongs to it: note, landmarks, frame sheet, cover.
async function moveClip(folder, clip, to) {
  const dir = join(videosDir, folder);
  await rename(join(dir, clip), join(dir, to));
  for (const f of [(c) => noteFor(dir, c), (c) => posesFor(folder, c), (c) => sheetFor(folder, c), (c) => coverFor(folder, c)]) await rename(f(clip), f(to)).catch(() => {});
  // The phone-video ledger follows the new name, so a retry still finds it.
  const seen = JSON.parse(await readFile(join(dir, '.clipkeys.json'), 'utf8').catch(() => '{}'));
  if (Object.values(seen).includes(clip)) { for (const k in seen) if (seen[k] === clip) seen[k] = to; await writeFile(join(dir, '.clipkeys.json'), JSON.stringify(seen)).catch(() => {}); }
  console.log(`Renamed ${folder}/${clip} → ${to}`);
}
const publicJob = (j) => ({ id: j.id, folder: j.folder, clip: j.clip, renameTo: j.renameTo || null, state: j.state, last: j.log[j.log.length - 1] || '', started: j.started, ended: j.ended });

// ---- What Claude can see (vbt-status) ----
const CODE_RE = /\b[A-Z0-9]{2,4}-\d{4}-\d{1,3}\b/g;
const codesIn = (s) => [...new Set(String(s || '').toUpperCase().match(CODE_RE) || [])];
async function readJsonFile(f) { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return null; } }
async function fileInfo(f) { const s = await stat(f).catch(() => null); return s ? { at: s.mtimeMs, size: s.size } : null; }
async function clipsUnder(folder, depth = 2) {
  const out = [], base = join(videosDir, folder);
  async function walk(dir, d) {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.')) continue;
      const p = join(dir, e.name);
      if (e.isDirectory() && d > 0) { await walk(p, d - 1); continue; }
      if (!VIDEO.has(extname(e.name).toLowerCase())) continue;
      const rel = relative(base, p).split(sep).join('/'), top = rel.includes('/') ? null : e.name;
      const note = (await readFile(noteFor(dir, e.name), 'utf8').catch(() => '')).trim();
      const s = await stat(p);
      out.push({
        name: rel, size: s.size, codes: codesIn(rel + ' ' + note),
        framesRead: top ? !!(await stat(posesFor(folder, top)).catch(() => null)) : false,
        sheet: top ? !!(await stat(sheetFor(folder, top)).catch(() => null)) : false,
      });
    }
  }
  await walk(base, depth);
  return out;
}
async function vbtStatus() {
  const vbt = join(videosDir, 'vbt'), sbx = join(videosDir, 'sandbox');
  const recs = await readJsonFile(join(vbt, 'arete-records.json'));
  const tracker = await readJsonFile(join(vbt, 'tracker.json'));
  const sandbox = await readJsonFile(join(sbx, 'sandbox.json'));
  const trackerCodes = [];
  if (tracker) for (const doc of Object.values(tracker)) for (const s of doc?.sets || []) if (s?.code) trackerCodes.push(String(s.code).toUpperCase());
  return {
    records: recs ? { exportedAt: recs.exportedAt || null, count: (recs.records || []).length, codes: [...new Set((recs.records || []).map((r) => String(r?.code || '').toUpperCase()).filter(Boolean))] } : null,
    tracker: tracker ? { ...(await fileInfo(join(vbt, 'tracker.json'))), sets: trackerCodes.length, codes: [...new Set(trackerCodes)] } : null,
    clips: await clipsUnder('vbt'),
    sandbox: sandbox ? { exportedAt: sandbox.exportedAt || null, tries: (sandbox.tries || []).length, definitions: Object.keys(sandbox.definitions || {}).length, codes: (sandbox.tries || []).map((t) => t.code).filter(Boolean) } : null,
    sandboxClips: await clipsUnder('sandbox', 0),
    report: await fileInfo(join(vbt, 'REPORT.md')),
  };
}

// ---- HTTP ----
function send(res, code, body, type = 'text/plain; charset=utf-8') {
  const buf = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': typeof body === 'string' ? type : 'application/json', 'Cache-Control': 'no-store' });
  res.end(buf);
}
async function readJson(req, max = 100_000) {
  let s = ''; for await (const c of req) { s += c; if (s.length > max) throw new Error('too big'); }
  return JSON.parse(s || '{}');
}

const keysFile = (dir) => join(dir, '.clipkeys.json');
async function receivedClip(dir, key, size) {
  if (!key) return null;
  const seen = JSON.parse(await readFile(keysFile(dir), 'utf8').catch(() => '{}'));
  const name = seen[key];
  if (!name) return null;
  const st = await stat(join(dir, name)).catch(() => null);
  return st && (!size || st.size === size) ? name : null;
}
async function rememberClip(dir, key, name) {
  const seen = JSON.parse(await readFile(keysFile(dir), 'utf8').catch(() => '{}'));
  seen[String(key).slice(0, 200)] = name;
  await writeFile(keysFile(dir), JSON.stringify(seen));
}

async function api(req, res, url) {
  const route = url.pathname.slice('/__dev/'.length);
  const authed = keyOk(req.headers['x-dev-key'] || url.searchParams.get('key')) || (OPEN && onHomeNetwork(req.socket.remoteAddress));
  // The key goes back with the answer so pages that send it keep working without anyone typing it.
  if (route === 'ping') return send(res, 200, authed ? { dev: true, paired: true, link: LINK, key: KEY } : { dev: true, paired: false });
  if (!authed) return send(res, 401, { error: 'Not paired: open the link this computer printed.' });

  // Body map (body-map.html): the named areas drawn over the muscle diagram. Saved as the data file, and
  // written into the shapes Recovery (and so Training) and Home draw.
  if (route === 'bodymap' && req.method === 'POST') {
    const areas = validateAreas((await readJson(req, 2_000_000)).areas);
    const rec = join(root, 'recovery.html'), home = join(root, 'index.html');
    const [recHtml, homeHtml] = await Promise.all([readFile(rec, 'utf8'), readFile(home, 'utf8')]);
    const nextRec = replaceBlock(recHtml, recoveryBlock(areas)), nextHome = replaceBlock(homeHtml, homeBlock(areas));
    await writeFile(join(root, 'features/muscles/data/bodyMap.js'), bodyMapModule(areas));
    await writeFile(rec, nextRec); await writeFile(home, nextHome);
    console.log(`  body map saved: ${areas.length} areas`);
    return send(res, 200, { ok: true, count: areas.length });
  }

  // Arete's set records for the Vitruve batch tool (vbt-dashboard.html "Export for Claude").
  if (route === 'vbt-records' && req.method === 'POST') {
    const body = await readJson(req, 30_000_000);
    if (!Array.isArray(body.records)) return send(res, 400, { error: 'Expected records' });
    const dir = join(videosDir, 'vbt'); await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'arete-records.json'), JSON.stringify(body));
    console.log(`  vbt records saved: ${body.records.length}${Array.isArray(body.calibrationSets) ? `, ${body.calibrationSets.length} calibration sets` : ''}`);
    return send(res, 200, { ok: true, records: body.records.length });
  }

  // Calibration sets' raw side (calibrate.html): each set record with its trace and taps, one file per set in
  // test-videos/vbt/calibration/. A file already received is never overwritten (the phone never edits them).
  if (route === 'calibration-raw' && req.method === 'POST') {
    const body = await readJson(req, 30_000_000);
    if (!Array.isArray(body.entries)) return send(res, 400, { error: 'Expected entries' });
    const dir = join(videosDir, 'vbt', 'calibration'); await mkdir(dir, { recursive: true });
    let added = 0;
    for (const e of body.entries) {
      const id = String(e?.id || '').replace(/[^A-Za-z0-9._-]/g, '');
      if (!id) continue;
      const file = join(dir, `${id}.json`);
      if (await stat(file).catch(() => null)) continue;
      await writeFile(file, JSON.stringify(e)); added++;
    }
    console.log(`  calibration traces: ${added} new of ${body.entries.length}`);
    return send(res, 200, { ok: true, added });
  }

  // Body sandbox (body-sandbox.html "Send to Claude"): every try's numbers and pose points, and the
  // definitions. The videos come through 'upload' into the sandbox folder.
  if (route === 'sandbox' && req.method === 'POST') {
    const body = await readJson(req, 30_000_000);
    if (!Array.isArray(body.tries) || typeof body.definitions !== 'object') return send(res, 400, { error: 'Expected tries and definitions' });
    const dir = join(videosDir, 'sandbox'); await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'sandbox.json'), JSON.stringify(body));
    console.log(`  sandbox saved: ${body.tries.length} tries, ${Object.keys(body.definitions).length} definitions`);
    return send(res, 200, { ok: true, tries: body.tries.length });
  }

  // What this computer has for Claude (Speed accuracy's "What Claude can see"): exported records, the
  // pulled tracker, every clip with whether its frames were read, the sandbox and the last report.
  if (route === 'vbt-status' && req.method === 'GET') return send(res, 200, await vbtStatus());
  // The 360° validation matrix (npm run validation:360) for validation-360.html: read-only, matrix or cells only.
  if (route === 'validation-360' && req.method === 'GET') {
    const which = url.searchParams.get('file') === 'cells' ? 'cells.json' : 'matrix.json';
    const text = await readFile(join(root, 'docs', 'validation-360', which), 'utf8').catch(() => null);
    return text ? send(res, 200, text, 'application/json') : send(res, 404, { error: 'No run yet: npm run validation:360' });
  }
  if (route.startsWith('lab-') && await labVideos(route, req, res, url, send)) return;
  if (route.startsWith('report') && await (reports ||= reportRoutes({ videosDir, root, readJson, send }))(route, req, res, url)) return;

  if (route === 'files' && req.method === 'GET') return send(res, 200, { folders: await listFiles(), jobs: jobs.map(publicJob) });

  if (route === 'folder' && req.method === 'POST') {
    const { name } = await readJson(req);
    if (!safeName(name) || name.length > 60) return send(res, 400, { error: 'Use letters, numbers and spaces (up to 60).' });
    await mkdir(join(videosDir, name), { recursive: true });
    return send(res, 200, { ok: true });
  }

  // A phone video already received (by its key from the phone's vault): a retry after a lost reply must
  // not make a second copy. The ledger of keys sits in the folder as .clipkeys.json.
  if (route === 'upload-check') {
    const dir = await folderPath(url.searchParams.get('folder'));
    if (!dir) return send(res, 400, { error: 'Pick a folder.' });
    return send(res, 200, { have: await receivedClip(dir, url.searchParams.get('clipKey'), +url.searchParams.get('size')) });
  }

  if (route === 'upload' && req.method === 'POST') {
    const dir = await folderPath(url.searchParams.get('folder'));
    let name = basename(url.searchParams.get('name') || '');
    if (!dir) { console.log('  refused: no such folder'); return send(res, 400, { error: 'Pick a folder.' }); }
    if (!safeName(name) || !VIDEO.has(extname(name).toLowerCase())) { console.log(`  refused name: ${JSON.stringify(name)}`); return send(res, 400, { error: 'Only .mp4, .mov, .m4v or .webm videos.' }); }
    if (+req.headers['content-length'] > MAX_UPLOAD) return send(res, 413, { error: 'Over 4 GB.' });
    const clipKey = url.searchParams.get('clipKey');
    const have = await receivedClip(dir, clipKey, +req.headers['content-length']);
    if (have) { await new Promise((r) => { req.on('end', r); req.on('error', r); req.resume(); }); console.log(`  already have ${basename(dir)}/${have}`); return send(res, 200, { ok: true, name: have, already: true }); }
    // Never overwrite: a clip with the same name gets " (2)", " (3)", …
    const stem = basename(name, extname(name)), ext = extname(name);
    for (let i = 2; await stat(join(dir, name)).catch(() => null); i++) name = `${stem} (${i})${ext}`;
    const part = join(dir, `.${name}.part`);
    console.log(`Receiving ${basename(dir)}/${name} (${(+req.headers['content-length'] / 1024 ** 2 || 0).toFixed(1)} MB)…`);
    let bytes = 0, tooBig = false;
    await new Promise((done, fail) => {
      const out = createWriteStream(part);
      req.on('data', (c) => { bytes += c.length; if (bytes > MAX_UPLOAD && !tooBig) { tooBig = true; req.unpipe(out); out.destroy(); req.resume(); fail(new Error('Over 4 GB.')); } });
      req.on('aborted', () => { out.destroy(); fail(new Error('Upload stopped.')); });
      out.on('error', fail); out.on('finish', done);
      req.pipe(out);
    }).catch(async (e) => { await rm(part, { force: true }); throw e; });
    await rename(part, join(dir, name));
    if (clipKey) await rememberClip(dir, clipKey, name);
    const note = (url.searchParams.get('note') || '').slice(0, 2000).trim();
    if (note) await writeFile(noteFor(dir, name), note + '\n');
    const folder = basename(dir);
    console.log(`Added ${folder}/${name} (${(bytes / 1024 ** 2).toFixed(1)} MB)`);
    const job = url.searchParams.get('analyse') === '1' ? queueAnalysis(folder, name) : null;
    return send(res, 200, { ok: true, name, job: job && publicJob(job) });
  }

  if (route === 'note' && req.method === 'POST') {
    const { folder, clip, text } = await readJson(req);
    const dir = await folderPath(folder);
    if (!dir || !safeName(clip) || !(await stat(join(dir, clip)).catch(() => null))) return send(res, 404, { error: 'No such clip.' });
    const t = String(text || '').slice(0, 2000).trim();
    if (t) await writeFile(noteFor(dir, clip), t + '\n'); else await rm(noteFor(dir, clip), { force: true });
    return send(res, 200, { ok: true });
  }

  if (route === 'rename' && req.method === 'POST') {
    const { folder, clip, to } = await readJson(req);
    const dir = await folderPath(folder);
    if (!dir || !safeName(clip) || !(await stat(join(dir, clip)).catch(() => null))) return send(res, 404, { error: 'No such clip.' });
    if (!safeName(to) || !VIDEO.has(extname(to).toLowerCase())) return send(res, 400, { error: 'That name can’t be used for a file.' });
    if (await stat(join(dir, to)).catch(() => null) || jobs.some((j) => j.folder === folder && j.renameTo === to)) return send(res, 409, { error: 'A clip with that name is already in this folder.' });
    // Being analysed: the file is open, so it's renamed the moment analysis ends.
    const live = jobs.find((j) => j.folder === folder && j.clip === clip && j.state === 'running');
    if (live) { live.renameTo = to; console.log(`Will rename ${folder}/${clip} → ${to} after analysis`); return send(res, 200, { ok: true, name: to, later: true }); }
    await moveClip(folder, clip, to);
    for (const j of jobs) if (j.folder === folder && j.clip === clip && j.state === 'queued') j.clip = to;
    return send(res, 200, { ok: true, name: to });
  }

  if (route === 'analyse' && req.method === 'POST') {
    const { folder, clip } = await readJson(req);
    const dir = await folderPath(folder);
    if (!dir || !safeName(clip) || !(await stat(join(dir, clip)).catch(() => null))) return send(res, 404, { error: 'No such clip.' });
    return send(res, 200, { job: publicJob(queueAnalysis(folder, clip)) });
  }

  // Cover picture: one frame, taken on the phone as the video uploads (no video decoder needed here).
  if (route === 'cover' && req.method === 'POST') {
    const folder = url.searchParams.get('folder'), clip = url.searchParams.get('clip');
    const dir = await folderPath(folder);
    if (!dir || !safeName(clip) || !(await stat(join(dir, clip)).catch(() => null))) return send(res, 404, { error: 'No such clip.' });
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > 2 * 1024 ** 2) return send(res, 413, { error: 'Cover too big.' }); chunks.push(c); }
    const buf = Buffer.concat(chunks);
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return send(res, 400, { error: 'Not a JPEG.' });
    const f = coverFor(folder, clip);
    await mkdir(join(videosDir, '.covers', folder), { recursive: true });
    await writeFile(f, buf);
    return send(res, 200, { ok: true });
  }
  if (route === 'cover' && req.method === 'GET') {
    const folder = url.searchParams.get('folder'), clip = url.searchParams.get('clip');
    if (!(await folderPath(folder)) || !safeName(clip)) return send(res, 404, 'Not found');
    const f = coverFor(folder, clip), s = await stat(f).catch(() => null);
    if (!s) return send(res, 404, 'No cover');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': s.size, 'Cache-Control': 'no-store' });
    return createReadStream(f).pipe(res);
  }
  // The video itself, to watch on the phone (ranges, so it can seek without downloading it all).
  if (route === 'video' && req.method === 'GET') {
    const folder = url.searchParams.get('folder'), clip = url.searchParams.get('clip');
    const dir = await folderPath(folder);
    if (!dir || !safeName(clip) || !VIDEO.has(extname(clip).toLowerCase())) return send(res, 404, 'Not found');
    const f = join(dir, clip), s = await stat(f).catch(() => null);
    if (!s) return send(res, 404, 'Not found');
    const type = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' }[extname(clip).toLowerCase()];
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let start = m[1] ? +m[1] : Math.max(0, s.size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], s.size - 1) : s.size - 1;
      if (start > end || start >= s.size) { res.writeHead(416, { 'Content-Range': `bytes */${s.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${s.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
      return createReadStream(f, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': s.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    return createReadStream(f).pipe(res);
  }

  if (route === 'sheet' && req.method === 'GET') {
    const folder = url.searchParams.get('folder'), clip = url.searchParams.get('clip');
    if (!(await folderPath(folder)) || !safeName(clip)) return send(res, 404, 'Not found');
    const f = sheetFor(folder, clip);
    const s = await stat(f).catch(() => null);
    if (!s) return send(res, 404, 'Not analysed yet');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': s.size, 'Cache-Control': 'no-store' });
    return createReadStream(f).pipe(res);
  }

  return send(res, 404, { error: 'Unknown' });
}

// VBT hub (vbt-hub.html): its own password, home network only.
const vbtHub = await vbtHubRoutes({ sheetsDir: resolve(process.env.VBT_SHEETS_DIR || 'VBT speeds'), videosDir, host: HOST, send, readJson, onHomeNetwork });

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname.startsWith('/__vbt/')) return await vbtHub(req, res, url);
    if (url.pathname.startsWith('/__dev/')) {
      if (!/^\/__dev\/(ping|files|sheet|cover|video|report-frame|report-video|report-thumb|reports|report)$/.test(url.pathname)) console.log(`${new Date().toLocaleTimeString()} ${req.method} ${url.pathname}${url.searchParams.get('folder') ? ' ' + url.searchParams.get('folder') + '/' + (url.searchParams.get('name') || '') : ''}`);
      return await api(req, res, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return await serveStatic(req, res, url.pathname);
  } catch (e) {
    console.log(`  failed: ${e.message}`);
    if (!res.headersSent) send(res, 400, { error: e.message || 'Failed' }); else res.destroy();
  }
});
server.requestTimeout = 0; // big uploads over Wi-Fi take minutes
server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const q = OPEN ? '' : `?devkey=${KEY}`;
  const pages = [['VBT hub (upload videos, progress; password in VBT DASHBOARD.txt)', 'vbt-hub.html'], ['Validation Lab', 'validation-lab.html'], ['Speed accuracy (VBT dashboard)', 'vbt-dashboard.html'], ['Calibrate', 'calibrate.html'], ['Video reports', 'reports.html'], ['360° validation', 'validation-360.html'], ['Barbell camera', 'curl-lab.html'], ['Body sandbox', 'body-sandbox.html'], ['Velocity lab', 'velocity-lab.html'], ['App home', '']];
  const now = ips.map((ip) => `http://${ip}:${PORT}/${q}`);
  const text = [
    `Arete dev links. Bookmark these on the phone (same Wi-Fi as this computer). They don't change${OPEN ? ' and need no code' : ''}:`,
    '',
    ...pages.flatMap(([n, p]) => [`${n}:`, `  ${HOST}/${p}${q}`]),
    '',
    `If the .local links don't open, this Wi-Fi's address right now (it can change):`,
    ...now.map((l) => '  ' + l),
    ...(OPEN ? ['', 'Anyone on this Wi-Fi can open these. On a shared Wi-Fi, start the server with DEV_REQUIRE_KEY=1.'] : []),
    '',
  ].join('\n');
  console.log(`\nArete dev server: videos go to ${relative(root, videosDir) || videosDir}/\n`);
  console.log(text);
  console.log(`On this computer: http://localhost:${PORT}/${q}`);
  console.log('Ctrl+C to stop.\n');
  // Kept next to the videos too, for when the server runs in the background (npm run dev:autostart).
  writeFile(join(videosDir, 'DEV LINK.txt'), text).catch(() => {});
});
