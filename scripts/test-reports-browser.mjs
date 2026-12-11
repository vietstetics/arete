// Video reports in headless Chrome against the real dev server and a temp videos folder, with fixtures only
// (a generated test video and a made-up calibration set; no gym footage):
//   node scripts/test-reports-browser.mjs [--shots <folder>]
// Create from an upload → three timestamped issues → reload → each comment seeks to its moment → marker opens
// its comment → mark a frame → export for Claude Code → phone layout; then a report from an analysed set,
// whose trace image is drawn from the frozen analysis. Needs Chrome and ffmpeg.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, writeFile, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const tmp = await mkdtemp(join(tmpdir(), 'arete-reports-ui-'));
const FF = process.env.FFMPEG || 'ffmpeg';
const video = join(tmp, 'fixture-pec-fly.mp4');
execFileSync(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30', '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
// An analysed calibration set on the computer (records, raw trace, clip), as Calibrate's "Send to computer" leaves it.
await mkdir(join(tmp, 'vbt', 'calibration'), { recursive: true });
await writeFile(join(tmp, 'vbt', 'arete-records.json'), JSON.stringify({ records: [], calibrationSets: [{ id: 'cal-1', code: 'CAL-0101-1', recordId: 'velocity-1', clipT0: 0, exerciseId: 'pec-deck', exercise: 'Pec Deck', measured: 'wrist', pulley: '1:1', attachment: 'stack', createdAt: 1, camera: { yaw: 90 }, rows: [], summary: { detected: 2, actual: 2, falseReps: 0, missedReps: 0 } }] }));
await writeFile(join(tmp, 'vbt', 'calibration', 'velocity-1.json'), JSON.stringify({ id: 'velocity-1', clipT0: 0, record: { units: 'm/s', measurementVersion: 'own-concentric-v2', trackingProfile: { measured: 'wrist' },
  reps: [{ n: 1, result: 'counted', tStart: 1, tEnd: 2.2, T: 1.2, mcv: 0.52 }, { n: 2, result: 'counted', tStart: 3.6, tEnd: 4.6, T: 1, mcv: 0.48 }, { n: 3, result: 'short', tStart: 5.8, tEnd: 6.2, why: 'too little travel' }],
  observations: { positionUnits: 'native', clock: 'video-media-seconds', points: Array.from({ length: 160 }, (_, k) => [k / 20, Math.sin(k / 8)]) } } }));
execFileSync(FF, ['-v', 'error', '-y', '-i', video, '-c', 'copy', join(tmp, 'vbt', 'CAL-0101-1 Pec deck.mp4')]);
await writeFile(join(tmp, 'vbt', 'CAL-0101-1 Pec deck.note.txt'), JSON.stringify({ recordId: 'velocity-1', code: 'CAL-0101-1' }));

const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const dev = spawn(process.execPath, ['scripts/dev-server.mjs'], { env: { ...process.env, PORT: String(port), DEV_VIDEOS_DIR: tmp, VALIDATION_DIR: join(tmp, 'validation') }, stdio: ['ignore', 'pipe', 'pipe'] });
let devLog = ''; dev.stdout.on('data', (d) => { devLog += d; }); dev.stderr.on('data', (d) => { devLog += d; });
for (let i = 0; i < 100 && !/On this computer/.test(devLog); i++) await new Promise((r) => setTimeout(r, 100));
const base = `http://localhost:${port}`;
const step = (n, text) => console.log(`  ${String(n).padStart(2)}. ${text}`);
if (shots) await mkdir(shots, { recursive: true });
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: false }); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: await mkdtemp(join(tmpdir(), 'arete-reports-chrome-')) });
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.setViewport({ width: 1280, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(base) || r.url().startsWith('data:') || r.url().startsWith('blob:') ? r.continue() : r.abort()));
  await page.evaluateOnNewDocument(() => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    localStorage.setItem('arete_session', JSON.stringify({ email: 'reports-test@example.test' }));
  });
  const R = () => page.evaluate(() => window.__reports.report);
  const waitVideo = () => page.waitForFunction(() => document.getElementById('vid').readyState >= 2, { timeout: 15000 });

  // 1. Empty list, then a report from an upload.
  await page.goto(`${base}/reports.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__reports && !document.getElementById('list-empty').hidden, { timeout: 10000 });
  await page.click('#new-btn');
  await page.type('#n-title', 'Fixture: pec fly grip reset counted');
  await page.select('#n-ex', 'pec-deck');
  await (await page.$('#n-file')).uploadFile(video);
  await page.click('#n-go');
  await page.waitForFunction(() => /id=rep-/.test(location.search) && window.__reports.report?.video, { timeout: 20000 });
  await waitVideo();
  step(1, `report created from an upload and the video plays (${(await R()).probe.width}×${(await R()).probe.height}, ${(await R()).probe.fps} fps)`);

  // 2. Three issues: two at a paused moment, one typed as a range.
  const addAt = async (t, cat, text, end = null) => {
    await page.evaluate((t) => window.__reports.seek(t), t);
    await page.waitForFunction((t) => Math.abs(document.getElementById('vid').currentTime - t) < 0.02, {}, t);
    await page.click('#add-here');
    if (end != null) { await page.$eval('#i-t', (e, v) => { e.value = v; }, '00:0' + t.toFixed(2)); await page.$eval('#i-te', (e, v) => { e.value = v; }, '00:0' + end.toFixed(2)); }
    await page.select('#i-cat', cat);
    await page.type('#i-desc', text);
    const n = (await R()).issues.length;
    await page.click('#i-save');
    await page.waitForFunction((n) => window.__reports.report.issues.length === n + 1 && document.getElementById('form-card').hidden, { timeout: 20000 }, n);
  };
  await addAt(2.0, 'false-rep', 'The tracker counted an extra rep while I adjusted my grip. This is not a concentric repetition.');
  await addAt(5.5, 'wrong-velocity', 'Velocity reads too high on this rep.');
  await addAt(1.0, 'wrong-body-part', 'Tracking the left wrist instead of the right.', 1.5);
  let r = await R();
  assert.deepEqual(r.issues.map((i) => [i.t, i.tEnd, i.category]), [[1, 1.5, 'wrong-body-part'], [2, null, 'false-rep'], [5.5, null, 'wrong-velocity']]);
  for (const i of r.issues) assert.ok(i.evidence.frames.length >= 8 && !i.evidence.error);
  await page.waitForFunction(() => [...document.querySelectorAll('.frames img')].every((im) => im.complete && im.naturalWidth > 0), { timeout: 10000 });
  await shot(page, '1-desktop-detail');
  step(2, `three issues saved: ${r.issues.map((i) => `${i.category} at ${i.t}${i.tEnd ? `–${i.tEnd}` : ''} (${i.evidence.frames.length} frames)`).join(', ')}`);

  // 3. Reload: comments stay; each comment seeks to its moment; a marker opens its comment.
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__reports?.report?.issues?.length === 3 && document.querySelectorAll('.issue').length === 3, { timeout: 10000 });
  await waitVideo();
  const tol = 1 / 30 + 0.005;
  for (const [k, i] of (await R()).issues.entries()) {
    await page.click(`.issue:nth-child(${k + 1}) [data-seek]`);
    await page.waitForFunction((t, tol) => Math.abs(document.getElementById('vid').currentTime - t) <= tol, { timeout: 5000 }, i.t, tol);
  }
  await page.evaluate(() => window.__reports.seek(0));
  const marks = await page.$$('#tl .mk');
  assert.equal(marks.length, 3);
  await marks[2].click();
  await page.waitForFunction(() => document.querySelector('.issue.sel')?.dataset.id === window.__reports.report.issues[2].id && Math.abs(document.getElementById('vid').currentTime - 5.5) <= 0.04, { timeout: 5000 });
  await page.waitForFunction(() => document.getElementById('time').textContent === '00:05.50', { timeout: 3000 });
  step(3, `after a reload all 3 comments are there; each seeks within ${tol.toFixed(3)} s (one frame) of its time; the 00:05.50 marker opens its comment`);

  // 4. Mark the frame: a circle drawn on the marked frame, the plain frame kept.
  await page.click('.issue:nth-child(2) [data-ann]');
  await page.waitForFunction(() => document.getElementById('ann').open && document.getElementById('ann-canvas').width > 0, { timeout: 5000 });
  const box = await (await page.$('#ann-canvas')).boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.55, { steps: 5 }); await page.mouse.up();
  await page.click('#ann-save');
  await page.waitForFunction(() => window.__reports.report.issues[1].annotation?.file === 'annotated.png' && !document.getElementById('ann').open, { timeout: 5000 });
  r = await R(); assert.equal(r.issues[1].annotation.shapes[0].type, 'circle'); assert.ok(r.issues[1].evidence.frames.some((f) => f.file === r.issues[1].annotation.base));
  step(4, 'a circle drawn on the marked frame is saved beside the plain frame');

  // 5. More frames, then export for Claude Code.
  const before = r.issues[1].evidence.frames.length;
  await page.click('.issue:nth-child(2) [data-more]');
  await page.waitForFunction((b) => window.__reports.report.issues[1].evidence.frames.length > b, { timeout: 20000 }, before);
  await page.click('#h-export');
  await page.waitForFunction(() => window.__reports.report.handoff?.state === 'exported' && !document.getElementById('h-done').hidden, { timeout: 30000 });
  r = await R();
  const man = JSON.parse(await readFile(join(r.handoff.path, 'manifest.json'), 'utf8'));
  for (const i of man.issues) for (const f of [...i.frames.map((x) => x.file), i.annotated].filter(Boolean)) assert.ok(await stat(join(r.handoff.path, f)), f);
  assert.equal(await page.$eval('#h-state', (e) => e.textContent), 'Exported');
  assert.match(await page.$eval('#h-mcp', (e) => e.textContent), /Not fetched yet/);
  await shot(page, '2-desktop-exported');
  step(5, `more frames (${before} → ${r.issues[1].evidence.frames.length}); exported for Claude Code: ${r.handoff.files} files, every manifest link resolves; MCP shows "not fetched yet"`);

  // 6. Phone size: video then comments, nothing wider than the screen.
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.waitForFunction(() => window.__reports?.report?.issues?.length === 3 && document.querySelectorAll('.issue').length === 3 && document.getElementById('vid').readyState >= 2, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.side').getBoundingClientRect().top >= document.getElementById('vid').getBoundingClientRect().bottom, { timeout: 5000 });
  await page.waitForFunction(() => !document.getElementById('arete-skel'), { timeout: 8000 });   // the app's loading skeleton (js/authguard.js) has faded
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll on a phone');
  const tap = await page.$eval('#add-here', (e) => e.getBoundingClientRect().height); assert.ok(tap >= 44, 'add button is a full-size tap target');
  await shot(page, '3-phone-detail');
  step(6, 'on a phone the comments sit below the video, no sideways scroll, tap targets ≥ 44 px');

  // 7. A report from an analysed calibration set: its reps on the timeline and a trace image drawn from the frozen analysis.
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(`${base}/reports.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelectorAll('#list .ri').length === 1, { timeout: 10000 });
  await page.click('#new-btn');
  await page.waitForFunction(() => document.querySelector('#n-set option[value="CAL-0101-1"]'), { timeout: 5000 });
  await page.click('#n-src [data-v="session"]');
  await page.select('#n-set', 'CAL-0101-1');
  await page.click('#n-go');
  await page.waitForFunction(() => window.__reports?.report?.source?.kind === 'session' && window.__reports.analyses.length === 1, { timeout: 20000 });
  await waitVideo();
  assert.equal(await page.$$eval('#tl .rp', (n) => n.length), 3, 'the analysis reps are on the timeline');
  await addAt(6.0, 'false-rep', 'The short movement here was not a rep, but check the trace.');
  await page.waitForFunction(() => window.__reports.report.issues[0].traceImage?.file === 'trace.png', { timeout: 10000 });
  assert.match(await page.$eval('.issue .cmp', (e) => e.textContent), /Analysis 1 \(CAL-0101-1\): rep 3 short \(too little travel\)/);
  await page.waitForFunction(() => [...document.querySelectorAll('.frames img')].every((im) => im.complete && im.naturalWidth > 0), { timeout: 10000 });
  await shot(page, '4-session-report');
  step(7, 'a report from CAL-0101-1: 3 analysis reps on the timeline, the comment shows what analysis 1 said there, and a trace image is drawn from the frozen analysis');

  // 8. Back to the list: filters.
  await page.click('#back');
  await page.waitForFunction(() => document.querySelectorAll('#list .ri').length === 2, { timeout: 10000 });
  await page.select('#f-cat', 'wrong-body-part');
  assert.equal(await page.$$eval('#list .ri', (n) => n.length), 1);
  await page.select('#f-cat', ''); await page.type('#f-q', 'CAL-0101');
  assert.equal(await page.$$eval('#list .ri', (n) => n.length), 1);
  await shot(page, '5-list');
  step(8, 'the list filters by issue type and searches by set code');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Video reports in the browser: all 8 steps work; no page errors');
} finally {
  await browser.close(); dev.kill();
}
