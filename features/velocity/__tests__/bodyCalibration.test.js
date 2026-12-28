import test from 'node:test';
import assert from 'node:assert/strict';
import {frontCue,sideCheck,createSideHold,turnCue} from '../services/bodyCalibration.js';
import {measureFrame,createHold,segmentLengths,headLength} from '../services/bodyCalibration.js';

function pose(){
  const p=[];
  p[0]={x:.5,y:.14,visibility:1};
  for(const s of [0,1]){
    for(const [i,x,y] of [[11,.09,.23],[13,.24,.23],[15,.37,.23],[19,.44,.23],[23,.07,.5],[25,.06,.7],[27,.06,.9],[29,.06,.93]])
      p[i+s]={x:.5+(1-2*s)*x,y,visibility:1};
  }
  return p;
}
const mask={width:100,height:100,getAsFloat32Array:()=>new Float32Array(10000).fill(1,500,9600)};
const read=p=>measureFrame([p],mask,1000,1000,180);
test('live coach distinguishes framing, arm position, turning, and inaccurate side proportions',()=>{
  const p=pose(),v=read(p).values,check=()=>sideCheck([p],1000,1000,v);
  assert.equal(check().hint,turnCue);
  p[15].y=.6;
  assert.match(frontCue([p],'retry'),/Raise/);
  for(const point of p)if(point)point.x-=.1;
  assert.match(frontCue([p],'retry'),/left/);
  for(const point of p)if(point)point.x=.5;
  p[0].x=.43;
  p[15].y=p[16].y=.54;
  assert.equal(check().side,-1);
  p[0].x=.57;
  assert.equal(check().side,1);
  p[25].y=.76;
  assert.ok(check().hint);
});
test('side hold resets on turning back, motion or losing the person',()=>{
  const hold=createSideHold(),sample={side:1,span:500,x:300};
  for(let i=0;i<5;i++)assert.ok(hold(sample,i*180).progress<1);
  assert.equal(hold({...sample,x:350},900).progress,0);
  assert.equal(hold({...sample,side:-1},1080).progress,0);
  assert.equal(hold({hint:turnCue},1260).progress,0);
  for(let i=0;i<5;i++)assert.ok(hold(sample,1440+i*180).progress<1);
  assert.equal(hold(sample,2340).progress,1);
});
test('old scans and clipped fingers preserve wrist and leg lengths without guessing L1 or L3',()=>{
  assert.equal(read(pose()).values.hand,undefined);
  const values={upperArm:30,forearm:26,torso:54,thigh:40,shin:40};
  assert.deepEqual(segmentLengths(values),{L1:null,L2:30,L3:null,L4:56,L5:54,L6:40,L7:40,L8:80});
  assert.equal(segmentLengths({...values,hand:18}).L3,44);
});
test('hand length requires two visible ends and a stable hold',()=>{
  const data=mask.getAsFloat32Array();
  for(let y=19;y<27;y++)data.fill(0,y*100,y*100+4);
  const capture=()=>measureFrame([pose()],{...mask,getAsFloat32Array:()=>data},1000,1000,180);
  assert.equal(capture().values.hand,undefined);
  for(let y=19;y<27;y++)data.fill(0,y*100+96,y*100+100);
  const sample=capture(),hold=createHold(),unstable=createHold();
  for(let i=0;i<7;i++){
    hold(sample,i*150);
    unstable(i%2?sample:read(pose()),i*150);
  }
  assert.equal(hold(sample,1050).values.hand,18);
  assert.equal(unstable(sample,1050).values.hand,undefined);
});
test('chin must match the same nose and be above the shoulders',()=>{
  const {headBox}=read(pose()),face={1:{x:.5,y:.5},152:{x:.5,y:.65}};
  assert.equal(headLength(headBox,face,180),25.6);
  assert.equal(headLength(headBox,undefined,180),null);
  assert.equal(headLength(headBox,{...face,1:{x:.1,y:.5}},180),null);
  assert.equal(headLength({...headBox,shoulderY:175},face,180),null);
});
test('rejects arms angled towards the camera and ignores isolated mask noise',()=>{
  const world=pose().map(p=>({...p,z:0}));
  const noisy={...mask,getAsFloat32Array:()=>mask.getAsFloat32Array().fill(1,0,100)};
  assert.deepEqual(measureFrame([pose()],noisy,1000,1000,180,world).values,read(pose()).values);
  world[15].z=0.18;
  world[16].z=0.18;
  assert.ok(measureFrame([pose()],mask,1000,1000,180,world).hint);
});
test('T-pose segments use the standing mask scale and average both sides',()=>{
  const {values}=read(pose());
  assert.equal(Math.round(values.upperArm),30);
  assert.equal(Math.round(values.forearm),26);
  assert.equal(Math.round(values.shoulders),36);
  assert.equal(Math.round(values.shin),40);
});
test('rejects missing mask, bystanders, clipping, low visibility and bent arms',()=>{
  assert.ok(measureFrame([pose(),pose()],mask,1000,1000,180).hint);
  assert.ok(measureFrame([pose()],null,1000,1000,180).hint);
  for(const change of [{x:1},{visibility:.2},{y:.38},{x:.54}]){
    const p=pose();
    Object.assign(p[15],change);
    assert.ok(read(p).hint);
  }
});
test('capture needs eight steady frames over a second and resets on movement or interruption',()=>{
  const hold=createHold(),sample=read(pose());
  for(let i=0;i<7;i++)assert.ok(!hold(sample,i*160).values);
  assert.equal(hold({hint:'lost'},980).progress,0);
  assert.equal(hold(sample,1100).progress,0);
  assert.equal(hold({...sample,values:{...sample.values,upperArm:40}},1300).progress,0);
  assert.equal(hold(sample,1500).progress,0);
  assert.equal(hold(sample,2400).progress,0);
  for(let i=1;i<7;i++)assert.ok(!hold(sample,2400+i*160).values);
  assert.equal(hold(sample,3520).values.upperArm,30);
});
