import test from 'node:test';
import assert from 'node:assert/strict';
import {measureFrame,createHold} from '../services/bodyCalibration.js';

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
