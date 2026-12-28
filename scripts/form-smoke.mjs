// End-to-end logger handoff smoke test in an isolated headless browser.
// Does not use a real camera or the user's browser/profile/storage.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, readFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import puppeteer from 'puppeteer-core';

const root = resolve('.');
const candidates = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
let executablePath;
for (const path of candidates) { try { await access(path); executablePath = path; break; } catch {} }
if (!executablePath) throw new Error('Set CHROME_PATH to a local Chrome or Edge binary to run this smoke test.');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'arete-workout-smoke-'));
let browser;
try {
  console.log('Launching isolated headless browser...');
  browser = await puppeteer.launch({ executablePath, args:["--enable-unsafe-swiftshader"], headless: true, userDataDir: profile });
  console.log('Browser ready; loading workout logger...');
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  // Remote fonts, model downloads and services are unnecessary for logger tests.
  await page.setRequestInterception(true);
  page.on('request', (request) => request.url().startsWith(origin) || request.url().startsWith('data:') ? request.continue() : request.abort());
  // Tests run on device accounts: never contact the real Supabase project.
  await page.evaluateOnNewDocument(() => { let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } }); });
  await page.evaluateOnNewDocument(() => localStorage.setItem('arete_session', JSON.stringify({ email: 'smoke@example.invalid', at: Date.now() })));
  const errors = [];
  page.on('pageerror', (error) => { errors.push(error.message); console.log('Browser error:', error.message); });
  page.on('response',r=>{if(r.status()>=400) console.log(r.status(),r.url())});
  await page.goto(`${origin}/workouts.html`, { waitUntil: 'networkidle0' });
  console.log('Logger loaded; preparing active workout...');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('jarvis_workouts', '[]');
    localStorage.setItem('jarvis_active_workout', JSON.stringify({ id: 'smoke-w', name: 'Camera smoke', startedAt: Date.now(), notes: 'keep notes', exercises: [
      { id: 'smoke-e', name: 'Bench Press', sets: [{ id: 'smoke-s', type: 'working', weight: 80, reps: '', rir: 2, completed: false }] },
      { id: 'unsupported-e', name: 'Romanian Deadlift', sets: [{ id: 'unsupported-s', type: 'working', weight: '', reps: '', completed: false }] },
    ] }));
  });
  await page.reload({ waitUntil: 'networkidle0' });

  page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,180))});
  await page.waitForSelector('form-demo canvas',{timeout:5000});
  await page.waitForFunction(()=>document.querySelector('form-demo .fg-info')?.textContent.includes('m/s'),{timeout:18000});
  console.log(await page.$eval('form-demo',el=>el.innerText));
  await page.evaluate(()=>{openEx();document.getElementById('ex-srch').value='bodyweight squat';renderExList()});
  await page.click('.exli-row .fg-preview');
  await page.waitForFunction(()=>document.querySelector('dialog[open] .fg-info')?.textContent.includes('m/s'));
  await page.click('dialog[open] [data-body]');
  await page.waitForFunction(()=>document.querySelector('dialog[open] .fg-info')?.textContent.includes('m/s'));
  await page.click('dialog[open] .fg-confirm');
  assert(await page.evaluate(()=>active.exercises.some(e=>e.name==='Bodyweight Squat')));
  await page.evaluate(()=>FormGuide.track('Bodyweight Squat'));
  await page.waitForSelector('dialog[open] video');
  await page.click('dialog[open] header button');
  await page.evaluate(()=>{catSelected.clear();renderCatalogue('barbell squat');document.querySelector('#cat-body .fg-preview').click()});
  await page.waitForFunction(()=>document.querySelector('dialog[open] .fg-info')?.textContent.includes('m/s'));
  await page.click('dialog[open] .fg-confirm');
  assert(await page.evaluate(()=>catSelected.has('Barbell Squat')));
  await page.goto(origin+'/exercises.html',{waitUntil:'networkidle0'});
  assert(await page.evaluate(()=>window.formCatalog.every(e=>FormGuide.find(e.name)?.id===e.id)));
  assert(await page.evaluate(()=>document.querySelectorAll('.ex-name-td .fg-preview').length>=680));
  await page.click('.ex-name-td .fg-preview');
  await page.waitForFunction(()=>document.querySelector('dialog[open] .fg-info')?.textContent.includes('m/s'));
  assert.deepEqual(errors,[]);
  console.log('Form guide workout, picker, body change and tracker UI passed');
} finally {
  await browser?.close();
  server.close();
  await rm(profile,{recursive:true,force:true});
}
