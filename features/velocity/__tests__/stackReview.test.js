import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStackReview} from '../services/stackReview.js';
import {plateTextureStep} from '../services/vision/plate3d.js';
import {setQuality} from '../services/live/plateSession.js';
import {padCycles} from '../../../scripts/experiments/pad-cycles.mjs';

function pin(rise) {
  const frame=new Uint8Array(80*120).fill(35);
  for(let y=-4;y<=4;y++) for(let x=-8;x<=8;x++) {
    frame[(94-rise+y)*80+40+x]=Math.abs(y)<2?245:75;
  }
  return frame;
}
const config={w:80,h:120,x:40,y:94,metresPerPixel:.004,travelPx:75};
test('stack trace measures the selector and counts two return cycles',()=>{
  const tracker=createStackReview(config);
  for(let i=0;i<=150;i++) {
    const phase=Math.max(0,i%75-15)*Math.PI/30;
    tracker.push(pin(Math.round(30*(1-Math.cos(phase)))),i/30);
  }
  const {trace,reps}=tracker.finish();
  assert.equal(reps.length,2);
  assert.ok(Math.abs(trace[45].y-.24)<.004);
  assert.ok(Math.abs(reps[0].mcv-.24)<.03);
  assert.ok(Math.abs(reps[0].mcv-reps[1].mcv)<.001);
});
test('stack review requires a visible feature, physical scale and continuous frames',()=>{
  assert.throws(()=>createStackReview({...config,metresPerPixel:0}));
  const tracker=createStackReview(config);
  assert.throws(()=>tracker.push(new Uint8Array(80*120),0),/clearer/);
  tracker.push(pin(0),0);
  assert.throws(()=>tracker.push(pin(0),.1),/continuous/);
});
test('texture displacement bridges translation but refuses a blank image',()=>{
  const img=offset=>({w:100,h:100,data:Uint8Array.from({length:10000},(_,i)=>
    120+45*Math.sin((i%100)/4)+60*Math.cos((Math.floor(i/100)-offset)/4))});
  const e={cx:50,cy:50,a:30,b:17,phi:0};
  const guess={dx:0,dy:0};
  assert.deepEqual(plateTextureStep(img(0),img(-4),e,guess),{dx:0,dy:-4});
  assert.equal(plateTextureStep({...img(0),data:new Uint8Array(10000)},img(0),e,guess),null);
});
test('texture-only frames cannot certify plate speed even with a high median fit',()=>{
  const track=Array.from({length:30},(_,i)=>({t:i/30,ok:true,fit:.98}));
  const rec={frames:track.map(f=>({...f,c:[0,0,2]})),normal:[0,0,1]};
  assert.equal(setQuality(track,rec).clear,true);
  track[12].fit=0;
  assert.equal(setQuality(track,rec).clear,false);
});
test('pad timing ignores a static crop and reports consistent cycles',()=>{
  assert.deepEqual(padCycles(Array.from({length:120},()=>[100,60])),[]);
  const frames=Array.from({length:181},(_,i)=>[100+70*Math.cos(i*Math.PI/30),20]);
  const cycles=padCycles(frames);
  assert.equal(cycles.length,3);
  assert.ok(Math.abs(cycles[0].duration-cycles[1].duration)<.01);
});
