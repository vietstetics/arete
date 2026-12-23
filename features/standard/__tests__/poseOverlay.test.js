import test from 'node:test';
import assert from 'node:assert/strict';
import { poseAngle } from '../services/poseOverlay.js';
import { DEMO_RANGE, demoLiftPose } from '../services/liftDemo.js';
import { LIFTS } from '../services/liftTrackers.js';

test('joint angle uses image pixels and stays constant across aspect ratios and mirroring', () => {
  for (const [width,height] of [[720,1280],[1280,720]]) {
    for (const sign of [-1,1]) {
      for (const degrees of [15,45,90,130,175,180]) {
        const radians = degrees * Math.PI / 180;
        const pose = [];
        const point = (x,y) => ({ x: 0.5 + sign*x/width, y: 0.5 + y/height, visibility: 1 });
        pose[11] = point(100,0);
        pose[13] = point(0,0);
        pose[15] = point(110*Math.cos(radians),110*Math.sin(radians));
        const result = poseAngle('curl', pose, null, 'L', width, height);
        assert.ok(Math.abs(result.degrees - degrees) < 1e-5);
      }
    }
  }
});

test('a hidden, clipped or collapsed working arm cannot supply an angle from the opposite arm', () => {
  const { pose } = demoLiftPose('curl', 90);
  const read = () => poseAngle('curl', pose, null, 'L', 1280, 720);
  assert.equal(Math.round(read().degrees), 90);
  pose[15].visibility = 0.2;
  assert.equal(read(), null);
  pose[15] = { ...pose[13] };
  assert.equal(read(), null);
  pose[15].x = -0.2;
  assert.equal(read(), null);
});

test('spread requires both visible limbs and the matching 3D pose', () => {
  const pose = Array.from({length: 33}, () => ({x:0.5,y:0.5,visibility:1}));
  const world = Array.from({length: 33}, () => ({x:0,y:0,z:0}));
  world[13].x = 0.3;
  world[14].z = 0.3;
  assert.equal(poseAngle('fly', pose, world).degrees, 90);
  assert.equal(poseAngle('fly', pose, null), null);
  pose[14].visibility = 0;
  assert.equal(poseAngle('fly', pose, world), null);
});

test('each body tracker has a changing angle across the demo movement', () => {
  for (const [lift, range] of Object.entries(DEMO_RANGE)) {
    const values = range.map(value => {
      const {pose,world} = demoLiftPose(lift,value,{front:LIFTS[lift].plane==='frontal'});
      const fitted = pose.map(p => ({ ...p, x: 0.5 + (p.x-0.5)*0.64, y: 0.4 + p.y*0.64 }));
      return poseAngle(lift,fitted,world,'L',1280,720)?.degrees;
    });
    assert.ok(values.every(v => v >= 0 && v <= 180), lift);
    assert.ok(Math.abs(values[0]-values[1]) > 1, lift);
  }
});
