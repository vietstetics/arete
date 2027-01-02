import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loggerExerciseNames } from '../../../scripts/lib/logger-exercises.mjs';
import { REGISTRY } from '../data/trackingRegistry.js';
import { VBT_EXERCISES } from '../data/vbtExercises.js';
import { ISO_ACTIONS } from '../../isometric/data/actions.js';
import { joints, createTracker } from '../prototype2/tracker.js';

// The page loads the generated form catalogue before the tracker module.
const catalog=JSON.parse(readFileSync(new URL('../../form/data/catalog.json',import.meta.url),'utf8'));
globalThis.formCatalog=catalog;
const { LIFT_NAMES, profileForLift }=await import('../prototype2/profiles.js');
delete globalThis.formCatalog;

test('every logger, machine, form, VBT, registry alias and isometric name is routed explicitly',()=>{
  const names=new Set(LIFT_NAMES);
  assert.equal(names.size,LIFT_NAMES.length);
  assert.ok(catalog.length>=680);
  const all=[...loggerExerciseNames(),...catalog.map(e=>e.name),...VBT_EXERCISES.map(e=>e.name),
    ...REGISTRY.flatMap(e=>[e.name,...e.aliases]),...ISO_ACTIONS.map(e=>e.name)];
  for(const name of all){
    const profile=profileForLift(name);
    assert.ok(names.has(profile.name),name);
    assert.ok(profile.id,name);
    assert.doesNotMatch(profile.hint,/Choose a specific lift/,name);
  }
  for(const entry of [...catalog,...REGISTRY,...VBT_EXERCISES]){
    // A VBT station may group opposite actions under a single heading.
    // Its specific ID resolves to one action, the generic label asks which.
    if(entry.name==='Pec deck (fly and reverse)' || entry.name==='Hip adduction / abduction machine'){
      assert.equal(profileForLift(entry.name).mode,'unsupported');
      assert.equal(profileForLift(entry.id).mode,'dynamic');
      continue;
    }
    assert.equal(profileForLift(entry.id).family,profileForLift(entry.name).family,entry.id);
  }
  for(const action of ISO_ACTIONS)assert.equal(profileForLift(action.name).mode,'hold',action.name);
});

test('all dynamic profiles can be instantiated with the live 33-landmark tracker',()=>{
  for(const name of LIFT_NAMES){
    const p=profileForLift(name);
    assert.ok(['dynamic','hold','unsupported'].includes(p.mode),name);
    assert.ok(p.hint?.length>10,name);
    if(p.mode==='unsupported'){
      assert.equal(p.curve,null);
      assert.equal(p.point,null);
      continue;
    }
    assert.ok(p.point in joints,name);
    assert.ok(['side','front','either'].includes(p.plane),name);
    if(p.angle){
      assert.equal(new Set(p.angle).size,3,name);
      for(const key of p.angle)assert.ok(key in joints,name);
    }
    const tracker=createTracker({profile:p,heightCm:167});
    assert.equal(tracker.reps.length,0);
    if(p.mode==='hold'){
      assert.equal(p.curve,null);
      continue;
    }
    assert.ok(['angle','vertical','horizontal','width','distance'].includes(p.curve),name);
    assert.ok(['up','down'].includes(p.first),name);
    assert.ok(p.direction===1||p.direction===-1,name);
    assert.equal(p.bilateral,p.curve==='width',name);
    if(p.curve==='angle')assert.equal(p.angle.length,3,name);
    if(['horizontal','distance'].includes(p.curve)){
      assert.ok(p.anchor in joints,name);
      assert.notEqual(p.anchor,p.point,name);
    }
  }
});

test('paired exercise names select the intended point, stroke direction and starting phase',()=>{
  const expected=[
    ['Machine Hip Adduction','hipAdduction','knee','width',-1],
    ['Machine Hip Abduction','hipAbduction','knee','width',1],
    ['Lat Pulldown','pulldown','wrist','vertical',-1],
    ['Pull-Up','pullUp','hip','vertical',1],
    ['Sagittal Plane Row','row','wrist','horizontal',-1],
    ['T-Bar Row','tbar','wrist','distance',-1],
    ['Barbell Bench Press','bench','wrist','vertical',1,'down'],
    ['Machine Chest Press','chestPress','wrist','angle',1],
    ['Dip','dip','hip','vertical',1,'down'],
    ['Machine Pec Fly','fly','wrist','width',-1],
    ['Barbell Deadlift','deadlift','wrist','vertical',1],
    ['Machine Hip Thrust','hipThrust','hip','vertical',1],
    ['Seated Leg Curl','legCurl','ankle','angle',-1],
    ['Barbell Squat','squat','shoulder','vertical',1,'down'],
    ['Machine Leg Extension','legExtension','ankle','angle',1],
    ['Machine Shoulder Press','shoulderPress','wrist','vertical',1],
    ['Triceps Pushdown','triceps','wrist','angle',1],
    ['Landmine Press','landminePress','wrist','angle',1],
  ];
  for(const [name,family,point,curve,direction,first='up'] of expected){
    const p=profileForLift(name);
    assert.deepEqual([p.mode,p.family,p.point,p.curve,p.direction,p.first],
      ['dynamic',family,point,curve,direction,first],name);
    assert.equal(p.reference,/^Barbell/.test(name)?'bar-proxy':'body',name);
  }
});

test('unilateral and equipment variants avoid inappropriate bilateral or bar measurements',()=>{
  for(const name of ['Single-Arm Cable Fly','One-Arm Lat-Focused Row','Single Arm Landmine Press','Cable Hip Abduction']){
    const p=profileForLift(name);
    assert.equal(p.mode,'dynamic');
    assert.equal(p.bilateral,false);
  }
  for(const name of ['Dumbbell Bench Press','Bodyweight Squat','Dumbbell RDL','Band Romanian Deadlift'])
    assert.equal(profileForLift(name).reference,'body',name);
  assert.equal(profileForLift('Romanian Deadlift').first,'down');
  assert.equal(profileForLift('Snatch-Grip Deadlift').family,'deadlift');
  assert.equal(profileForLift('Standing Calf Raise Machine Shrug').family,'shrug');
  assert.equal(profileForLift('Machine Dip').point,'wrist');
  assert.equal(profileForLift('Cable Rear-Delt Fly').direction,1);
  assert.equal(profileForLift('Pec Deck').direction,-1);
  assert.deepEqual(profileForLift('Isometric Seated Leg Curl').angle,['hip','knee','ankle']);
});

test('a manual stroke requires an explicit choice and retains body-motion labels',()=>{
  for(const name of ['Unknown','Wrist Pronation','Finger Curl','Rotary Torso','Hip adduction / abduction machine',null]){
    const p=profileForLift(name);
    assert.equal(p.mode,'unsupported');
    assert.throws(()=>createTracker({profile:p,heightCm:167}));
  }
  const manual=LIFT_NAMES.filter(name=>name.startsWith('Manual'));
  assert.ok(manual.length>=10);
  for(const name of manual){
    const p=profileForLift(name);
    assert.equal(p.mode,'dynamic');
    assert.equal(p.reference,'body');
  }
  assert.equal(profileForLift('Manual · Elbow bend').direction,-1);
  assert.equal(profileForLift('Manual · Elbow straighten').direction,1);
});

// Generated camera-plane strokes exercise the live profile/curve contract.
// They do not validate pose estimation, anatomy or real VBT accuracy.
function stroke(p,amount,projection=1){
  const image=new Array(33);
  function mark(name,x,y,side=0){
    image[joints[name]+side]={x:.5+projection*x/2,y:.5+projection*y/2,visibility:1};
  }
  const u=p.direction>0?amount:1-amount;
  if(p.curve==='angle'){
    const [a,b,c]=p.angle;
    const [before,after]={
      elbow:[.31,.245],knee:[.41,.41],shoulder:[.48,.31],hip:[.48,.41],ankle:[.41,.13],
    }[b];
    const theta=(50+95*u)*Math.PI/180;
    const moving=(name,r)=>mark(name,r*Math.sin(theta),-r*Math.cos(theta));
    mark(b,0,0);
    if(p.point===a){
      mark(c,0,-after);
      moving(a,before);
    }else{
      mark(a,0,-before);
      moving(c,after);
      if(p.point!==c)moving(p.point,after+.24);
    }
  }else if(p.curve==='vertical'){
    mark(p.point,0,.2-.4*u);
  }else if(p.curve==='width'){
    mark(p.point,.08+.2*u,0);
    mark(p.point,-.08-.2*u,0,1);
  }else{
    mark(p.anchor,0,0);
    mark(p.point,.2+.35*u,0);
  }
  return image;
}

test('each dynamic profile keeps both strokes and speeds at normal and half projection',()=>{
  for(const name of LIFT_NAMES){
    const profile=profileForLift(name);
    if(profile.mode!=='dynamic')continue;
    const tracker=createTracker({profile,heightCm:167,pxPerM:500,side:'left'});
    const wide=createTracker({profile,heightCm:167,pxPerM:250,side:'left'});
    let frame=0;
    function sample(x){
      const amount=profile.first==='up'?x:1-x;
      const size={width:1000,height:1000,t:frame++/30};
      tracker.push({...size,image:stroke(profile,amount)});
      wide.push({...size,image:stroke(profile,amount,.5)});
    }
    for(let i=0;i<18;i++)sample(0);
    assert.equal(tracker.reps.length,0,name);
    for(let cycle=0;cycle<2;cycle++){
      for(let i=1;i<=24;i++)sample(i/24);
      for(let i=1;i<=24;i++)sample(1-i/24);
      for(let i=0;i<16;i++)sample(0);
    }
    assert.equal(tracker.reps.length,2,name);
    assert.ok(tracker.reps.every(rep=>rep.speed>0 && rep.distance>0),name);
    assert.ok(Math.abs(tracker.reps[0].speed-tracker.reps[1].speed)<1e-6,name);
    assert.equal(wide.reps.length,2,name);
    wide.reps.forEach((rep,i)=>{
      assert.equal(rep.seconds,tracker.reps[i].seconds,name);
      assert.ok(rep.speed>0 && Math.abs(rep.speed-tracker.reps[i].speed)<1e-6,name);
    });
  }
});
