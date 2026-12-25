import test from 'node:test';
import assert from 'node:assert/strict';
import { markerPosition, cordProfile } from './hip-thrust-cord.mjs';

test('the status LED and isolated pixels cannot replace the moving marker',()=>{
  const peg={x:200,y:500}, setup={offset:[20,100],maskY:1630};
  const led=Array(25).fill([620,1640,150]);
  assert.equal(markerPosition(led,peg,setup),null);
  const points=[...led,...Array(12).fill([620,1600,30]),[650,1600,20]];
  assert.deepEqual(markerPosition(points,peg,setup),[620,1600]);
});

function stroke(angle,scale) {
  return Array.from({length:61},(_,i)=>{
    const length=scale*(50+100*Math.sin(Math.PI*i/60)**2);
    return [700+length*Math.sin(angle),1700-length*Math.cos(angle)];
  });
}

test('cord extension is independent of in-plane rotation and image scale',()=>{
  const read=(angle,scale)=>cordProfile(stroke(angle,scale),[700,1700],50*scale)(0,30);
  const a=read(0,1), b=read(0.7,1.5);
  assert.ok(Math.abs(a.rate-b.rate)<1e-8);
  assert.ok(a.t0>0 && a.t0<0.2 && Math.abs(a.t1-1)<0.03);
  assert.equal(a.interpolated,0);
});

test('report short marker gaps and reject unbounded gaps or missing turns',()=>{
  const points=stroke(0.3,1);
  points[12]=null;
  assert.equal(cordProfile(points,[700,1700],50)(0,30).interpolated,1);
  assert.throws(()=>cordProfile(points.slice(0,24),[700,1700],50)(0,20),/Incomplete/);
  assert.throws(()=>cordProfile(points.slice(12),[700,1700],50),/Lost/);
  assert.throws(()=>cordProfile(points.fill(null,12,18),[700,1700],50),/Lost/);
});
