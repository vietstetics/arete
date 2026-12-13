import test from 'node:test';
import assert from 'node:assert/strict';
import { plateLiftFor } from '../services/bar3d.js';
import { repQuality } from '../services/measurementQuality.js';
import { fits } from '../../../scripts/calibration-report.mjs';
import { LIFTS, viewScore, VIEW_MIN } from '../../standard/services/liftTrackers.js';
import { camera, runSet } from '../../../scripts/validation-360/sim.mjs';

test('one plate rise cannot supply speeds to two neighbouring pose reps', () => {
  const poses = [{ topT: 1 }, { topT: 3 }];
  const squat = [{ ok: true, tStart: 3.1, tEnd: 3.8 }];
  const deadlift = [{ ok: true, tStart: 0.3, tEnd: 1.1 }];
  assert.deepEqual(poses.map(p => plateLiftFor(p, poses, squat, false)), [undefined, squat[0]]);
  assert.deepEqual(poses.map(p => plateLiftFor(p, poses, deadlift, true)), [deadlift[0], undefined]);
  assert.equal(repQuality({ result: 'counted', mps: 0.5 }, { source: 'plate', phoneMoved: true }).class, 'rejected');
});

test('calibration fits keep measurement modes separate and omit synthetic and flagged pairs', () => {
  const sample = (id, lift, extra = {}) => ({ set: { id, exerciseId: 'dip', algorithm: { lift },
    rows: [{ detIdx: 0, status: 'valid', arete: 0.5, vitruve: 0.4 }], ...extra } });
  const groups = fits([sample(1, 'dip'), sample(2, 'dipShoulders'), sample(3, 'dip', { synthetic: true }),
    sample(4, 'dip', { detected: [{ viewOk: false }] }), sample(5, 'dip', { trackingProfile: { matches: false } })]);
  assert.deepEqual(groups.map(g => [g.mode, g.reps]), [['dip', 1], ['dipShoulders', 1]]);
});

test('foreshortening at steep camera angles cannot inflate the view score', () => {
  const f = { three: true, across2d: 1.52, acrossPerp: 1.52, up: [0, -0.5, Math.sqrt(0.75)] };
  assert.ok(viewScore(LIFTS.lateralRaise, f) < VIEW_MIN);
  assert.ok(viewScore(LIFTS.curl, { ...f, across2d: 0, acrossPerp: 0 }) < VIEW_MIN);
});

test('vertical trackers have a moving baseline from low, level and high cameras', () => {
  for (const lift of ['calfRaise', 'pullUpShoulders', 'dipShoulders']) {
    for (const pitch of [-15, 0, 25]) {
      const r = runSet(lift, camera(180, pitch), 7, { depth: 0 });
      assert.equal(r.counted, 5, lift + ' at ' + pitch);
      assert.equal(r.vel.filter(v => Number.isFinite(v) && v > 0).length, 5);
    }
  }
});
