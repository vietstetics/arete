import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flyVbtSpeed, createFlyPath } from '../services/pecDeck.js';

const setup = { result: 'counted', loadKg: 30, view: 0.95 };
test('projected fly rate is resolution independent and falls back on occlusion',()=>{
  const measure=(scale,drop)=>{
    const path=createFlyPath();
    for (let i=0;i<=40;i++) {
      const lm=[];
      const point=x=>({x,y:0.4,visibility:1});
      const gap=0.35-0.25*Math.min(1,Math.max(0,(i-5)/30));
      lm[11]=point(0.4); lm[12]=point(0.6);
      lm[15]=point(0.5-gap); lm[16]=point(0.5+gap);
      if (drop && i>12 && i<23) lm[15].visibility=0;
      path.push(i/50,lm,640*scale,360*scale);
    }
    return path.rate({startT:0.1,topT:0.7});
  };
  const rate=measure(1,false);
  assert.ok(rate>2 && rate<2.2);
  assert.equal(measure(2,false),rate);
  assert.equal(measure(1,true),null);
  assert.equal(flyVbtSpeed(4,{...setup,projectedRate:2}),0.253);
  assert.equal(flyVbtSpeed(4,{...setup,projectedRate:null}),0.3);
});
test('PDF-1214 estimates use wrist separation rate in shoulder widths per second', () => {
  assert.equal(flyVbtSpeed(4, setup), 0.300);
  assert.equal(flyVbtSpeed(3.85, setup), 0.289);
});
test('skip other loads, incomplete reps, bad views and unreliable tracks', () => {
  for (const change of [{ loadKg: 35 }, { loadKg: null }, { result: 'short' }, { result: 'unclear' },
    { estimate: true }, { view: null }, { view: 0.6 }]) {
    assert.equal(flyVbtSpeed(4, { ...setup, ...change }), null);
  }
  for (const rate of [null, 0, -1, Infinity, NaN]) assert.equal(flyVbtSpeed(rate, setup), null);
});
