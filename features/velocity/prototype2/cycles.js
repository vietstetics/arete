// Causal extrema detector. The signal always increases during the concentric.
// The first full excursion sets the reference ROM. A return is required to
// re-arm. No set finalization or future video frames are needed to emit a rep.
export function movementCurve({first,minimum,openingMinimum=minimum,measure}){
  const reps=[];
  let history=[],last,phase,low,high,peak,reference=0,eccentric=null,awaiting=null;
  function breakCurve(){
    history=[];
    low=high=peak=last=awaiting=null;
    eccentric=null;
    phase=first==='down'?'return':'ready';
  }
  breakCurve();
  const threshold=()=>reference?Math.max(minimum,reference*.6):openingMinimum;
  const movement=()=>Math.max(minimum*.16,reference*.065);
  function finish(p){
    const range=peak.q-low.q;
    const samples=history.filter(s=>s.t>=low.t && s.t<=peak.t);
    const seconds=peak.t-low.t;
    if(range>=threshold() && seconds>=.18 && seconds<=10 && samples.length>=4 &&
        (!reps.length || low.t>=reps.at(-1).tEnd)){
      const result=measure(samples);
      const rep={n:reps.length+1,tStart:low.t,tEnd:peak.t,seconds,range,
        eccentricSec:first==='down'?eccentric:null,...result};
      reps.push(rep);
      awaiting=first==='up'?rep:null;
      if(!reference)reference=range;
    }
    high=peak;
    low=p;
    phase='return';
  }
  function sample(p){
    if(!p || !Number.isFinite(p.q) || !Number.isFinite(p.t))return breakCurve();
    if(last && p.t<=last.t)return;
    if(last && p.t-last.t>.2)breakCurve();
    last=p;
    history.push(p);
    while(history[0].t<p.t-11)history.shift();
    if(!high){high=low=p;return}
    if(phase==='return'){
      if(p.q>=high.q-1e-8){high=low=p;return}
      if(p.q<low.q-1e-8)low=p;
      if(high.q-low.q<threshold())return;
      const downStart=history.findLast(s=>s.t>=high.t && s.t<low.t && high.q-s.q<=movement()*.25);
      eccentric=low.t-(downStart || high).t;
      if(awaiting && eccentric>=.12)awaiting.eccentricSec=eccentric;
      if(p.q-low.q<movement())return;
      if(eccentric<.12){high=low=p;return}
      awaiting=null;
      phase='ready';
    }
    if(phase==='ready'){
      if(p.q<=low.q)low=p;
      if(p.q-low.q<movement())return;
      // Exclude an initial hold and time spent paused at the bottom.
      const band=movement()*.25;
      const start=history.findLast(s=>s.t>=low.t && s.q-low.q<=band);
      low=start || low;
      peak=p;
      phase='lifting';
    }
    if(p.q>peak.q)peak=p;
    const reversal=peak.q-p.q>=movement();
    const settled=p.t-peak.t>=.18;
    if(peak.q-low.q>=threshold() && (reversal || settled))finish(p);
    else if(reversal || p.t-low.t>10 || (settled && p.q<=low.q+movement())){
      low=p;
      phase='ready';
    }
  }
  function undo(){
    reps.pop();
    if(!reps.length)reference=0;
    breakCurve();
  }
  return {sample,breakCurve,undo,reps,get phase(){return phase},get reference(){return reference}};
}
