import {buildLiveSetRecord} from '../services/record.js';
import {hfovFor} from '../services/live/lens.js';

export function resultFor({tracker,profile,exercise,heightCm,loadKg,source,diameterCm,rulerCm,fps,params,at,scan,up,side,lens='1x'}){
  const scale=tracker.state.scale;
  const equipment=source!=='body';
  const measured=source==='plate'?'plate':equipment?'weight patch':profile.point;
  const proxy=!equipment && profile.reference==='bar-proxy';
  const reps=tracker.reps.map(r=>({
    n:r.n,result:'counted',isStandard:r.n===1,eccentricSec:r.eccentricSec,
    side:profile.bilateral||(equipment&&side==='auto')||tracker.state.paired?'both':tracker.state.side===1?'R':'L',why:r.why,
    vel:r.speed?{tStart:r.tStart,tEnd:r.tEnd,mv:r.speed,dist:r.distance,T:r.seconds}:null,
  }));
  const calibration={version:source==='plate'?'plate-diameter-p2':rulerCm?'stack-ruler-p2':scan?'body-scan-p2':'stature-p2',
    heightCm,pxPerM:scale,diameterM:source==='plate'?diameterCm/100:null,validated:false,
    gravity:up||null,rulerCm,status:source==='plate'||rulerCm?'confirmed':'estimated'};
  if(source==='plate' && lens==='0.5x'){
    calibration.version='plate-3d-p2-v1';
    calibration.camera={lens,hfovDeg:hfovFor(lens),intrinsics:'assumed'};
  }
  const record=buildLiveSetRecord({at,exercise,loadKg,lift:profile.family,reps,lens,source:'prototype2-'+source,
    scaled:true,velocityScale:1,nativeUnits:'metres',fps,calibration,
    quality:{accepted:false,note:'Prototype 2 · Experimental '+measured+' speed. Excluded from predictions.'}});
  return Object.assign(record,{tracker:'blazepose-heavy-live-v2',measurementVersion:'prototype2-concentric-v1',
    captureSetup:profile.id+'/'+source,loadUnit:'kg',sessionId:params.get('sessionId'),equipmentKey:params.get('equipmentKey'),
    // The selected body point is the target for within-set loss. Retain
    // its proxy label separately so it cannot be read as bar travel.
    userId:params.get('userId'),trackingProfile:{measured,target:measured,matches:true,proxyFor:proxy?'bar':null,version:'prototype2',
      quantity:equipment?'vertical-equipment-travel':profile.curve==='width'?'half-separation':'projected-'+profile.curve},
    timing:{model:'heavy',clock:'camera-media-time',frames:tracker.state.frames}});
}
