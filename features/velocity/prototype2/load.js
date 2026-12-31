import {createFrameGrabber} from '../services/live/frameGrabber.js';
import {createPlateSession} from '../services/live/plateSession.js';

// Pin a physical target before the first rep. Never substitute the wrist
// or another landmark if the selected equipment disappears.
export function plateTarget(video,top,bottom,diameterCm){
  const grabber=createFrameGrabber();
  return plateMotion(video.videoWidth,video.videoHeight,top,bottom,diameterCm,
    (...crop)=>grabber.grab(video,...crop));
}
export function plateMotion(vw,vh,top,bottom,diameterCm,grab){
  const radius=Math.hypot(top.x-bottom.x,top.y-bottom.y)/2;
  if(radius<20 || radius>Math.min(vw,vh)/2 || !(diameterCm>=10&&diameterCm<=65))
    throw Error('Show the whole plate and tap opposite edges again');
  const session=createPlateSession({vw,vh,radiusM:diameterCm/200,targetPlatePx:200,countTextureBelow:.55,variableCadence:true});
  const cx=(top.x+bottom.x)/2,cy=(top.y+bottom.y)/2;
  if(!session.lockOn({cx,cy,a:radius,b:radius,phi:0},{confirmed:true}).ok)
    throw Error('Select the plate again');
  let oblique=false;
  return {pxPerM:radius*200/diameterCm,sample(t){
    const crop=session.roiPlan();
    if(!crop)return null;
    const {sx,sy,sw,sh,ow,oh}=crop;
    const r=session.track(grab(sx,sy,sw,sh,ow,oh),t);
    if(session.countOutline)oblique=true;
    if(oblique){
      const e=session.countOutline;
      return e?{ok:true,x:e.cx,y:e.cy,ellipse:e,countOnly:true}:null;
    }
    if(!r.ok||!Number.isFinite(r.h))return null;
    return {ok:true,x:r.e.cx,y:r.e.cy,ellipse:r.e,h:r.h};
  }};
}

export function stackScale(mark,above,distanceCm){
  if(!(distanceCm>=5 && distanceCm<=200) || !(mark.y-above.y>=20) ||
    Math.abs(mark.x-above.x)>.2*(mark.y-above.y))
    throw Error('Tap the selector, then a point directly above it');
  return Math.hypot(mark.x-above.x,mark.y-above.y)*100/distanceCm;
}
export function weightTarget(video,p,above,distanceCm){
  const pxPerM=distanceCm?stackScale(p,above,distanceCm):null;
  const grabber=createFrameGrabber();
  return {pxPerM,...weightMotion(video.videoWidth,video.videoHeight,p,(...crop)=>grabber.grab(video,...crop))};
}
export function weightMotion(w,h,p,grab){
  // Fixed vertical rail. Keep a constant template, even when the weight
  // moves behind a hand. Search only along the rail, with a small allowance
  // for play. Use the same sample grid as stackReview.
  const unit=Math.max(1,Math.min(w,h)/360);
  const x=Math.round(p.x),y=Math.round(p.y),left=Math.round(x-12*unit);
  const width=Math.round(25*unit),bottom=Math.round(y+16*unit);
  const rows=Math.min(Math.floor(bottom/unit),Math.ceil(h*.65/unit)+16);
  const height=Math.round(rows*unit),top=bottom-height;
  if(left<0||left+width>w||bottom>h||rows<45)
    throw Error('Tap a distinct mark away from the edge of the picture');
  const sample=()=>grab(left,top,width,height,25,rows).data;
  const origin=rows-16,offsets=[];
  for(let j=-7;j<=9;j++)for(let k=-6;k<=6;k+=2)offsets.push(j*25+k);
  const first=sample(),values=offsets.map(i=>first[origin*25+12+i]);
  const average=values.reduce((a,b)=>a+b,0)/values.length;
  const target=values.map(v=>v-average),norm=Math.hypot(...target);
  if(norm<8*Math.sqrt(target.length))throw Error('Tap a higher contrast mark on the stack');
  let at=null,previous=new Float32Array(rows).fill(-Infinity),lastClear=-Infinity;
  const pending=[];
  previous[origin]=0;
  return {sample(t){
    const data=sample();
    const dt=at===null?1/30:Math.max(1/60,Math.min(.2,t-at));
    const reach=Math.ceil(dt*420);
    let best=-Infinity,row=origin,score=-1;
    const next=new Float32Array(rows).fill(-Infinity);
    const parent=new Int32Array(rows),confidence=new Float32Array(rows);
    // Retain competing positions instead of following a single greedy
    // match onto the next pin. Only evidence through this frame is used.
    for(let j=7;j<=origin+6;j++){
      let prior=-Infinity;
      for(let k=Math.max(7,j-reach);k<=Math.min(origin+6,j+reach);k++){
        const candidate=previous[k]-.4*((j-k)/reach)**2;
        if(candidate>prior){prior=candidate;parent[j]=k}
      }
      if(!Number.isFinite(prior))continue;
      let match=-1;
      for(let k=6;k<=18;k+=2){
        let sum=0,sq=0,dot=0;
        for(let i=0;i<target.length;i++){
          const v=data[j*25+k+offsets[i]];
          sum+=v;sq+=v*v;dot+=v*target[i];
        }
        // Preserve contrast and brightness as well as pattern. A bright
        // rail or shirt can have the same normalized edge as the selector.
        const energy=sq-2*sum*average+target.length*average*average;
        const correlation=2*dot/(norm*norm+energy);
        match=Math.max(match,correlation);
      }
      next[j]=prior+match;
      confidence[j]=match;
      if(next[j]>best){score=match;best=next[j];row=j}
    }
    previous=next;
    at=t;
    // Confirm the previous positions with a short, bounded live delay
    // (three frames at 30 Hz). Preserve the original capture times.
    pending.push({parent,confidence,t});
    if(t-pending[0].t<.095 && pending.length<5)return null;
    const oldest=pending.shift();
    for(let i=pending.length-1;i>=0;i--)row=pending[i].parent[row];
    score=oldest.confidence[row];
    // If the mark passes behind the frame of the machine, the path can
    // support a count briefly, but cannot establish the peak speed.
    if(score>=.4)lastClear=oldest.t;
    return {t:oldest.t,x,y:y+(row-origin)*unit,score,ok:oldest.t-lastClear<.2,obscured:score<.4};
  }};
}
