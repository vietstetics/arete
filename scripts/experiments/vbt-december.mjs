// node scripts/experiments/vbt-december.mjs [--cached]
// Local only. For each source video, make test-videos/<code>.gray with
// ffmpeg -i INPUT -vf fps=30,scale=360:640 -pix_fmt gray -f rawvideo OUTPUT
// --cached reuses the intermediate pad features and plate measurements.
// First-set fits are diagnostics for this machine and fixed camera only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {readSheet} from '../vbt-hub/xlsx.mjs';
import {createPlateSession} from '../../features/velocity/services/live/plateSession.js';
import {createStackReview} from '../../features/velocity/services/stackReview.js';
import {barMetrics} from '../../features/velocity/services/bar3d.js';
import {countBarReps} from '../../features/velocity/services/sbd.js';
import {padCycles,padFeatures} from './pad-cycles.mjs';
import {createLiftSession} from '../../features/standard/services/liftSession.js';
import {toPose,toWorld} from '../../features/standard/services/liftFeatures.js';
import {repConcentric} from '../../features/standard/services/velocity.js';

const cache=process.argv.includes('--cached');
const dir='test-videos/';
const load=file=>JSON.parse(fs.readFileSync(file));
const save=(file,obj)=>fs.writeFileSync(file,JSON.stringify(obj));
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
function median(xs) {
  const a=xs.slice().sort((x,y)=>x-y);
  return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2;
}
// Manual rest-frame coordinates, never speed adjustments.
const plates={
  'DEA-1228-1':[65,484,49,76,.19], 'DEA-1228-2':[166,522,47,78,.21],
  'BSQ-1228-1':[237,213,35,43,-.25], 'BPR-1228-1':[86,235,21,64,.05]
};
const crops={
  LEX:[[165,340,357,560],[117,340,300,560],[117,340,300,560]],
  HAA:[[25,350,270,505],[20,350,245,495],null,null,
    [0,360,205,520],[0,360,205,520],[0,360,180,520],[0,360,160,520]]
};
const taps=[[282,423],[287,420],[286,421]];
const groups={
  'Chest press':['CPR-1224-1','CPR-1224-2','CPR-1224-3'],
  'Leg extension':['LEX-1224-1','LEX-1224-2','LEX-1224-3'],
  // Adduction 3 and 4 excluded by owner because of duplicate reference data.
  Adduction:['HAA-1227-1','HAA-1227-2'],
  Abduction:['HAA-1227-5','HAA-1227-6','HAA-1227-7','HAA-1227-8'],
  Deadlift:['DEA-1228-1','DEA-1228-2'], Squat:['BSQ-1228-1'], Bench:['BPR-1228-1']
};
const refs=new Map(Object.values(groups).flat().map(id=>[id,[]]));
for(const file of fs.readdirSync('VBT speeds',{recursive:true})) {
  if(!/squat|deadlift|extension|abduction machine|bench press|chest press/i.test(file) ||
      !file.endsWith('.xlsx') || file.includes('~')) continue;
  const [head,...rows]=readSheet(fs.readFileSync('VBT speeds/'+file),'Reps');
  for(const row of rows) {
    const id=String(row[head.indexOf('Video code')]).trim().replace(/^LFX-1224-3$/,'LEX-1224-3');
    if(!refs.has(id)) continue;
    const v=Number(row[head.findIndex(h=>String(h).startsWith('Vitruve speed'))]);
    assert(Number.isFinite(v)&&v>0,id+' invalid reference');
    refs.get(id).push(v);
  }
}
function replay(id,push) {
  const buf=fs.readFileSync(dir+id+'.gray'),n=360*640;
  assert(buf.length && buf.length%n===0,id+' incomplete frames');
  for(let i=0;i<buf.length/n;i++) push(buf.subarray(i*n,(i+1)*n),(i+.5)/30);
}
function plate(id) {
  const path=dir+id+'-new.json';
  if(cache && fs.existsSync(path)) return load(path);
  const [cx,cy,b,a,skew]=plates[id];
  const s=createPlateSession({vw:360,vh:640,radiusM:.225,targetPlatePx:200});
  s.lockOn({cx,cy,a,b,phi:Math.PI/2-Math.atan(skew)},{wholeFrame:true,confirmed:true});
  replay(id,(data,t)=>s.track({w:360,h:640,data},t));
  const f=s.finish();
  assert(f.ok,id+' plate tracking failed');
  const out={quality:f.quality,reps:f.metrics.reps,countTrace:f.countTrace};
  save(path,out);
  return out;
}
function pad(id,crop) {
  const path=dir+id+'-feat.json';
  let frames=[];
  if(cache && fs.existsSync(path)) frames=load(path);
  else {
    replay(id,frame=>frames.push(padFeatures(frame,crop)));
    save(path,frames);
  }
  const cycles=padCycles(frames);
  // Reviewed end of set: the lifter walks into the crop after the set.
  if(id==='LEX-1224-2') {
    console.log(id,'before manual end trim',cycles.length);
    return cycles.filter(q=>q.t<35);
  }
  return cycles;
}
function stack(id,tap,scale) {
  const path=dir+id+'-stack-'+scale+'.json';
  if(cache && fs.existsSync(path)) {
    const old=load(path);
    if(old.scale===scale) return old.reps;
  }
  const [x,y]=tap;
  const s=createStackReview({w:360,h:640,x,y,metresPerPixel:scale,travelPx:99});
  replay(id,s.push);
  const reps=s.finish().reps;
  save(path,{scale,reps});
  return reps;
}
// Replay the pose engine separately. The body point and the transducer
// measure different distances. Do not treat a proxy as stack speed.
function poseBaseline(id,lift) {
  const file=['.poses/vbt-hub/','dec-poses/'].map(p=>dir+p+id+'.json').find(p=>fs.existsSync(p));
  if(!file) return null;
  const data=load(file), s=createLiftSession(lift,{tolPct:.2,traceSecs:Infinity});
  for(const f of data.frames) {
    s.push(f.t,f.poses.map(p=>toPose(p.lm)),f.poses.map(p=>toWorld(p.w)),data.vw,data.vh);
  }
  return s.reps.map(r=>{
    const cv=repConcentric(s.traceOf(r),r,s.reps);
    const src=s.sourcesOf(r,cv);
    const visible=s.viewCheck(r,cv).ok && (src.missing||0)+(src.wrist||0)+(src.elbow||0)<=.3;
    return {mid:(r.topT+(r.liftT??r.startT))/2,result:r.result,
      ms:r.result==='counted' && visible && cv ? cv.mv*s.tracker.unit*1.67 : null};
  });
}
const loss=v=>100*(1-v.at(-1)/Math.max(...v));
function summary(sets) {
  const diff=sets.flatMap(({v,a})=>a.map((m,i)=>m-v[i]));
  // Ignore small reference changes that are below the target resolution.
  const direction=sets.flatMap(({v,a})=>v.slice(1).flatMap((m,i)=>{
    const delta=m-v[i];
    return Math.abs(delta)<.03-1e-9 ? [] : [delta*(a[i+1]-a[i])>0];
  }));
  return {n:diff.length,mae:mean(diff.map(Math.abs)).toFixed(4),bias:mean(diff).toFixed(4),
    direction:direction.filter(Boolean).length+'/'+direction.length,
    within:diff.filter(e=>Math.abs(e)<=.05).length,lossPP:mean(sets.map(({v,a})=>Math.abs(loss(v)-loss(a)))).toFixed(2)};
}
const csv=[['exercise','clip','rep','vitruve_m_s','arete_plate_estimate_m_s','offline_only_m_s',
  'difference_m_s','time_s','method','split','flag','pose_result','body_proxy_m_s','within_0.05']];
const results={};
for(const [name,ids] of Object.entries(groups)) {
  let scale;
  const sets=[];
  for(const [index,id] of ids.entries()) {
    const v=refs.get(id),prefix=id.slice(0,3),slot=+id.at(-1)-1;
    assert(v.length && !sets.some(s=>JSON.stringify(s.v)===JSON.stringify(v)),id+' missing or duplicate series');
    const check=a=>assert.equal(a.length,v.length,id+' count mismatch, review before pairing');
    const split=plates[id]?'unfitted':index?'later':'fit';
    let reps,method,flag,plateEstimate=false;
    if(plates[id]) {
      const p=plate(id);
      if(p.quality.ok) {
        reps=p.reps;
        method='plate 3D';
        plateEstimate=true;
        flag=p.quality.clear?'unvalidated':'rim unclear';
      } else {
        assert(p.countTrace,id+' no reliable bar track');
        check(countBarReps(p.countTrace,{lift:'bench'}).reps);
        reps=barMetrics(p.countTrace).reps;
        method='plate 2D';
        flag='count check only - invalid speed';
      }
    } else if(prefix==='CPR') {
      if(!index) {
        const seed=stack(id,taps[slot],.004);
        check(seed);
        scale=median(seed.map((q,i)=>.004*v[i]/q.mcv));
      }
      reps=stack(id,taps[slot],scale);
      method='selector mark';
      flag='fixed camera only';
    } else {
      const cycles=pad(id,crops[prefix][slot]);
      check(cycles);
      if(!index) scale=median(cycles.map((q,i)=>v[i]*q.duration));
      reps=cycles.map(q=>({...q,mcv:scale/q.duration}));
      method='pad timing';
      flag='assumes fixed travel';
    }
    check(reps);
    const lift={LEX:'legExtension',CPR:'press',HAA:name==='Adduction'?'hipAdduction':'hipAbduction'}[prefix];
    const body=lift && poseBaseline(id,lift);
    if(body) console.log(id,'body counted',body.filter(r=>r.result==='counted').length);
    const a=reps.map(r=>r.mcv);
    assert(a.every(m=>m>0 && Number.isFinite(m)),id+' unreadable speeds');
    sets.push({v,a});
    reps.forEach((r,i)=>{
      // Match by event time only. Omit ambiguous or missing body matches.
      const t=r.t??(r.tStart+r.tEnd)/2;
      const candidates=body?.filter(b=>Math.abs(b.mid-t)<.32);
      const match=candidates?.length===1 ? candidates[0] : null;
      if(match) body.splice(body.indexOf(match),1);
      const m=a[i].toFixed(6);
      csv.push([name,id,i+1,v[i],plateEstimate?m:'',plateEstimate?'':m,(a[i]-v[i]).toFixed(6),
        t.toFixed(3),method,split,flag+(r.estimate?' / uncertain':''),match?.result,match?.ms?.toFixed(4),
        Math.abs(a[i]-v[i])<=.05?'yes':'no']);
    });
    console.log(id,summary(sets.slice(-1)),'uncertain',reps.filter(q=>q.estimate).length);
  }
  results[name]={all:summary(sets),scale,later:scale?summary(sets.slice(1)):undefined};
}
console.log(results);
fs.writeFileSync(dir+'december-comparison.csv',csv.map(row=>row.join(',')).join('\r\n')+'\r\n');
save(dir+'december-summary.json',results);
