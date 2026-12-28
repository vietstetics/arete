// Image-plane joint distances, scaled by the standing silhouette in the same frame.
// Personal segment estimates are independent of plate and machine calibration.
const frameHint = 'Step back until your head, hands and feet fit.';
const poseHint = 'Face forward. Stand tall with both arms straight out at shoulder height.';
export const measures = {
  upperArm:'Shoulder to elbow', forearm:'Elbow to wrist', shoulders:'Shoulder width',
  torso:'Shoulders to hips', thigh:'Hip to knee', shin:'Knee to ankle',
};
const median = a => [...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];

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
  return {values};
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
    return {values,progress};
  };
}
