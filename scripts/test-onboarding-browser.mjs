import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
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
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
console.log('Browser ready');


async function open(url, storage = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(base) ? r.continue() : r.abort()));
  await page.evaluateOnNewDocument((items) => {
    let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } });
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('arete_session', JSON.stringify({ email: 'setup-test@example.test' }));
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, storage);
  console.log('Opening',url);
  await page.goto(`${base}/${url}`, { waitUntil: 'load' });
  return { page, errors };
}
try {
  for (const mode of ['auto','manual','teen','skip','decline']) {
    const {page,errors}=await open('onboarding.html',{arete_onboarding:'1',jarvis_nutrition_goals:'{"kcal":2000,"water":2.5}'});
    await page.waitForSelector('.step.on');
    if(mode==='auto' && process.argv.includes('--shots')){
      await page.waitForSelector('#arete-skel',{hidden:true});
      await page.evaluate(()=>document.querySelector('.step.on').getAnimations().forEach(a=>a.finish()));
      await page.screenshot({path:join(root,'test-videos','setup-profile.png'),fullPage:true});
    }
    const click=selector=>page.click(selector);
    const finish=async selector=>{
      await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),click(selector)]);
      assert.match(page.url(),/index.html$/);
    };
    if(mode==='skip') await finish('#skip');
    else {
      await page.setViewport({width:320,height:760});
      await page.type('#age',mode==='teen'?'17':'30');
      await page.select('#unit','ftin');
      await page.type('#ft','5');
      await page.type('#inch','12');
      await click('#go');
      assert.ok(await page.$eval('#err',el=>el.textContent));
      await page.$eval('#inch',el=>el.value='6');
      await click('#go');
      if(mode==='teen') assert.equal(await page.$eval('#yes',el=>el.hidden),true);
      if(mode==='manual'||mode==='teen'){
        await click('[value=no]');
        await finish('#go');
      }else{
        await click('[value=yes]');
        await click('#go');
        await page.select('#wu','lb');
        await page.type('#weight','154');
        await page.select('#sex','female');
        await page.select('#activity','light');
        await click('#go');
        assert.ok(await page.$eval('#err',el=>el.textContent));
        await click('#eligible');
        await click('#go');
        await page.waitForSelector('.step.on #preview li');
        if(mode==='auto' && process.argv.includes('--shots')){
          await page.evaluate(()=>document.querySelector('.step.on').getAnimations().forEach(a=>a.finish()));
          await page.screenshot({path:join(root,'test-videos','setup-preview.png'),fullPage:true});
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await finish(mode==='auto'?'#go':'#decline');
      }
    }
    const {profile,goals,height,flag}=await page.evaluate(()=>({
      profile:JSON.parse(localStorage.jarvis_profile), goals:JSON.parse(localStorage.jarvis_nutrition_goals),
      height:localStorage.arete_lab_height_cm,flag:localStorage.arete_onboarding
    }));
    assert.equal(flag,undefined);
    assert.equal(goals.water,2.5);
    if(mode!=='skip') assert.equal(height,'167.6');
    if(mode==='auto'){
      assert.equal(profile.weightKg,69.85);
      assert.equal(goals.kcal,Math.round(575.77-7.01*30+6.6*167.6+12.14*69.85));
      await page.goto(base+'/nutrition.html');
      await page.waitForFunction(()=>document.querySelector('#daily-plan-content')?.textContent.includes('Breakfast'));
      await click('#daily-plan summary');
      await page.goto(base+'/onboarding.html?edit=1');
      await page.waitForSelector('.step.on');
      assert.equal(await page.$eval('#cm',el=>el.value),'167.6');
      await page.goto(base+'/curl-lab.html?ex=curl');
      await page.waitForFunction(()=>document.querySelector('#height-in')?.value==='167.6');
    }else{
      assert.equal(goals.kcal,2000);
      assert.equal(profile.mealPlan,undefined);
      assert.equal(profile.sex,undefined);
    }
    assert.deepEqual(errors,[]);
    console.log(mode,'passed');
    await page.close();
  }
} finally { await browser.close(); server.close(); }
