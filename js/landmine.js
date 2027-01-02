import { shaftReader, landmineReps } from '../features/velocity/services/landmine.js';
import { createFrameGrabber } from '../features/velocity/services/live/frameGrabber.js';
import { openLensCamera, savedLens, saveLens } from '../features/velocity/services/live/lens.js';
import { buildSetRecord, saveSetRecord } from '../features/velocity/services/record.js';
import { liveDestination, attachTrackedSet } from '../features/velocity/services/workout.js';

const el=id=>document.getElementById(id);
const video=document.querySelector('video'), canvas=document.querySelector('canvas');
const ctx=canvas.getContext('2d'), grabber=createFrameGrabber();
const status=text=>{ el('status').textContent=text; };
const exercise='Landmine Press';
let lensUsed=null;
el('camera-lens').value=savedLens(localStorage);
let target=null;
let stream,url,request,reader,pivot,running=false,finished=false,samples=[],radius,session=0;
function stop() {
  running=false;
  if (request!=null) video.cancelVideoFrameCallback(request);
  video.pause();
  stream?.getTracks().forEach(t=>t.stop());
  stream=null;
  video.srcObject=null;
  if (url) URL.revokeObjectURL(url);
  url=null;
  video.removeAttribute('src');
  video.onloadeddata=video.onended=video.onerror=video.onseeked=null;
}
function display() {
  const reps=landmineReps(samples,radius);
  el('count').textContent=reps.length;
  el('speed').textContent=reps.length?reps.at(-1).mean.toFixed(2):'—';
  el('list').replaceChildren(...reps.map((r,i)=>{
    const li=document.createElement('li');
    const rom=i===0 ? 'ROM set at '+Math.round(r.rise*100)+' cm'
      : Math.round(100*r.rise/reps[0].rise)+'% ROM';
    li.textContent=r.mean.toFixed(2)+' m/s · '+(r.end-r.start).toFixed(2)+' s · '+rom;
    return li;
  }));
  return reps;
}
function reset() {
  reader=pivot=null;
  samples=[];
  finished=false;
  el('length').disabled=false;
  el('run').disabled=true;
  el('run').textContent='Start';
  el('clear').disabled=false;
  el('count').textContent='0';
  el('speed').textContent='—';
  el('list').replaceChildren();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  status('1 of 2 · Tap the fixed hinge at floor level.');
}
function finish(message) {
  if (!running) return;
  running=false;
  finished=true;
  if (request!=null) video.cancelVideoFrameCallback(request);
  video.pause();
  const reps=display();
  if (stream) stream.getTracks().forEach(t=>t.stop());
  el('clear').disabled=!url;
  el('run').disabled=true;
  el('run').textContent='Done';
  const gap=samples.some((p,i)=>!Number.isFinite(p.angle) || (i && p.t-samples[i-1].t>0.085));
  status(message || (gap?'Bar or frames lost. Check the count.':'Set complete. Review your reps below.'));
  if(!stream || message || !reps.length)return;
  const rows=reps.map((r,i)=>({n:i+1,result:'counted',velocity:'ok',isStandard:i===0,
    tStart:r.start,tEnd:r.end,T:r.end-r.start,mcv:r.mean,distance:r.rise}));
  const rec=buildSetRecord({rows,scaled:true,tracker:{source:'landmine',id:'shaft-vertical'},
    calibration:{radiusM:radius,validated:false},quality:{invalid:gap,estimate:true}},
    {id:'landmine-'+Date.now(),lift:'landmine',exercise,lens:lensUsed});
  let saved=false;
  try {saveSetRecord(localStorage,rec);saved=true;} catch {}
  const attached=target && attachTrackedSet(localStorage,target,rec,{live:true});
  const loss=gap?null:rec.lossPct;
  const destination=attached?.ok?'Saved to workout':saved?'Saved to Velocity':'Could not save';
  status(destination+' · '+(Number.isFinite(loss)?Math.round(loss)+'% vertical velocity loss':gap?'Frames lost. Check the count.':'Velocity loss unavailable'));
}
// Revisit only dropped intervals after normal-speed playback. Never insert
// synthetic positions or bridge an occlusion with an invented measurement.
async function recover(id) {
  if (!running || !url) return;
  video.onended=null;
  el('run').disabled=true;
  if (request!=null) video.cancelVideoFrameCallback(request);
  const missing=[];
  for (let i=1;i<samples.length;i++) {
    const a=samples[i-1].t, b=samples[i].t;
    if (b-a<=0.085) continue;
    const n=Math.ceil((b-a)/0.04);
    for (let j=1;j<n && missing.length<30;j++) missing.push(a+j*(b-a)/n);
  }
  if (missing.length) status('Checking skipped frames…');
  const deadline=performance.now()+4000;
  for (const t of missing) {
    if (performance.now()>deadline) break;
    const ok=await new Promise(resolve=>{
      const timeout=setTimeout(()=>resolve(false),600);
      video.onseeked=()=>{ clearTimeout(timeout); resolve(true); };
      video.currentTime=t;
    });
    if (session!==id || !running) return;
    video.onseeked=null;
    if (!ok || video.readyState<2) break;
    samples.push({t,angle:measure()?.angle});
  }
  samples.sort((a,b)=>a.t-b.t);
  finish();
}
async function load(file) {
  const id=++session;
  stop();
  lensUsed=null;
  el('lens-note').hidden=true;
  reset();
  el('panel').hidden=false;
  status('Opening video…');
  if (!video.requestVideoFrameCallback) return status('Update your browser to use video frame timing.');
  video.onloadeddata=()=>{
    canvas.width=960;
    canvas.height=Math.round(960*video.videoHeight/video.videoWidth);
    reset();
  };
  video.onerror=()=>status('This video could not be decoded. Try an H.264 MP4.');
  if (file) {
    url=URL.createObjectURL(file);
    video.src=url;
  } else {
    try {
      const requested=el('camera-lens').value;
      const opened=await openLensCamera({lens:requested,active:()=>session===id,
        base:{frameRate:{ideal:60},resizeMode:{ideal:'none'}}});
      const live=opened.stream;
      if (session!==id) { live.getTracks().forEach(t=>t.stop()); return; }
      stream=live;
      lensUsed=opened.lens;
      el('camera-lens').value=lensUsed;
      saveLens(localStorage,lensUsed,opened.facing);
      el('lens-note').hidden=requested==='1x'&&lensUsed==='1x';
      el('lens-note').textContent=lensUsed==='0.5x'?'0.5× · Keep the whole bar near the centre.':'0.5× unavailable. Using 1×.';
      video.srcObject=live;
      await video.play();
    } catch {
      if (id===session) { stop(); status('Use HTTPS and allow camera access, or upload a video.'); }
    }
  }
}
function draw(end) {
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle='#18ef88';
  ctx.fillStyle='#18ef88';
  ctx.lineWidth=3;
  if (end) {
    ctx.beginPath();
    ctx.moveTo(pivot.x,pivot.y);
    ctx.lineTo(end.x,end.y);
    ctx.stroke();
  }
  for (const p of end?[pivot,end]:[pivot]) {
    ctx.beginPath();
    ctx.arc(p.x,p.y,7,0,Math.PI*2);
    ctx.fill();
  }
}
const measure=()=>reader(grabber.grab(video,0,0,video.videoWidth,video.videoHeight,canvas.width,canvas.height).data);
canvas.onclick=e=>{
  if (running || finished || video.readyState<2) return;
  const box=canvas.getBoundingClientRect();
  const point={x:(e.clientX-box.left)*canvas.width/box.width,y:(e.clientY-box.top)*canvas.height/box.height};
  if (!pivot) {
    pivot=point;
    draw();
    status('2 of 2 · Tap the moving end of the bar.');
    return;
  }
  el('run').disabled=true;
  try {
    reader=shaftReader(canvas.width,canvas.height,pivot,point);
    const line=measure();
    if (!line || Math.hypot(line.end.x-point.x,line.end.y-point.y)>40) throw Error('Bar unclear. Mark both ends again or change the camera position.');
    draw(line.end);
    status('Check that the green line follows the bar, then start.');
    el('run').disabled=false;
  } catch (error) { status(error.message); }
};
function tick(_,meta) {
  if (!running) return;
  const t=meta.mediaTime;
  if (t>(samples.at(-1)?.t??-1)) {
    const line=measure();
    draw(line?.end);
    samples.push({t,angle:line?.angle});
    if (samples.length%5===0) display();
    status(!line?'Bar unclear · Check framing':samples.at(-2) && t-samples.at(-2).t>0.085?'Frame gap · Check the count':'Tracking vertical speed');
  }
  request=video.requestVideoFrameCallback(tick);
}
el('run').onclick=async()=>{
  if (running) return finish();
  if (!el('length').value || !el('length').checkValidity()) return status('Enter a distance from 50 to 300 cm.');
  radius=+el('length').value/100;
  el('length').disabled=el('clear').disabled=true;
  el('run').textContent='End set';
  running=true;
  target=null;
  if(stream)try{target=liveDestination(localStorage,exercise);}catch{}
  const id=session;
  video.onended=()=>url?recover(id):finish();
  request=video.requestVideoFrameCallback(tick);
  try { await video.play(); } catch { finish('Playback stopped. Please reopen the video.'); }
};
el('clear').onclick=()=>{ if (url) video.currentTime=0; reset(); };
el('camera').onclick=()=>load();
el('file').onchange=e=>{ const file=e.target.files[0]; if (file) load(file); e.target.value=''; };
window.addEventListener('pagehide',()=>{ session++; stop(); });
