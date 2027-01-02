// A fixed, level side view of a rigid lever. All geometry is in square pixels.
// The reference is vertical travel at the attachment, not speed along the arc.
export function shaftReader(w, h, pivot, tip) {
  const dx=tip.x-pivot.x, dy=pivot.y-tip.y, length=Math.hypot(dx,dy);
  if (!(length>=180 && dy>0 && Math.abs(dx)>length*0.35)) throw Error('Mark the hinge and free end with the bar lowered.');
  const direction=Math.sign(dx);
  // Probe the middle third of the shaft and the background on both sides.
  // A nominal 30 mm shaft on a 2.2 m bar is only ~3 pixels wide at 220 px.
  // This ratio sizes the contrast probes only. Speed uses the measured radius.
  const outer=length*0.03/2.2, inner=outer/6, margin=Math.ceil(outer)+1;
  const rays=[];
  for (let i=0; i<=270; i++) {
    const angle=(5+i/4)*Math.PI/180;
    const ux=direction*Math.cos(angle), uy=-Math.sin(angle), indices=[];
    for (let j=0; j<40; j++) {
      const r=length*(0.28+0.45*j/40);
      const x=pivot.x+r*ux, y=pivot.y+r*uy;
      if (x<margin || x>=w-margin || y<margin || y>=h-margin) break;
      const index=n=>Math.round(x-n*uy)+w*Math.round(y+n*ux);
      indices.push(index(-outer),index(-inner),index(inner),index(outer));
    }
    rays.push({angle,indices});
  }
  return pixels=>{
    if (pixels.length!==w*h) return null;
    const scores=rays.map(({indices:a})=>{
      if (a.length!==160) return 0;
      let contrast=0;
      for (let j=0;j<a.length;j+=4) {
        const d=pixels[a[j]]+pixels[a[j+3]]-pixels[a[j+1]]-pixels[a[j+2]];
        // A single bright edge must score less than two matching edges.
        contrast+=Math.min(360,Math.abs(d));
      }
      return contrast/40;
    });
    const best=Math.max(...scores);
    // A high-contrast bar can saturate several adjacent rays equally.
    const k=Math.round((scores.indexOf(best)+scores.lastIndexOf(best))/2);
    if (best<50 || k<3 || k>=rays.length-3 ||
        scores.some((s,i)=>Math.abs(i-k)>16 && s>0.9*best)) return null;
    let sum=0, weight=0;
    for (let i=k-3;i<=k+3;i++) {
      const q=scores[i]**2;
      sum+=q*rays[i].angle;
      weight+=q;
    }
    const angle=sum/weight;
    const end={x:pivot.x+direction*length*Math.cos(angle),y:pivot.y-length*Math.sin(angle)};
    if (end.x<0 || end.x>=w || end.y<0 || end.y>=h) return null;
    return {angle,end};
  };
}

// Filter projected displacement in physical time. Interpolate both crossings
// to avoid rounding the start and finish to camera frames.
export function landmineReps(samples, radius) {
  if (!(radius>0 && Number.isFinite(radius))) throw Error('Check attachment distance');
  const reps=[];
  let section=[];
  function flush() {
    const p=section;
    section=[];
    if (p.length<8) return;
    const z=p.map(({t},i)=>{
      let sum=0, w=0;
      for (let j=i;j>=0 && t-p[j].t<=0.14;j--) add(j);
      for (let j=i+1;j<p.length && p[j].t-t<=0.14;j++) add(j);
      function add(j) {
        // Weight by elapsed time so densely sampled portions of a press
        // don't pull the average toward one side of a skipped frame.
        const span=p[Math.min(j+1,p.length-1)].t-p[Math.max(0,j-1)].t;
        const k=span*Math.exp(-0.5*((p[j].t-t)/0.033)**2);
        sum+=k*radius*Math.sin(p[j].angle);
        w+=k;
      }
      return sum/w;
    });
    const v=z.slice(1).map((y,i)=>(y-z[i])/(p[i+1].t-p[i].t));
    const threshold=0.18;
    function crossing(i) {
      const f=(threshold-v[i-1])/(v[i]-v[i-1]);
      const t=(p[i-1].t+p[i].t+f*(p[i+1].t-p[i-1].t))/2;
      const j=t<p[i].t?i-1:i;
      return {t,y:z[j]+(t-p[j].t)/(p[j+1].t-p[j].t)*(z[j+1]-z[j])};
    }
    for (let i=1;i<v.length;i++) {
      if (v[i]<threshold || v[i-1]>=threshold) continue;
      const start=crossing(i);
      let peak=v[i];
      while (i+1<v.length && v[i+1]>=threshold) peak=Math.max(peak,v[++i]);
      if (i+1>=v.length) break;
      const end=crossing(i+1), duration=end.t-start.t, rise=end.y-start.y;
      if (peak<0.5 || duration<0.1 || rise<0.12*radius) continue;
      if (start.t-p[0].t<0.08 || p.at(-1).t-end.t<0.1) continue;
      const previous=reps.at(-1);
      if (previous && previous.endHeight-start.y<0.5*previous.rise) continue;
      reps.push({start:start.t,end:end.t,rise,endHeight:end.y,mean:rise/duration,peak});
    }
  }
  for (const p of samples) {
    const prev=section.at(-1);
    if (!Number.isFinite(p.angle) || !Number.isFinite(p.t)) { flush(); continue; }
    if (prev && (p.t<=prev.t || p.t-prev.t>0.085 ||
        Math.abs(prev.angle-p.angle)>0.03+3*(p.t-prev.t))) flush();
    section.push(p);
  }
  flush();
  return reps;
}
