// The same video analysed again and again on the camera page (curl-lab.html, "Analyse a video") must give the
// same reps and the same speeds every time: five runs in a row, one after another clip, and one on a fresh page.
// The page steps through the file frame by frame with fresh pose models (it used to play it in real time, dropping
// frames, and lose the first half second to the model warming up).
//
//   node scripts/test-repeat-browser.mjs [clip] [lift] [other clip]
//
// Defaults: the shortest calibration clips in test-videos/vbt (not in the repository: one person's videos, used
// only to check the page reads a file the same way each time). Needs Chrome (CHROME_PATH or the usual path) and the
// network (the pose model comes from its CDN). Each run reads every frame, so this takes a few minutes.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const [clipArg, liftArg, otherArg] = process.argv.slice(2);
const clip = resolve(clipArg || 'test-videos/vbt/CAL-1211-10 Shoulder press 2026-12-11 02-26-47.mov');
const lift = liftArg || 'shoulderPress';
const other = resolve(otherArg || 'test-videos/vbt/CAL-1211-13 Triceps pushdown 2026-12-11 02-32-43.mov');
for (const f of [clip, other]) await access(f).catch(() => { console.log(`No clip at ${f}: skipped (the test videos stay on this computer).`); process.exit(0); });

const tmp = await mkdtemp(join(tmpdir(), 'arete-repeat-'));
const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const dev = spawn(process.execPath, ['scripts/dev-server.mjs'], { env: { ...process.env, PORT: String(port), DEV_VIDEOS_DIR: tmp, VALIDATION_DIR: join(tmp, 'validation') }, stdio: ['ignore', 'pipe', 'pipe'] });
let devLog = '';
dev.stdout.on('data', (d) => { devLog += d; }); dev.stderr.on('data', (d) => { devLog += d; });
for (let i = 0; i < 100 && !/On this computer/.test(devLog); i++) await new Promise((r) => setTimeout(r, 100));
assert.match(devLog, /On this computer/, 'dev server did not start:\n' + devLog);
const base = `http://localhost:${port}`;
const url = (ex) => `${base}/curl-lab.html?ex=${ex}&debug=1`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 0,
  userDataDir: await mkdtemp(join(tmpdir(), 'arete-repeat-chrome-')), args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
async function openPage(ex) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { if (!/ViewTransition/.test(e.message)) errors.push(e.message); });
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluateOnNewDocument(() => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    localStorage.setItem('arete_session', JSON.stringify({ email: 'repeat-test@example.test' }));
    localStorage.setItem('arete_lab_height_cm', '190'); // speeds in m/s (any fixed height: only sameness is checked)
  });
  await page.goto(url(ex), { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__setState === 'function', { timeout: 30000 });
  return page;
}
/** One analysis of a file on the page: what it shows at the end. */
async function analyse(page, file) {
  const input = await page.$('#file');
  await page.evaluate(() => { document.getElementById('file').value = ''; });
  const t0 = Date.now();
  await input.uploadFile(file);
  await page.waitForFunction(() => window.__setState().phase !== 'done', { timeout: 120000, polling: 200 }).catch(() => {});
  await page.waitForFunction(() => window.__setState().phase === 'done', { timeout: 30 * 60000, polling: 500 });
  const st = await page.evaluate(() => window.__setState());
  return { ...st, secs: (Date.now() - t0) / 1000 };
}
const key = (st) => JSON.stringify({ chips: st.chips, speed: st.speed, bars: st.bars, reps: st.reps });
const show = (st) => st.reps.map((r) => `${r.n}:${r.result[0]}@${r.topT.toFixed(2)} ${r.mv == null ? '-' : r.mv.toFixed(4)}`).join('  ');

try {
  const page = await openPage(lift);
  const runs = [];
  for (let i = 1; i <= 5; i++) {
    const st = await analyse(page, clip);
    runs.push(st);
    console.log(`  run ${i} (${st.secs.toFixed(0)} s): ${show(st)} · shows ${st.speed.join(' ')}`);
  }
  // Another clip in between, then the first again.
  const between = await analyse(page, other);
  console.log(`  another clip: ${between.reps.length} reps`);
  const after = await analyse(page, clip);
  console.log(`  after another clip: ${show(after)}`);
  await page.close();
  // A fresh page.
  const page2 = await openPage(lift);
  const fresh = await analyse(page2, clip);
  console.log(`  fresh page: ${show(fresh)}`);
  const ref = key(runs[0]);
  runs.forEach((st, i) => assert.equal(key(st), ref, `run ${i + 1} differs from run 1`));
  assert.equal(key(after), ref, 'after another clip: differs from run 1');
  assert.equal(key(fresh), ref, 'on a fresh page: differs from run 1');
  assert.ok(runs[0].reps.length > 0, 'no reps found');
  assert.deepEqual(errors, [], 'page errors: ' + errors.join('; '));
  console.log(`Same reps and the same shown speeds in all 7 analyses (${runs[0].reps.length} reps).`);
} finally {
  await browser.close();
  dev.kill();
}
