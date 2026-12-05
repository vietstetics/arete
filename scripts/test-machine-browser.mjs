// Headless check of the machine camera (machine-cam.html): the demo stack (0.5 m in 0.8 s, true speed
// 0.625 m/s) goes through the tap screen and live tracking; every rep must be found and read within 1.5%.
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
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: await mkdtemp(join(tmpdir(), 'arete-machine-')) });
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 390, height: 844 });
  await page.setRequestInterception(true);
  page.on('request', (r) => r.url().startsWith(base) ? r.continue() : r.abort());
  await page.evaluateOnNewDocument(() => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    localStorage.setItem('arete_session', JSON.stringify({ email: 'machine-test@example.test' }));
  });
  await page.goto(`${base}/machine-cam.html?exercise=lat-pulldown`, { waitUntil: 'load' });
  assert.equal(await page.$eval('#ex', (e) => e.value), 'lat-pulldown');
  await page.click('#demo');
  await page.waitForFunction(() => window.__machine.phase === 'done', { timeout: 30000 });
  const r = await page.evaluate(() => ({ reps: window.__machine.result.reps, flags: window.__machine.result.flags, lost: window.__machine.track.filter((f) => !f.ok).length }));
  const ok = r.reps.filter((x) => x.ok);
  assert.equal(ok.length, 3, JSON.stringify(r.reps.map((x) => x.why)));
  for (const x of ok) assert.ok(Math.abs(x.mcv / 0.625 - 1) < 0.015, `rep read ${x.mcv.toFixed(4)} m/s, true 0.625`);
  assert.deepEqual(r.flags, []);
  assert.equal(r.lost, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(`Machine camera demo: ${ok.map((x) => x.mcv.toFixed(3)).join(', ')} m/s (true 0.625); no UI errors`);
} finally { await browser.close(); server.close(); }
