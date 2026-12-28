// Image-plane joint distances, scaled by the standing silhouette in the same frame.
// Personal segment estimates are independent of plate and machine calibration.
const frameHint = 'Step back until your head, hands and feet fit.';
const poseHint = 'Face forward. Stand tall with both arms straight out at shoulder height.';
export const measures = {
  upperArm:'Shoulder to elbow', forearm:'Elbow to wrist', shoulders:'Shoulder width',
  torso:'Shoulders to hips', thigh:'Hip to knee', shin:'Knee to ankle',
};
const median = a => [...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const round = x => Math.round(x*10)/10;
export const optionalMeasures={head:'Crown to chin',hand:'Wrist to fingertips'};
export function plausible(key,value,cm){
  const [min,max]=key==='head'?[.085,.20]:[.06,.15];
  return Number.isFinite(value) && value>=min*cm && value<=max*cm;
}
export function segmentLengths(v){
  const sum=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?round(a+b):null;
  return {L1:v.head??null,L2:v.upperArm,L3:sum(v.forearm,v.hand),L4:sum(v.upperArm,v.forearm),
    L5:v.torso,L6:v.thigh,L7:v.shin,L8:sum(v.thigh,v.shin)};
}

// Face mesh coordinates are relative to a square centred on the pose nose.
export function headLength(box,face,cm){
  const nose=face?.[1],chin=face?.[152];
  if(!nose || !chin || !(Math.hypot(nose.x-.5,nose.y-.5)<.09 &&
    Math.abs(chin.x-nose.x)<.08 && chin.y>nose.y+.06 && chin.y<.96))return null;
  const y=box.y+(chin.y-.5)*box.side;
  const length=round((y-box.top)*cm/box.span);
  return y<box.shoulderY && plausible('head',length,cm)?length:null;
}

export function measureFrame(people, mask, width, height, cm, world) {
  if (people?.length>1) return {hint:'Only one person should be in view.'};
  const p=people?.[0];
  if (!p || !mask || !(width>0 && height>0 && cm>=120 && cm<=230)) return {hint:frameHint};
  const required=[0,11,12,13,14,15,16,19,20,23,24,25,26,27,28,29,30];
  if(required.some(i=>!(p[i]?.visibility>=0.65 && p[i].x>0.02 && p[i].x<0.98 && p[i].y>0.02 && p[i].y<0.98))) return {hint:frameHint};
  const dx=(a,b)=>(p[a].x-p[b].x)*width;
  const dy=(a,b)=>(p[a].y-p[b].y)*height;
  const dist=(a,b)=>Math.hypot(dx(a,b),dy(a,b));
  const tall=dy(29,0);
  // Symmetric arms pointing towards the lens can look straight in 2D.
  // Use model depth only to veto foreshortening, never for physical scale.
  if(world){
    for(const [a,b] of [[11,12],[11,13],[12,14],[13,15],[14,16],[23,24],[11,23],[12,24],[23,25],[24,26],[25,27],[26,28]]){
      const u=world[a],v=world[b];
      if(!u || !v || !(Math.abs(u.z-v.z)<=0.45*Math.hypot(u.x-v.x,u.y-v.y)))return {hint:poseHint};
    }
  }
  if(tall<height*0.32) return {hint:'Move closer and keep your whole body in view.'};
  if(dx(11,12)<0.12*tall || dx(11,12)>0.34*tall || Math.abs(dy(11,12))>0.04*tall ||
    Math.abs(dx(11,23)+dx(12,24))>0.13*tall || Math.abs(dy(29,30))>0.05*tall) return {hint:poseHint};
  for(const s of [0,1]){
    if(Math.abs(dy(11+s,15+s))>0.08*tall || (1-2*s)*dx(15+s,11+s)<0.23*tall ||
      dist(11+s,15+s)<0.97*(dist(11+s,13+s)+dist(13+s,15+s)) ||
      dy(27+s,23+s)<0.36*tall || dist(23+s,27+s)<0.97*(dist(23+s,25+s)+dist(25+s,27+s))) return {hint:poseHint};
  }
  // Require a band of foreground pixels near the head and feet, ignoring isolated noise.
  const w=mask.width,h=mask.height, data=mask.getAsFloat32Array();
  function edge(start,step,centres){
    const radius=Math.ceil(0.08*tall/width*w);
    let consecutive=0;
    for(let y=start;y>=0 && y<h;y+=step){
      let foreground=false;
      for(const c of centres){
        let count=0;
        for(let x=Math.max(0,Math.floor(c*w)-radius);x<Math.min(w,Math.ceil(c*w)+radius);x++)
          if(data[y*w+x]>0.65 && ++count>=Math.max(2,0.01*w)){foreground=true;break;}
      }
      consecutive=foreground?consecutive+1:0;
      if(consecutive===3)return y-2*step;
    }
    return NaN;
  }
  const top=edge(0,1,[p[0].x]), bottom=edge(h-1,-1,[p[29].x,p[30].x]);
  const span=(bottom-top)*height/h;
  if(!(top>0 && bottom<h-1 && span>tall && span<1.22*tall && top/h<p[0].y && bottom/h>=Math.min(p[29].y,p[30].y)-0.02))
    return {hint:frameHint};
  const scale=cm/span;
  const values={shoulders:dist(11,12)*scale};
  for(const [key,a,b] of [['upperArm',11,13],['forearm',13,15],['torso',11,23],['thigh',23,25],['shin',25,27]]){
    const l=dist(a,b),r=dist(a+1,b+1);
    if(!(l>0 && r>0) || Math.abs(l-r)>0.15*Math.max(l,r)) return {hint:poseHint};
    values[key]=(l+r)*scale/2;
  }
  // Follow connected foreground outwards from each wrist. A truncated
  // silhouette or curled fingers should never shorten the wrist reference.
  function hand(s){
    const wrist=p[15+s],finger=p[19+s],dir=1-2*s;
    const rise=dy(19+s,15+s);
    if(dir*dx(19+s,15+s)<.045*span || Math.abs(rise)>.035*span)return null;
    const radius=Math.ceil(.023*span*h/height);
    const centre=Math.floor(finger.y*h);
    let end=null,gap=0;
    for(let x=Math.floor(wrist.x*w);x>=0 && x<w;x+=dir){
      let count=0;
      for(let y=Math.max(0,centre-radius);y<=Math.min(h-1,centre+radius);y++)
        if(data[y*w+x]>.65)count++;
      if(count>=2){end=(x+(dir>0?1:0))/w;gap=0;}
      else if(++gap>=2)break;
    }
    if(gap<2 || end===null || Math.abs(end-finger.x)*width>.04*span)return null;
    const length=Math.hypot((end-wrist.x)*width,rise)*scale;
    return plausible('hand',length,cm)?length:null;
  }
  const left=hand(0),right=hand(1);
  if(left && right && Math.abs(left-right)<.15*Math.max(left,right)) values.hand=(left+right)/2;
  return {values,headBox:{x:p[0].x*width,y:p[0].y*height,side:.28*span,span,
    top:top*height/h,shoulderY:(p[11].y+p[12].y)*height/2}};
}

export function createHold(){
  let frames=[];
  return (sample,t)=>{
    if(frames.length && t<=frames.at(-1).t)return {hint:'Hold still…',progress:0};
    if(!sample.values){frames=[];return {...sample,progress:0};}
    if(frames.length && (t-frames.at(-1).t>500 || Object.keys(measures).some(k=>
      Math.abs(sample.values[k]/frames[0].values[k]-1)>0.08))) frames=[];
    frames.push({t,values:sample.values});
    const progress=Math.min(1,frames.length/8,(t-frames[0].t)/1000);
    if(progress<1) return {hint:'Hold still…',progress};
    const values=Object.fromEntries(Object.keys(measures).map(k=>[k,Math.round(10*median(frames.map(f=>f.values[k])))/10]));
    const hands=frames.map(f=>f.values.hand).filter(Number.isFinite);
    const middle=median(hands);
    if(hands.filter(v=>Math.abs(v-middle)<.08*middle).length>=frames.length*.75)values.hand=round(middle);
    return {values,progress,headBox:sample.headBox};
  };
}

export function frontCue(people,hint){
  const p=people?.[0];
  if(!p)return 'Step into view so I can see your whole body.';
  if(people.length>1)return hint;
  const points=[0,11,12,15,16,19,20,29,30].map(i=>p[i]).filter(Boolean);
  const min=Math.min(...points.map(v=>v.x)),max=Math.max(...points.map(v=>v.x));
  // In a front-facing camera the athlete's right is raw image left.
  if(min<.025 && max<.86)return 'Step a little to your left.';
  if(max>.975 && min>.14)return 'Step a little to your right.';
  if(min<.025 || max>.975 || points.some(v=>v.y<.025 || v.y>.975))return frameHint;
  if(p[11]?.x-p[12]?.x<.05)return 'Turn to face the camera, shoulders square.';
  if([0,1].some(s=>p[15+s]?.y-p[11+s]?.y>.09))return 'Raise both arms out to shoulder height.';
  if([0,1].some(s=>p[11+s]?.y-p[15+s]?.y>.09))return 'Lower both arms to shoulder height.';
  return hint;
}

export const turnCue='Lower your arms and turn a quarter turn to your right, until your side faces the camera.';
// Cross-check proportions only. Never average foreshortened side pixels
// into the front scan. Either side is usable if the near joints are clear.
export function sideCheck(people,width,height,v){
  if(people?.length!==1)return {hint:'Keep just yourself in view, head to feet.'};
  const p=people[0];
  const visible=i=>p[i]?.visibility>=.55 && p[i].x>.02 && p[i].x<.98 && p[i].y>.02 && p[i].y<.98;
  const distance=(i,j)=>Math.hypot((p[i].x-p[j].x)*width,(p[i].y-p[j].y)*height);
  const score=s=>Math.min(...[11,15,23,25,27].map(i=>p[i+s]?.visibility??0));
  const side=[0,1].sort((a,b)=>score(b)-score(a)).find(s=>[11,23,25,27].every(i=>visible(i+s)));
  if(side==null || !visible(0) || !p[12-side] || !p[24-side])return {hint:'Step back so your head and feet are in view.'};
  const a=11+side,b=23+side,c=25+side,d=27+side;
  const span=(p[d].y-p[a].y)*height;
  if(span<height*.24)return {hint:'Stand tall and move a little closer.'};
  if((p[12].x-p[11].x)*width>.105*span)return {hint:'Turn back a little until one shoulder faces the camera.'};
  if(Math.abs(p[11].x-p[12].x)*width>.105*span || Math.abs(p[23].x-p[24].x)*width>.085*span)
    return {hint:turnCue};
  if(Math.abs(p[0].x-p[a].x)*width<.035*span)return {hint:'Look straight ahead, away from the camera.'};
  if(!visible(15+side) || p[15+side].y<p[b].y-.06)return {hint:'Relax your arms down by your sides.'};
  if(!(p[a].y<p[b].y && p[b].y<p[c].y && p[c].y<p[d].y) || distance(a,b)+distance(b,c)+distance(c,d)>1.05*span)
    return {hint:'Stand upright with your knees straight.'};
  const scale=(v.torso+v.thigh+v.shin)/span;
  if([[a,b,v.torso],[b,c,v.thigh],[c,d,v.shin]].some(([i,j,cm])=>Math.abs(distance(i,j)*scale/cm-1)>.15))
    return {hint:'Check your stance. Stand tall with both feet together.'};
  return {side:Math.sign(p[0].x-p[a].x),span,x:p[b].x*width};
}

export function createSideHold(){
  let first,last,count;
  return (sample,t)=>{
    if(!sample.side){first=null;return {...sample,progress:0};}
    if(!first || sample.side!==first.side || t-last>500 || t<=last ||
      Math.abs(sample.span/first.span-1)>.05 || Math.abs(sample.x-first.x)>.05*first.span){
      first={...sample,t};count=0;
    }
    last=t;
    return {hint:'Hold still, side on.',progress:Math.min(1,++count/6,(t-first.t)/850)};
  };
}
