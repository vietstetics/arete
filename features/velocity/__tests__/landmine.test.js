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

test('a thin, low-contrast bar keeps its vertical speed when its image halves in size',()=>{
  const w=600,h=400,pivot={x:50,y:360},frame=new Uint8Array(w*h);
  const speeds=[];
  for (const length of [440,220]) {
    const tip={x:50+length*Math.cos(0.55),y:360-length*Math.sin(0.55)};
    const read=shaftReader(w,h,pivot,tip),samples=[];
    for (let i=0;i<60;i++) {
      const t=i/30,phase=Math.max(0,Math.min(2,(t-0.4)/0.6));
      const angle=Math.asin(0.3+0.15*(1-Math.cos(Math.PI*phase)));
      frame.fill(128);
      // Render a 28 mm shaft with subpixel coverage across its edges.
      for (let x=0;x<length*Math.cos(angle);x++) {
        const y=pivot.y-x*Math.tan(angle);
        for (let j=Math.round(y)-5;j<=Math.round(y)+5;j++) {
          const distance=Math.abs(j-y)*Math.cos(angle);
          frame[j*w+pivot.x+x]+=32*Math.max(0,Math.min(1,length*0.014/2.2+0.5-distance));
        }
      }
      const line=read(frame);
      assert.ok(line && Math.abs(line.angle-angle)<0.005);
      samples.push({t,angle:line.angle});
    }
    const reps=landmineReps(samples,2);
    assert.equal(reps.length,1);
    speeds.push(reps[0].mean);
  }
  assert.ok(Math.abs(speeds[0]-speeds[1])<0.01);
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
