// Fixed-camera review for a repetitive machine movement. Supply the crop
// containing the moving pad (or roller), starting in the resting position.
// This signal measures timing only. It cannot recover a 3D cable path.
export function padCycles(frames) {
  if (frames.length<30 || !frames[0].length) return [];
  const width=frames[0].length, avg=new Float64Array(width);
  for (const f of frames) {
    if (f.length!==width) throw Error('Inconsistent frame dimensions');
    for (let j=0;j<width;j++) avg[j]+=f[j]/frames.length;
  }
  // Project onto the strongest repeated change in the crop. Use the
  // resting image to give the axis its sign, never the reference readings.
  const x=frames.map(f=>Float64Array.from(f,(v,i)=>v-avg[i]));
  function dot(a,b) {
    let sum=0;
    for (let j=0;j<width;j++) sum+=a[j]*b[j];
    return sum;
  }
  let axis=x[0];
  for (let pass=0;pass<9;pass++) {
    const next=new Float64Array(width);
    for (let i=0;i<x.length;i+=4) {
      const weight=dot(axis,x[i]);
      for (let j=0;j<width;j++) next[j]+=x[i][j]*weight;
    }
    const norm=Math.sqrt(dot(next,next));
    if (!(norm>0)) return [];
    axis=next.map(v=>v/norm);
  }
  const values=x.map(f=>dot(f,axis));
  const sorted=values.slice().sort((a,b)=>a-b);
  const low=sorted[Math.floor(0.05*x.length)], high=sorted[Math.floor(0.95*x.length)];
  if (high-low<5*Math.sqrt(width)) return [];
  const y=values.map(v=>1-(v-low)/(high-low));
  const motion=frames.map((f,i)=>{
    if (!i) return 0;
    let sum=0;
    for (let j=0;j<width;j++) sum+=Math.abs(f[j]-frames[i-1][j]);
    return sum/width;
  });
  const turns=[];
  let raised=y[0]>0.5;
  for(let i=1;i<y.length;i++) {
    if (raised ? y[i]>=0.24 : y[i]<=0.76) continue;
    let j=i;
    while(j>0 && (raised ? y[j]<0.5 : y[j]>0.5)) j--;
    raised=!raised;
    turns.push({frame:j+1,raised});
  }
  function still(a,b) {
    let k=a,min=Infinity;
    for(let j=a;j<=b;j++) {
      const m=motion[j]+0.5*((motion[j-1]||0)+(motion[j+1]||0));
      if(m<min) { min=m; k=j; }
    }
    return k;
  }
  const cycles=[];
  for(const [i,turn] of turns.entries()) {
    if (!turn.raised) continue;
    const k=turn.frame;
    const start=still(Math.max(k-23,i?turns[i-1].frame+2:1),k-2);
    const end=still(k+2,Math.min(k+23,turns[i+1]?turns[i+1].frame-2:y.length-1));
    if (end-start<5) continue;
    const floor=Math.min(motion[start],motion[end]);
    let sum=0;
    const path=motion.slice(start,end+1).map(m=>(sum+=Math.max(0,m-floor)));
    if (!(sum>0)) continue;
    function cross(f) {
      const target=sum*f,j=path.findIndex(v=>v>=target);
      return j<1 ? start : start+j-1+(target-path[j-1])/(path[j]-path[j-1]);
    }
    cycles.push({t:k/30, duration:(cross(0.95)-cross(0.05))/30});
  }
  return cycles;
}

export function padFeatures(gray,[left,top,right,bottom]) {
  if (gray.length!==360*640 || left<0 || top<2 || right>360 || bottom>638 ||
      right<=left || bottom<=top) throw Error('Check the machine crop');
  const features=[];
  for(let y=top;y<bottom;y+=7) for(let x=left;x<right;x+=7) {
    let sum=0;
    for(let v=-2;v<=2;v+=2) for(let u=0;u<=4;u+=2) sum+=gray[(y+v)*360+Math.min(359,x+u)];
    features.push(Math.round(sum/9));
  }
  return features;
}
