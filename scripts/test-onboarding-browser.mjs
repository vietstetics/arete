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
  page.on('request', (r) => {
    if(storage.realModel && (r.url().startsWith('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/') ||
        r.url().startsWith('https://storage.googleapis.com/mediapipe-models/pose_landmarker/'))) return r.continue();
    if(storage.previewTest && r.url().startsWith(base+'/__dev/')) return r.respond({
      contentType:'application/json',
      body:JSON.stringify({dev:true,paired:true,folders:[],jobs:[]}),
    });
    if(r.url().endsWith('/vision_bundle.mjs')) return r.respond({
      contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},
      body:`
        export const FilesetResolver={forVisionTasks:async()=>({})};
        export const FaceLandmarker={createFromOptions:async()=>({
          close(){},
          detect(){return {faceLandmarks:[{1:{x:.5,y:.5},152:{x:.5,y:.65}}]};}
        })};
        export const PoseLandmarker={createFromOptions:async()=>({
          close(){window.modelClosed=true},
          detectForVideo(){
            const p=[];
            p[0]={x:.5,y:.14,visibility:1};
            for(const s of [0,1])for(const [i,x,y] of [[11,.09,.23],[13,.24,.23],[15,.37,.23],[19,.44,.23],[23,.07,.5],[25,.06,.7],[27,.06,.9],[29,.06,.93]])
              p[i+s]={x:.5+(1-2*s)*x,y,visibility:1};
            if(window.sidePose){
              p[0].x=.43;
              for(const i of [11,12,23,24,25,26,27,28])p[i].x=.50;
              p[15].y=p[16].y=.56;
            }
            const mask=new Float32Array(10000);
            for(let y=5;y<=95;y++)mask.fill(1,y*100+4,y*100+96);
            return {landmarks:[p],segmentationMasks:[{width:100,height:100,getAsFloat32Array:()=>mask}],close(){}};
          }
        })};`
    });
    return r.url().startsWith(base) ? r.continue() : r.abort();
  });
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
  if(process.argv.includes('--real-model')){
    const {page,errors}=await open('onboarding.html?edit=1&scan=1',{realModel:'1',arete_lab_height_cm:'167'});
    await page.click('#scan-start');
    const picker=await page.$('#scan-file');
    await picker.uploadFile(resolve(process.argv[process.argv.indexOf('--real-model')+1]));
    await page.waitForFunction(()=>/Analysing video|could not play|interrupted|Couldn’t load|timed out/.test(document.getElementById('scan-status').textContent),{timeout:50000});
    const status=await page.$eval('#scan-status',el=>el.textContent);
    console.log(status);
    assert.match(status,/Analysing video/);
    await page.waitForFunction(()=>document.getElementById('scan-video').currentTime>2);
    assert.equal(await page.$('#scan-results summary'),null);
    await page.click('#scan-close');
    assert.equal(await page.$eval('#scan-video',el=>el.getAttribute('src')),null);
    assert.deepEqual(errors,[]);
    console.log('Real model video inference and non-T-pose rejection passed');
    await page.close();
  }
  const saved={previewTest:'1',jarvis_profile:'{"age":42}',arete_lab_height_cm:'181',jarvis_nutrition_goals:'{"kcal":2400}'};
  const preview=await open('onboarding.html?edit=1',saved);
  const dev=preview.page;
  await dev.waitForSelector('.dv-btn');
  await dev.click('.dv-btn');
  await dev.waitForSelector('.dv-row[href*="preview=start"]',{visible:true});
  await Promise.all([dev.waitForNavigation(),dev.evaluate(()=>document.querySelector('.dv-row[href*="preview=start"]').click())]);
  await dev.waitForSelector('#dev-preview',{visible:true});
  assert.equal(await dev.$eval('#age',el=>el.value),'');
  await dev.click('#skip');
  await dev.waitForSelector('#dev-results',{visible:true});
  for(const mode of ['scan','meals']){
    await Promise.all([dev.waitForNavigation(),dev.click('#dev-preview a[href="?preview='+mode+'"]')]);
    await dev.waitForSelector('#dev-preview',{visible:true});
    if(mode==='scan'){
      await dev.waitForSelector('#scan-results summary');
      await dev.click('#go');
      await dev.click('[value=no]');
    }else{
      await dev.click('#eligible');
      await dev.click('#go');
      await dev.waitForSelector('#preview li');
    }
    await dev.click('#go');
    await dev.waitForSelector('#dev-results',{visible:true});
    assert.match(await dev.$eval('#dev-results',el=>el.textContent),mode==='scan'?/bodyCalibration/:/Breakfast/);
    for(const [key,value] of Object.entries(saved)) assert.equal(await dev.evaluate(k=>localStorage.getItem(k),key),value);
  }
  assert.deepEqual(preview.errors,[]);
  await dev.close();
  console.log('Dev previews passed');
  const real=await open('onboarding.html?edit=1&scan=1',saved);
  const phone=real.page;
  await phone.evaluateOnNewDocument(()=>Object.defineProperty(navigator,'mediaDevices',{value:undefined}));
  await phone.reload();
  await phone.waitForSelector('#scan-start',{visible:true});
  await phone.click('#scan-start');
  await phone.evaluate(()=>{
    const input=document.getElementById('scan-capture');
    input.onclick=e=>{e.preventDefault();window.captureRequested=input.getAttribute("capture");};
  });
  await phone.click('#camera-on');
  assert.equal(await phone.evaluate(()=>window.captureRequested),'user');
  await phone.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=480;
    const ctx=canvas.getContext('2d'),stream=canvas.captureStream(30);
    const media=new MediaRecorder(stream,{mimeType:'video/webm'});
    const chunks=[];
    const done=new Promise(resolve=>media.onstop=resolve);
    media.ondataavailable=e=>chunks.push(e.data);
    media.start();
    const draw=setInterval(()=>{ctx.fillStyle=Date.now()%2?'blue':'green';ctx.fillRect(0,0,480,480);},34);
    await new Promise(r=>setTimeout(r,2000));
    clearInterval(draw);
    media.stop();
    await done;
    stream.getTracks().forEach(t=>t.stop());
    const files=new DataTransfer();
    files.items.add(new File(chunks,'pose.webm',{type:'video/webm'}));
    const input=document.getElementById('scan-capture');
    input.files=files.files;
    input.dispatchEvent(new Event('change'));
  });
  await phone.waitForSelector('#scan-results summary',{timeout:9000});
  await phone.click('#go');
  await phone.waitForFunction(()=>document.querySelector('#scan-confirm')?.textContent.includes('saved'));
  await phone.reload();
  await phone.waitForSelector('#scan-results summary',{timeout:5000});
  const persisted=await phone.evaluate(()=>JSON.parse(localStorage.jarvis_profile));
  assert.equal(persisted.age,42);
  assert.equal(persisted.bodyCalibration.source,'video');
  assert.equal(persisted.bodyCalibration.heightCm,181);
  assert.equal(persisted.bodyCalibration.values.upperArm,30.2);
  assert.deepEqual(persisted.bodyCalibration.segmentsCm,{L1:25.7,L2:30.2,L3:44.2,L4:56.3,L5:54.4,L6:40.3,L7:40.2,L8:80.5});
  assert.ok(!('headBox' in persisted.bodyCalibration));
  assert.equal(await phone.evaluate(()=>localStorage.jarvis_nutrition_goals),saved.jarvis_nutrition_goals);
  assert.deepEqual(real.errors,[]);
  await phone.close();
  console.log('Phone video, measurement save and reload passed');
  const guided=await open('onboarding.html?edit=1&scan=1',saved);
  const camera=guided.page;
  await camera.evaluate(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=480;
      const stream=canvas.captureStream(30);
      const draw=()=>{canvas.getContext('2d').fillRect(0,0,480,480);if(stream.active)requestAnimationFrame(draw);};
      draw();
      return stream;
    };
  });
  for(const cancel of [true,false]){
    await camera.click('#scan-start');
    await camera.click('#camera-on');
    await camera.waitForFunction(()=>document.querySelector('#scan-status').textContent.includes('quarter turn'),{timeout:8000});
    assert.equal(await camera.evaluate(()=>localStorage.jarvis_profile),saved.jarvis_profile);
    if(cancel)await camera.click('#scan-close');
    else await camera.evaluate(()=>window.sidePose=true);
  }
  await camera.waitForFunction(()=>document.querySelector('#scan-confirm').textContent.includes('saved'),{timeout:8000});
  await camera.reload();
  await camera.waitForSelector('#scan-results summary');
  assert.equal(await camera.evaluate(()=>JSON.parse(localStorage.jarvis_profile).bodyCalibration.sideChecked),true);
  assert.equal(await camera.evaluate(()=>localStorage.jarvis_nutrition_goals),saved.jarvis_nutrition_goals);
  assert.deepEqual(guided.errors,[]);
  await camera.close();
  console.log('Live turn, cancellation, automatic save and reload passed');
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
      if(mode==='auto' || mode==='manual'){
        await page.evaluate(()=>{
          navigator.mediaDevices.getUserMedia=async()=>{
            if(window.deny)throw new DOMException('Denied','NotAllowedError');
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=480;
            const ctx=canvas.getContext('2d');
            window.stream=canvas.captureStream(30);
            const draw=()=>{ctx.fillRect(0,0,480,480);if(window.stream.active)requestAnimationFrame(draw);};
            draw();
            return window.stream;
          };
        });
        await click('#scan-start');
        assert.equal(await page.evaluate(()=>!!window.stream),false);
        if(mode==='manual')await page.evaluate(()=>window.deny=true);
        await click('#camera-on');
        if(mode==='manual'){
          await page.waitForFunction(()=>document.getElementById('scan-status').textContent.includes('permission'));
          await click('#scan-close');
        }else{
          await page.waitForFunction(()=>document.querySelector('#scan-heading').textContent.includes('Side'),{timeout:7000});
          await page.evaluate(()=>window.sidePose=true);
          await page.waitForSelector('#scan-results summary',{timeout:7000});
          assert.ok(await page.evaluate(()=>window.modelClosed && !window.stream.active));
        }
      }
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
      assert.equal(profile.bodyCalibration.values.upperArm,27.9);
      assert.equal(profile.bodyCalibration.segmentsCm.L1,23.8);
      assert.equal(profile.bodyCalibration.segmentsCm.L3,41);
      assert.equal(profile.bodyCalibration.heightCm,167.6);
      assert.equal(profile.weightKg,69.85);
      assert.equal(goals.kcal,Math.round(575.77-7.01*30+6.6*167.6+12.14*69.85));
      await page.goto(base+'/nutrition.html');
      await page.waitForFunction(()=>document.querySelector('#daily-plan-content')?.textContent.includes('Breakfast'));
      await click('#daily-plan summary');
      await page.goto(base+'/onboarding.html?edit=1');
      await page.waitForSelector('.step.on');
      assert.equal(await page.$eval('#cm',el=>el.value),'167.6');
      await click('#scan-results button');
      await page.$eval('#scan-results input',el=>el.value='31.5');
      await click('#scan-results button');
      await Promise.all([page.waitForNavigation(),click('#profile-only')]);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.jarvis_profile).bodyCalibration.values.upperArm),31.5);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.jarvis_profile).bodyCalibration.segmentsCm.L4),55.7);
      await page.goto(base+'/curl-lab.html?ex=curl&debug=1');
      await page.waitForFunction(()=>document.querySelector('#scale-note')?.textContent.includes('saved measurements'));
      const scale=await page.evaluate(()=>window.__velocityScale());
      assert.equal(scale.profile.version,'body-scan-v1');
      assert.ok(Math.abs(scale.metresPerUnit-(profile.bodyCalibration.values.forearm+.054*167.6)/100)<.00001);
      await page.goto(base+'/onboarding.html?edit=1');
      await page.waitForSelector('#scan-results summary');
      await page.$eval('#cm',el=>el.value='170');
      await Promise.all([page.waitForNavigation(),click('#profile-only')]);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.jarvis_profile).bodyCalibration.heightCm),167.6);
      await page.goto(base+'/onboarding.html?edit=1');
      await page.waitForSelector('#scan-results summary');
      await click('#scan-results button:last-child');
      await Promise.all([page.waitForNavigation(),click('#profile-only')]);
      assert.ok(await page.evaluate(()=>{
        const saved=JSON.parse(localStorage.jarvis_profile);
        return !saved.bodyCalibration && saved.mealPlan.meals.length===4;
      }));
      await page.goto(base+'/curl-lab.html?ex=curl');
      await page.waitForFunction(()=>document.querySelector('#height-in')?.value==='170');
      assert.equal(await page.$eval('#scale-note',el=>el.hidden),true);
    }else{
      assert.equal(profile.bodyCalibration,undefined);
      assert.equal(goals.kcal,2000);
      assert.equal(profile.mealPlan,undefined);
      assert.equal(profile.sex,undefined);
    }
    assert.deepEqual(errors,[]);
    console.log(mode,'passed');
    await page.close();
  }
} finally { await browser.close(); server.close(); }
