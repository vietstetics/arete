// The Validation Lab in a real (headless) browser, end to end, against the local Supabase stand-in running
// supabase/validation.sql: lab page → record form → camera page in lab mode (demo curl, synthetic poses) →
// saved package → readings typed on the review page → matches → Save and send (rows, pose file, and a
// video through the laptop route with its checksum) → the CLI pulls it. Plumbing only, never accuracy.
//
//   node scripts/test-validation-browser.mjs        (CHROME_PATH to pick the browser)
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, readdir } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startFakeSupabase } from './validation/fake-supabase.mjs';
import { labVideoRoutes } from './validation/lab-videos.mjs';
import { createLabClient, signInPassword } from '../features/validation/rest.js';
import { setupProject, addParticipant } from '../features/validation/labdb.js';

const root = process.cwd();
const EMAIL = 'lab-dev@example.test', PASSWORD = 'correct horse battery staple';
const dir = await mkdtemp(join(tmpdir(), 'arete-lab-browser-'));
const fake = await startFakeSupabase({ users: [{ email: EMAIL, password: PASSWORD, developer: true }] });
const lab = labVideoRoutes({ dir, root });
const KEY = 'test-dev-key';
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/__dev/')) {
    const route = url.pathname.slice(7);
    if (route === 'ping') return send(res, 200, { dev: true, paired: true, key: KEY });
    if ((req.headers['x-dev-key'] || url.searchParams.get('key')) !== KEY) return send(res, 401, { error: 'not paired' });
    if (route.startsWith('lab-') && await lab(route, req, res, url, send)) return;
    return send(res, 404, { error: 'no route' });
  }
  try {
    const path = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const body = await readFile(path);
    res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json' })[extname(path)] || 'application/octet-stream');
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

function cli(...args) {
  const env = { ...process.env, SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: fake.anonKey, VALIDATION_EMAIL: EMAIL, VALIDATION_PASSWORD: PASSWORD, VALIDATION_DIR: dir };
  return new Promise((ok) => { const p = spawn(process.execPath, [join(root, 'scripts/validation/cli.mjs'), ...args], { cwd: root, env }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => ok({ code, out })); });
}

let browser, ok = false;
try {
  // The lab's developer sets up the project and one participant (with consent).
  const session = await signInPassword({ url: fake.url, anonKey: fake.anonKey, email: EMAIL, password: PASSWORD });
  const client = createLabClient({ url: fake.url, anonKey: fake.anonKey, session });
  await setupProject(client);

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(base) || r.url().startsWith(fake.url) ? r.continue() : r.abort()));
  await page.evaluateOnNewDocument((cfg) => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    localStorage.setItem('arete_session', JSON.stringify({ email: 'lab-browser@example.test' }));
    localStorage.setItem('arete.lab.url', cfg.url); localStorage.setItem('arete.lab.key', cfg.anonKey);
    if (!localStorage.getItem('arete.lab.session')) localStorage.setItem('arete.lab.session', JSON.stringify(cfg.session));
    const original = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => original(fn, ms > 30 && ms < 35 ? 0 : ms, ...args);
  }, { url: fake.url, anonKey: fake.anonKey, session });

  // SHOTS=<folder> saves phone screenshots of the main pages (for checking the layout by eye).
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), fullPage: true }); };
  // 0. First visit: the Workouts tab asks for the lifter's height and consent, and makes them P01.
  await page.goto(`${base}/validation-lab.html`);
  await page.waitForSelector('#su');
  await shot('0-welcome');
  await page.type('#su-h', '178');
  await page.click('#su-ok');
  await page.click('#su button[type=submit]');
  await page.waitForFunction(() => document.querySelectorAll('.exc').length === 28, { timeout: 10000 });
  const p01 = await client.select('val_participants', { code: 'eq.P01' });
  assert.equal(p01.length, 1); assert.equal(p01[0].partition, 'mixed'); assert.ok(p01[0].consent_at);
  const home = await page.$eval('main', (m) => m.textContent);
  assert.match(home, /Barbell.*Back squat\s*0 \/ 150.*Next: Session 1, video 1/s, home.slice(0, 400));
  assert.match(home, /Core.*Hanging leg raise/s, 'every body part from the tracker');

  // 0b. Typing a set, like the tracker: one rep the Vitruve missed, one Arete missed.
  await shot('1-workouts');
  await page.click('a.exc[href="#ex/bb-back-squat"]');
  await page.waitForSelector('a[href="#add/bb-back-squat"]');
  assert.match(await page.$eval('main', (m) => m.textContent), /Also covers.*Lunge \(barbell\).*Variations.*High-bar/s);
  await page.click('a[href="#add/bb-back-squat"]');
  await page.waitForSelector('#ty-rows input');
  assert.equal(await page.$eval('#ty-slot', (s) => s.value), 's1-1', 'the next video in the plan is picked');
  assert.equal(await page.$eval('[data-chips="clip"] [aria-pressed="true"]', (b) => b.dataset.v), 'bar', 'a barbell clips to the bar');
  await page.type('#ty-load', '100');
  const typeRep = async (i, vit, are) => { if (vit) await page.type(`[data-i="${i}"][data-k="vit"]`, vit); if (are) await page.type(`[data-i="${i}"][data-k="are"]`, are); };
  await typeRep(0, '0.60', '0.62'); await typeRep(1, '0.58', '0.57'); await typeRep(2, '0.55', ''); await typeRep(3, '', '0.50');
  assert.equal(await page.$eval('#d0', (c) => c.textContent), '+3.3%');
  await page.click('[data-chips="angle"] [data-v="20-40"]');
  await page.click('[data-check="cable"]');
  await shot('2-type-a-set');
  await page.click('#ty button[type=submit]');
  await page.waitForFunction(() => location.hash === '#ex/bb-back-squat' && /Set saved/.test(document.querySelector('main').textContent), { timeout: 10000 });
  await shot('3-exercise');
  const typedTxt = await page.$eval('main', (m) => m.textContent);
  assert.match(typedTxt, /2 \/ 150paired reps/, typedTxt.slice(0, 400));
  assert.match(typedTxt, /1 \/ 6sessions/);
  assert.match(typedTxt, /Session 1 · Side-on · Mid 2–3 m · Bar height · Right\s*● ○ ○ ○ ○/);
  const typed = (await client.select('val_sessions', { exercise_key: 'eq.bb-back-squat' }))[0];
  assert.equal(typed.camera.source, 'typed'); assert.equal(typed.camera.slot, 's1-1'); assert.equal(typed.camera.angle, '20-40'); assert.equal(typed.camera.angle_deg, 30);
  assert.equal(typed.camera.kind, 'speed'); assert.equal(typed.reference.clip, 'bar'); assert.equal(typed.reference.cableAligned, true); assert.equal(typed.status, 'complete');
  const [tReps, tRefs, tMatches] = await Promise.all(['val_reps', 'val_references', 'val_matches'].map((t) => client.select(t, { session_id: `eq.${typed.id}` })));
  assert.deepEqual(tReps.map((r) => r.mcv).sort(), [0.5, 0.57, 0.62]);
  assert.deepEqual(tRefs.map((r) => r.mcv).filter((v) => v != null).sort(), [0.55, 0.58, 0.6]);
  assert.equal(tRefs.length, 4, 'the rep the Vitruve missed is a reading without a speed');
  assert.equal(tMatches.filter((m) => m.rep_id).length, 3);
  // Open it, fix a typo: the old set is marked removed and its numbers and choices come back in a new form.
  await page.click(`a[href="#session/${typed.id}"]`);
  await page.waitForFunction((id) => location.hash === `#set/${id}`, { timeout: 10000 }, typed.id);
  await page.waitForSelector('#fix');
  await shot('4-set');
  await page.click('#fix');
  await page.waitForFunction(() => location.hash === '#add/bb-back-squat' && document.querySelector('[data-i="0"][data-k="vit"]')?.value === '0.6', { timeout: 10000 });
  assert.equal(await page.$eval('#ty-slot', (s) => s.value), 's1-1');
  assert.equal(await page.$eval('[data-chips="angle"] [aria-pressed="true"]', (b) => b.dataset.v), '20-40');
  assert.equal(await page.$eval('[data-check="cable"]', (c) => c.checked), true);
  assert.equal((await client.select('val_sessions', { id: `eq.${typed.id}` }))[0].status, 'discarded');
  await page.$eval('[data-i="0"][data-k="are"]', (el) => { el.value = '0.61'; el.dispatchEvent(new Event('input')); });
  await page.click('#ty button[type=submit]');
  await page.waitForFunction(() => location.hash === '#ex/bb-back-squat' && /Set saved/.test(document.querySelector('main').textContent), { timeout: 10000 });
  assert.match(await page.$eval('main', (m) => m.textContent), /2 \/ 150paired reps/);
  const live2 = (await client.select('val_sessions', { exercise_key: 'eq.bb-back-squat', status: 'eq.complete' }));
  assert.equal(live2.length, 1);
  assert.ok((await client.select('val_reps', { session_id: `eq.${live2[0].id}` })).some((r) => r.mcv === 0.61));
  // A variation check: one set of Low-bar, kept out of the main numbers, judged on its own.
  await page.click('a[href="#add/bb-back-squat"]');
  await page.waitForSelector('#ty-var');
  await page.select('#ty-var', 'Low-bar');
  await page.select('#ty-slot', '');
  assert.equal(await page.$eval('#ty-load', (el) => el.value), '100', 'the weight is remembered from the last set');
  await typeRep(0, '0.50', '0.505'); await typeRep(1, '0.48', '0.486');
  await page.click('#ty button[type=submit]');
  await page.waitForFunction(() => location.hash === '#ex/bb-back-squat' && /Set saved/.test(document.querySelector('main').textContent), { timeout: 10000 });
  const varTxt = await page.$eval('main', (m) => m.textContent);
  assert.match(varTxt, /2 \/ 150paired reps/, 'the variation check is not in the main count');
  assert.match(varTxt, /Low-bar\s*\+1\.1% ✓ transfers/);

  // 1. Every section renders for a developer.
  for (const sec of ['workouts', 'more', 'ex/lat-pulldown', 'add/bb-deadlift', 'overview','roadmap', 'record', 'participants', 'exercises', 'recordings', 'references', 'analytics', 'benchmarks', 'regression', 'data', 'final']) {
    await page.goto(`${base}/validation-lab.html#${sec}`);
    await page.waitForFunction(() => document.querySelector('main h1'), { timeout: 10000 });
    const t = await page.$eval('main', (m) => m.textContent);
    assert.ok(!/is not a function|undefined is not|Cannot read/.test(t), `${sec}: ${t.slice(0, 300)}`);
    assert.equal(await page.$('main .msg.err'), null, `${sec}: ${await page.$eval('main', (m) => m.textContent.slice(0, 300))}`);
  }
  assert.ok((await page.$eval('main', (m) => m.textContent)).includes('still independent'));

  // 2. The record form makes a package and opens the camera page in lab mode.
  await page.goto(`${base}/validation-lab.html#record`);
  await page.waitForSelector('#rec');
  await page.select('#r-ex', 'cable-curl');
  await page.$eval('#r-load', (el) => { el.value = '12'; });
  await page.$eval('#r-hcm', (el) => { el.value = '178'; });
  await page.select('#r-att', 'dumbbell');
  await Promise.all([page.waitForNavigation(), page.click('#rec button[type=submit]')]);
  const camUrl = page.url();
  assert.match(camUrl, /curl-lab\.html\?ex=curl&lab=S-\d{8}-[a-z0-9]+/);
  const id = new URL(camUrl).searchParams.get('lab');

  // 3. The camera page records the demo set and saves it to the phone's lab store.
  await page.goto(`${camUrl}&demo=1&debug=1`);
  await page.waitForFunction(() => window.__lab?.pkg, { timeout: 10000 });
  await page.$eval('#kg-in', (el) => { el.value = '12'; el.dispatchEvent(new Event('input')); });
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__labSaved, { timeout: 40000 });
  const saved = await page.evaluate(() => window.__labSaved);
  assert.equal(saved.id, id);
  assert.ok(saved.frames > 100, JSON.stringify(saved));
  assert.ok(saved.reps >= 5, JSON.stringify(saved));
  assert.equal(await page.$eval('#lab-next', (a) => a.hidden), false);
  const counted = await page.evaluate(async (sid) => { const { getPackage } = await import('./features/validation/labStore.js'); const p = await getPackage(sid); return p.live.filter((r) => r.classification === 'counted').length; }, id);
  assert.equal(counted, 5);
  // The demo has no camera, so no video: give the package a small stand-in video to exercise the laptop route.
  await page.evaluate(async (sid) => {
    const { getPackage, savePackage, putBlob } = await import('./features/validation/labStore.js');
    const { sha256Hex } = await import('./features/validation/landmarks.js');
    const v = new Blob([new Uint8Array(4096).map((_, i) => i % 251)], { type: 'video/mp4' });
    const p = await getPackage(sid); p.files.video = { sha256: await sha256Hex(v), bytes: v.size, type: 'video/mp4', ext: 'mp4' };
    await putBlob(sid, 'video', v); await savePackage(p);
  }, id);

  // 4. Review page: readings typed in (one rep the Vitruve missed), matches suggested, then sent.
  await page.goto(`${base}/validation-lab.html#session/${id}`);
  await page.waitForSelector('#bulk');
  await page.$eval('#bulk', (el) => { el.value = '0.61, 40\n0.58, 39\nx\n0.52, 38\n0.49, 37'; });
  await page.click('#apply-bulk');
  await page.waitForFunction(() => document.querySelectorAll('[data-ref]').length === 5, { timeout: 10000 });
  const auto = await page.$$eval('[data-ref]', (s) => s.map((x) => x.value));
  assert.equal(auto.filter(Boolean).length, 5, `every reading matched a rep: ${auto}`);
  // A manual correction: the third reading (the missed one) belongs to no rep.
  await page.evaluate(() => { const s = document.querySelectorAll('[data-ref]')[2]; s.value = ''; s.dispatchEvent(new Event('change')); });
  await page.waitForFunction(() => document.querySelectorAll('[data-ref]')[2]?.value === '', { timeout: 10000 });
  await page.click('#save-send');
  await page.waitForFunction(() => /Sent\.|waits for the laptop|Not sent/.test(document.querySelector('main').textContent), { timeout: 20000 });
  const after = await page.$eval('main', (m) => m.textContent);
  assert.ok(after.includes('Sent.'), after.slice(0, 400));

  // 5. In the database: the session, ARETE's original reps, the readings, the matches (one manual).
  const q = async (t) => client.select(t, { session_id: `eq.${id}` });
  const [reps, refs, matches] = await Promise.all([q('val_reps'), q('val_references'), q('val_matches')]);
  assert.equal(reps.filter((r) => r.source === 'live' && r.classification === 'counted').length, 5);
  assert.equal(refs.length, 5);
  assert.equal(refs.filter((r) => r.mcv == null).length, 1);
  assert.equal(matches.length, 5);
  assert.equal(matches.filter((m) => m.rep_id == null).length, 1);
  assert.ok(matches.some((m) => m.method === 'manual'));
  const assets = await client.select('val_assets', { session_id: `eq.${id}` });
  assert.deepEqual(assets.map((a) => a.kind).sort(), ['landmarks', 'video']);
  const vids = await readdir(join(dir, 'videos'));
  assert.ok(vids.includes(`${id}.mp4`) && vids.includes(`${id}.mp4.sha256`), vids.join(','));
  // The phone freed the video once the laptop confirmed its checksum.
  assert.equal(await page.evaluate(async (sid) => { const { getBlob } = await import('./features/validation/labStore.js'); return !!(await getBlob(sid, 'video')); }, id), false);

  // 6. The library shows it as sent; the review page plays the laptop's copy.
  await page.goto(`${base}/validation-lab.html#recordings`);
  await page.waitForSelector('main table');
  assert.ok((await page.$eval('main', (m) => m.textContent)).includes('sent'));
  await page.goto(`${base}/validation-lab.html#session/${id}`);
  await page.waitForSelector('#vid');
  await page.waitForFunction(() => document.getElementById('vid').src.includes('/__dev/lab-video'), { timeout: 10000 });
  assert.ok(await page.$eval('#traj', (s) => s.innerHTML.includes('polyline')), 'trajectory drawn from the pose points');

  // 7. The CLI, signed in as the same developer, pulls it.
  const sync = await cli('sync');
  assert.equal(sync.code, 0, sync.out);
  const status = await cli('status');
  assert.equal(status.code, 0, status.out);
  assert.match(status.out, /4 sessions \(3 typed in by hand, 1 removed\), 15 live reps, 15 open reference readings/);
  assert.match(status.out, /By exercise: bb-back-squat 6 · cable-curl 5/);
  assert.doesNotMatch(status.out, /bb-back-squat: video not sent/);
  assert.match(sync.out, /1 pose\/trace files downloaded/);
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  assert.ok(manifest.sessions.some((s) => s.id === id), JSON.stringify(manifest).slice(0, 300));

  assert.deepEqual(errors, []);
  ok = true;
  console.log(`Validation Lab browser test passed (session ${id}: ${saved.frames} frames, 5 counted reps, 5 readings, video ${vids.length / 2} on the laptop).`);
} finally {
  await browser?.close();
  server.close(); await fake.close();
  await rm(dir, { recursive: true, force: true });
  if (!ok) process.exitCode = 1;
}
