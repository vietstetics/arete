// End to end check of the calibration dashboard (calibrate.html), in headless Chrome against the real dev
// server writing into a temporary videos folder:
//   1 select an exercise · 2 weight and pulley · 3 upload a video · 4 Analyse (machine camera, calibration
//   mode) · 5 review the reps · 6 type Vitruve readings · 7 flag a false rep · 8 add a missed rep ·
//   9 matching and errors · 10 save (and survive a reload, then edit) · 11 read it back the way Claude does
//   (Send to computer → scripts/calibration-report.mjs) · 12 replay the original video from the computer.
// The video is a weight stack drawn like the machine camera's demo (true speed 0.20 m/s), recorded to WebM in the browser.
// Needs Chrome (CHROME_PATH, or the usual install path). No camera or network.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, writeFile, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const tmp = await mkdtemp(join(tmpdir(), 'arete-calib-'));
const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const dev = spawn(process.execPath, ['scripts/dev-server.mjs'], { env: { ...process.env, PORT: String(port), DEV_VIDEOS_DIR: tmp, VALIDATION_DIR: join(tmp, 'validation') }, stdio: ['ignore', 'pipe', 'pipe'] });
let devLog = '';
dev.stdout.on('data', (d) => { devLog += d; }); dev.stderr.on('data', (d) => { devLog += d; });
for (let i = 0; i < 100 && !/On this computer/.test(devLog); i++) await new Promise((r) => setTimeout(r, 100));
assert.match(devLog, /On this computer/, 'dev server did not start:\n' + devLog);
const base = `http://localhost:${port}`;
// Upload through the page's own button and the phone's file picker. Resolves false when no picker opened.
const pickVideo = async (page, file) => { const [ch] = await Promise.all([page.waitForFileChooser({ timeout: 2000 }).catch(() => null), page.click('#upload')]); if (!ch) return false; await ch.accept([file]); return true; };
const step = (n, text) => console.log(`  ${String(n).padStart(2)}. ${text}`);

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  userDataDir: await mkdtemp(join(tmpdir(), 'arete-calib-chrome-')), args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => { if (!/ViewTransition/.test(e.message)) errors.push(e.message); });   // an aborted cross-page view transition (css/touch.css) isn't a page fault
  await page.setViewport({ width: 390, height: 844 });
  await page.setRequestInterception(true);
  page.on('request', (r) => r.url().startsWith(base) || r.url().startsWith('blob:') || r.url().startsWith('data:') ? r.continue() : r.abort());
  await page.evaluateOnNewDocument(() => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    localStorage.setItem('arete_session', JSON.stringify({ email: 'calibrate-test@example.test' }));
  });

  // A real video of a weight stack, drawn like the machine camera's demo (same scene, same 600 px/m), with a
  // slower lift: 0.30 m in 1.5 s on a cosine profile, so its true mean concentric velocity is 0.20 m/s.
  const TRUE_MCV = 0.2;
  await page.goto(`${base}/calibrate.html`, { waitUntil: 'load' });
  const b64 = await page.evaluate(async () => {
    const S = { pxPerM: 600, D: 0.3, Tc: 1.5, plateY: 760, reps: 3 }, cyc = S.Tc + 0.3 + 1.4 + 0.6, lead = 2.5, total = lead + S.reps * cyc + 0.5;
    // A still start (lead): headless playback can stall in its first second.
    const h = (s) => { let t = s - lead; if (t < 0) return 0; const k = Math.floor(t / cyc); if (k >= S.reps) return 0; t -= k * cyc;
      if (t < S.Tc) return S.D * (1 - Math.cos(Math.PI * t / S.Tc)) / 2; if (t < S.Tc + 0.3) return S.D;
      if (t < S.Tc + 1.7) return S.D * (1 + Math.cos(Math.PI * (t - S.Tc - 0.3) / 1.4)) / 2; return 0; };
    const cv = document.createElement('canvas'); cv.width = 720; cv.height = 1280; const c = cv.getContext('2d');
    const draw = (s) => {
      c.fillStyle = '#2a2d27'; c.fillRect(0, 0, 720, 1280);
      c.fillStyle = '#4a4e45'; c.fillRect(250, 120, 14, 1160); c.fillRect(456, 120, 14, 1160);
      for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#6b6f66' : '#5e625a'; c.fillRect(230, S.plateY + 40 + i * 36, 260, 32); }
      const y = S.plateY - h(s) * S.pxPerM;
      c.fillStyle = '#8c9187'; c.fillRect(230, y, 260, 34);
      c.fillStyle = '#1b1d19'; c.beginPath(); c.arc(300, y + 17, 7, 0, 7); c.arc(420, y + 17, 7, 0, 7); c.fill();
      c.fillStyle = '#f2f2ee'; c.font = '700 20px sans-serif'; c.fillText('10', 348, y + 25);
      c.fillStyle = '#c94a3a'; c.fillRect(352, y - 120, 16, 120);
    };
    draw(0);
    const chunks = [], rec = new MediaRecorder(cv.captureStream(60), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 5_000_000 });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(250);
    const t0 = performance.now();
    await new Promise((r) => { const tick = () => { const s = (performance.now() - t0) / 1000; draw(s); if (s < total) requestAnimationFrame(tick); else r(); }; tick(); });
    rec.stop(); await done;
    const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
    let out = ''; for (let i = 0; i < buf.length; i += 0x8000) out += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(out);
  });
  const videoFile = join(tmp, 'stack-demo.webm'), videoBytes = Buffer.from(b64, 'base64');
  await writeFile(videoFile, videoBytes);
  assert.ok(videoBytes.length > 20_000, 'demo video recorded');

  // 1–2. Exercise, weight, pulley, attachment, notes.
  await page.reload({ waitUntil: 'load' });
  await page.select('#ex', 'lat-pulldown');
  assert.equal(await page.$eval('#pulley-f', (e) => e.hidden), false, 'pulley asked for a cable exercise');
  step(1, 'Lat pulldown selected');
  await page.type('#kg', '50');
  await page.click('#pulley .chip[data-v="2:1"]');
  assert.equal(await page.$eval('#attach .chip[aria-pressed="true"]', (e) => e.dataset.v), 'stack', 'attachment defaults to the stack');
  await page.type('#notes', 'test set');
  step(2, 'weight 50 kg, pulley 2:1, Vitruve on the stack');

  // 3. Upload: kept on the phone, previewed, one Analyse button.
  assert.equal(await pickVideo(page, videoFile), true);
  await page.waitForFunction(() => !document.getElementById('up-card').hidden, { timeout: 10000 });
  step(3, 'video uploaded and kept on the phone');

  // 4. Analyse: the machine camera opens the video in calibration mode; the two taps are made with its
  // automation hook (the same points as its demo), then the set comes back to the calibration page by itself.
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#analyse')]);
  assert.match(page.url(), /machine-cam\.html\?exercise=lat-pulldown&calib=1&code=CAL-\d{4}-1&clip=/);
  assert.match(await page.$eval('#code', (e) => e.value), /^CAL-\d{4}-1$/);
  await page.waitForFunction(() => window.__machine.phase === 'calib', { timeout: 15000 });
  await page.evaluate(() => { window.__machine.runFile(document.getElementById('video').src, { p1: { x: 360, y: 777 }, p2: { x: 360, y: 1077 }, distCm: 50, dir: 'away', w: 720, h: 1280 }, 'lat-pulldown'); });
  await page.waitForFunction(() => location.pathname.endsWith('calibrate.html') && /record=/.test(location.search), { timeout: 60000, polling: 250 }).catch(async (e) => { console.log(await page.evaluate(() => ({ url: location.href, phase: window.__machine?.phase, res: document.getElementById('result-msg')?.textContent, setup: document.getElementById('setup-msg')?.textContent, reps: window.__machine?.result?.reps?.length, why: window.__machine?.result?.reps?.map((r) => r.why), track: window.__machine?.track?.length, okN: window.__machine?.track?.filter((f) => f.ok).length, ys: window.__machine?.track?.filter((_, i) => i % 15 === 0).map((f) => Math.round(f.y)), vt: document.getElementById('video')?.currentTime, ended: document.getElementById('video')?.ended, dur: document.getElementById('video')?.duration })).catch((x) => x.message), errors); throw e; });
  await page.waitForFunction(() => window.__calib?.state && document.querySelectorAll('#reps .rep').length > 0, { timeout: 15000 }).catch(async (e) => { console.log(await page.evaluate(() => ({ url: location.href, reps: document.getElementById('reps').innerText.slice(0, 300), st: window.__calib?.state && { det: window.__calib.state.detected, un: window.__calib.state.uncounted }, msg: document.getElementById('setup-msg').textContent })));
    console.log(await page.evaluate(async () => { const { getRaw } = await import('./features/velocity/services/calibrationRaw.js'); const { decodeTrace } = await import('./features/velocity/services/vbtJoin.js'); const id = new URLSearchParams(location.search).get('record'); const r = await getRaw(id); const tr = decodeTrace(r.record.observations.heights); return JSON.stringify({ rows: r.record.rows, flags: r.record.quality, fps: r.record.fps, cal: r.record.observations.cal, clipT0: r.clipT0, n: tr.length, s: tr.filter((_, i) => i % 20 === 0).map((p) => [p.t.toFixed(2), Number.isFinite(p.y) ? p.y.toFixed(3) : 'x']) }); }));
    throw e; });
  step(4, 'analysed with the existing machine tracker, back on the calibration page');

  // 5. Review: three reps at the demo's true 0.625 m/s, each with a video time.
  let rows = await page.evaluate(() => window.__calib.rowsNow());
  assert.equal(rows.length, 3, JSON.stringify(await page.evaluate(() => window.__calib.state.uncounted)));
  for (const r of rows) { assert.ok(Math.abs(r.arete / TRUE_MCV - 1) < 0.05, `rep read ${r.arete} m/s, true ${TRUE_MCV}`); assert.ok(r.videoT > 0); }
  assert.equal(await page.$eval('#rv-video', (v) => !v.hidden && !!v.src), true, 'the set’s video is shown');
  step(5, `reps ${rows.map((r) => r.arete.toFixed(3)).join(', ')} m/s at ${rows.map((r) => r.videoT.toFixed(1)).join(', ')} s`);

  // 6. Vitruve readings, Enter moving to the next field.
  await page.click('#reps .rep:nth-child(1) .vin');
  await page.keyboard.type('0.19'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('#reps .vin')].indexOf(document.activeElement)), 1, 'Enter moves to the next reading');
  await page.keyboard.type('0.22'); await page.keyboard.press('Enter');
  await page.keyboard.type('0.21'); await page.keyboard.press('Enter');
  rows = await page.evaluate(() => window.__calib.rowsNow());
  assert.deepEqual(rows.map((r) => r.vitruve), [0.19, 0.22, 0.21]);
  assert.deepEqual(rows.map((r) => r.status), ['valid', 'valid', 'valid']);
  step(6, 'Vitruve 0.19, 0.22, 0.21 typed, Enter moving down the list');

  // 7. Rep 2 didn't happen: flagged with a reason; its speed and time are kept, out of the metrics.
  await page.click('#reps .rep:nth-child(2) [data-flag]');
  await page.select('#reps .rep:nth-child(2) [data-reason]', 'jitter');
  rows = await page.evaluate(() => window.__calib.rowsNow());
  assert.equal(rows[1].isFalse, true); assert.ok(rows[1].arete > 0); assert.ok(rows[1].videoT > 0);
  assert.deepEqual(rows.map((r) => r.actualN), [1, null, 2]);
  assert.equal(rows[2].vitruve, 0.21, 'rep 3 keeps its reading');
  // Undo and flag again: nothing is lost either way.
  await page.click('#reps .rep:nth-child(2) [data-undo]');
  assert.equal((await page.evaluate(() => window.__calib.rowsNow()))[1].vitruve, 0.22, 'undo restores the reading');
  await page.click('#reps .rep:nth-child(2) [data-flag]');
  await page.select('#reps .rep:nth-child(2) [data-reason]', 'jitter');
  step(7, 'rep 2 flagged false (tracking jitter), undone and flagged again');

  // 8. A rep ARETE missed, after the last one, with its reading and the current video time.
  await page.$eval('#rv-video', (v) => { v.currentTime = 13.6; });
  await page.waitForFunction(() => Math.abs(document.getElementById('rv-video').currentTime - 13.6) < 0.2);
  await page.click('#add-missed');
  await page.type('#m-v', '0.19');
  await page.click('#m-now');
  await page.click('#m-add');
  rows = await page.evaluate(() => window.__calib.rowsNow());
  assert.equal(rows.length, 4); assert.equal(rows[3].kind, 'missed'); assert.equal(rows[3].arete, null); assert.equal(rows[3].vitruve, 0.19);
  assert.ok(Math.abs(rows[3].videoT - 13.6) < 0.2);
  step(8, 'missed rep added after the last detected rep: Vitruve 0.19 at 13.6 s, no ARETE speed');

  // 9. Matching and errors.
  const a = rows.map((r) => r.arete), exp = { d0: +(a[0] - 0.19).toFixed(3), d2: +(a[2] - 0.21).toFixed(3) };
  assert.deepEqual(rows.map((r) => [r.kind, r.actualN, r.status]), [['detected', 1, 'valid'], ['detected', null, 'false'], ['detected', 2, 'valid'], ['missed', 3, 'missed']]);
  assert.equal(rows[0].diff, exp.d0); assert.equal(rows[2].diff, exp.d2);
  assert.equal(rows[0].errPct, +(Math.abs(exp.d0) / 0.19 * 100).toFixed(2));
  const kpis = await page.$$eval('#kpis .kpi b', (b) => b.map((x) => x.textContent));
  assert.deepEqual(kpis, ['3', '3', '2', '1', '1', '67% / 67%']);
  const mae = (Math.abs(exp.d0) + Math.abs(exp.d2)) / 2;
  assert.equal(await page.$eval('#vkpis .kpi b', (b) => b.textContent), mae.toFixed(3));
  step(9, `rows matched (3 actual, 3 detected, 2 matched, 1 false, 1 missed); MAE ${mae.toFixed(3)} m/s; precision and recall 67%`);

  // Video review: clicking a rep seeks to it, slow motion, the tracking overlay.
  await page.click('#reps .rep:nth-child(3) .seek');
  const t3 = await page.$eval('#rv-video', (v) => v.currentTime);
  assert.ok(Math.abs(t3 - (rows[2].videoT - 0.3)) < 0.15, `seek to rep 3: ${t3} vs ${rows[2].videoT}`);
  await page.click('#speed .chip[data-v="0.25"]');
  assert.equal(await page.$eval('#rv-video', (v) => v.playbackRate), 0.25);
  await page.click('#overlay');
  assert.equal(await page.$eval('#trace', (c) => { if (c.hidden) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 500; }), true, 'tracking trace drawn');

  // No data loss on refresh: everything typed comes back.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__calib?.state && document.querySelectorAll('#reps .rep').length === 4, { timeout: 15000 });
  rows = await page.evaluate(() => window.__calib.rowsNow());
  assert.deepEqual(rows.map((r) => r.status), ['valid', 'false', 'valid', 'missed']);

  // 10. Save, then edit without touching ARETE's original output.
  await page.click('#save');
  await page.waitForFunction(() => !document.getElementById('v-setup').hidden, { timeout: 5000 }).catch(async (e) => { console.log(await page.evaluate(() => document.getElementById('rv-msg').textContent), errors); throw e; });
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arete_calibration_sets')));
  assert.equal(saved.length, 1);
  const set = saved[0];
  assert.equal(set.exerciseId, 'lat-pulldown'); assert.equal(set.weightKg, 50); assert.equal(set.pulley, '2:1'); assert.equal(set.attachment, 'stack'); assert.equal(set.notes, 'test set');
  assert.equal(set.annotations.falseReps[1].reason, 'jitter'); assert.equal(set.annotations.missed.length, 1);
  assert.equal(set.algorithm.measurementVersion, 'own-concentric-v2'); assert.ok(set.trackingProfile, 'tracking profile kept');
  assert.equal(set.detected.length, 3); assert.equal(set.summary.matched, 2);
  assert.equal(await page.$eval('#ex', (e) => e.value), 'lat-pulldown', 'exercise kept for the next set');
  assert.equal(await page.$eval('#kg', (e) => e.value), '50', 'weight kept for the next set');
  assert.equal(await page.$eval('#pulley .chip[aria-pressed="true"]', (e) => e.dataset.v), '2:1', 'pulley kept for the next set');
  const sessions = await page.evaluate(() => JSON.parse(localStorage.getItem('arete_velocity_validation')));
  assert.equal(sessions.filter((s) => s.calibrationSetId === set.id).length, 1);
  assert.equal(await page.$$eval('#hist .hrow', (r) => r.length), 1);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#hist .hrow a')]);
  await page.waitForFunction(() => window.__calib?.state && document.querySelectorAll('#reps .rep').length === 4 && document.getElementById('rv-video').readyState >= 1, { timeout: 15000 });
  await page.click('#reps .rep:nth-child(1) .vin'); await page.$eval('#reps .rep:nth-child(1) .vin', (e) => e.select()); await page.keyboard.type('0.18');
  await page.click('#save');
  await page.waitForFunction(() => !document.getElementById('v-setup').hidden, { timeout: 5000 }).catch(async (e) => { console.log(await page.evaluate(() => [location.href, document.getElementById('rv-msg').textContent, document.querySelector('#reps .vin').value, document.activeElement?.id || document.activeElement?.className, document.getAnimations().length, document.documentElement.matches(':active-view-transition')]), errors); throw e; });
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arete_calibration_sets')));
  assert.equal(saved.length, 1); assert.equal(saved[0].revision, 2); assert.equal(saved[0].createdAt, set.createdAt);
  assert.deepEqual(saved[0].detected, set.detected); assert.deepEqual(saved[0].algorithm, set.algorithm);
  assert.equal(saved[0].rows[0].vitruve, 0.18);
  step(10, `saved ${set.code}, setup kept for the next set; edited to revision 2 with ARETE’s output unchanged`);

  // 11. Send to computer, then read it back the way Claude does.
  await page.click('#send');
  await page.waitForFunction(() => /On the computer/.test(document.getElementById('send-msg').textContent), { timeout: 30000 });
  const sendMsg = await page.$eval('#send-msg', (e) => e.textContent);
  assert.match(sendMsg, /1 calibration sets/); assert.match(sendMsg, /1 video/);
  const report = JSON.parse(execFileSync(process.execPath, ['scripts/calibration-report.mjs', '--dir', tmp, '--set', set.code, '--json'], { encoding: 'utf8' }));
  const got = report.sets[0];
  assert.equal(got.set.id, set.id); assert.equal(got.set.revision, 2);
  assert.ok(got.raw?.record?.observations?.heights, 'raw trace on the computer'); assert.equal(got.raw.record.id, set.recordId);
  assert.deepEqual(got.raw.record.observations.cal.p1, { x: 360, y: 777 });
  assert.ok(got.clip?.file, 'video found by its record id');
  const text = execFileSync(process.execPath, ['scripts/calibration-report.mjs', '--dir', tmp], { encoding: 'utf8' });
  assert.match(text, /Lat pulldown: 1 sets, 2 matched reps/);
  step(11, `Claude reads ${set.code}: ${got.set.rows.length} rows, raw trace and video ${got.clip.file.split(/[\\/]/).pop()}`);

  // 12. Replay the original recording from the computer: the same bytes, and it plays and seeks.
  const onDisk = await readFile(got.clip.file);
  assert.equal(createHash('sha256').update(onDisk).digest('hex'), createHash('sha256').update(videoBytes).digest('hex'), 'the computer has the original video');
  const clipName = got.clip.file.split(/[\\/]/).pop();
  const played = await page.evaluate(async (src, t) => {
    const v = document.createElement('video'); v.muted = true; v.src = src; document.body.append(v);
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('video error')); });
    v.currentTime = t; await new Promise((r) => { v.onseeked = r; });
    return { w: v.videoWidth, h: v.videoHeight, at: v.currentTime };
  }, `/__dev/video?folder=vbt&clip=${encodeURIComponent(clipName)}`, got.set.rows[2].videoT);
  assert.equal(played.w, 720); assert.equal(played.h, 1280);
  step(12, `original video replayed from the computer at rep 2 (${played.at.toFixed(2)} s)`);

  // The plate lifts hand over the same way (the plate page needs its pose model from the network, so only the
  // handoff is checked here): plate size asked once, pulley not asked, clip and exercise passed in calibration mode.
  await page.goto(`${base}/calibrate.html`, { waitUntil: 'load' });
  await page.select('#ex', 'bb-back-squat');
  assert.equal(await page.$eval('#pulley-f', (e) => e.hidden), true, 'no pulley for a barbell');
  assert.equal(await page.$eval('#attach .chip[aria-pressed="true"]', (e) => e.dataset.v), 'bar');
  await page.type('#kg', '100');
  assert.equal(await pickVideo(page, videoFile), false, 'no picker before the plate size');
  assert.match(await page.$eval('#setup-msg', (e) => e.textContent), /plate/i, 'plate size asked before a plate lift');
  await page.click('#plate-45');
  assert.equal(await pickVideo(page, videoFile), true);
  await page.waitForFunction(() => !document.getElementById('up-card').hidden, { timeout: 10000 });
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('#analyse')]);
  const u = new URL(page.url());
  assert.equal(u.pathname, '/curl-lab.html');
  assert.deepEqual([u.searchParams.get('ex'), u.searchParams.get('calib'), u.searchParams.get('vbt'), u.searchParams.get('loadKg')], ['squat', '1', 'bb-back-squat', '100']);
  assert.match(u.searchParams.get('code'), /^CAL-\d{4}-2$/); assert.ok(u.searchParams.get('clip'));
  await page.waitForFunction(() => document.querySelector('a.ibtn')?.getAttribute('href') === 'calibrate.html', { timeout: 10000 });
  assert.equal(await page.$eval('#vbt-check', (e) => e.hidden), true, 'the old Vitruve check box is not shown in calibration mode');
  console.log('      plate lifts: squat handed to the barbell page in calibration mode with its clip, code and weight');

  assert.deepEqual(errors, []);
  assert.equal((await readdir(join(tmp, 'vbt', 'calibration'))).length, 1);
  console.log('Calibration dashboard end to end: all 12 steps work; no page errors');
} finally { await browser.close(); dev.kill(); }
