// Velocity dashboard, logger and camera integration with isolated fixture storage.
// Needs Chrome (CHROME_PATH, or the usual install path). No camera or network.
//   node scripts/test-predict-browser.mjs [--shots <folder>]   (--shots saves a screenshot of every tab)
import { createServer } from 'node:http';
import { readFile, mkdtemp, mkdir } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { setRecord } from '../features/predict/__tests__/fixtures.js';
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
console.log('Launching isolated browser');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: await mkdtemp(join(tmpdir(), 'arete-predict-')) });
console.log('Browser ready');
const { records } = syntheticRecords({ seed: 3 });

async function open(url, storage = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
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
  console.log('Opening',url);
  await page.goto(`${base}/${url}`, { waitUntil: 'load' });
  // Full-page screenshots would draw the fixed bottom navigation over the middle of the page.
  if (shots) await page.evaluate(() => {
    for (const el of document.querySelectorAll('.mnav,.mnav-fab,.mnav-sheet,.mnav-sheet-bk,#arete-skel')) el.style.display='none';
  });
  return { page, errors };
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
try {
  const rows=Array.from({length:7},(_,session)=>({
    ...setRecord([0.62,0.58,0.53,0.46,0.39],{session,userId:'predict-test@example.test',loadKg:session===1?90:100}),
    loadConvention:'Total barbell',protocol:'standard',calibrationVersion:'v1'
  }));
  const {page,errors}=await open('velocity.html',{arete_velocity_sets:JSON.stringify(rows)});
  console.log('Waiting for saved sets');
  await page.waitForSelector('#latest',{timeout:8000});
  const content=()=>page.$eval('#section',e=>e.textContent);
  assert.match(await content(),/37.1%/);
  for(const width of [320,390,1440]){
    await page.setViewport({width,height:850});
    for(const tab of ['sets','progress','profile','overview']){
      await page.click('[data-tab="'+tab+'"]');
      await page.waitForSelector('[aria-current="page"][data-tab="'+tab+'"]');
      assert.equal(await fits(page),true,tab+' '+width);
      assert.doesNotMatch(await content(),/NaN|undefined|\[object Object\]/);
      if(tab==='sets'){
        await page.click('[data-rep="4"]');
        assert.match(await content(),/25.8%/);
      }
      if(tab==='progress'){
        assert.match(await content(),/Prior sessions5/);
        await page.click('circle[data-i="1"]');
        assert.match(await content(),/at 90 kg/);
        await page.click('circle[data-i="6"]');
      }
      if(shots){console.log('Capturing',tab,width);await page.screenshot({path:join(shots,tab+width+'.png'),fullPage:true});}
    }
  }
  await page.click('.panel summary');
  await page.type('[name=loss]','20');
  await page.click('#targets button');
  await page.evaluate(id=>localStorage.setItem('arete_calibration_sets',JSON.stringify([{recordId:id,annotations:{falseReps:{0:{reason:'false'}}}}])),rows.at(-1).id);
  await page.reload({waitUntil:'load'});
  await page.waitForSelector('#latest');
  assert.match(await content(),/0.58/);
  assert.equal(await page.$eval('[name=loss]',el=>el.value),'20');
  // Prove that the app shell, module graph, reviews and target survive a cold offline reload.
  await page.evaluate(async()=>{
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.setOfflineMode(true);
  await page.reload({waitUntil:'load'});
  await page.waitForSelector('#latest',{timeout:10000});
  assert.match(await content(),/0.58/);
  assert.equal(await page.$eval('[name=loss]',el=>el.value),'20');
  await page.setOfflineMode(false);
  await page.evaluate(()=>{
    localStorage.setItem('arete_calibration_sets','[]');
    window.dispatchEvent(new CustomEvent('arete:remote-change',{detail:['arete_calibration_sets']}));
  });
  assert.match(await content(),/0.62/);
  assert.deepEqual(errors,[]);
  await page.close();
  const empty=await open('velocity.html#predict');
  await empty.page.waitForSelector('#section a');
  assert.match(await empty.page.$eval('#section',el=>el.textContent),/No tracked sets/);
  assert.deepEqual(empty.errors,[]);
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

  const demo = await open('demo.html');
  const demoPage = demo.page;
  await demoPage.evaluate(() => localStorage.setItem('jarvis_workouts', 'real-account-sentinel'));
  await Promise.all([demoPage.waitForNavigation(), demoPage.click('#start')]);
  await demoPage.goto(base+'/velocity.html');
  await demoPage.waitForSelector('#latest');
  assert.match(await demoPage.$eval('#section', el => el.textContent), /Best rep/);
  assert.equal(await demoPage.evaluate(() => Auth.isConfigured()), false);
  await demoPage.goto(base+'/demo.html');
  await Promise.all([demoPage.waitForNavigation(), demoPage.click('#exit')]);
  assert.equal(await demoPage.evaluate(() => localStorage.getItem('jarvis_workouts')), 'real-account-sentinel');
  assert.deepEqual(demo.errors, []);
  await demoPage.close();

  console.log('Velocity views, corrections, targets, empty state, logger and camera passed.');
} finally { await browser.close(); server.close(); }
