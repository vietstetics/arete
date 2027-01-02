import {profileForLift,LIFT_NAMES} from './profiles.js';
import {createTracker} from './tracker.js';
import {createLifterGuard} from '../../standard/services/lifterGuard.js';
import {drawPose,plot} from './overlay.js';
import {plateTarget,weightTarget} from './load.js';
import {resultFor} from './record.js';
import {watchFrames} from '../services/live/frameClock.js';
import {openLensCamera,savedLens,saveLens} from '../services/live/lens.js';
import {createMotionWatch,requestMotionPermission} from '../services/live/motion.js';
import {readBodyProfile,usableScan} from '../services/personalScale.js';
import {parseWorkoutContext,attachTrackedSet,liveDestination} from '../services/workout.js';
import {saveSetRecord} from '../services/record.js';

const $=id=>document.getElementById(id),video=$('feed'),overlay=$('overlay');
const params=new URLSearchParams(location.search),context=parseWorkoutContext(params);
const manual=LIFT_NAMES.filter(name=>/^Manual/i.test(name));
const modelUrl='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';
const mp='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
let stream,model,stopWatching,session,tracker,target,tap,destination,wakeLock,motion,lifter;
let generation=0,times=[],lastFrame=0,watchdog;

function loadHeight(){
  const body=readBodyProfile(localStorage);
  const height=body.heightCm??Number(localStorage.getItem('arete_lab_height_cm'));
  if(height>=120&&height<=230)$('height').value=height;
}
loadHeight();
function restoreLens() { $('camera-lens').value=savedLens(localStorage,$('camera').value); }
$('camera').onchange=restoreLens;
restoreLens();
window.__areteAuthReady?.then(()=>window.__areteProfileReady).then(()=>{if(!$('height').value)loadHeight()});
for(const name of LIFT_NAMES)$('lifts').append(new Option(name,name));
$('movement').add(new Option('Choose a movement',''));
for(const name of manual)$('movement').add(new Option(name.replace(/^Manual\s*·\s*/,''),name));
$('exercise').value=params.get('exerciseName')||'';
$('exercise').readOnly=!!context;
$('load').value=params.get('loadKg')||'';
if(context){
  for(const id of ['back','return']){$(id).href='workouts.html';$(id).textContent='Back to Train'}
  $('again').hidden=true;
}
function setup(changed=false){
  const base=profileForLift($('exercise').value);
  if(changed)$('movement').value='';
  $('movement-row').hidden=base.mode!=='unsupported'||!base.name;
  const profile=base.mode==='unsupported' && $('movement').value?profileForLift($('movement').value):base;
  $('source-row').hidden=profile.mode!=='dynamic';
  if(changed || profile.mode!=='dynamic')$('source').value=profile.reference==='bar-proxy'?'plate':'body';
  const source=$('source').value;
  $('lifter-row').hidden=source!=='body';
  $('diameter-row').hidden=source!=='plate';
  $('diameter').disabled=source!=='plate';
  $('diameter').required=source==='plate';
  $('ruler-row').hidden=$('ruler').disabled=source!=='patch';
  $('source').options[0].textContent=profile.point?'Body · '+profile.point+(profile.reference==='bar-proxy'?' proxy':''):'Body';
  const guide=source==='plate'?'Face the plate squarely. Tap its top and bottom edges while it is still. The ring measures vertical bar travel.':
    source==='patch'?'Tap a distinct mark on the resting weight stack. For better scale, measure from the mark to a point directly above it and enter the distance. Otherwise keep your body and the stack equally far from the camera.':
    profile.hint;
  $('guidance').textContent=!base.name?'Choose your exercise to see the camera position.':guide;
  $('start').disabled=!base.name||profile.mode==='unsupported';
  return profile;
}
$('exercise').oninput=()=>setup(true);
$('movement').onchange=$('source').onchange=()=>setup();
setup(true);

async function openModel(){
  const {FilesetResolver,PoseLandmarker}=await import(mp+'/vision_bundle.mjs');
  const files=await FilesetResolver.forVisionTasks(mp+'/wasm');
  const numPoses=session.busyGym?2:1;
  const create=delegate=>PoseLandmarker.createFromOptions(files,{runningMode:'VIDEO',numPoses,
    baseOptions:{delegate,modelAssetPath:modelUrl}});
  try{return await create('GPU')}catch{return create('CPU')}
}
function closeDevices(){
  generation++;
  motion?.stop();motion=null;
  clearInterval(watchdog);
  stopWatching?.();stopWatching=null;
  stream?.getTracks().forEach(t=>t.stop());stream=null;
  video.srcObject=null;
  model?.close();model=null;
  wakeLock?.release().catch(()=>{});wakeLock=null;
}
function cameraUp(){
  return motion?.up({facing:stream?.getVideoTracks()[0]?.getSettings().facingMode||$('camera').value})??null;
}
function newTracker(up=cameraUp()){
  lifter=createLifterGuard(session.profile.family,{busyGym:session.busyGym});
  session.up=up;
  tracker=createTracker({...session,equipment:session.source!=='body',pxPerM:target?.pxPerM,measurePlate:target?.measurePlate});
  clearResults();
  $('message').textContent='Hold your starting position';
  plot($('curve'),[]);
}
function clearResults(){
  $('arc').style.strokeDasharray='0 100';
  $('unit').textContent=session.profile.mode==='hold'?'seconds':'m/s';
  $('results').hidden=$('undo').hidden=true;
  $('caption').textContent=session.caption;
  $('count').textContent='0';
  for(const key of ['speed','distance','seconds','loss'])$(key).textContent='—';
  $('rows').replaceChildren();
}
$('undo').onclick=()=>{
  if(!tracker?.reps.length)return;
  tracker.undo();
  if(tracker.reps.length)updateResults();
  else clearResults();
};
function reset(){
  target=tap=null;
  session.at=Date.now();
  newTracker();
}
$('reset').onclick=reset;
overlay.onclick=e=>{
  if(!stream||target||session.source==='body'||!video.videoWidth)return;
  const rect=overlay.getBoundingClientRect();
  const k=Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight);
  const p={x:(e.clientX-rect.left-rect.width/2)/k+video.videoWidth/2,
    y:(e.clientY-rect.top-rect.height/2)/k+video.videoHeight/2};
  if(p.x<0||p.y<0||p.x>video.videoWidth||p.y>video.videoHeight)return;
  try{
    if((session.source==='plate'||session.rulerCm)&&!tap){tap=p;return}
    const up=cameraUp();
    target=session.source==='plate'?plateTarget(video,tap,p,session.diameterCm,{lens:session.lens,up}):
      weightTarget(video,tap||p,p,session.rulerCm);
    tap=null;
    newTracker(up);
  }catch(err){tap=null;target=null;$('message').textContent=err.message}
};

const seconds=t=>Number.isFinite(t)?t.toFixed(2)+' s':'—';
const cm=r=>r.distance!=null?Math.round(r.distance*100)+' cm':'—';
function updateResults(){
  const reps=tracker.reps,r=reps.at(-1);
  if(!r)return;
  $('results').hidden=$('undo').hidden=false;
  $('count').textContent=reps.length;
  $('distance').textContent=cm(r);
  $('seconds').textContent=seconds(r.seconds);
  $('speed').textContent=r.speed?.toFixed(2)??'—';
  const valid=reps.filter(p=>p.speed>0),best=Math.max(...valid.map(p=>p.speed));
  const ratio=r.speed>0?r.speed/best:0;
  $('loss').textContent=ratio&&valid.length>1?Math.round(100*(1-ratio))+'%':'—';
  $('arc').style.strokeDasharray=(ratio*100)+' 100';
  $('arc').style.stroke=ratio>.9?'#49eb91':ratio>.75?'#ffad41':'#ff625c';
  const rows=reps.slice().reverse().map(p=>{
    const row=document.createElement('tr');
    for(const text of [p.n,cm(p),seconds(p.seconds),seconds(p.eccentricSec),p.speed?p.speed.toFixed(2)+' m/s':'Unclear']){
      const td=document.createElement('td');td.textContent=text;row.append(td);
    }
    return row;
  });
  $('rows').replaceChildren(...rows);
  $('caption').textContent=r.why||session.caption;
}
function fps(){return times.length>1?(times.length-1)/(times.at(-1)-times[0]):0}
function processFrame(ms){
  const t=ms/1000,width=video.videoWidth,height=video.videoHeight;
  if(overlay.width!==width||overlay.height!==height){overlay.width=width;overlay.height=height}
  lastFrame=performance.now();
  times.push(t);while(times[0]<t-2)times.shift();
  const result=model.detectForVideo(video,ms);
  const marker=target?.sample(t),n=tracker.reps.length;
  const placement=lifter.push(t,result.landmarks,width,height,n>0);
  const image=result.landmarks[placement.index],world=result.worldLandmarks?.[placement.index];
  const prior=tracker.reps.at(-1)?.eccentricSec;
  const choosing=session.source!=='body'&&!target;
  const moving=motion?.moved(lastFrame-250,lastFrame).moved;
  if(moving)tracker.interrupt('Keep the phone still');
  else if(session.source==='body'&&placement.paused)tracker.interrupt(placement.message);
  else if(!choosing && (session.source!=='patch'||marker))tracker.push({t:marker?.t??t,image,world,width,height,marker});
  const state=tracker.state;
  drawPose(overlay,image,session.profile,state,marker,tap);
  plot($('curve'),tracker.trail);
  $('fps').textContent=Math.round(fps())+' fps · Heavy';
  const stackPrompt=tap?'Tap '+session.rulerCm+' cm above the mark':'Tap a mark on the resting stack';
  $('message').textContent=choosing?(session.source==='patch'?stackPrompt:tap?'Tap the bottom edge':'Tap the top edge of the plate'):
    target&&!marker?.ok?'Load lost · Reset to select again':
    times.length>4 && fps()<7?'Too few frames · Improve lighting or close other apps':state.status;
  if(session.profile.mode==='hold')$('speed').textContent=state.holdSeconds.toFixed(1);
  if(tracker.reps.length!==n || prior!==tracker.reps.at(-1)?.eccentricSec)updateResults();
}
function finish(reason=''){
  if(!session)return;
  closeDevices();
  const {reps,state}=tracker;
  $('session').hidden=true;
  $('start').textContent='Start camera';$('start').disabled=false;
  if(!reps.length && !state.holdSeconds){
    $('setup').hidden=false;
    $('error').textContent=reason||'No completed reps to save.';
    session=null;
    return;
  }
  $('done').hidden=false;
  $('summary').textContent=state.holdSeconds?seconds(state.holdSeconds)+' visible':reps.length+' reps · '+session.exercise;
  const notes=[reason,session.caption];
  if(reps.length){
    const record=resultFor({...session,tracker,params,fps:fps()});
    let stored=false;
    try{saveSetRecord(localStorage,record);stored=true}catch{}
    const linked=destination&&attachTrackedSet(localStorage,destination,record,{live:true});
    if(linked?.ok)notes.push('Saved to your workout.');
    else {
      if(linked)notes.push(linked.reason);
      notes.push(stored?'Saved in Velocity on this device.':'Storage unavailable. This set was not saved.');
    }
  }
  $('saved').textContent=notes.filter(Boolean).join(' ');
  session=null;
}
$('stop').onclick=()=>finish();
$('again').onclick=()=>{
  $('results').hidden=$('done').hidden=true;
  $('setup').hidden=false;
};
$('settings').onsubmit=async e=>{
  e.preventDefault();
  if(session)return;
  const profile=setup(),exercise=$('exercise').value.trim(),source=$('source').value;
  if(!exercise||profile.mode==='unsupported')return;
  const token=++generation;
  const heightCm=Number($('height').value),body=readBodyProfile(localStorage);
  const rulerCm=source==='patch'&&$('ruler').value?Number($('ruler').value):null;
  const scan=usableScan(body.scan,heightCm)?body.scan:null;
  const label=source==='plate'?'Vertical bar travel':source==='patch'?'Vertical weight travel':
    profile.bilateral?'Half the change in separation':
    profile.curve==='distance'?profile.point+' to '+profile.anchor+' distance':
    profile.point+(profile.reference==='bar-proxy'?' proxy':'')+' · camera plane';
  session={profile,exercise,source,scan,heightCm,rulerCm,diameterCm:Number($('diameter').value),
    busyGym:source==='body'&&$('lifter-mode').value==='centre',
    side:$('side').value,loadKg:$('load').value===''?null:Number($('load').value),
    caption:profile.mode==='hold'?'Visible time only · Check form yourself':
      'Estimated · '+label+' · '+(source==='plate'?'plate scale':rulerCm?'stack scale':scan?'body scan':'height scale')};
  destination=context||liveDestination(localStorage,exercise);
  times=[];reset();
  $('error').textContent='';
  $('setup').hidden=true;$('session').hidden=false;
  $('caption').textContent=session.caption;
  $('title').textContent=exercise;
  $('fps').textContent='';
  $('lens-note').hidden=true;
  overlay.width=overlay.width;
  $('message').textContent='Opening camera…';
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Use HTTPS or localhost to open the camera.');
    const sensors=await requestMotionPermission().catch(()=>false);
    if(token!==generation)return;
    if(sensors){motion=createMotionWatch();motion.start()}
    const requested=$('camera-lens').value;
    const opened=await openLensCamera({facing:$('camera').value,lens:requested,active:()=>token===generation,
      base:{width:{ideal:960},height:{ideal:720},frameRate:{ideal:30},resizeMode:{ideal:'none'}}});
    const device=opened.stream;
    if(token!==generation){device.getTracks().forEach(t=>t.stop());return}
    stream=device;
    session.lens=opened.lens;
    $('camera').value=opened.facing;
    $('camera-lens').value=opened.lens;
    saveLens(localStorage,opened.lens,opened.facing);
    $('lens-note').hidden=requested==='1x'&&opened.lens==='1x';
    $('lens-note').textContent=opened.lens==='0.5x'?'0.5× · Keep the lift near the centre to reduce distortion.':'0.5× unavailable on this camera. Using 1×.';
    video.srcObject=device;
    await video.play();
    if(token!==generation)return;
    $('message').textContent='Loading BlazePose Heavy…';
    const loaded=await openModel();
    if(token!==generation){loaded.close();return}
    model=loaded;
    if(!target)newTracker();
    lastFrame=performance.now();
    stream.getVideoTracks()[0].onended=()=>{if(token===generation)finish('Camera disconnected.')};
    stopWatching=watchFrames(video,ms=>{
      if(token!==generation)return;
      try{processFrame(ms)}catch(err){finish('Tracking stopped. '+err.message)}
    });
    watchdog=setInterval(()=>{
      if(performance.now()-lastFrame>900){
        tracker.interrupt('Waiting for the camera');
        $('message').textContent='Waiting for camera frames…';
      }
    },500);
    navigator.wakeLock?.request('screen').then(lock=>{if(token===generation)wakeLock=lock;else lock.release()}).catch(()=>{});
  }catch(err){
    if(token===generation)finish(err.name==='NotAllowedError'?'Allow camera access in browser settings and try again.':err.message);
  }
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)finish('Camera paused when you left the screen.')});
window.addEventListener('pagehide',()=>finish());
