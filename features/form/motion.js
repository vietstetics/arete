// Mean path speed over the recorded interval, including both directions.
export function pathSpeed(points,fps) {
  if(points.length<2 || !(fps>0)) return NaN;
  let distance=0;
  for(let i=1;i<points.length;i++){
    const [x,y,z]=points[i],p=points[i-1];
    distance+=Math.hypot(x-p[0],y-p[1],z-p[2]);
  }
  return distance*fps/(points.length-1);
}

// Lock one side for the recording so occlusion cannot swap limbs mid-lift.
export function sideLock(right,left){
  let locked=null;
  const frames=[];
  return image=>{
    if(locked!==null)return locked;
    const score=pair=>Math.min(...pair.map(i=>{
      const p=image?.[i];
      return p && p.x>.02 && p.x<.98 && p.y>.02 && p.y<.98 ? p.visibility||0 : 0;
    }));
    frames.push([score(right),score(left)]);
    if(frames.length<6)return null;
    if(frames.length>6)frames.shift();
    const viable=[0,1].filter(i=>frames.every(f=>f[i]>=.8));
    if(viable.length)locked=viable.length===1?viable[0]:Number(frames.reduce((sum,f)=>sum+f[1]-f[0],0)>0);
    return locked;
  };
}

// The live fallback measures change in separation, not cable or bar travel.
// Differentiating a scalar distance also cancels camera rotation between frames.
export function separationTracker(){
  let samples=[];
  return (world,image,pair,t)=>{
    const reject=()=>{samples=[];return null};
    if(!Number.isFinite(t)||!pair.every(i=>{
      const p=image?.[i],q=world?.[i];
      return p?.visibility>=.8 && p.x>.02 && p.x<.98 && p.y>.02 && p.y<.98 &&
        q && [q.x,q.y,q.z].every(Number.isFinite);
    }))return reject();
    const [a,b]=pair.map(i=>world[i]);
    const d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
    const last=samples.at(-1);
    if(last && (t<=last.t || t-last.t>.12 || Math.abs(d-last.d)>5*(t-last.t)+.025))return reject();
    samples.push({t,d});
    samples=samples.filter(s=>t-s.t<=.25);
    if(samples.length<5||t-samples[0].t<.14)return null;
    const avg=k=>samples.reduce((sum,s)=>sum+s[k],0)/samples.length;
    const mt=avg('t'),md=avg('d');
    let dot=0,sq=0;
    for(const s of samples){dot+=(s.t-mt)*(s.d-md);sq+=(s.t-mt)**2}
    const rate=dot/sq;
    if(samples.some(s=>Math.abs(s.d-md-rate*(s.t-mt))>.035))return null;
    return Math.abs(rate);
  };
}
