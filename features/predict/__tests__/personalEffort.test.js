import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import { effortProfile, estimateEffort, quickRating, ratingText, effortText, savedEffort } from '../services/personalEffort.js';
import { coachMetrics } from '../../velocity/services/coachMetrics.js';
import { recordProfile } from '../../velocity/services/trackingCoverage.js';

function fixture(i) {
  const n=[6,10,14][i%3];
  const speeds=Array.from({length:n},(_,j)=>.2+(n-j-1)*.04);
  return {id:'set-'+i,sessionId:'day-'+Math.floor(i/3),at:1000+i,setNumber:i%3+1,
    exercise:'Bench Press',trackingProfile:recordProfile('Bench Press',{measured:'plate'}),
    loadKg:[90,80,70][i%3],userId:'test',equipmentKey:'bar',units:'m/s',
    metric:'mean-concentric-velocity',measurementVersion:'own-concentric-v2',tracker:'plate3d-live',
    source:'plate',loadConvention:'total',protocol:'full',captureSetup:'plate',
    calibration:{version:'plate-diameter-v1',diameterM:.45,status:'confirmed'},
    maximalIntent:true,quality:{accepted:true},counted:n,
    failureEndpoint:{type:'technical',verified:true,unassisted:true},
    reps:speeds.map((mcv,j)=>({n:j+1,result:'counted',velocity:'ok',mcv})),
    effortReference:{samePoint:true,speeds}};
}
const history=()=>Array.from({length:12},(_,i)=>fixture(i));
const current={...fixture(12),failureEndpoint:{type:'technical'},effortReference:null,counted:4,reps:fixture(12).reps.slice(0,4)};
const train=records=>effortProfile(records,adaptSet(current));

test('ratings preserve censored and unknown responses',()=>{
  assert.equal(quickRating('0').rir,0);
  for(const choice of ['4+','Unsure'])assert.equal(quickRating(choice).rir,null);
  assert.match(ratingText(quickRating('4+')),/4\+/);
  assert.match(ratingText(quickRating('Unsure')),/unsure/);
});
test('uses earlier sessions to estimate RIR with a range, without seeing future reps',()=>{
  const profile=train(history());
  assert.equal(profile.state,'calibrated',JSON.stringify(profile));
  assert.equal(profile.validationReport.camera.n,30);
  const result=estimateEffort(current,profile);
  assert.equal(result.rir,2);
  assert.equal(result.rpe,8);
  assert.ok(result.lower<=1 && result.upper>=3);
  assert.match(effortText(result),/2 RIR/);
  assert.equal(estimateEffort({...current,loadKg:130},profile).state,'unclear');
  assert.equal(estimateEffort({...current,maximalIntent:false},profile).state,'unclear');
  assert.equal(estimateEffort({...current,quality:{accepted:false}},profile).state,'unclear');
});
test('no transfer between people, equipment, endpoints, or unreliable sets',()=>{
  const records=history();
  for(const change of [{userId:'another'},{protocol:'different'},{equipmentKey:'other'},
    {sessionId:current.sessionId},{at:current.at},{quality:{accepted:false}},{synthetic:true},
    {failureEndpoint:{type:'momentary',verified:true,unassisted:true}},
    {failureEndpoint:null,reportedEffort:quickRating('0')},{reportedEffort:quickRating('2')},
    {effortReference:null},{assisted:true},{controlledTempo:true},{endedVoluntarily:true}]){
    assert.equal(train([{...records[0],...change},...records.slice(1)]).sets,11,JSON.stringify(change));
  }
  assert.equal(train([...records.slice(0,11),records[0]]).state,'learning');
  assert.equal(train(records.map(r=>({...r,sessionId:'single'}))).state,'learning');
});
test('held-out camera disagreement vetoes an otherwise accurate RIR model',()=>{
  const records=history();
  for(const r of records.slice(9))for(const rep of r.reps)rep.mcv+=.06;
  const profile=train(records);
  assert.equal(profile.state,'learning');
  assert.equal(profile.validationReport.accuracy.passed,false);
});
test('saved estimates stay separate from self reports and cannot follow setup or rep edits',()=>{
  const record={...current,personalEffort:estimateEffort(current,train(history())),reportedEffort:quickRating('1')};
  const saved=JSON.parse(JSON.stringify(record));
  const metrics=coachMetrics(saved);
  assert.equal(metrics.predictions.rir.estimate,2);
  assert.equal(metrics.predictions.rpe.estimate,8);
  assert.equal(metrics.reportedEffort.rir,1);
  for(const edit of [{equipmentKey:'changed'},{loadKg:85},{annotations:{missed:[{}]}},{reps:saved.reps.slice(1)}])
    assert.equal(savedEffort({...saved,...edit}).state,'unclear');
});
test('no validation on repeated clips, a single rep range or interleaved sessions',()=>{
  const records=history();
  records[11].sessionId=records[1].sessionId;
  assert.equal(train(records).state,'learning');
  const clips=history();
  clips.forEach(r=>r.effortReference.code='same-clip');
  assert.equal(train(clips).sets,1);
  const narrow=history();
  narrow[11]={...narrow[10],id:'new'};
  assert.equal(train(narrow).state,'learning');
});
