import test from 'node:test';
import assert from 'node:assert/strict';
import { setRecord } from '../../predict/__tests__/fixtures.js';
import { analyze, matches, benchmark, displayRecord, targets } from '../services/analytics.js';
import { vlThresholdController } from '../../predict/services/fatigue.js';
import { crossingAgreement } from '../../validation/dataset.js';
import { ownSpeed } from '../services/record.js';
import { gatherPredictionHistory } from '../services/workout.js';

const record = (values,session=1,extra={}) => ({...setRecord(values,{session}),calibrationVersion:'plate-v1',
  loadConvention:'total',protocol:'standard',...extra});
const close = (x,y) => assert.ok(Math.abs(x-y)<0.0001);

test('MCV uses actual displacement, time and chronological loss, even when the fastest rep changes',()=>{
  assert.equal(ownSpeed({mv:0.9,dist:0.4,T:0.8}),0.5);
  assert.equal(ownSpeed({dist:0.4,T:0}),null);
  const a=analyze(record([0.62,0.58,0.53,0.46,0.39]));
  close(a.mean,0.516);close(a.end,37.0968);close(a.best.mcv,0.62);close(a.final.mcv,0.39);
  const ctl=vlThresholdController({thresholdPct:20});
  assert.equal(ctl.update(a.set).event.index,4);
  assert.equal(ctl.update(a.set).event,null);
  const b=analyze(record([0.50,0.40,0.60,0.57]));
  assert.deepEqual(b.perRep.map(r=>Math.round(r.vlPct)),[0,20,0,5]);
  close(b.maximum,20);close(b.end,5);
});

test('corrections use counted indexes, preserve raw reps and invalidate comparisons',()=>{
  const raw=record([0.5,0.12,1.2,0.4]);
  raw.reps[1].result='short';
  const review={recordId:raw.id,annotations:{falseReps:{1:{reason:'jitter'}}}};
  const storage={getItem:k=>JSON.stringify(({arete_velocity_sets:[raw],arete_calibration_sets:[review]})[k]||[])};
  const [reloaded]=gatherPredictionHistory(storage);
  const a=analyze(reloaded);
  close(a.end,20);close(a.best.mcv,0.5);
  assert.equal(a.key,null);assert.equal(a.valid.length,2);
  assert.equal(displayRecord(raw,review).reps[2].result,'false');
  assert.equal(raw.reps[2].result,'counted');
});

test('invalid speeds, mixed load, unsupported metric and controlled tempo never generate misleading loss',()=>{
  for(const value of [0,NaN,Infinity,-1,null])assert.equal(analyze(record([value])).best,null);
  for(const extra of [{loadChanged:true},{controlledTempo:true},{metric:'peak-velocity'}])
    assert.equal(analyze(record([0.5,0.4],1,extra)).end,undefined);
  const mixed=record([0.5,0.4]);mixed.reps[1].loadUnit='lb';
  assert.equal(analyze(mixed).mean,null);
  const single=analyze(record([0.5]));close(single.end,0);
  assert.equal(displayRecord(single.record).lossPct,null);
  assert.equal(targets({getItem:()=> '{"low":2,"high":1,"loss":100}'},'test').low,null);
});

test('five prior sessions, median, no current or future leakage, strict setup and load identity',()=>{
  const prior=[0.5,0.6,0.5,0.52,0.45].map((v,i)=>analyze(record([v],i)));
  const current=analyze(record([0.55],6));
  assert.equal(benchmark(current,prior.slice(1)).baseline,undefined);
  const b=benchmark(current,[...prior,current,prior[0],analyze(record([1],7))]);
  close(b.baseline,0.5);close(b.changePct,10);assert.equal(b.sessions,5);
  for(const extra of [{loadKg:101},{userId:'other'},{equipmentKey:'other'},{loadConvention:'per-hand'},
    {calibrationVersion:'v2'},{protocol:'other'},{lens:'0.5x'},{controlledTempo:true},{maximalIntent:false}])
    assert.equal(matches(current,analyze(record([0.5],1,extra))),false);
});

test('first-crossing agreement includes missed cues and false alarms',()=>{
  const p=(a,b)=>[{arete:0.5,ref:0.5},{arete:a,ref:b}];
  const c=crossingAgreement([p(0.4,0.4),p(0.5,0.4),p(0.4,0.5),p(0.5,0.5)]);
  assert.equal(c.accuracy,0.5);assert.equal(c.missed,1);assert.equal(c.falseAlerts,1);
});
