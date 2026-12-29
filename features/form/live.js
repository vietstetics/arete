import {separationTracker,sideLock,motionCycles} from './motion.js';
const choices=[
  ['Right hand to shoulder',16,12],['Left hand to shoulder',15,11],
  ['Right hand to hip',16,24],['Left hand to hip',15,23],
  ['Hands apart',15,16],['Knees apart',25,26],
  ['Right ankle to hip',28,24],['Left ankle to hip',27,23],
  ['Right shoulder to ankle',12,28],['Left shoulder to ankle',11,27],
  ['Right elbow to hip',14,24],['Left elbow to hip',13,23],
  ['Right knee to shoulder',26,12],['Left knee to shoulder',25,11],
  ['Feet apart',27,28],['Nose to right knee',0,26],['Nose to left knee',0,25]
];
function suggested(e){
  if(/hip (abduction|adduction)/i.test(e.name))return 5;
  if(/fly|chest fly|pec deck/i.test(e.name))return 4;
  if(/raise|pullover|straight.arm|swing/i.test(e.name))return 2;
  if(/curl|extension/i.test(e.name)&&/leg|hamstring/i.test(e.name))return 6;
  if(/squat|deadlift|lunge|thrust|bridge|crunch|sit.up|leg press/i.test(e.name))return 12;
  if(/foot|thigh|shin/.test(e.male[0]))return 6;
  return 0;
}
export function showTracker(entry,save){
  const box=document.createElement('dialog');
  box.className='fg-dialog';
  box.innerHTML='<header><strong></strong><button aria-label="Close tracker">×</button></header>'+
    '<p>Body motion · Experimental</p><select aria-label="Points to measure"></select>'+
    '<div class="fg-video"><video playsinline muted></video><canvas></canvas></div>'+
    '<output>Choose camera or video</output><div class="fg-controls"><button>Start camera</button><button>Upload video</button></div>'+
    '<input type="file" accept="video/*" hidden><p>Choose two points that move closer or farther apart. Keep them visible and the phone still.</p>'+
    '<p>Hold the start position, then move and return each rep. Estimated speed between the dots only. '+(save?'End a live set to log reps and motion loss.':'Preview only. Open an exercise in your workout to log sets.')+'</p>';
  document.body.append(box);
  const $=q=>box.querySelector(q), status=$('output'),video=$('video'),canvas=$('canvas'),select=$('select'),file=$('input');
  $('strong').textContent=entry.name;
  choices.forEach(([name],i)=>select.add(new Option(name,i)));
  select.value=suggested(entry);
  box.showModal();
  let model,stream,url,run=0,raf,track,last,cycles;
  const startButton=$('.fg-controls button'),upload=$('.fg-controls button:last-child');
  function clear(){
    cycles=motionCycles();
    track=separationTracker(cycles.sample);
    canvas.width=canvas.width;
    status.textContent='Waiting for clear motion';
  }
  let resolveSide,manual=false;
  select.onchange=()=>{manual=true;resolveSide=null;clear()};
  function stop(){
    run++;
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach(t=>t.stop());
    model?.close(); model=null;
    video.pause();video.srcObject=null;video.removeAttribute('src');
    if(url)URL.revokeObjectURL(url);
    url=stream=null;last=-1;clear();
    startButton.textContent='Start camera';
    upload.disabled=select.disabled=false;
  }
  $('header button').onclick=()=>box.close();
  const leave=()=>{if(document.hidden||!box.open){stop();status.textContent='Tracking stopped'}};
  document.addEventListener('visibilitychange',leave);
  box.onclose=()=>{stop();document.removeEventListener('visibilitychange',leave);box.remove()};
  video.onended=()=>{stop();status.textContent='Video complete'};
  async function start(clip){
    stop();
    const token=run;
    const initial=suggested(entry);
    resolveSide=!manual && choices[initial][0].startsWith('Right ')?
      sideLock(choices[initial].slice(1),choices[initial+1].slice(1)):null;
    try{
      status.textContent='Starting tracker…';
      if(!clip){
        if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera requires HTTPS. Try uploading a video.');
        const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
        if(token!==run){source.getTracks().forEach(t=>t.stop());return}
        stream=video.srcObject=source;
        startButton.textContent='End set';
        upload.disabled=true;
      }
      const mp='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
      const {FilesetResolver,PoseLandmarker}=await import(mp+'/vision_bundle.mjs');
      const files=await FilesetResolver.forVisionTasks(mp+'/wasm');
      if(token!==run)return;
      const pose=await PoseLandmarker.createFromOptions(files,{runningMode:'VIDEO',numPoses:2,
        baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'}});
      if(token!==run){pose.close();return}
      model=pose;
      if(clip)video.src=url=URL.createObjectURL(clip);
      await video.play();
      let unclearSince=null,updated=performance.now();
      function frame(){
        if(token!==run)return;
        const t=video.currentTime;
        if(performance.now()-updated>500){
          status.textContent='Waiting for video frames…';
          cycles.sample(null);
          track=separationTracker(cycles.sample);
        }
        if(video.readyState>=2 && t>last){
          updated=performance.now();
          last=t;
          try {
            const result=model.detectForVideo(video,t*1000);
            const image=result.landmarks.length===1?result.landmarks[0]:null;
            if(resolveSide){
              const side=resolveSide(image);
              if(side===null){
                unclearSince??=t;
                status.textContent=t-unclearSince>2?'View unclear. Move the camera or choose another pair.':'Finding the clearest side…';
                raf=requestAnimationFrame(frame);
                return;
              }
              select.value=initial+side;
              resolveSide=null;
            }
            const pair=choices[+select.value].slice(1);
            const speed=track(result.worldLandmarks[0],image,pair,t);
            if(speed===null)unclearSince??=t;
            else unclearSince=null;
            status.textContent=speed===null?(t-unclearSince>2?'View unclear. Move the camera or choose another pair.':'Keep both points visible · One person'):speed.toFixed(2)+' m/s · estimated';
            if(stream){
              const {reps,lossPct}=cycles.summary();
              if(reps.length)select.disabled=true;
              if(!cycles.ready() && speed!==null)status.textContent='Hold the starting position';
              else if(cycles.ready() && !reps.length)status.textContent='Ready · Move and return to start';
              if(reps.length)status.textContent=reps.length+' reps · '+reps.at(-1).speed.toFixed(2)+' m/s motion'+
                (lossPct==null?'':' · '+Math.round(lossPct)+'% loss')+(cycles.ready()?'':' · Hold start position');
            }
            canvas.width=video.videoWidth;canvas.height=video.videoHeight;
            const ctx=canvas.getContext('2d');
            for(const i of pair){
              const p=image?.[i];
              if(!p||p.visibility<.8)continue;
              ctx.beginPath();ctx.arc(p.x*canvas.width,p.y*canvas.height,canvas.width*.012,0,Math.PI*2);
              ctx.fillStyle='#47ec93';ctx.fill();ctx.lineWidth=canvas.width*.003;ctx.strokeStyle='white';ctx.stroke();
            }
          } catch {stop();status.textContent='Tracking interrupted. Try again.';return}
        }
        raf=requestAnimationFrame(frame);
      }
      frame();
    } catch(err){if(token===run){stop();status.textContent=err.message||'Unable to start tracking'}}
  }
  startButton.onclick=()=>{
    if(!stream)return start(null);
    const result=cycles.summary(),points=choices[+select.value][0];
    stop();
    if(!result.reps.length){status.textContent='No full returns detected. Try again.';return;}
    const logged=save?.({...result,points,at:Date.now()});
    if(logged){box.close();return;}
    status.textContent=result.reps.length+' reps · '+(result.lossPct==null?'Loss unavailable':Math.round(result.lossPct)+'% motion loss')+
      (save?' · Set changed. Review your workout.':' · Preview only');
  };
  $('.fg-controls button:last-child').onclick=()=>file.click();
  file.onchange=()=>{if(file.files[0])start(file.files[0]);file.value=''};
}
