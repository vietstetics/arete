import {measureFrame,createHold,measures,optionalMeasures,plausible,segmentLengths,headLength} from './services/bodyCalibration.js';
import {usableScan} from './services/personalScale.js';
import {frontCue,turnCue,sideCheck,createSideHold} from './services/bodyCalibration.js';

const MP='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const modelAssetPath='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
async function loadModel(){
  const {PoseLandmarker,FilesetResolver}=await import(MP+'/vision_bundle.mjs');
  const files=await FilesetResolver.forVisionTasks(MP+'/wasm');
  const create=delegate=>PoseLandmarker.createFromOptions(files,{
    baseOptions:{modelAssetPath,delegate},runningMode:'VIDEO',numPoses:2,outputSegmentationMasks:true,
  });
  try {return await create('GPU');} catch {return create('CPU');}
}

// Copy only the final head region synchronously, so the camera can stop
// before loading the optional face model. No image goes into the profile.
async function estimateHead(video,box,cm,signal){
  const crop=document.createElement('canvas');
  crop.width=crop.height=256;
  crop.getContext('2d').drawImage(video,box.x-box.side/2,box.y-box.side/2,box.side,box.side,0,0,256,256);
  signal.addEventListener('abort',()=>{crop.width=0;},{once:true});
  const {FaceLandmarker,FilesetResolver}=await import(MP+'/vision_bundle.mjs');
  const files=await FilesetResolver.forVisionTasks(MP+'/wasm');
  if(signal.aborted)return null;
  const detector=await FaceLandmarker.createFromOptions(files,{
    baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'},
    runningMode:'IMAGE',numFaces:1
  });
  try{
    return signal.aborted?null:headLength(box,detector.detect(crop).faceLandmarks?.[0],cm);
  }finally{detector.close();}
}

export function setupScan(getHeight, initial, autoSave=false){
  const $=id=>document.getElementById(id);
  const modal=$('body-scan'),video=$('scan-video'),start=$('camera-on'),status=$('scan-status');
  const progress=$('scan-progress'),results=$('scan-results');
  let run=0,frame,timer,model,scan=initial,clipURL,removed=false,headTask;
  const live=window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  const voice=$('scan-voice'),heading=$('scan-heading');
  voice.hidden=!live || !window.speechSynthesis || !window.SpeechSynthesisUtterance;
  let spoken='',pending='',since=0,utterance;
  function silence(){
    if(utterance)window.speechSynthesis.cancel();
    utterance=null;
    spoken=pending='';
  }
  function guide(message,immediate=false){
    if(status.textContent!==message)status.textContent=message;
    if(voice.hidden || voice.getAttribute('aria-pressed')!=='true')return;
    if(message!==pending){pending=message;since=performance.now();}
    if(message===spoken || (!immediate && performance.now()-since<450))return;
    silence();
    spoken=pending=message;
    try{
      utterance=new SpeechSynthesisUtterance(message);
      utterance.lang='en-AU';
      window.speechSynthesis.speak(utterance);
    }catch{voice.hidden=true;}
  }
  voice.onclick=()=>{
    const enabled=voice.getAttribute('aria-pressed')!=='true';
    voice.setAttribute('aria-pressed',String(enabled));
    voice.textContent=enabled?'Voice on':'Voice off';
    if(enabled)guide(status.textContent,true);
    else silence();
  };
  const record=$('scan-record'), choose=$('scan-import');
  const instructions='Record 5–10 seconds. Stand still in a T for at least two seconds, then select Use Video.';
  function controls(busy){
    modal.classList.toggle('scanning',busy);
    start.hidden=busy;
    choose.hidden=busy;
    record.hidden=busy || !live;
    video.hidden=!busy && !live;
  }
  function render(){
    $('go').disabled=$('profile-only').disabled=false;
    results.replaceChildren();
    $('scan-start').textContent=scan?'Scan again':'Scan body proportions · Optional';
    if(!scan) {
      if(removed)results.textContent='Save to remove your measurements and return to height estimates.';
      return;
    }
    const details=document.createElement('details');
    details.open=true;
    const summary=document.createElement('summary');
    summary.textContent='Estimated measurements · cm';
    details.append(summary);
    const list=document.createElement('dl');
    const lengths=segmentLengths(scan.values);
    const labels=['Crown to chin','Shoulder to elbow','Elbow to fingertips','Shoulder to wrist',
      'Shoulders to hips','Hip to knee','Knee to ankle','Hip to ankle'];
    function row(label,value){
      const name=document.createElement('dt'),amount=document.createElement('dd');
      name.textContent=label;
      amount.textContent=value==null?'Unclear':value.toFixed(1);
      list.append(name,amount);
    }
    labels.forEach((label,i)=>row('L'+(i+1)+' · '+label,lengths['L'+(i+1)]));
    row(measures.forearm,scan.values.forearm);
    row(measures.shoulders,scan.values.shoulders);
    details.append(list);
    const edit=document.createElement('button');
    edit.type='button';
    edit.className='alt';
    edit.textContent='Adjust lengths';
    const fields=[];
    for(const [key,label] of Object.entries({...measures,...optionalMeasures})){
      const line=document.createElement('label');
      line.hidden=true;
      line.textContent=label+' (cm)'+(key in optionalMeasures?' · Optional':'');
      const input=document.createElement('input');
      input.type='number';
      input.inputMode='decimal';
      input.step='0.1';
      input.value=scan.values[key]??'';
      input.hidden=true;
      line.append(input);
      fields.push({key,label,line,input});
      details.append(line);
    }
    edit.onclick=()=>{
      if(fields[0].input.hidden){
        list.hidden=true;
        for(const {line,input} of fields){
          line.className='field';
          line.hidden=false;
          input.hidden=false;
        }
        edit.textContent='Apply changes';
        $('go').disabled=$('profile-only').disabled=true;
        fields[0].input.focus();
        return;
      }
      const values={...scan.values}, corrected=new Set(scan.corrected||[]);
      for(const {key,input} of fields){
        const optional=key in optionalMeasures;
        if(optional && !input.value && !input.validity.badInput){
          delete values[key];
          corrected.delete(key);
          continue;
        }
        if(!(input.valueAsNumber>=0.1 && input.valueAsNumber<scan.heightCm) || input.validity.stepMismatch ||
           (optional && !plausible(key,input.valueAsNumber,scan.heightCm))){
          input.setCustomValidity('Check the length in cm. Use one decimal place.'+(optional?' You can leave this blank.':''));
          input.reportValidity();
          input.oninput=()=>input.setCustomValidity('');
          return;
        }
        values[key]=Math.round(input.valueAsNumber*10)/10;
        if(values[key]!==scan.values[key])corrected.add(key);
      }
      if(scan.method!=='sample' && !usableScan({...scan,values},scan.heightCm)){
        note.textContent='Those lengths do not match your height. Check the values in centimetres or scan again.';
        return;
      }
      scan={...scan,values,segmentsCm:segmentLengths(values),corrected:[...corrected],at:Date.now()};
      render();
    };
    const note=document.createElement('p');
    note.className='hint';
    note.textContent='Based on '+scan.heightCm+' cm. Limb lengths average both sides. Supported lifts use these estimates at this height.';
    note.textContent+=' Hair can affect L1. Adjust crown to chin for L1 or wrist to fingertips for L3.';
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='alt';
    remove.textContent='Remove measurements';
    remove.onclick=()=>{removed=!!initial;scan=null;render();};
    if(scan.corrected?.length) note.textContent+=' Includes manual adjustments.';
    if(scan.sideChecked && !scan.corrected?.length)note.textContent+=' Side view checked.';
    details.append(note,edit,remove);
    results.append(details);
  }
  function stop(){
    run++;
    silence();
    heading.textContent='Body scan';
    headTask?.abort();
    headTask=null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.pause();
    video.srcObject=null;
    if(clipURL){
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(clipURL);
      clipURL=null;
    }
    model?.close();
    model=null;
    progress.value=0;
    controls(false);
  }
  function close(){stop();modal.close();}
  function fail(message){
    const wasLive=!!video.srcObject;
    stop();
    if(wasLive)guide(message,true);
    else status.textContent=message;
    start.textContent=live?(autoSave?'Retry camera and save':'Try camera again'):'Record another video';
  }
  $('scan-close').onclick=close;
  modal.oncancel=stop;
  window.addEventListener('pagehide',close);
  // Native camera and file pickers background the page until they return a clip.
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && modal.open && video.srcObject)close();
  });
  $('scan-start').onclick=()=>{
    if(!getHeight()) return;
    controls(false);
    start.textContent=live?(autoSave?'Start camera and save':'Start camera'):'Open phone camera';
    status.textContent=live?'Face the camera first, then turn right when prompted. '+(autoSave?'Completing both steps saves your new measurements automatically.':'Finish setup to save your measurements.'):instructions;
    modal.showModal();
  };
  // On HTTP phone links the browser omits getUserMedia. A native capture
  // input must be opened synchronously by a tap, before awaiting the model.
  start.onclick=()=>live?begin():$('scan-capture').click();
  record.onclick=()=>$('scan-capture').click();
  choose.onclick=()=>$('scan-file').click();
  for(const input of [$('scan-capture'),$('scan-file')]){
    input.onchange=()=>{
      const file=input.files?.[0];
      input.value='';
      if(file && modal.open)begin(file);
    };
  }
  async function begin(file){
    const cm=getHeight();
    if(!cm)return close();
    const id=++run;
    controls(true);
    if(!file){
      heading.textContent='1 of 2 · Front';
      guide('Face the camera. Raise your arms like a T and straighten your fingers.',true);
    }
    video.style.transform=file?'none':'scaleX(-1)';
    status.textContent=file?'Opening video…':'Opening camera…';
    timer=setTimeout(()=>fail('Setup timed out. Check your connection or skip.'),45000);
    let stage='camera';
    try{
      video.muted=true;
      video.playsInline=true;
      if(file){
        clipURL=URL.createObjectURL(file);
        video.src=clipURL;
        video.load();
      }else{
        const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'user'},width:{ideal:1280},height:{ideal:720}}});
        if(id!==run){stream.getTracks().forEach(track=>track.stop());return;}
        video.srcObject=stream;
        await video.play();
      }
      if(id!==run)return;
      stage='model';
      status.textContent='Loading the tracker…';
      const detector=await loadModel();
      if(id!==run){detector.close();return;}
      model=detector;
      stage='play';
      if(file){
        video.playbackRate=0.5;
        await video.play();
        if(id!==run)return;
      }
      clearTimeout(timer);
      timer=setTimeout(()=>fail('No steady measurement. Check the lighting and keep your full body visible.'),file?60000:30000);
      const hold=createHold(),sideHold=createSideHold();
      let last=-1, hint='',front;
      function finish(values){
        removed=false;
        scan={method:'front-t-v1',heightCm:cm,values,segmentsCm:segmentLengths(values),at:Date.now(),source:file?'video':'live',sideChecked:!file};
        render();
        close();
        if(!file){
          guide('Scan complete. You can face the camera again.',true);
          if(autoSave)$('form').requestSubmit();
        }
        results.scrollIntoView({block:'nearest'});
      }
      async function tick(t){
        if(id!==run)return;
        if(file && video.ended){fail(hint || 'Hold a T-pose for two seconds and record again.');return;}
        if(video.readyState>=2 && video.currentTime>last){
          last=video.currentTime;
          let result,reading;
          try{
            result=model.detectForVideo(video,t);
            if(front){
              reading=sideHold(sideCheck(result.landmarks,video.videoWidth,video.videoHeight,front),last*1000);
            }else{
              const sample=measureFrame(result.landmarks,result.segmentationMasks?.[0],video.videoWidth,video.videoHeight,cm,result.worldLandmarks?.[0]);
              if(!file && !sample.values)sample.hint=frontCue(result.landmarks,sample.hint);
              reading=hold(sample,last*1000);
            }
          }catch{
            reading=null;
          }finally{result?.close();}
          if(!reading){fail('Tracking interrupted. Try again or choose another video.');return;}
          progress.value=reading.progress;
          if(front && reading.progress===1)return finish(front);
          if(reading.values){
            if(!usableScan({method:'front-t-v1',heightCm:cm,values:reading.values},cm)){
              fail('Measurements look inconsistent. Check your height and try again facing the camera.');
              return;
            }
            const task=new AbortController();
            const estimate=estimateHead(video,reading.headBox,cm,task.signal).catch(()=>null);
            clearTimeout(timer);
            headTask=task;
            if(file){
              video.pause();
              status.textContent='Checking crown to chin…';
            }else{
              heading.textContent='2 of 2 · Side';
              progress.value=0;
              guide(turnCue,true);
            }
            const timeout=new Promise(resolve=>{
              task.signal.addEventListener('abort',()=>resolve(null),{once:true});
              timer=setTimeout(()=>task.abort(),5000);
            });
            const head=await Promise.race([estimate,timeout]);
            if(id!==run)return;
            clearTimeout(timer);
            task.abort();
            headTask=null;
            if(head)reading.values.head=head;
            if(file)return finish(reading.values);
            front=reading.values;
            timer=setTimeout(()=>fail('Side check timed out. Try again or choose a front video. Your saved measurements are unchanged.'),30000);
            frame=requestAnimationFrame(tick);
            return;
          }
          if(file && reading.hint && !reading.progress)hint=reading.hint;
          const message=file?'Analysing video… '+reading.hint:reading.hint;
          if(!file)guide(message);
          else if(status.textContent!==message)status.textContent=message;
        }
        frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }catch(e){
      if(id!==run)return;
      if(stage==='model')fail('Couldn’t load the pose tracker. Check your internet connection and retry.');
      else if(file)fail('This video could not play. Try recording a new clip.');
      else if(e.name==='NotAllowedError')fail('Camera permission is off. Enable it or record a short video.');
      else fail('Close other camera apps and retry, or choose a video.');
    }
  }
  render();
  const current=cm=>scan?.heightCm===cm?scan:null;
  current.removed=()=>removed;
  current.changed=()=>scan!==initial;
  current.saved=()=>{initial=scan;removed=false;};
  return current;
}
