import { barMetrics } from './bar3d.js';

// Offline, fixed side view of a selectorized stack. The reference is a
// bright horizontal mark centred at (x,y) on the resting top plate.
// Supply square pixels, a scale measured at the stack, and 30 Hz frames.
export function createStackReview({w,h,x,y,metresPerPixel,travelPx}) {
  if (![w,h,x,y,travelPx].every(Number.isInteger) || x<12 || x>=w-12 ||
      travelPx<15 || y<travelPx+7 || y>=h-15 || !(metresPerPixel>0 && Number.isFinite(metresPerPixel))) {
    throw Error('Check the stack mark, travel and distance scale.');
  }
  const offsets=[];
  for(let j=-7;j<=9;j++) for(let k=-6;k<=6;k+=2) offsets.push(j*w+k);
  const rows=[];
  let target,norm;
  function push(frame,t) {
    if(frame.length!==w*h || !Number.isFinite(t) ||
        (rows.length && Math.abs(t-rows.at(-1).t-1/30)>0.002)) throw Error('Expected continuous 30 fps frames.');
    const origin=y*w+x;
    if (!rows.length) {
      const template=offsets.map(i=>frame[origin+i]);
      const avg=template.reduce((a,b)=>a+b,0)/template.length;
      target=template.map(v=>v-avg);
      norm=Math.hypot(...target);
      if (norm<8*Math.sqrt(target.length)) throw Error('Select a clearer stack mark.');
    }
    const scores=[],light=[];
    for(let dy=-6;dy<=travelPx;dy++) {
      let best=-1;
      const base=origin-dy*w;
      for(let dx=-6;dx<=6;dx+=2) {
        let sum=0,dot=0,sq=0;
        for(let l=0;l<target.length;l++) {
          const v=frame[base+dx+offsets[l]];
          sum+=v;
          sq+=v*v;
          dot+=v*target[l];
        }
        best=Math.max(best,dot/(norm*Math.sqrt(Math.max(1,sq-sum*sum/target.length))));
      }
      scores.push(best);
      let brightness=0;
      for(let dx=-6;dx<=6;dx++) brightness+=frame[base+dx];
      light.push(brightness);
    }
    rows.push({scores,light,t});
  }
  function finish() {
    if (rows.length<10) return {trace:[],reps:[]};
    // Select a continuous path through the matches. Penalize jumps to a
    // handle or a neighbouring pin while the selector is partly hidden.
    let prev=rows[0].scores.map((v,i)=>v-0.1*Math.abs(i-6));
    const parents=[];
    for(const {scores} of rows.slice(1)) {
      const next=[],parent=[];
      for(let j=0;j<scores.length;j++) {
        let best=-Infinity,at;
        for(let k=Math.max(0,j-14);k<=Math.min(j+14,scores.length-1);k++) {
          const score=prev[k]-0.002*(k-j)**2;
          if(score>best) { best=score; at=k; }
        }
        next.push(best+scores[j]);
        parent.push(at);
      }
      prev=next;
      parents.push(parent);
    }
    const trace=[];
    let at=prev.indexOf(Math.max(...prev));
    for(let j=rows.length-1;j>=0;j--) {
      const {scores,light,t}=rows[j];
      const m=scores[at],l=scores[at-1],r=scores[at+1];
      const peak=m>l && m>r ? 0.5*(r-l)/(2*m-l-r) : 0;
      const low=Math.max(0,at-7),high=Math.min(at+7,light.length-1);
      const cut=0.7*Math.max(...light.slice(low,high+1));
      let sum=0,moment=0;
      for(let i=low;i<=high;i++) {
        const weight=Math.max(0,light[i]-cut);
        sum+=weight;
        moment+=(i-at)*weight;
      }
      const shift=sum ? (peak+moment/sum)/2 : peak;
      trace.push({t,y:(at-6+shift)*metresPerPixel,correlation:m});
      if(j) at=parents[j-1][at];
    }
    trace.reverse();
    // Do not let a smooth path alone certify that the stack was visible.
    const reps=barMetrics(trace).reps.map(rep=>{
      if (!rep.ok) return rep;
      const points=trace.filter(p=>p.t>=rep.tStart && p.t<=rep.tEnd);
      if (!points.length || points.filter(p=>p.correlation<0.4).length>points.length/3)
        return {...rep,estimate:'Stack mark obscured'};
      return rep;
    });
    return {trace,reps};
  }
  return {push,finish};
}
