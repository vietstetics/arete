// Headless check of the body sandbox (body-sandbox.html) and the Speed accuracy cards it feeds: a demo
// curl (elbow 165° → 45°) filmed as a try must read about 120° of range, be seen clearly, and save; the
// definition saves; the dashboard counts it and says what has (not) reached the computer.
// Needs Chrome (CHROME_PATH, or the usual install path). No camera or network.
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const root = process.cwd();
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png' })[extname(path)] || 'application/octet-stream');
    res.end(await readFile(path));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: await mkdtemp(join(tmpdir(), 'arete-sandbox-')) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 390, height: 844 });
  await page.setRequestInterception(true);
  page.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
  await page.evaluateOnNewDocument(() => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    localStorage.setItem('arete_session', JSON.stringify({ email: 'sandbox-test@example.test' }));
  });
  await page.goto(`${base}/body-sandbox.html?exercise=cable-curl`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sandbox);
  const start = await page.evaluate(() => ({ title: document.getElementById('title').textContent, marked: [...document.querySelectorAll('#joints [aria-pressed="true"]')].map((b) => b.dataset.j) }));
  assert.equal(start.title, 'Curl');
  assert.deepEqual(start.marked, ['elbow'], 'curl starts with the elbow marked (from its muscle action)');
  // Tapping a joint ring on the skeleton toggles it: tap the knee on the ghost figure.
  await page.click('#demo');
  await page.evaluate(() => window.__sandbox.startTry());
  await sleep(5200);
  await page.evaluate(() => window.__sandbox.endTry());
  await sleep(300);
  const t = await page.evaluate(() => window.__sandbox.data.tries.at(-1));
  assert.ok(t, 'try saved');
  const m = t.result.marked[0];
  assert.equal(m.reading, 'elbow');
  assert.ok(m.rangeDeg >= 105 && m.rangeDeg <= 125, `range ${m.rangeDeg}`);
  assert.ok(t.result.score >= 0.8, `seen ${t.result.score}`);
  assert.match(t.code, /^SBX-\d{4}-1$/);
  assert.ok(t.frames.rows.length > 60, 'pose points kept');
  const card = await page.$eval('#result-card', (e) => e.textContent);
  assert.match(card, /Sees it clearly/);
  await page.click('#keep');
  const def = await page.evaluate(() => window.__sandbox.data.definitions['ex:cable-curl']);
  assert.deepEqual(def.joints, ['elbow']);
  await page.click('#send');
  await page.waitForFunction(() => /Downloaded|computer/.test(document.getElementById('send-msg').textContent));

  // A marked joint that didn't move is called out.
  await page.click('#again');
  await page.evaluate(() => { window.__sandbox.setJoints(['knee']); });
  await page.click('#demo');
  await page.evaluate(() => window.__sandbox.startTry());
  await sleep(3000);
  await page.evaluate(() => window.__sandbox.endTry());
  await sleep(300);
  const card2 = await page.$eval('#result-card', (e) => e.textContent);
  assert.match(card2, /moved most was the elbow/, card2);

  await page.goto(`${base}/vbt-dashboard.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('see-list').textContent && !/Checking/.test(document.getElementById('see-list').textContent));
  const dash = await page.evaluate(() => ({ def: document.getElementById('sbx-def').textContent, tries: document.getElementById('sbx-tries').textContent, sub: document.getElementById('see-sub').textContent }));
  assert.equal(dash.def, '1');
  assert.equal(dash.tries, '2');
  assert.match(dash.sub, /2 sandbox tries/);
  assert.match(dash.sub, /dev link/);
  assert.deepEqual(errors, []);
  console.log(`Body sandbox demo curl: ${m.rangeDeg}° range, peak ${m.peakDegPerSec}°/s, ${Math.round(t.result.score * 100)}% seen; dashboard counts it; no UI errors`);
} finally { await browser.close(); server.close(); }
