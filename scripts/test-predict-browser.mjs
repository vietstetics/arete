// Headless check of ARETE Predict in the app (spec §55–§58, §69): velocity.html#predict mounts the dashboard from
// this device's storage, every tab renders without errors or sideways scrolling on a phone, estimates stay
// UNAVAILABLE until the experimental setting is turned on, and the logger and camera pages still load with Predict.
// Simulated sets (scripts/predict/synthetic.mjs) exercise the screens only; they are never evidence or a baseline.
// Needs Chrome (CHROME_PATH, or the usual install path). No camera or network.
//   node scripts/test-predict-browser.mjs [--shots <folder>]   (--shots saves a screenshot of every tab)
import { createServer } from 'node:http';
import { readFile, mkdtemp, mkdir } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { syntheticRecords } from './predict/synthetic.mjs';

const shots = process.argv.includes('--shots') ? resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null;
if (shots) await mkdir(shots, { recursive: true });
const root = process.cwd();
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' })[extname(path)] || 'application/octet-stream');
    res.end(await readFile(path));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: await mkdtemp(join(tmpdir(), 'arete-predict-')) });
const { records } = syntheticRecords({ seed: 3 });

async function open(url, storage = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(base) ? r.continue() : r.abort()));
  await page.evaluateOnNewDocument((items) => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('arete_session', JSON.stringify({ email: 'predict-test@example.test' }));
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, storage);
  await page.goto(`${base}/${url}`, { waitUntil: 'load' });
  // Full-page screenshots would draw the fixed bottom navigation over the middle of the page.
  if (shots) await page.addStyleTag({ content: '.mnav,.mnav-fab,.mnav-sheet,.mnav-sheet-bk,#arete-skel{display:none!important}' });
  return { page, errors: errors.filter((e) => !/Failed to load resource|net::ERR_FAILED/.test(e)) };
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const badges = (page) => page.$$eval('#predict-root .pd-grid .pd-badge', (els) => els.reduce((n, e) => ({ ...n, [e.textContent]: (n[e.textContent] || 0) + 1 }), {}));

try {
  // 1. The Predict tab with the person's sets on this device.
  const { page, errors } = await open('velocity.html#predict', { arete_velocity_sets: JSON.stringify(records) });
  await page.waitForSelector('#predict-root .pd-tabs', { timeout: 15000 });
  const tabs = await page.$$eval('#predict-root [data-pd-tab]', (b) => b.map((x) => x.dataset.pdTab));
  assert.deepEqual(tabs, ['strength', 'set', 'readiness', 'fatigue', 'calibration']);
  const off = await badges(page);
  assert.ok(!off.Experimental, 'nothing is EXPERIMENTAL with the setting off');
  assert.ok(off.Unavailable > 0, JSON.stringify(off));
  for (const tab of tabs) {
    await page.click(`#predict-root [data-pd-tab="${tab}"]`);
    await page.waitForSelector(`#predict-root [data-pd-tab="${tab}"].on`);
    assert.equal(await fits(page), true, `${tab}: no sideways scrolling`);
    assert.doesNotMatch(await page.$eval('#predict-root', (e) => e.textContent), /undefined|NaN|\[object Object\]/, tab);
    if (tab === 'readiness') off.Measured = (await badges(page)).Measured ?? 0;
    if (shots) await page.screenshot({ path: join(shots, `predict-${tab}-off.png`), fullPage: true });
  }
  assert.ok(off.Measured > 0, 'the warm-up speed shows as MEASURED');
  const logged = await page.evaluate(() => JSON.parse(localStorage.getItem('arete_predict_log') || '[]').length);
  assert.ok(logged > 0, 'computed estimates are logged for later evaluation');

  // 2. Turning on experimental predictions shows the personal estimates that passed, labelled EXPERIMENTAL.
  await page.click('#predict-root [data-pd-tab="strength"]');
  await page.click('#predict-root [data-pd-exp]');
  await page.waitForFunction(() => document.querySelector('#predict-root [data-pd-exp]')?.checked === true);
  assert.equal(await page.evaluate(() => localStorage.getItem('arete_predict_experimental')), '1');
  const on = await badges(page);
  assert.ok(on.Experimental > 0, JSON.stringify(on));
  assert.ok(!on.Predicted, 'no model is release-eligible, so nothing is PREDICTED');
  for (const tab of tabs) {
    await page.click(`#predict-root [data-pd-tab="${tab}"]`);
    assert.equal(await fits(page), true, `${tab} (experimental): no sideways scrolling`);
    if (shots) await page.screenshot({ path: join(shots, `predict-${tab}-on.png`), fullPage: true });
  }
  // Explanations open and the other Velocity sections still show.
  await page.click('#predict-root [data-pd-tab="set"]');
  await page.click('#predict-root .pd-more summary');
  assert.ok(await page.$eval('#predict-root .pd-more', (d) => d.open));
  await page.click('#seg button[data-id="measure"]');
  assert.match(await page.$eval('#section', (e) => e.textContent), /Measurements/);
  await page.click('#seg button[data-id="predict"]');
  await page.waitForSelector('#predict-root .pd-tabs');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('arete_predict_log') || '[]').length) >= logged, true);
  assert.deepEqual(errors, []);
  await page.close();

  // 3. No sets yet: the page says what to do and shows the calibration guide.
  const empty = await open('velocity.html#predict');
  await empty.page.waitForSelector('#predict-root .pd-empty-page', { timeout: 15000 });
  assert.match(await empty.page.$eval('#predict-root', (e) => e.textContent), /Load–velocity strength profile/);
  assert.equal(await fits(empty.page), true);
  if (shots) await empty.page.screenshot({ path: join(shots, 'predict-empty.png'), fullPage: true });
  assert.deepEqual(empty.errors, []);
  await empty.page.close();

  // 4. The logger and the camera page load with the Predict modules.
  const logger = await open('workouts.html', { arete_velocity_sets: JSON.stringify(records) });
  await logger.page.waitForFunction(() => window.AretePredictUI && window.PredictHistory && window.VelocityPredictions, { timeout: 15000 });
  const card = await logger.page.evaluate(() => window.AretePredictUI.exerciseProfileHtml(localStorage, 'Squat'));
  assert.match(card, /pd-chart/);
  assert.deepEqual(logger.errors, []);
  await logger.page.close();
  const camera = await open('curl-lab.html?demo');
  await camera.page.waitForFunction(() => document.readyState === 'complete', { timeout: 15000 });
  assert.deepEqual(camera.errors, []);
  await camera.page.close();

  console.log(`Predict in the app: 5 tabs render on a phone, ${off.Unavailable} unavailable and ${off.Measured} measured results with the setting off, `
    + `${on.Experimental} experimental with it on, none predicted; ${logged} computed estimates logged; logger and camera page load${shots ? `; screenshots in ${shots}` : ''}`);
} finally { await browser.close(); server.close(); }
