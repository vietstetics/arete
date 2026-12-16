import {measureFrame,createHold,measures} from './services/bodyCalibration.js';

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
  let run=0,frame,timer,model,scan=initial;
  function render(){
    $('go').disabled=$('profile-only').disabled=false;
    results.replaceChildren();
    $('scan-start').textContent=scan?'Scan again':'Scan body proportions · Optional';
    if(!scan) return;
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
      scan={...scan,values,corrected:[...corrected]};
      render();
    };
    const note=document.createElement('p');
    note.className='hint';
    note.textContent='Based on '+scan.heightCm+' cm. Limb lengths average both sides. These estimates don’t change your velocity readings.';
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='alt';
    remove.textContent='Remove measurements';
    remove.onclick=()=>{scan=null;render();};
    if(scan.corrected?.length) note.textContent+=' Includes manual adjustments.';
    details.append(note,edit,remove);
    results.append(details);
  }
  function stop(){
    run++;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.srcObject=null;
    model?.close();
    model=null;
    progress.value=0;
    start.hidden=false;
  }
  function close(){stop();modal.close();}
  function fail(message){
    stop();
    status.textContent=message;
    start.textContent='Try again';
  }
  $('scan-close').onclick=close;
  modal.oncancel=stop;
  window.addEventListener('pagehide',close);
  document.addEventListener('visibilitychange',()=>{if(document.hidden && modal.open)close();});
  $('scan-start').onclick=()=>{
    if(!getHeight()) return;
    start.textContent='Start camera';
    status.textContent='Hold steady for a second. Capture is automatic.';
    modal.showModal();
  };
  start.onclick=async()=>{
    const cm=getHeight();
    if(!cm) return close();
    const id=++run;
    start.hidden=true;
    status.textContent='Opening camera…';
    timer=setTimeout(()=>fail('Camera setup timed out. Check your connection or skip.'),30000);
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}}});
      if(id!==run){stream.getTracks().forEach(track=>track.stop());return;}
      video.srcObject=stream;
      await video.play();
      if(id!==run)return;
      status.textContent='Loading the tracker…';
      const detector=await loadModel();
      if(id!==run){detector.close();return;}
      model=detector;
      clearTimeout(timer);
      timer=setTimeout(()=>fail('No steady measurement yet. Try more light or skip.'),30000);
      const hold=createHold();
      let last=-1;
      function tick(t){
        if(id!==run)return;
        if(video.readyState>=2 && video.currentTime!==last){
          last=video.currentTime;
          let result;
          try{
            result=model.detectForVideo(video,t);
            const sample=measureFrame(result.landmarks,result.segmentationMasks?.[0],video.videoWidth,video.videoHeight,cm);
            const reading=hold(sample,t);
            progress.value=reading.progress;
            if(reading.values){
              scan={method:'front-t-v1',heightCm:cm,values:reading.values,at:Date.now()};
              render();
              close();
              return;
            }
            if(status.textContent!==reading.hint)status.textContent=reading.hint;
          }catch{fail('Tracking interrupted. Try again or skip.');return;}
          finally{result?.close();}
        }
        frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }catch(e){
      if(id===run)fail(e.name==='NotAllowedError'?'Camera permission is off. Enable it or skip.':'Camera unavailable. Check your connection and camera access, or skip.');
    }
  };
  render();
  return cm=>scan?.heightCm===cm?scan:null;
}
