import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shaftReader, landmineReps } from '../services/landmine.js';

test('find the same lever inclination facing either way, reject a blank frame',()=>{
  for (const side of [-1,1]) {
    const pivot={x:320,y:280}, a=0.55;
    const read=shaftReader(640,360,pivot,{x:320+side*250,y:130});
    const frame=new Uint8Array(640*360);
    assert.equal(read(frame),null);
    for (let x=0;x<640;x++) {
      const y=Math.round(280-side*(x-320)*Math.tan(a));
      if (y>=3 && y<357) for (let j=-3;j<=3;j++) frame[(y+j)*640+x]=220;
    }
    assert.ok(Math.abs(read(frame).angle-a)<0.01);
  }
});

function trace(fps) {
  return Array.from({length:4*fps},(_,i)=>{
    const t=i/fps, phase=t%2;
    const fraction=Math.max(0,Math.min(1,(phase-0.4)*2,(1.6-phase)*2));
    return {t,angle:Math.asin(0.3+0.3*fraction)};
  });
}
test('count each upward phase once with irregular presentation times',()=>{
  for (const fps of [30,50,60]) {
    const samples=trace(fps).filter((_,i)=>i%7!==3);
    const reps=landmineReps(samples,2);
    assert.equal(reps.length,2);
    for (const rep of reps) {
      assert.ok(Math.abs(rep.rise-0.6)<0.025);
      assert.ok(Math.abs(rep.mean-rep.rise/(rep.end-rep.start))<1e-6);
    }
    assert.ok(landmineReps(samples,1)[0].mean<reps[0].mean);
  }
});
test('ignore a partial movement, a long dropout and an eccentric alone',()=>{
  const samples=trace(50).filter(p=>p.t<2);
  assert.deepEqual(landmineReps(samples.filter(p=>p.t<0.53 || p.t>0.8),2),[]);
  assert.deepEqual(landmineReps(samples.filter(p=>p.t>1),2),[]);
  assert.deepEqual(landmineReps(samples.map(p=>({...p,angle:p.angle/5})),2),[]);
});
