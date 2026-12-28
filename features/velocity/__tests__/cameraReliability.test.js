import test from 'node:test';
import assert from 'node:assert/strict';
import { assessView, framingKey } from '../../standard/services/cameraView.js';
import { viewScore, LIFTS } from '../../standard/services/liftTrackers.js';
import { createFrameStats } from '../services/live/frameStats.js';
import { buildLiveSetRecord } from '../services/record.js';
import { coarseTimingOnly, repQuality } from '../services/measurementQuality.js';
import { pairSession, summarise } from '../../validation/dataset.js';

test('8% skipped timestamps at startup do not hide a clean first rep or change it later',()=>{
  const stats=createFrameStats();
  for(let i=0;i<46;i++) {
    stats.frame(i/30);
    if(i<4)stats.refuse();
  }
  assert.equal(stats.summary().refusedShare,.08);
  const first={result:'counted',mps:.61,fps:stats.fpsIn(.5,1.5),gap:stats.maxGapIn(.5,1.5)};
  const grade=rep=>repQuality(rep,{timing:stats.summary()});
  assert.equal(grade(first).class,'reliable');
  assert.equal(grade({...first,gap:.3}).class,'elevated');
  assert.equal(grade({...first,fps:8}).class,'rejected');
  assert.equal(grade({...first,gap:null}).class,'elevated');
  stats.frame(12);
  assert.equal(grade(first).class,'reliable');
  assert.equal(grade({...first,gap:stats.maxGapIn(1.5,12)}).class,'rejected');
});

test('slow startup cannot excuse a camera angle warning on a fast lift',()=>{
  const q=repQuality({fps:30,gap:.04,mps:.5,cameraView:.3},{timing:{fps:20,refusedShare:.08}});
  assert.equal(q.class,'elevated');
  assert.equal(coarseTimingOnly(q,30,20),false);
});

test('a good median cannot conceal a lost or edge-on turnaround', () => {
  const check = views => assessView(views.map((view,i) => ({ t:i/10, view })),0,1,Math.SQRT1_2);
  const good = Array(11).fill(1);
  assert.equal(check(good).ok,true);
  assert.equal(check([]).reason,'missing');
  assert.equal(check([...good.slice(0,6), 0,0,0,0,0]).reason,'angle');
  assert.equal(check([...good.slice(0,6), NaN,NaN,NaN,NaN,NaN]).reason,'missing');
  assert.equal(viewScore(LIFTS.pullUp,{three:false, up:[1,0,0]}),0);
});

test('a clear short lift between frame timestamps gets full view coverage', () => {
  const trace = Array.from({length:8}, (_,i) => ({t:i/20,view:1}));
  const v = assessView(trace,0.051,0.299,Math.SQRT1_2);
  assert.equal(v.ok,true);
  assert.ok(v.coverage > 0.999);
});

test('a slow rep on a fast feed can display an estimate without waiving other checks', () => {
  const stats = createFrameStats();
  for (const t of [0,1,1.05,1.1,1.15,1.2,1.25,2]) stats.frame(t);
  const fps = stats.fpsIn(1,1.25), gap = stats.maxGapIn(1,1.25);
  assert.equal(fps,20);
  assert.ok(gap < 0.051);
  const allowed = (change, setFps=30) => {
    const rep = { mps:0.5, fps, gap, ...change };
    const q = repQuality(rep,{timing:{fps:setFps}});
    return coarseTimingOnly(q,rep.fps,setFps);
  };
  assert.ok(allowed({}));
  assert.ok(allowed({},20));
  for (const bad of [{viewOk:false},{gap:0.3},{fps:10},{cameraView:0.4},{estimate:true}])
    assert.equal(allowed(bad),false);
});

test('view buckets tolerate a jitter frame and distinguish different camera framing', () => {
  const f = {x:0.5,y:0.5,size:0.3,aspect:0.56,width:0.6,tilt:10};
  assert.equal(framingKey([f,f,{...f,size:0.8}]),framingKey([f]));
  for (const delta of [{x:0.1},{size:0.6},{aspect:1.78},{tilt:50},{width:0.2}])
    assert.notEqual(framingKey([f]),framingKey([{...f,...delta}]));
});

test('slow inference during one lift survives neither a fast set average nor a later recovery', () => {
  const stats = createFrameStats();
  for (let i=0;i<=300;i++) if (i < 120 || i > 180 || i%6 === 0) stats.frame(i/60);
  assert.ok(stats.summary().fps > 24);
  assert.equal(stats.fpsIn(2,3),10);
  assert.equal(repQuality({fps:stats.fpsIn(2,3),mps:0.5},{timing:stats.summary()}).class,'rejected');
  assert.equal(stats.fpsIn(4,5),60);
});

test('failed camera checks retain counts and raw observations without setting a baseline', () => {
  for (const fault of [{viewOk:false,viewReason:'missing'},{standIn:0.6},{timingProblem:true}]) {
    const reps = [fault,{}].map((flags,i) => ({result:'counted',isStandard:i===0,vel:{dist:0.5,T:1,...flags}}));
    const r = buildLiveSetRecord({scaled:true,reps,fps:30,quality:{accepted:true}});
    assert.equal(r.counted,2);
    assert.equal(r.reps[0].mcv,0.5);
    assert.equal(r.rep1,null);
    assert.equal(r.reps[1].rel,null);
    assert.equal(r.lossPct,null);
    assert.equal(r.quality.accepted,false);
  }
});

test('a missing anchor cannot be rescued by matching the expected speed', () => {
  const predicted = [{id:'a',classification:'counted',mcv:0.5}];
  const references = [{id:'r',mcv:0.5},{id:'s',mcv:0.5}];
  assert.equal(pairSession({references,live:[],predicted,matches:[]}).extra.length,1);
  const matches = references.map(r => ({reference_id:r.id,rep_id:'a'}));
  const res = pairSession({references,live:predicted,predicted,matches});
  assert.equal(res.pairs.filter(p => p.rep).length,1);
});

test('validation groups keep missed sets, isolate development and measure direction and repeatability', () => {
  const set = {session:'a',partition:'validation',exercise:'row',camera:[0,2,1],matched:3,counted:3,references:3,measuredMatched:3};
  const sets = [set,{...set,session:'b',camera:[90,2,1],counted:0,matched:0,measuredMatched:0},
    {...set,session:'dev',partition:'development'}];
  const pairs = [0.55,0.5,0.4].map((arete,i) => ({session:'a',repIndex:i,refIndex:i,arete,ref:i===2?0.4:0.5}));
  const rows = summarise({pairs,sets,excluded:[]}).validationRows;
  assert.equal(rows.length,2);
  assert.equal(rows[0].agreement.within05,1);
  assert.equal(rows[0].direction.correct,1);
  assert.ok(Math.abs(rows[0].direction.equalSpread-0.05)<1e-9);
  assert.equal(rows[0].targets.every(t => t.met===null),true);
  assert.equal(rows[1].detection.recall,0);
});
