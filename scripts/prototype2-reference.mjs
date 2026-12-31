// node scripts/prototype2-reference.mjs
// Read local Vitruve workbooks without altering them. The output and videos
// stay under ignored paths. Nothing here is bundled or used for live inference.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';
import { readSheet } from './vbt-hub/xlsx.mjs';

// These attachment points describe the reviewed series only. A different
// session needs a new check even on the same station.
const sessions = {
  'BPR-1228': ['Barbell Bench Press','bar'],
  'BSQ-1228': ['Barbell Squat','bar'],
  'DEA-1228': ['Barbell Deadlift','bar'],
  'CPR-1224': ['Machine Chest Press','stack'],
  'PDF-1214': ['Machine Pec Fly','stack'],
  'SPR-1220': ['Machine Shoulder Press','stack'],
  'HTH-1224': ['Machine Hip Thrust','plate-peg'],
  'LEX-1224': ['Machine Leg Extension','stack'],
  'LCM-1214': ['Seated Leg Curl','stack'],
  'TBR-1214': ['T-Bar Row','stack'],
  'SPR-1224': ['Sagittal Plane Row','plate-peg'],
  'LPU-1214': ['Lat Pulldown','stack'],
  'PUP-1213': ['Pull-Up','hip-belt'],
  'DIP-1213': ['Dip','hip-belt'],
  'TPU-1214': ['Triceps Pushdown','stack'],
};
const source='VBT speeds', output='test-videos/prototype2';
const files=readdirSync(source,{recursive:true}).map(f=>source+'/'+f.replaceAll('\\','/')).sort();
const books=files.filter(f=>/\.xlsx$/i.test(f)&&!posix.basename(f).startsWith('~$'));
const videos=files.filter(f=>/\.(mov|mp4|webm|m4v)$/i.test(f));
const sets=[],excluded=[],unpaired=new Set(videos);
const key=code=>String(code??'').trim().toUpperCase().replace(/^LFX-1224-3$/,'LEX-1224-3');
for(const workbook of books){
  const [headers,...rows]=readSheet(readFileSync(workbook),'Reps');
  const col=name=>headers.findIndex(h=>String(h).startsWith(name));
  const byCode=new Map();
  for(const row of rows){
    const code=key(row?.[col('Video code')]);
    if(!code)continue;
    if(!byCode.has(code))byCode.set(code,[]);
    byCode.get(code).push(row);
  }
  for(const [code,group] of byCode){
    const matches=videos.filter(f=>f.startsWith(posix.dirname(workbook)+'/videos/')&&key(posix.basename(f).split(/\s+|\./)[0])===code);
    matches.forEach(f=>unpaired.delete(f));
    const file=matches.length===1?matches[0]:null;
    const reject=reason=>excluded.push({code,file,workbook,reason,reps:group.length});
    if(!file){reject(matches.length?'multiple matching videos':'missing video');continue;}
    if(['HAA-1227-3','HAA-1227-4'].includes(code)){
      reject('duplicated adduction readings, excluded by owner');continue;
    }
    const session=code.replace(/-\d+$/,'');
    const first=name=>group[0][col(name)]??null, variant=first('Variant');
    const [exercise,point]=session==='HAA-1227' && ['Adduction','Abduction'].includes(variant)?
      ['Machine Hip '+variant,'unknown']:sessions[session]??[];
    if(!exercise){reject('unreviewed exercise or measurement point');continue;}
    const reps=group.map(r=>Number(r[col('Rep')]));
    if(!reps.every((r,i)=>Number.isFinite(r)&&r>0&&Math.abs(r-i-Math.round(reps[0]))<1e-6)){
      reject('missing, duplicated or unordered rep indices');continue;
    }
    const warnings=[];
    let speeds=group.map(r=>Number(r[col('Vitruve speed')]));
    if(code==='SPR-1224-4'){
      const prior=byCode.get('SPR-1224-3')?.map(r=>Number(r[col('Vitruve speed')]));
      if(JSON.stringify(prior)===JSON.stringify(speeds)){
        // Local reviewed manifest preserves the owner's replacement readings.
        const path='test-videos/SPR-1224.json';
        const pulls=existsSync(path)&&JSON.parse(readFileSync(path,'utf8')).find(r=>r.id===code)?.pulls;
        if(!pulls||pulls.length!==speeds.length){reject('duplicate row readings without reviewed correction');continue;}
        speeds=pulls.map(r=>r.vitruve);
        warnings.push('Owner-corrected speeds from '+path);
      }
    }
    if(!speeds.every(v=>Number.isFinite(v)&&v>0)){reject('invalid or missing speed');continue;}
    if(point==='unknown')warnings.push('Leg attachment, base at loading area. Exact cord line unverified.');
    if(code==='LPU-1214-2'&&speeds[5]===.03)warnings.push('Rep 6 retains unverified 0.03 m/s value.');
    if(code==='HTH-1224-3')warnings.push('Only first 20 lifts. Owner confirmed final movement was racking.');
    if(code==='TPU-1214-1')warnings.push('Back-supported pushdown.');
    sets.push({code,exercise,file,workbook,session,speeds,heightCm:167,loadKg:first('Weight (kg)'),point,variant,
      plateDiameterCm:point==='bar'?45:null,view:first('Camera spot'),set:first('Set'),warnings});
  }
}
for(const file of unpaired)excluded.push({file,reason:'no matching reference rows',reps:0});
mkdirSync(output,{recursive:true});
writeFileSync(output+'/reference.json',JSON.stringify({heightCm:167,sets,excluded},null,2)+'\n');
console.log({workbooks:books.length,videos:videos.length,paired:sets.length,reps:sets.reduce((n,s)=>n+s.speeds.length,0),
  exercises:new Set(sets.map(s=>s.exercise)).size,excluded:excluded.map(e=>[e.code??posix.basename(e.file),e.reason])});
