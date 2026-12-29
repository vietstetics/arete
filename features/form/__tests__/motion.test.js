import {test} from 'node:test';
import assert from 'node:assert/strict';
import {separationTracker,sideLock,motionCycles} from '../motion.js';

test('body motion counts full returns, ignores partials and never bridges missing frames',()=>{
  const c=motionCycles();
  let i=0;
  const point=d=>c.sample({d,t:i++/30});
  function stroke(n,range=.3){
    for(let j=1;j<=n;j++)point(.6-range*j/n);
    for(let j=1;j<=n;j++)point(.6-range*(1-j/n));
  }
  for(let j=0;j<20;j++)point(.6);
  assert.ok(c.ready());
  stroke(15);
  assert.equal(c.summary().lossPct,null);
  stroke(15,.1);
  stroke(30);
  assert.equal(c.summary().reps.length,2);
  assert.ok(Math.abs(c.summary().lossPct-50)<5);
  point(.45);
  c.sample(null);
  point(.6);
  assert.equal(c.summary().reps.length,2);
  assert.equal(c.ready(),false);
});

test('the clearest side locks even if visibility reverses',()=>{
  const choose=sideLock([0,1],[2,3]);
  const visible={x:.5,y:.5,visibility:.98},hidden={...visible,visibility:.2};
  for(let i=0;i<5;i++)assert.equal(choose([hidden,visible,visible,visible]),null);
  assert.equal(choose([hidden,visible,visible,visible]),1);
  assert.equal(choose([visible,visible,hidden,hidden]),1);
});

test('rotating and moving the camera leaves 3D separation speed unchanged',()=>{
  const track=separationTracker();
  const image=Array(2).fill({x:.5,y:.4,visibility:1});
  for(let i=0;i<60;i++){
    const t=i/30,d=.25+.2*t;
    const world=[{x:t,y:2,z:-1},{x:t+d*Math.sin(i),y:2+d*Math.cos(i),z:-1}];
    const speed=track(world,image,[0,1],t);
    if(i>=5) assert.ok(Math.abs(speed-.2)<1e-8);
  }
});
test('a lost joint, discontinuity or cropped point clears the speed window',()=>{
  const track=separationTracker(), image=Array(2).fill({x:.5,y:.4,visibility:1});
  const world=[{x:0,y:0,z:0},{x:0,y:1,z:0}];
  const read=(t,points=image)=>track(world,points,[0,1],t);
  for(let i=0;i<=6;i++)read(i/30);
  assert.equal(read(.24),0);
  assert.equal(read(.5),null);
  assert.equal(read(.54),null);
  for(let i=0;i<=6;i++)read(.58+i/30);
  assert.equal(read(.81,[image[0],{...image[0],x:1.2}]),null);
  assert.equal(read(.85),null);
  assert.equal(read(.89,null),null);
});
