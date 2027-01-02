// Causal extrema detector. The signal always increases during the concentric.
// The first full excursion sets the reference ROM. A return is required to
// re-arm. No set finalization or future video frames are needed to emit a rep.
export function movementCurve({first,minimum,openingMinimum=minimum,measure,settleTolerance=0}){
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
    // Small movements within one image pixel can keep renewing the peak
    // timestamp at lockout. Require the entire final window to be still.
    let settled=p.t-peak.t>=.18;
    if(!settled && settleTolerance && peak.q-low.q>=threshold()){
      const tolerance=Math.min(settleTolerance,movement()*.25);
      for(let i=history.length-1;i>=0;i--){
        if(peak.q-history[i].q>tolerance)break;
        if(p.t-history[i].t>=.18){settled=true;break}
      }
    }
    // A short setup lift followed by a hold is a new starting position.
    // Including the hold in the first concentric understates its speed.
    const setup=!reference && first==='up' && peak.q-low.q<minimum;
    if(peak.q-low.q>=threshold() && (reversal || settled))finish(p);
    else if(reversal || p.t-low.t>10 || (settled && (setup || p.q<=low.q+movement()))){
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
