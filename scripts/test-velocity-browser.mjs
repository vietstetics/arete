// Headless UI checks with synthetic poses. No camera/model or external network.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const root = process.cwd();
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const body = await readFile(path);
    res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' })[extname(path)] || 'application/octet-stream');
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const mode of ['curl', 'squat', 'bench', 'deadlift', 'auto&lift=squat', 'auto&lift=bench', 'auto&lift=deadlift', 'squat&quick=1', 'bench&quick=1', 'deadlift&quick=1', 'auto&lift=squat&quick=1', 'auto&lift=deadlift&quick=1', 'row', 'press', 'lateral', 'tbar', 'pullup', 'triceps', 'shoulderPress', 'pulldown', 'dip', 'fly', 'legExtension', 'legCurl', 'calfRaise', 'hipAbduction', 'hipAdduction', 'pullUp', 'hackSquat', 'backExtension', 'hipThrust', 'lateralWrist', 'pullUpShoulders', 'dipShoulders', 'hackSquatShoulders', 'curl&profile=hammer-curl&exerciseName=Hammer+Curl', 'fly&profile=pec-deck&variant=pads&measured=wrist&speed=off&why=Pads+are+measured+at+the+forearm&exerciseName=Pec+Deck']) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
    await page.evaluateOnNewDocument(() => {
      // Tests run on device accounts: never contact the real Supabase project.
      let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
      localStorage.setItem('arete_session', JSON.stringify({ email: 'velocity-test@example.test' }));
      const original = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => original(fn, ms > 30 && ms < 35 ? 0 : ms, ...args);
    });
    await page.goto(`${base}/curl-lab.html?demo=1&debug=1&ex=${mode}`);
    assert.ok(page.url().includes('curl-lab.html'), page.url());
    await page.$eval('#kg-in', (el) => { el.value='80'; el.dispatchEvent(new Event('input')); });
    if (mode === 'fly' || mode === 'curl') {
      await page.evaluate(() => {
        const byId = id => document.getElementById(id);
        new MutationObserver(() => {
          if (!byId('live').hidden && +byId('n-count').textContent === 1 &&
              byId('status').textContent.includes('Rep 1 · ROM set') &&
              parseFloat(byId('vp-v').textContent) > 0) window.firstRepShown = true;
        }).observe(byId('stage'), { childList:true, subtree:true });
      });
    }
    await page.click('#start-btn');
    await page.waitForFunction(() => !document.getElementById('done').hidden, { timeout: 25000 })
      .catch(async (e) => { throw new Error(`${mode}: set never finished (${e.message}); page errors: ${errors.join('; ') || 'none'}; status: ${await page.$eval('#status', (el) => el.textContent).catch(() => '?')}`); });
    const result = await page.evaluate(() => ({ counted: +document.getElementById('d-count').textContent,
      short: document.getElementById('d-short').textContent, reps: window.__plateDebug().poseReps,
      summary: document.getElementById('verdict').textContent }));
    assert.equal(errors.length, 0, `${mode}: ${errors.join('; ')}`);
    assert.equal(result.counted, 5, `${mode}: ${JSON.stringify(result)}`);
    if (mode === 'fly' || mode === 'curl') {
      assert.equal(await page.evaluate(() => window.firstRepShown), true, `${mode}: missing live ROM and speed on rep 1`);
    }
    {
      // Stage 6: frame timing and measurement quality saved with the set; each rep's speed judged with its reasons.
      const rec = await page.evaluate(() => window.__setRecord());
      assert.ok(rec.timing && rec.timing.fps > 20 && rec.timing.frames > 100 && rec.timing.model === 'full', `${mode}: timing ${JSON.stringify(rec.timing)}`);
      const classes = ['reliable', 'elevated', 'rejected', 'unsupported'];
      assert.ok(classes.includes(rec.measurementQuality?.class), `${mode}: set quality ${JSON.stringify(rec.measurementQuality)}`);
      assert.ok(rec.reps.every((r) => classes.includes(r.measurementQuality?.class) && Array.isArray(r.measurementQuality.reasons)), `${mode}: rep quality missing`);
      assert.ok(rec.reps.filter((r) => r.measurementQuality.class !== 'reliable').every((r) => r.measurementQuality.reasons.length), `${mode}: a rep below reliable has no reason`);
      if (rec.units !== 'm/s') assert.equal(rec.measurementQuality.class, 'unsupported', `${mode}: relative speed judged ${rec.measurementQuality.class}`);
      assert.ok(['assumed', 'missing', 'confirmed'].includes(rec.calibration?.status), `${mode}: calibration status ${JSON.stringify(rec.calibration)}`);
    }
    if (mode.includes('profile=hammer-curl')) {
      // Stage 4: each counted rep also carries the registry point's own path speed (the wrist round the shoulder).
      const pts = result.reps.filter((r) => r.result === 'counted').map((r) => r.point);
      assert.ok(pts.length >= 5 && pts.every((p) => p && p.mcv > 0), `${mode}: point-path speed missing ${JSON.stringify(pts)}`);
      // Stage 5: the profile's phase machine ran beside the counter (one per arm: a hammer curl is independent).
      const ph = await page.evaluate(() => window.__plateDebug().phase);
      assert.ok(ph && ph.sides.L && ph.sides.R, JSON.stringify(ph));
      const total = ph.counted; // both arms together: one rep each time
      assert.ok(total >= 4 && total <= 7, `phase machine counted ${total}`);
    }
    if (mode.includes('speed=off')) {
      // Camera plan with speed off: reps counted, the reason shown, a way to change the variant.
      const intro = await page.$eval('#intro', (el) => el.innerHTML);
      assert.match(intro, /Speed is off for this setup/, intro);
      assert.match(intro, /camera-setup\.html\?/, intro);
    }
    assert.equal(await page.$eval('#diag-btn', (el) => el.hidden), true, `${mode}: diagnostics shown outside ?diag=1`);
    assert.ok(result.reps.filter((r) => r.result === 'unclear').every((r) => !r.vel), `${mode}: unclear rep has speed`);
    {
      assert.ok(!/\d+\.\d+\s*m\/s/.test(result.summary), `${mode}: body demo without a height claims absolute speed`);
      await page.$eval('#kg-next', (el) => { el.value='100'; el.dispatchEvent(new Event('input')); });
      await page.$eval('#rir-in', (el) => { el.value='2'; el.dispatchEvent(new Event('change')); });
      await page.$eval('#rpe-in', (el) => { el.value='7'; el.dispatchEvent(new Event('change')); });
      await page.click('#coach-btn');
      assert.equal(await page.$eval('#cv-wrap', (el) => el.hidden), false);
      const metrics = await page.$eval('#cv-metrics', (el) => el.textContent);
      for (const label of ['RIR','RPE','1RM']) assert.ok(metrics.includes(label), `${mode}: missing ${label}`);
      assert.ok(await page.$('#cv-metrics .coach-reps-table'), `${mode}: missing per-rep metrics`);
      await page.click('#cv-all');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(overflow, false, `${mode}: coach metrics overflow viewport`);
      assert.ok(!/\b(?:NaN|Infinity)\b/.test(metrics), `${mode}: invalid metric rendered`);
      assert.match(await page.$eval('#cv-tl', (el)=>el.textContent), /80 kg/, 'next-set load must not overwrite captured load');
      const cards=await page.$$eval('#cv-metrics .coach-metric',(els)=>Object.fromEntries(els.map(el=>[el.querySelector('.coach-metric-label').textContent,el.querySelector('.coach-metric-value').textContent])));
      assert.equal(cards['User-reported RIR'],'2.0');
      assert.equal(cards['User-reported RPE'],'7.0');
      assert.equal(cards['Actual tested 1RM'],'Unavailable');
      if(mode==='curl') await page.screenshot({path:'backups/coach-metrics-smoke.png',fullPage:true});
    }
    if (mode.startsWith('auto')) {
      const lift = mode.split('lift=')[1].split('&')[0], title = await page.title(), note = await page.$eval('#auto-note', (el) => el.hidden ? '' : el.textContent);
      assert.match(title, { squat: /Squat/, bench: /Bench/, deadlift: /Deadlift/ }[lift], `${mode}: recognised as "${title}"`);
      assert.match(note, /Recognised from your set-up/, `${mode}: no recognition note`);
    }
    console.log(`${mode}: ${result.counted} counted, ${result.short}; no UI errors`);
    await page.close();
  }
  {
    // camera-setup.html: an exercise with variants asks how it's done, remembers it, and opens the camera
    // with the registry's plan (Incline Bench with a barbell: the plate).
    const page = await browser.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
    await page.evaluateOnNewDocument(() => {
      let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
      localStorage.setItem('arete_session', JSON.stringify({ email: 'velocity-test@example.test' }));
    });
    await page.goto(`${base}/camera-setup.html?workout=w1&exercise=e1&set=s1&capture=c1&exerciseName=Incline+Bench&profile=incline-bench&demo=1`);
    await page.waitForSelector('.opt[data-v="barbell"]');
    const labels = await page.$$eval('.opt b', (els) => els.map((e) => e.textContent));
    assert.deepEqual(labels, ['Barbell', 'Dumbbells']);
    await Promise.all([page.waitForNavigation(), page.click('.opt[data-v="barbell"]')]);
    const u = new URL(page.url());
    assert.equal(u.pathname, '/curl-lab.html');
    assert.equal(u.searchParams.get('ex'), 'bench'); assert.equal(u.searchParams.get('variant'), 'barbell'); assert.equal(u.searchParams.get('measured'), 'plate');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arete_tracking_choices') || '{}'));
    assert.equal(saved['incline-bench']?.variant, 'barbell');
    assert.equal(errs.length, 0, errs.join('; '));
    console.log('camera-setup: Incline Bench → barbell → bench page at the plate; choice remembered');
    await page.close();
  }
  {
    // ?diag=1 (developers): every frame of the set recorded, exportable, with each rep's speed and camera view.
    const page = await browser.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
    await page.evaluateOnNewDocument(() => {
      let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
      localStorage.setItem('arete_session', JSON.stringify({ email: 'velocity-test@example.test' }));
      const original = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => original(fn, ms > 30 && ms < 35 ? 0 : ms, ...args);
    });
    await page.goto(`${base}/curl-lab.html?demo=1&debug=1&diag=1&traj=1&ex=curl`);
    await page.$eval('#kg-in', (el) => { el.value='80'; el.dispatchEvent(new Event('input')); });
    await page.click('#start-btn');
    await page.waitForFunction(() => !document.getElementById('done').hidden, { timeout: 25000 });
    const d = await page.evaluate(() => {
      const x = window.__liftDiag.diag.export(), live = document.getElementById('diag-live');
      return { frames: x.frames.length, events: x.events.length, transitions: x.transitions.length, side: x.frames[x.frames.length - 1].sides[0], shown: !document.getElementById('diag-btn').hidden, live: live && !live.hidden ? live.textContent : '' };
    });
    assert.equal(errs.length, 0, `diag: ${errs.join('; ')}`);
    assert.ok(d.shown && d.frames > 100 && d.events >= 5, `diag: ${JSON.stringify(d)}`);
    for (const k of ['value', 'path', 'view', 'phase', 'standard', 'why']) assert.ok(k in d.side, `diag frame lacks ${k}`);
    // The rep lifecycle, recorded and shown live: each side's state, cycle, armed / locked, and its changes of state.
    for (const k of ['state', 'cycle', 'armed', 'locked', 'rearmAt']) assert.ok(k in d.side.phase, `diag phase lacks ${k}`);
    assert.ok(d.transitions > 5, `diag: ${d.transitions} lifecycle transitions recorded`);
    assert.ok(/target/.test(d.live) && /cycle \d+/.test(d.live) && /(armed|LOCKED)/.test(d.live) && /→/.test(d.live), `diag overlay: ${d.live.slice(0, 300)}`);
    // Stage 7: the panel's setup lines and the colour overlay (the curl has no registry entry: the lift tracker's wrist).
    for (const re of [/Dumbbell Curl · id dumbbell curl · profile lift default/, /target Wrist · side [LR]/, /fps · model full/, /calibration /, /speed now/, /last not used:/, /green measured/]) assert.match(d.live, re, `diag panel: ${d.live.slice(0, 600)}`);
    const drawn = await page.evaluate(() => window.__diagDrawn);
    assert.equal(drawn.primary, 'wrist', JSON.stringify(drawn));
    assert.ok(drawn.points.some((q) => q.role === 'primary' && q.ok && q.color === '#34C759'), `no green measured point: ${JSON.stringify(drawn.points)}`);
    assert.ok(drawn.points.some((q) => q.role === 'secondary' && q.color === '#0A84FF') && drawn.points.some((q) => q.role === 'reference'), JSON.stringify(drawn.points));
    assert.ok(drawn.raw > 10 && drawn.filtered > 10, `traj=1 paths: ${drawn.raw} raw, ${drawn.filtered} filtered`);
    console.log(`diag=1: ${d.frames} frames, ${d.events} events and ${d.transitions} lifecycle transitions recorded, export and live overlay shown; ${drawn.points.length} overlay points, measured ${drawn.primary}`);
    await page.close();
  }
  {
    // Stage 7, plate lifts: the overlay's measured point is the plate (drawn by the page); the body's points are blue
    // and orange. Stage 6: outside the demo, a plate lift waits for the plate's size before the camera starts.
    const page = await browser.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
    await page.evaluateOnNewDocument(() => {
      let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
      localStorage.setItem('arete_session', JSON.stringify({ email: 'velocity-test@example.test' }));
      const original = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => original(fn, ms > 30 && ms < 35 ? 0 : ms, ...args);
    });
    await page.goto(`${base}/curl-lab.html?demo=1&debug=1&diag=1&ex=squat`);
    await page.click('#start-btn');
    await page.waitForFunction(() => !document.getElementById('done').hidden, { timeout: 25000 });
    const drawn = await page.evaluate(() => window.__diagDrawn), live = await page.$eval('#diag-live', (el) => el.textContent);
    assert.equal(drawn.primary, 'plate', JSON.stringify(drawn));
    assert.ok(!drawn.points.some((q) => q.role === 'primary'), 'the plate is not a body landmark');
    assert.ok(drawn.points.filter((q) => q.role === 'secondary').every((q) => q.color === '#0A84FF' || q.color === '#FF3B30'), JSON.stringify(drawn.points));
    assert.match(live, /Back Squat · id back squat · profile squat\/barbell@/, live.slice(0, 400));
    assert.match(live, /confidence no plate in use/, live.slice(0, 600));
    await page.goto(`${base}/curl-lab.html?ex=squat`);
    assert.equal(await page.$eval('#diameter-field', (el) => el.hidden), false, 'plate size not asked');
    await page.evaluate(() => localStorage.removeItem('arete_plate_cm'));
    await page.reload();
    await page.click('#start-btn');
    assert.match(await page.$eval('#status', (el) => el.textContent), /plate’s size/);
    assert.equal(await page.$eval('#diameter-field', (el) => el.classList.contains('need')), true);
    await page.click('#plate-45');
    assert.equal(await page.$eval('#plate-45', (el) => el.getAttribute('aria-pressed')), 'true');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('arete_plate_cm'))).cm, 45);
    await page.reload();
    assert.equal(await page.$eval('#plate-45', (el) => el.getAttribute('aria-pressed')), 'true', 'the plate size is remembered');
    await page.$eval('#diameter-in', (el) => { el.value = '38'; el.dispatchEvent(new Event('input')); });
    assert.equal(await page.$eval('#plate-45', (el) => el.getAttribute('aria-pressed')), 'false');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('arete_plate_cm'))).cm, 38);
    assert.equal(errs.length, 0, `plate size: ${errs.join('; ')}`);
    console.log('plate lifts: overlay measures the plate; the camera waits for the plate size, one tap for 45 cm, remembered');
    await page.close();
  }
  const lab = await browser.newPage();
  const errors = [];
  lab.on('pageerror', (e) => errors.push(e.message));
  await lab.setViewport({ width: 390, height: 844 });
  await lab.setRequestInterception(true);
  lab.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
  await lab.evaluateOnNewDocument(() => { let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } }); });
  await lab.evaluateOnNewDocument(() => localStorage.setItem('arete_session', JSON.stringify({ email: 'velocity-test@example.test' })));
  await lab.goto(`${base}/velocity-lab.html?demo=1`);
  await lab.click('#demo-btn');
  await lab.waitForFunction(() => !!window.__vlab.result, { timeout: 60000 });
  const result = await lab.evaluate(() => ({ rows: window.__vlab.result.rows, scaled: window.__vlab.result.scaled }));
  assert.equal(result.rows.filter((r) => r.result === 'counted').length, 5);
  assert.equal(result.scaled, true, 'synthetic demo uses explicitly known 45cm plate');
  await lab.select('#tracker', 'plate3d');
  // barbellcv's way of following the bar: a coloured marker, its diameter measured (no 45 cm default).
  await lab.select('#tracker', 'marker');
  assert.equal(await lab.$eval('#diam-l', (el) => el.textContent), 'Marker diameter (cm)');
  assert.equal(await lab.$eval('#diam', (el) => el.value), '');
  await lab.select('#tracker', 'plate3d');
  assert.equal(await lab.$eval('#diam', (el) => el.value), '45');
  await lab.select('#lift', 'auto');
  assert.ok((await lab.$$eval('#tracker option', (o) => o.map((x) => x.value))).includes('marker'));
  assert.equal(errors.length, 0, errors.join('; '));
  console.log('Offline lab: 5 synthetic reps; no UI errors');
  await lab.close();
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
