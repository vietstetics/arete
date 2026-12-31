// Run the live detector once forwards. Vitruve values are only used AFTER
// the final sample. Unequal counts are never silently zipped or time-warped.
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createTracker} from '../features/velocity/prototype2/tracker.js';
import {profileForLift} from '../features/velocity/prototype2/profiles.js';
const dir='test-videos/prototype2/';
const half=process.argv.includes('--half-rate');
const gear=half?'equipment-half':'equipment';
const read=path=>JSON.parse(readFileSync(dir+path+'.json','utf8'));
const {sets}=read('reference');
const results=[];
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
function compare(set,source){
  const file=(source==='equipment'?gear:source)+'/'+set.code;
  if(!existsSync(dir+file+'.json'))throw Error('Missing '+file);
  const data=read(file),equipment=source==='equipment',profile=profileForLift(set.exercise);
  const body=equipment&&!data.pxPerM?read('poses/'+set.code):null;
  let latest=-1;
  const tracker=createTracker({profile,heightCm:set.heightCm,pxPerM:data.pxPerM,equipment});
  const statuses={};
  for(const sample of data.samples||data.frames){
    const frame=equipment ? {marker:sample,t:sample.t} : sample;
    if(body){
      // Use only posture information available by this camera frame.
      while(body.frames[latest+1]?.t<=sample.t)latest++;
      const pose=body.frames[latest];
      if(pose && sample.t-pose.t<.1){frame.image=pose.image;frame.world=pose.world}
    }
    tracker.push({...frame,width:data.width,height:data.height});
    const {status}=tracker.state;
    statuses[status]=(statuses[status]||0)+1;
  }
  const {reps}=tracker, reference=set.speeds;
  const errors=[];
  if(reps.length===reference.length)reps.forEach((r,i)=>{
    if(r.speed!=null)errors.push(r.speed-reference[i]);
  });
  const metrics=errors.length?{mae:avg(errors.map(Math.abs)),bias:avg(errors),
    within05:avg(errors.map(e=>Number(Math.abs(e)<=.05)))}:null;
  const measured=equipment?set.point:profile.point;
  const valid=reps.filter(r=>r.speed!=null).length;
  console.log(set.code,measured,'count',reps.length+'/'+reference.length,'timed',valid,
    metrics?'MAE '+metrics.mae.toFixed(3)+' vs '+set.point:'unpaired');
  results.push({code:set.code,exercise:set.exercise,source,measured,point:set.point,
    expected:reference.length,valid,counted:reps.length,metrics,errors,reps,statuses,state:tracker.state});
}
for(const set of sets){
  compare(set,'poses');
  if(set.point==='bar'||existsSync(dir+gear+'/'+set.code+'.json'))compare(set,'equipment');
}
writeFileSync(dir+(half?'comparison-half.json':'comparison.json'),JSON.stringify(results,null,2));
for(const source of ['poses','equipment','default']){
  const rows=results.filter(r=>source==='default'?
    r.source===(profileForLift(r.exercise).reference==='bar-proxy'?'equipment':'poses'):r.source===source);
  console.log(source,{sets:rows.length,expected:rows.reduce((s,r)=>s+r.expected,0),
    counted:rows.reduce((s,r)=>s+r.counted,0),valid:rows.reduce((s,r)=>s+r.valid,0),
    exactCounts:rows.filter(r=>r.expected===r.counted).length});
}
