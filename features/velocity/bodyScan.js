import {measureFrame,createHold,measures} from './services/bodyCalibration.js';
import {usableScan} from './services/personalScale.js';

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

export function setupScan(getHeight, initial){
  const $=id=>document.getElementById(id);
  const modal=$('body-scan'),video=$('scan-video'),start=$('camera-on'),status=$('scan-status');
  const progress=$('scan-progress'),results=$('scan-results');
  let run=0,frame,timer,model,scan=initial,clipURL,removed=false;
  const live=window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  const record=$('scan-record'), choose=$('scan-import');
  const instructions='Record 5–10 seconds. Stand still in a T for at least two seconds, then select Use Video.';
  function controls(busy){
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
    const edit=document.createElement('button');
    edit.type='button';
    edit.className='alt';
    edit.textContent='Adjust lengths';
    const fields=[];
    for(const [key,label] of Object.entries(measures)){
      const line=document.createElement('label');
      line.style.display='block';
      line.textContent=label+' · '+scan.values[key];
      const input=document.createElement('input');
      input.type='number';
      input.inputMode='decimal';
      input.step='0.1';
      input.value=scan.values[key];
      input.hidden=true;
      line.append(input);
      fields.push({key,label,line,input});
      details.append(line);
    }
    edit.onclick=()=>{
      if(fields[0].input.hidden){
        for(const {line,label,input} of fields){
          line.className='field';
          line.firstChild.textContent=label+' (cm)';
          input.hidden=false;
        }
        edit.textContent='Apply changes';
        $('go').disabled=$('profile-only').disabled=true;
        fields[0].input.focus();
        return;
      }
      const values={...scan.values}, corrected=new Set(scan.corrected||[]);
      for(const {key,input} of fields){
        if(!(input.valueAsNumber>=0.1 && input.valueAsNumber<scan.heightCm) || input.validity.stepMismatch){
          input.setCustomValidity('Enter a length above zero and below your height in cm.');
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
      scan={...scan,values,corrected:[...corrected],at:Date.now()};
      render();
    };
    const note=document.createElement('p');
    note.className='hint';
    note.textContent='Based on '+scan.heightCm+' cm. Limb lengths average both sides. Supported lifts use these estimates at this height.';
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='alt';
    remove.textContent='Remove measurements';
    remove.onclick=()=>{removed=!!initial;scan=null;render();};
    if(scan.corrected?.length) note.textContent+=' Includes manual adjustments.';
    details.append(note,edit,remove);
    results.append(details);
  }
  function stop(){
    run++;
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
    stop();
    status.textContent=message;
    start.textContent=live?'Try camera again':'Record another video';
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
    start.textContent=live?'Start camera':'Open phone camera';
    status.textContent=live?'Hold steady for a second. Capture is automatic.':instructions;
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
      const hold=createHold();
      let last=-1, hint='';
      function tick(t){
        if(id!==run)return;
        if(file && video.ended){fail(hint || 'Hold a T-pose for two seconds and record again.');return;}
        if(video.readyState>=2 && video.currentTime>last){
          last=video.currentTime;
          let result,reading;
          try{
            result=model.detectForVideo(video,t);
            const sample=measureFrame(result.landmarks,result.segmentationMasks?.[0],video.videoWidth,video.videoHeight,cm,result.worldLandmarks?.[0]);
            reading=hold(sample,last*1000);
          }catch{
            reading=null;
          }finally{result?.close();}
          if(!reading){fail('Tracking interrupted. Try again or choose another video.');return;}
          progress.value=reading.progress;
          if(reading.values){
            if(!usableScan({method:'front-t-v1',heightCm:cm,values:reading.values},cm)){
              fail('Measurements look inconsistent. Check your height and try again facing the camera.');
              return;
            }
            removed=false;
            scan={method:'front-t-v1',heightCm:cm,values:reading.values,at:Date.now(),source:file?'video':'live'};
            render();
            close();
            results.scrollIntoView({block:'nearest'});
            return;
          }
          if(file && reading.hint && !reading.progress)hint=reading.hint;
          const message=file?'Analysing video… '+reading.hint:reading.hint;
          if(status.textContent!==message)status.textContent=message;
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
