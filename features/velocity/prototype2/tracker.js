import {movementCurve} from './cycles.js';
import {usableScan} from '../services/personalScale.js';

// MediaPipe's normalized coordinates use different units along x and y.
// Convert both to source pixels before any angle or length calculation.
export const joints={ear:7,shoulder:11,elbow:13,wrist:15,index:19,hip:23,knee:25,ankle:27,heel:29,toe:31};
export const edges=[['shoulder','elbow'],['elbow','wrist'],['shoulder','hip'],['hip','knee'],['knee','ankle'],['ankle','toe']];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const median=values=>{
  const sorted=values.slice().sort((a,b)=>a-b),n=sorted.length;
  return n ? .5*(sorted[(n-1)>>1]+sorted[n>>1]) : null;
};
export function cameraAngle(a,b,c){
  if(!a||!b||!c||dist(a,b)<5||dist(b,c)<5)return null;
  return Math.acos(Math.max(-1,Math.min(1,((a.x-b.x)*(c.x-b.x)+(a.y-b.y)*(c.y-b.y))/(dist(a,b)*dist(b,c)))))*180/Math.PI;
}
export function pixels(image,width,height,minVisibility=.55){
  return Array.from({length:33},(_,i)=>{
    const p=image?.[i];
    if(!p||!(p.visibility>=minVisibility)||!(p.x>.008&&p.x<.992&&p.y>.008&&p.y<.992))return null;
    return {x:p.x*width,y:p.y*height,visibility:p.visibility};
  });
}
const point=(pts,name,side)=>pts[joints[name]+side];

// Standard segment fractions of stature (Drillis & Contini / Winter).
// Lock a single scale over the set. Short projected bones underestimate
// scale when pointed at the camera, so prefer intact, longer projections.
const lengths={upperArm:.186,forearm:.146,torso:.288,thigh:.245,shin:.246};
function scaleSample(pts,cm,scan){
  const measured=usableScan(scan,cm);
  const ratios=[],torso=[];
  for(const side of [0,1]) {
    Object.entries(lengths).forEach(([key,ratio],i)=>{
      const [a,b]=edges[i].map(name=>point(pts,name,side));
      if(!a||!b||Math.min(a.visibility,b.visibility)<.68)return;
      const length=measured?scan.values[key]:ratio*cm;
      const projected=dist(a,b);
      if(projected<20 || !(length>0))return;
      ratios.push(projected*100/length);
      if(key==='torso')torso.push(projected*100/length);
    });
  }
  ratios.sort((a,b)=>a-b);
  const central=ratios[Math.floor((ratios.length-1)*.7)];
  const agree=ratios.filter(x=>Math.abs(x/central-1)<.23);
  // A front view can show both sides of the trunk while the elbows disappear
  // behind the machine. Do not require the working arm to give us the scale.
  const trunk=median(torso);
  return {estimate:agree.length>=2?median(agree):
    torso.length===2&&Math.abs(torso[0]/torso[1]-1)<.15?trunk:null,trunk};
}
function viewProblem(pts,world,profile,side,scale){
  if(profile.plane==='either')return '';
  const shoulders=[pts[11],pts[12]];
  if(shoulders.every(Boolean)){
    const width=dist(...shoulders)/scale;
    if(profile.plane==='side'&&width>.275)return 'Move the camera to your side';
    if(profile.plane==='front'&&width<.145)return 'Face the camera squarely';
  }
  const chain=profile.angle;
  if(chain && profile.curve==='angle'){
    const [a,b,c]=chain.map(k=>world?.[joints[k]+side]);
    if(a&&b&&c){
      const facing=(a,b)=>Math.abs(a.z-b.z)/Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
      if(Math.max(facing(a,b),facing(b,c))>.8)return 'Keep the joint moving across the camera view';
    }
  }
  return '';
}

// Use a short time-based polyline for circular motion. Integrating every
// noisy pixel step would make the same rep faster at higher frame rates.
function distanceOf(samples,curve){
  const a=samples[0],b=samples.at(-1);
  if(curve!=='angle')return Math.abs(a.q-b.q);
  let length=0,last=a;
  for(const p of samples.slice(1)){
    if(p.t-last.t<.095 && p!==b)continue;
    length+=dist(p,last);
    last=p;
  }
  return length;
}

export function createTracker({profile,heightCm,scan,side='auto',pxPerM=null,equipment=false,up=null,measurePlate=null}){
  if(!Number.isFinite(heightCm)||heightCm<120||heightCm>230)throw Error('Enter height from 120 to 230 cm');
  if(!profile||profile.mode==='unsupported')throw Error('Select a measurable movement');
  if(pxPerM!=null && (!Number.isFinite(pxPerM)||pxPerM<=0))throw Error('Check your scale');
  let selected=side==='left'?0:side==='right'?1:null;
  let scale=pxPerM,previousTime=-Infinity,previousSize,locked=false,holdStart=null,holdSeconds=0;
  let status='Hold your starting position',angle=null,signal=null,frames=0;
  const calibration=[],scores=[],window=[],trail=[],warmup=[];
  let lockedTrunk=null,displaySide=selected,facing=null;
  const get=(pts,key)=>point(pts,key,selected);
  const curve=equipment?'vertical':profile.curve;
  // Rotate in the image plane only. Gravity cannot undo unknown depth
  // or the perspective of a steeply tilted camera.
  const norm=up && Math.hypot(up[0],up[1]);
  const ux=norm?up[0]/norm:0,uy=norm?up[1]/norm:-1;
  const highTilt=up && Math.abs(up[2])>Math.sin(20*Math.PI/180);
  const minimum=equipment ? .065 : profile.family==='triceps' ? 40 : curve==='angle' ? 22 :
    profile.family==='calfRaise' ? .028 :
    ['shoulderPress','pulldown'].includes(profile.family) ? .075*heightCm/100 :
    curve==='width' && profile.point==='knee' ? .05*heightCm/100 : curve==='width' ? .045 : .075;
  const openingMinimum=!equipment && profile.family==='hipThrust' ? .075*heightCm/100 : minimum;
  const detector=movementCurve({first:profile.first,minimum,openingMinimum,
    settleTolerance:measurePlate && pxPerM?1/pxPerM:0,measure(samples){
    const seconds=samples.at(-1).t-samples[0].t;
    const distance=distanceOf(samples,curve);
    const worstGap=Math.max(...samples.slice(1).map((p,i)=>p.t-samples[i].t));
    const problems=samples.filter(s=>s.warning);
    const why=samples.some(s=>s.clipped)?'Keep the entire stroke in frame':
      samples[0].obscured||samples.at(-1).obscured?'Stack mark hidden at the turn':
      worstGap>.145||samples.length<5?'Too few camera frames':
      problems.length>samples.length*.2?problems[0].warning:
      distance<.015||distance>2.5||distance/seconds>4?'Check the tracked point and camera position':'';
    if(equipment && measurePlate && !why){
      const lift=measurePlate(samples[0].t,samples.at(-1).t,minimum);
      if(!lift)return {distance:null,speed:null,why:'Keep the entire plate visible and face it squarely',frameCount:samples.length};
      return {distance:lift.distance,speed:lift.mcv,tStart:lift.tStart,tEnd:lift.tEnd,seconds:lift.T,why:'',frameCount:lift.frames};
    }
    return {distance:why?null:distance,speed:why?null:distance/seconds,why,frameCount:samples.length};
  }});
  function interrupt(reason){
    status=reason;
    holdStart=null;
    signal=null;
    window.length=0;
    detector.breakCurve();
    if(!locked){calibration.length=0;scores.length=0;warmup.length=0}
  }
  const required=[...new Set([profile.point,...(profile.curve==='angle'?profile.angle:[]),profile.anchor].filter(Boolean))];
  const paired=profile.pairedHeight && side==='auto' && !equipment;
  function missing(t,reason){
    // Keep the last real sample across a brief occlusion. Never interpolate
    // a missing extremum, or join two parts of a set across a long dropout.
    if(window.length && t-window.at(-1).t<.145){status=reason;return}
    interrupt(reason);
  }
  function push(frame){
    const {t,width,height}=frame;
    if(!Number.isFinite(t)||t<=previousTime)return;
    if(width<=0||height<=0)return;
    angle=null;
    if(previousSize && previousSize!==width+'/'+height){
      interrupt('Camera size changed. Start a new set');
      return;
    }
    previousSize=width+'/'+height;
    if(frames && t-previousTime>.2)interrupt('Hold still to resume');
    previousTime=t;
    frames++;
    if(!scale && profile.mode==='dynamic'){
      // Do not lose the beginning of rep one while selecting a side and
      // locking the scale. Retain only the few startup landmark samples.
      if(warmup.length===8)warmup.shift();
      warmup.push(frame);
    }
    observe(frame);
  }
  function observe({t,image,world,width,height,marker}){
    const pts=pixels(image,width,height);
    let clipped=false;
    if(profile.signed && selected!=null && !equipment && !get(pts,profile.point)){
      // At the edge we can observe that the stroke reached the boundary
      // and returned. Its true peak and speed are unknowable.
      const i=joints[profile.point]+selected,raw=image?.[i];
      if(raw?.visibility>=.8 && raw.y>.01 && raw.y<.99 && (raw.x<=.008||raw.x>=.992)){
        pts[i]={x:raw.x<.5?0:width,y:raw.y*height,visibility:raw.visibility};
        clipped=true;
      }
    }
    // A wider lens shrinks the same movement on screen. Check alignment
    // in metres, using the current scale sample until calibration locks.
    const {estimate,trunk}=scaleSample(pts,heightCm,scan);
    const bodyScale=scale??estimate;
    const levelTolerance=bodyScale*.15;
    let weak=false;
    // A pad sometimes obscures one knee. A weak second knee may sustain
    // the count when the other is clear, but cannot establish the scale.
    if(!equipment && curve==='width' && profile.point==='knee' && (!!pts[25]!==!!pts[26])){
      const i=pts[25]?26:25;
      const candidate=pixels(image,width,height,.35)[i];
      if(candidate && Math.abs(candidate.y-(pts[25]||pts[26]).y)<levelTolerance){
        pts[i]=candidate;
        weak=true;
      }
    }
    const score=s=>Math.min(...required.map(name=>point(pts,name,s)?.visibility||0));
    if(selected===null && !equipment){
      if(!score(0)&&!score(1))return interrupt('Show your working side');
      scores.push(score(1)-score(0));
      if(scores.length<4)return;
      selected=median(scores)>0?1:0;
    }
    let p=get(pts,profile.point);
    displaySide=selected??(score(1)>score(0)?1:0);
    if(paired){
      const a=pts[15],b=pts[16];
      // A two-handed pulldown handle can be seen from either end. If
      // visibility drops, require both wrists to agree on its height.
      const l=image?.[15],r=image?.[16];
      if(bodyScale && l?.visibility>.4 && r?.visibility>.4 && Math.abs(l.y-r.y)*height>levelTolerance)
        return interrupt('Keep both hands level');
      if(a && b){
        p={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      }
      else if(a || b){p=a||b;displaySide=a?0:1}
      else {
        if(l?.visibility>.25 && r?.visibility>.25 && Math.max(l.visibility,r.visibility)>.45 &&
           l.y>0 && l.y<1 && r.y>0 && r.y<1 && Math.abs(l.y-r.y)*height<levelTolerance/2)
          p={x:(l.x+r.x)*width/2,y:(l.y+r.y)*height/2};
      }
    }
    const anglePoints=profile.angle?.map(name=>point(pts,name,displaySide));
    angle=anglePoints?cameraAngle(...anglePoints):null;
    if(profile.mode==='hold'){
      if(!p || !get(pts,'hip') || !get(pts,'shoulder'))return interrupt('Keep your torso in view');
      holdStart??=t;
      holdSeconds=t-holdStart;
      locked=true;
      status='Visible hold time';
      return;
    }
    if(!equipment && (!p||(!paired&&!score(selected))))return missing(t,'Show the tracked joints');
    const shoulder=get(pts,'shoulder');
    // Raising the handles into position is not part of the press.
    if(!equipment && profile.family==='shoulderPress' && shoulder && bodyScale && p.y>shoulder.y+minimum*bodyScale)
      return interrupt('Start with your hands at shoulder height');
    if(equipment && (!marker?.ok||![marker.x,marker.y].every(Number.isFinite)))return missing(t,'Select a clear point on the moving load');
    if(!scale){
      if(!estimate)return interrupt('Show at least two clear limb segments');
      calibration.push({estimate,trunk});
      if(calibration.length<5){status='Finding your scale';return}
      const candidate=median(calibration.map(s=>s.estimate));
      if(calibration.some(v=>Math.abs(v.estimate/candidate-1)>.15)){
        calibration.shift();
        status='Stay still for scale';
        return;
      }
      scale=candidate;
      lockedTrunk=median(calibration.map(s=>s.trunk).filter(Boolean));
      locked=true;
      for(const initial of warmup)observe(initial);
      warmup.length=0;
      return;
    }
    if(!locked)locked=true;
    const warning=highTilt?'Keep the phone upright and level':
      weak?'Keep both knees in view':marker?.countOnly?'Face the plate squarely for speed':
      marker?.obscured?'Keep the stack mark visible':
      equipment?'':viewProblem(pts,world,profile,selected,scale);
    const source=equipment?marker:p;
    let q;
    if(curve==='angle')q=angle;
    if(curve==='vertical')q=(source.x*ux+source.y*uy)/scale;
    if(curve==='width'){
      const other=point(pts,profile.point,1-selected);
      if(other)q=dist(p,other)/(2*scale);
    }
    if(curve==='distance'||curve==='horizontal'){
      const a=get(pts,profile.anchor);
      if(a && profile.signed){
        // The wrist passes the shoulder on a deep row. An unsigned gap
        // reverses twice there and can count the same motion twice.
        const forward=(pts[0]||p).x-a.x;
        if(!facing && Math.abs(forward)>.04*scale)facing=Math.sign(forward);
        if(facing)q=((a.x-p.x)*uy+(p.y-a.y)*ux)*facing/scale;
      }else if(a)q=(curve==='horizontal'?Math.abs((a.x-p.x)*uy+(p.y-a.y)*ux):dist(p,a))/scale;
    }
    if(!Number.isFinite(q))return missing(t,'Keep the moving joints visible');
    q*=equipment?1:profile.direction;
    // Rotating a limb changes its projected length. Check zoom against a
    // second, independent reference before flagging a change in framing.
    const drift=!pxPerM && estimate && Math.abs(estimate/scale-1)>.3 &&
      (!lockedTrunk || !trunk || Math.abs(trunk/lockedTrunk-1)>.2);
    window.push({t,x:source.x/scale,y:source.y/scale,q,clipped,obscured:marker?.obscured,
      warning:drift?'Scale changed. Keep the phone fixed':warning});
    if(window.length>4)window.shift();
    if(window.length<3){status='Ready';return}
    const m={...window.at(-2)};
    // A three-frame median shaves the turning point off every fast rep.
    // Keep an extremum when the preceding stroke supports it, but reject
    // a lone spike out of an otherwise stationary series.
    const [a,b,c,d]=[window.at(-4),window.at(-3),window.at(-2),window.at(-1)];
    if(!a && Math.abs(c.q-b.q)<=Math.max(minimum*.15,2.5*Math.abs(d.q-c.q))){
      detector.sample(b);
    }
    for(const key of ['x','y','q']){
      const incoming=c[key]-b[key], prior=a?b[key]-a[key]:0;
      if(incoming*prior>0 && Math.abs(incoming)<=2.5*Math.abs(prior)*(c.t-b.t)/(b.t-a.t))continue;
      m[key]=median([b[key],c[key],d[key]]);
    }
    signal=m.q;
    trail.push({t:m.t,q:m.q});
    while(trail[0].t<t-5)trail.shift();
    detector.sample(m);
    status=m.warning || (detector.phase==='lifting'?'Lifting':detector.phase==='return'?'Lowering':'Ready');
  }
  function undo(){
    detector.undo();
    interrupt('Last rep removed');
  }
  return {push,interrupt,undo,trail,reps:detector.reps,get state(){
    return {status,angle,signal,scale,side:displaySide,paired,locked,holdSeconds,frames,phase:detector.phase};
  }};
}
