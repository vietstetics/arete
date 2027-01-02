// Browser integration, not model validation. Chromium supplies a fake camera
// stream. Only the remote pose model is stubbed. The page handles the real
// video clock, height scale, rep detector, ring, overlay and workout handoff.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import puppeteer from 'puppeteer-core';

const executablePath = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
if(!executablePath)throw Error('Set CHROME_PATH to a Chrome or Edge binary');

// In metres, the wrist descends 32 cm and returns twice. The second press
// takes 1.2 s instead of 0.8 s. Solve the elbow position using the segment
// lengths, so the height-based scale remains fixed across the repetition.
function syntheticPress(video,ms){
  const t=(ms-(window.firstMediaMs??=ms))/1000;
  const ramp=(start,seconds)=>Math.max(0,Math.min(1,(t-start)/seconds));
  const reach=.49-.32*(ramp(.8,.8)-ramp(1.9,.8)+ramp(3.4,.8)-ramp(4.5,1.2));
  const u=1.67*.186,f=1.67*.146;
  const up=(reach**2+u*u-f*f)/(2*reach);
  const w=video.videoWidth,h=video.videoHeight;
  // A wider field at the same distance makes the exact same stroke smaller.
  const id=video.srcObject?.getVideoTracks()[0]?.getSettings().deviceId;
  const k=Math.min(w*.45,h*.62)*(id?.endsWith('-wide') ? .5 : 1);
  const pose=Array.from({length:33},()=>({x:.5,y:.5,z:0,visibility:0}));
  for(let i=0;i<=1;i++){
    const at=(index,x,y)=>pose[index+i]={x:.38+(x+.025*i)*k/w,y:.43+y*k/h,z:0,visibility:i ? .86 : .99};
    at(11,0,0);
    at(13,-Math.sqrt(u*u-up*up),-up);
    at(15,0,-reach);
    at(23,1.67*.288,0);
    at(25,1.67*(.288+.245),0);
    at(27,1.67*(.288+.245),1.67*.246);
  }
  return {landmarks:[pose]};
}
const bundle=`
export const FilesetResolver={forVisionTasks:async()=>({})};
export const PoseLandmarker={createFromOptions:async(files,options)=>{
  window.poseOptions=options;
  return {detectForVideo:${syntheticPress.toString()},close(){window.poseClosed=true}};
}};`;
const root=resolve('.');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png',
  '.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try{
    const file=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    const type=types[extname(file)];
    if(!file.startsWith(root+sep)||!type)return res.writeHead(404).end();
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(bytes);
  }catch{res.writeHead(404).end()}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base='http://127.0.0.1:'+server.address().port;
const heavy=process.argv.includes('--heavy');
const wide=process.argv.includes('--wide');
let browser,page;
try{
  browser=await puppeteer.launch({headless:true,executablePath,
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  page=await browser.newPage();
  await page.setViewport({width:390,height:844});
  await page.setRequestInterception(true);
  page.on('request',req=>{
    const url=req.url();
    if(heavy && (url.startsWith('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/') ||
        url.startsWith('https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/')))
      return req.continue();
    if(url.startsWith('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@') && url.endsWith('/vision_bundle.mjs'))
      return req.respond({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:bundle});
    if(wide && url.startsWith('https://storage.googleapis.com/mediapipe-models/'))
      return req.respond({headers:{'Access-Control-Allow-Origin':'*'},body:'fake model for camera UI test'});
    return url.startsWith(base+'/')||url.startsWith('data:')?req.continue():req.abort();
  });
  const errors=[];
  page.on('pageerror',err=>errors.push(new URL(page.url()).pathname+' '+err.message));
  await page.evaluateOnNewDocument(()=>{
    let auth;
    Object.defineProperty(window,'Auth',{configurable:true,get:()=>auth,set:value=>{
      auth=value;
      if(value?.CFG){value.CFG.url='';value.CFG.anonKey=''}
    }});
    localStorage.setItem('arete_session',JSON.stringify({email:'test@example.invalid',at:Date.now()}));
  });
  if(wide)await page.evaluateOnNewDocument(()=>{
    // Use Chromium's real frame clock with a simulated two-sided phone.
    const media=navigator.mediaDevices, acquire=media.getUserMedia.bind(media);
    media.enumerateDevices=async()=>['user','environment'].map(side=>({
      kind:'videoinput',deviceId:side+'-wide',label:(side==='user'?'Front':'Back')+' Ultra Wide Camera',
    }));
    media.getUserMedia=async({video})=>{
      const id=video.deviceId?.exact;
      const facingMode=id?.split('-')[0]||video.facingMode;
      const stream=await acquire({video:true,audio:false});
      const track=stream.getVideoTracks()[0],settings=track.getSettings.bind(track);
      track.getSettings=()=>({...settings(),deviceId:id||facingMode+'-normal',facingMode});
      return stream;
    };
  });
  await page.goto(base+'/velocity-live.html',{waitUntil:'domcontentloaded'});
  assert.ok(await page.$$eval('#lifts option',items=>items.length>=680));
  await page.type('#exercise','Finger Curl');
  assert.ok(await page.$eval('#start',b=>b.disabled));
  await page.select('#movement','Manual · Wrist rise');
  assert.ok(await page.$eval('#start',b=>!b.disabled));
  await page.evaluate(()=>{
    localStorage.setItem('arete_lab_height_cm','167');
    localStorage.setItem('jarvis_workouts','[]');
    localStorage.setItem('jarvis_active_workout',JSON.stringify({
      id:'w',name:'Prototype 2',startedAt:Date.now(),exercises:[{id:'e',name:'Bench Press',
        sets:[{id:'s',type:'working',weight:70,reps:'',completed:false}]}]}));
  });
  await page.goto(base+'/workouts.html',{waitUntil:'networkidle0'});
  const launch='button[onclick*="trackWorkoutSet"][onclick*="false,true"]';
  await page.waitForSelector(launch,{visible:true,timeout:6000});
  await Promise.all([page.waitForNavigation({waitUntil:'networkidle0'}),page.click(launch)]);
  assert.equal(new URL(page.url()).pathname,'/velocity-live.html');
  const value=id=>page.$eval('#'+id,input=>input.value);
  assert.equal(await value('exercise'),'Bench Press');
  assert.equal(await value('height'),'167');
  assert.equal(await value('load'),'70');
  assert.equal(await value('source'),'plate');
  await page.select('#source','body');
  if(wide){
    await page.select('#camera','user');
    await page.select('#camera-lens','0.5x');
  }
  await page.click('#start');
  if(heavy){
    // Real Google assets, simulated camera with no athlete. A successful
    // frame updates the FPS only after detectForVideo returns.
    await page.waitForFunction(()=>document.querySelector('#error').textContent ||
      parseFloat(document.querySelector('#fps').textContent)>0,{timeout:90000});
    assert.equal(await page.$eval('#error',el=>el.textContent),'');
    console.log('Heavy started',await page.$eval('#fps',el=>el.textContent));
    await page.click('#stop');
    assert.deepEqual(errors,[]);
    console.log('PASS: actual Heavy model, simulated camera.');
  }else{
  await page.waitForFunction(()=>window.poseOptions,{timeout:6000});
  const model=await page.evaluate(()=>window.poseOptions);
  assert.equal(model.runningMode,'VIDEO');
  assert.match(model.baseOptions.modelAssetPath,/pose_landmarker_heavy.*\.task$/);
  await page.evaluate(()=>window.testTrack=document.getElementById('feed').srcObject.getVideoTracks()[0]);
  const metrics=()=>page.evaluate(()=>Object.fromEntries(['count','speed','unit','distance','seconds','loss','fps']
    .map(k=>[k,document.getElementById(k).textContent])));
  await page.waitForFunction(()=>document.getElementById('count').textContent==='1',{timeout:6000});
  const first=await metrics();
  assert.equal(first.unit,'m/s');
  assert.match(first.fps,/Heavy/);
  assert.ok(Math.abs(+first.speed-.4)<.045,JSON.stringify(first));
  assert.ok(Math.abs(parseFloat(first.seconds)-.8)<.12);
  assert.ok(Math.abs(parseFloat(first.distance)-32)<=2);
  assert.equal(await page.$eval('#arc',el=>parseFloat(el.style.strokeDasharray)),100);
  assert.ok(await page.$eval('#overlay',canvas=>canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(x=>x)));
  assert.equal(await page.evaluate(()=>localStorage.getItem('arete_velocity_sets')),null);
  await page.waitForFunction(()=>document.getElementById('count').textContent==='2',{timeout:5500});
  const second=await metrics();
  assert.ok(Math.abs(+second.speed-.32/1.2)<.04,JSON.stringify(second));
  assert.ok(Math.abs(parseFloat(second.loss)-33.33)<8);
  assert.equal(await page.$$eval('#rows tr',rows=>rows.length),2);
  await page.click('#stop');
  await page.waitForSelector('#done',{visible:true,timeout:3000});
  assert.match(await page.$eval('#saved',el=>el.textContent),/saved to your workout/i);
  const {records,sets,closed}=await page.evaluate(()=>({
    records:JSON.parse(localStorage.arete_velocity_sets),
    sets:JSON.parse(localStorage.jarvis_active_workout).exercises[0].sets,
    closed:window.poseClosed && window.testTrack.readyState==='ended' && !document.getElementById('feed').srcObject,
  }));
  assert.ok(closed);
  assert.equal(records.length,1);
  const [record]=records;
  assert.equal(record.lens,wide?'0.5x':'1x');
  assert.equal(record.counted,2);
  assert.equal(record.timing.model,'heavy');
  assert.equal(record.quality.accepted,false);
  assert.equal(record.calibration.validated,false);
  assert.equal(record.calibration.heightCm,167);
  assert.equal(record.trackingProfile.measured,'wrist');
  assert.equal(record.trackingProfile.target,'wrist');
  assert.equal(record.trackingProfile.proxyFor,'bar');
  assert.equal(record.reps[0].velocity,'ok');
  assert.ok(Math.abs(record.reps[0].mcv-Number(first.speed))<.01);
  assert.equal(sets.length,1);
  assert.equal(sets[0].completed,true);
  assert.equal(sets[0].weight,70);
  assert.equal(sets[0].reps,2);
  assert.equal(sets[0].velocity.id,record.id);
  assert.ok(Math.abs(sets[0].velocityLossPct-parseFloat(second.loss))<1);
  await Promise.all([page.waitForNavigation({waitUntil:'networkidle0'}),page.click('#return')]);
  await page.waitForSelector('.set-velo summary',{timeout:5000});
  assert.match(await page.$eval('.set-velo summary',el=>el.textContent),/2 reps.*velocity loss/);
  assert.deepEqual(errors,[]);
  console.log('PASS: manual fallback, fake camera, Heavy VIDEO options, ring, travel, tempo, stop, local save and workout handoff.',first.speed,second.speed,second.loss);
  if(wide){
    await page.goto(base+'/curl-lab.html?ex=curl',{waitUntil:'networkidle0'});
    await page.select('#camera-facing','environment');
    assert.equal(await value('camera-lens'),'1x');
    await page.select('#camera-lens','0.5x');
    await page.click('#start-btn');
    async function expectLens(id, label, fit) {
      await page.waitForFunction(id=>{
        const feed=document.querySelector('#video');
        return !document.querySelector('#live').hidden &&
          feed.srcObject?.getVideoTracks()[0]?.getSettings()?.deviceId===id;
      },{timeout:10000},id);
      assert.equal(await page.$eval('#lens-btn',el=>el.textContent),label);
      assert.equal(await page.$eval('#video',el=>getComputedStyle(el).objectFit),fit);
    }
    await expectLens('environment-wide','0.5×','contain');
    await page.click('#lens-btn');
    await expectLens('environment-normal','1×','cover');
    await page.click('#flip-btn');
    await expectLens('user-wide','0.5×','contain');
    assert.ok(await page.$eval('#video',el=>el.classList.contains('mirror')));
    for(const [file,button] of [['landmine.html','#camera'],['machine-cam.html','#start']]){
      await page.goto(base+'/'+file,{waitUntil:'networkidle0'});
      await page.select('#camera-lens','0.5x');
      await page.click(button);
      await page.waitForFunction(()=>document.querySelector('video').srcObject?.getVideoTracks()[0]?.getSettings().deviceId==='environment-wide');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: simulated rear/front 0.5×, switching back to 1×, machine and landmine cameras.');
  }
  }
}catch(error){
  if(page)console.error(await page.evaluate(()=>document.body.innerText.slice(0,700)).catch(()=>'Page closed'));
  throw error;
}finally{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(done=>server.close(done));
}
