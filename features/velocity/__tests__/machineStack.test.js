import test from 'node:test';
import assert from 'node:assert/strict';
import { createStackPath, stackRate } from '../services/machineStack.js';

const setup = { heightCm:167, loadKg:30, fps:30, bodyMps:0.6 };
const rep = { result:'counted', startT:0.3, topT:0.9, vel:{view:0.94,T:0.8},bottom:174,top:92 };
function replay(lift,scale=1,mirror=false,gap=false) {
  const path=createStackPath(lift);
  for(let i=0;i<=33;i++) {
    const t=i/30;
    if(gap && t>0.4 && t<0.7) continue;
    const fraction=Math.max(0,Math.min(1,(t-0.3)/0.6));
    const point=(x,y)=>({x:0.5+scale*(mirror?-1:1)*(x-0.5),y:0.5+scale*(y-0.5),visibility:1});
    const lm=[];
    lm[11]=point(0.4,0.6);lm[12]=point(0.6,0.6);
    const y=0.25+0.35*(lift==='pulldown'?fraction:1-fraction);
    lm[15]=point(0.3,y);lm[16]=point(0.7,y);
    path.push(t,lm,800,800);
  }
  return path;
}

test('rigid handles retain their rate under a mirrored or resized projection',()=>{
  for(const lift of ['shoulderPress','pulldown']) {
    const path=replay(lift),speed=path.speed(rep,setup);
    assert.ok(speed>0);
    assert.equal(replay(lift,0.7,true).speed(rep,setup),speed);
    assert.equal(replay(lift,1,false,true).speed(rep,setup),null);
    for(const change of [{heightCm:180},{loadKg:40},{fps:15},{bodyMps:null}])
      assert.equal(path.speed(rep,{...setup,...change}),null);
    for(const vel of [{view:0.2},{view:0.9,estimate:true},{view:0.9,viewOk:false}])
      assert.equal(path.speed({...rep,vel},setup),null);
  }
  assert.equal(createStackPath('curl'),null);
  assert.equal(stackRate(Array.from({length:30},(_,i)=>({y:1,width:1,t:i/30}))),null);
});

test('seated curl uses recorded travel only on full, timed lifts',()=>{
  const path=createStackPath('legCurl');
  assert.equal(path.speed(rep,setup),0.5);
  for(const change of [{result:'short'},{bottom:120},{vel:{view:1}},{vel:{view:1,T:0}}])
    assert.equal(path.speed({...rep,...change},setup),null);
});
