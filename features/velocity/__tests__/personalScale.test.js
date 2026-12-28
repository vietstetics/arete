import test from 'node:test';
import assert from 'node:assert/strict';
import {personalScale,usableScan,readBodyProfile} from '../services/personalScale.js';
import {metresPerUnit} from '../../standard/services/velocity.js';
const scan={method:'front-t-v1',heightCm:180,at:1,
  values:{upperArm:32,forearm:26,shoulders:40,thigh:44,shin:43,torso:52}};
test('only compatible anatomical measurements scale the recorded point',()=>{
  for(const [lift,length] of Object.entries({curl:.3572,triceps:.3572,press:.58,shoulderPress:.58,
    pulldown:.32,row:.58,fly:.2,lateralRaiseWrist:.58,lateralRaise:.32,
    legExtension:.43,legCurl:.43,hipThrust:.52,backExtension:.52,deadlift:.87,squat:1.39,bench:.58})){
    const p=personalScale(scan,180,lift,'joints');
    assert.equal(p.lengthM,length,lift);
    assert.equal(p.validated,false);
  }
  for(const [mode,lift] of [['palm','press'],['hand','triceps'],['joints','hipAdduction'],['joints','unknown']])
    assert.equal(personalScale(scan,180,lift,mode),null);
});
test('matching saved measurements never expire and incomplete profiles fail closed',()=>{
  assert(usableScan(scan,180));
  assert(!usableScan(scan,181));
  assert(!usableScan({...scan,method:'sample'},180));
  for(const shin of [NaN,undefined,.1,150,'43'])
    assert(!usableScan({...scan,values:{...scan.values,shin}},180));
  assert.deepEqual(readBodyProfile({getItem:()=>'{'}),{});
});
test('bench and squat pose rulers require valid image geometry even with a scan',()=>{
  const params={heightM:1.8,lengthM:.58,scale:90};
  assert(Number.isNaN(metresPerUnit('bench',params)));
  assert.equal(metresPerUnit('bench',{...params,armPx:180}),.29);
  assert.equal(metresPerUnit('squat',{...params,lengthM:1.39,standShoulderPx:90}),1.39);
  assert.equal(metresPerUnit('deadlift',{...params,lengthM:.87}),.87);
});
