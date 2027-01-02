import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlateSession } from '../services/live/plateSession.js';
import { hfovFor } from '../services/live/lens.js';
import { liftTrajectory, makeScene, frameTimes } from '../demo/scene3d.js';
import { project } from '../services/vision/camera.js';
import { sample } from '../services/vision/image.js';
import { plateMotion } from '../prototype2/load.js';
import { createTracker } from '../prototype2/tracker.js';
import { profileForLift } from '../prototype2/profiles.js';
import { resultFor } from '../prototype2/record.js';

/** What frameGrabber does in the browser: a rectangle of the frame, scaled (area-averaged) to ow × oh. */
function grab(img, sx, sy, sw, sh, ow, oh) {
  const out = new Float32Array(ow * oh), kx = sw / ow, ky = sh / oh, nx = Math.max(1, Math.round(kx)), ny = Math.max(1, Math.round(ky));
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let s = 0, n = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = sample(img, sx + (x + (i + 0.5) / nx) * kx - 0.5, sy + (y + (j + 0.5) / ny) * ky - 0.5);
      if (Number.isFinite(v)) { s += v; n++; }
    }
    out[y * ow + x] = n ? s / n : 0;
  }
  return { w: ow, h: oh, data: out };
}

/** Run a filmed set through the live session exactly as the camera page does. */
function liveSet({ place, w = 640, h = 360, fps = 30, reps, upKnown = true, lens = '1x' }) {
  const traj = liftTrajectory({ reps, origin: [0, 1.45, 0], path: 0.03, lead: 1.2, tail: 0.5, pauseTop: 0.5 });
  const scene = makeScene({ w, h, hfovDeg: lens === '0.5x' ? 103 : 64, place, traj, exposure: 1 / 120, noise: 3 });
  const s = createPlateSession({ vw: w, vh: h, hfovDeg: hfovFor(lens) });
  if (upKnown) s.setUp(scene.up);
  const times = frameTimes({ duration: traj.duration, fps });
  for (const { t } of times) {
    const img = scene.render(t);
    if (s.state === 'searching') {
      // The pose says roughly where the bar is (here: within a tenth of the plate size of the truth).
      const c = scene.centreCam(t), p = project(scene.K, c), a = (scene.K.fx * 0.225) / c[2];
      s.detect(img, 1, { prior: { x: p.x + 0.1 * a, y: p.y - 0.1 * a } });
      continue;
    }
    const plan = s.roiPlan();
    s.track(grab(img, plan.sx, plan.sy, plan.sw, plan.sh, plan.ow, plan.oh), t);
  }
  return { traj, res: s.finish() };
}

test('a close 0.5× camera measures a fast and a slower lift with the wide plate geometry', () => {
  const { traj, res } = liveSet({ lens: '0.5x', place: { distance: 1.35 },
    reps: [{ T: 0.75, D: 0.5 }, { T: 1.3, D: 0.48 }] });
  assert.ok(res.ok && res.quality.ok, JSON.stringify(res.quality));
  assert.equal(res.metrics.reps.length, traj.reps.length);
  for (const [i, r] of res.metrics.reps.entries()) {
    assert.ok(r.ok);
    assert.ok(Math.abs(r.mcv - traj.reps[i].mcv) < 0.03, String(r.mcv));
    assert.ok(Math.abs(r.distance - traj.reps[i].D) < 0.01, String(r.distance));
  }
});

test('Prototype 2 measures each 0.5× plate rise live across portrait and landscape views', () => {
  const landscape = liftTrajectory({ reps: [{ T: 0.75, D: 0.5 }, { T: 1.3, D: 0.48 }],
    lead: 0.55, tail: 0.3, pauseTop: 0.4, ecc: 0.8 });
  const portrait = liftTrajectory({ reps: [{ T: 0.95, D: 0.485 }, { T: 1.2, D: 0.442 }],
    lead: 0.52, tail: 0.4, pauseTop: 0.45, ecc: 0.76 });
  for (const { portraitFov, sensors = true, ...place } of [
    { distance: 1.35 },
    { distance: 1.65, heightOffset: 0.52, aim: true },
    { distance: 1.2, yawDeg: 15, heightOffset: -0.4, rollDeg: -8, aim: true },
    { distance: 1.6, yawDeg: 24, heightOffset: 0.05, rollDeg: 3, aim: true, portraitFov: 99, sensors: false },
    { distance: 1.7, yawDeg: 42, heightOffset: 0.25, rollDeg: -2, aim: true, portraitFov: 103 },
  ]) {
    const traj = portraitFov ? portrait : landscape;
    // The simulator takes horizontal field of view, the tracker estimates long-side field of view.
    const scene = makeScene({ place, traj, ...(portraitFov ? { w: 360, h: 640, seed: 76, lens: { k1: -0.025 },
      hfovDeg: Math.atan(360 / 640 * Math.tan(portraitFov * Math.PI / 360)) * 360 / Math.PI }
      : { w: 480, h: 320, hfovDeg: 103 }) });
    const { w, h } = scene, up = sensors ? scene.up : null;
    const centre = scene.centreCam(0), p = project(scene.K, centre), radius = scene.K.fx * 0.225 / centre[2];
    let img;
    const target = plateMotion(w, h, { x: p.x, y: p.y - radius }, { x: p.x, y: p.y + radius },
      45, (...crop) => grab(img, ...crop), { lens: '0.5x', up });
    const tracker = createTracker({ profile: profileForLift('Barbell Squat'), heightCm: 167, up,
      equipment: true, pxPerM: target.pxPerM, measurePlate: target.measurePlate });
    const reported = [];
    for (const { t } of frameTimes({ duration: traj.duration, fps: 30 })) {
      img = scene.render(t);
      tracker.push({ t, width: w, height: h, marker: target.sample(t) });
      if (tracker.reps.length > reported.length) reported.push(t);
    }
    assert.equal(reported.length, 2, JSON.stringify(place));
    const record = resultFor({ tracker, profile: profileForLift('Barbell Squat'), heightCm: 167, up,
      source: 'plate', diameterCm: 45, lens: '0.5x', fps: 30, params: new URLSearchParams() });
    assert.equal(record.calibration.camera.hfovDeg, hfovFor('0.5x'));
    assert.equal(record.units, 'm/s');
    const expectedLoss = 100 * (1 - traj.reps[1].mcv / traj.reps[0].mcv);
    assert.ok(Math.abs(record.lossPct - expectedLoss) <= 5);
    for (const [i, r] of tracker.reps.entries()) {
      const truth = traj.reps[i];
      assert.ok(reported[i] < truth.tEnd + 0.5);
      assert.ok(Math.abs(r.speed - truth.mcv) < 0.03, String(r.speed));
      assert.ok(Math.abs(r.distance - truth.D) < 0.015, String(r.distance));
      assert.ok(Math.abs(record.reps[i].mcv - r.speed) < 0.001);
    }
  }
});

test('live session, side-on and angled, high and low: transducer-style numbers within LPT agreement of the truth', () => {
  const reps = [{ T: 0.75, D: 0.5 }, { T: 1.3, D: 0.48, dip: 0.4 }];
  for (const place of [{ distance: 2.5 }, { distance: 2.2, yawDeg: 38, heightOffset: 0.5, aim: true, rollDeg: 5 }, { distance: 2.0, yawDeg: -28, heightOffset: -0.6, aim: true, rollDeg: -4 }]) {
    const { traj, res } = liveSet({ place, reps });
    console.log(JSON.stringify(place), JSON.stringify(res.quality), res.metrics.reps.map((x) => x.ok ? `mcv ${x.mcv.toFixed(3)} pv ${x.pv.toFixed(3)} d ${x.distance.toFixed(3)}` : x.why).join(' | '), '| truth', traj.reps.map((r) => `mcv ${r.mcv.toFixed(3)} pv ${r.pv.toFixed(3)} D ${r.D}`).join(' | '));
    assert.ok(res.ok && res.quality.ok, `quality ${JSON.stringify(res.quality)}`);
    for (const tr of traj.reps) {
      const m = res.metrics.reps.find((x) => x.ok && x.tTop > tr.tStart && x.tBottom < tr.tEnd);
      assert.ok(m, `${JSON.stringify(place)}: rep missing`);
      const e = (a, b) => Math.abs(a - b);
      // LPT vs motion capture: ±0.03 m/s (GymAware LoA); distance within 2%.
      assert.ok(e(m.mcv, tr.mcv) < 0.03, `${JSON.stringify(place)}: MCV ${m.mcv.toFixed(3)} vs ${tr.mcv.toFixed(3)}`);
      assert.ok(e(m.pv, tr.pv) < 0.06, `${JSON.stringify(place)}: PV ${m.pv.toFixed(3)} vs ${tr.pv.toFixed(3)}`);
      assert.ok(e(m.distance, tr.D) / tr.D < 0.02, `${JSON.stringify(place)}: distance ${m.distance.toFixed(3)} vs ${tr.D}`);
    }
  }
});
