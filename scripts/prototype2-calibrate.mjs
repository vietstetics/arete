// Development analysis only. Never import these coefficients in the app.
// A body/stack ratio reflects the machine linkage, projection and setup. It
// is not a calibration of another athlete, lift or machine.
import { readFileSync,writeFileSync } from 'node:fs';
const dir='test-videos/prototype2/';
const read=name=>JSON.parse(readFileSync(dir+name+'.json','utf8'));
const sets=new Map(read('reference').sets.map(s=>[s.code,s]));
const results=read('comparison');
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const median=a=>{
  const s=a.slice().sort((a,b)=>a-b);
  return s.length?avg([s[(s.length-1)>>1],s[s.length>>1]]):null;
};
const loss=a=>100*(1-a.at(-1)/Math.max(...a));
const complete=r=>r.expected===r.counted && r.valid===r.expected;
const refs=r=>sets.get(r.code).speeds;
const speeds=r=>r.reps.map(p=>p.speed);
function stats(rows,gain=1){
  const errors=[],lossErrors=[],directions=[];
  for(const row of rows){
    if(row.counted!==row.expected)continue;
    const actual=refs(row),observed=speeds(row).map(v=>v==null?null:v*gain);
    for(const [i,v] of observed.entries()){
      if(v==null)continue;
      errors.push(v-actual[i]);
      if(i>0 && observed[i-1]!=null && Math.abs(actual[i]-actual[i-1])>=.03){
        directions.push(Number((actual[i]-actual[i-1])*(v-observed[i-1])>0));
      }
    }
    if(complete(row))lossErrors.push(Math.abs(loss(actual)-loss(observed)));
  }
  return {paired:errors.length,mae:avg(errors.map(Math.abs)),bias:avg(errors),
    within05:avg(errors.map(e=>Number(Math.abs(e)<=.05))),meanLossError:avg(lossErrors),
    directionAgreement:avg(directions)};
}
const groups=Map.groupBy(results,r=>r.exercise+' / '+r.source);
const audit=[];
for(const [key,rows] of groups){
  const sum=k=>rows.reduce((s,r)=>s+r[k],0);
  const test=rows.at(-1),training=rows.slice(0,-1).filter(complete);
  const attachment=test.point;
  // Reserve the last video before estimating a gain. Give every earlier
  // complete set equal weight. An unknown attachment is never fitted.
  let gain=attachment==='unknown'?null:median(training.map(r=>
    median(speeds(r).map((v,i)=>refs(r)[i]/v))));
  let fixedStackScale=null;
  if(test.source==='equipment' && attachment==='stack'){
    // Diagnostic for a fixed phone and stack only. The direct stack track
    // supplies pixels per second. Estimate pixels per metre from earlier
    // visible strokes, then evaluate on the final recording. Never deploy it.
    for(const r of rows.slice(0,-1)){
      if(!training.includes(r) && r.expected===r.counted && r.valid>0)training.push(r);
    }
    fixedStackScale=median(training.map(r=>median(r.reps.filter(p=>p.speed>0)
      .map(p=>p.speed*r.state.scale/refs(r)[p.n-1]))));
    gain=fixedStackScale>0?test.state.scale/fixedStackScale:null;
  }
  const holdout=gain!=null && test.expected===test.counted && test.valid?stats([test],gain):null;
  const passes=Boolean(holdout && complete(test) && training.every(complete) &&
    holdout.mae<=.03 && Math.abs(holdout.bias)<=.02 &&
    holdout.within05>=.95 && holdout.meanLossError<=5);
  const summary={key,sets:rows.length,exact:rows.filter(r=>r.counted===r.expected).length,
    expected:sum('expected'),counted:sum('counted'),valid:sum('valid'),measured:test.measured,
    attachment,samePoint:test.source==='equipment',raw:stats(rows),training:training.map(r=>r.code),
    last:test.code,fixedStackScale,gain,holdout,passes,validated:false};
  audit.push(summary);
  const show=x=>x?.toFixed(3)??'-';
  console.log([key,summary.exact+'/'+summary.sets,summary.counted+'/'+summary.expected,summary.valid,
    summary.raw.paired,show(summary.raw.mae),show(summary.raw.bias),show(gain),show(holdout?.mae),passes].join(' | '));
}
writeFileSync(dir+'calibration.json',JSON.stringify(audit,null,2)+'\n');
for(const point of ['bar','stack']){
  console.log(point,stats(results.filter(r=>r.source==='equipment' && r.point===point)));
}
