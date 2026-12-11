// The barbell plate filmed from anywhere round the lifter: the plate's exact outline per frame (as
// features/velocity/__tests__/plate3d.test.js makes it), with rim-fit noise, the live page's assumed lens
// (63° against a true 66°) and 1° of gravity-sensor error, through the live path's reconstruction
// (reconstruct3D), quality gate (setQuality) and rep metrics (barMetrics). Software evidence only: no pixels,
// no rim finding, and nothing hides the plate (in a real gym the lifter's body and the rack can).
import { intrinsicsFromFov, placeCamera, toCamera, dirToCamera, rotation, matVec, unit } from '../../features/velocity/services/vision/camera.js';
import { circleEllipse } from '../../features/velocity/services/vision/circle3d.js';
import { reconstruct3D, heightsFromTrack } from '../../features/velocity/services/vision/plate3d.js';
import { setQuality, videoIntrinsics } from '../../features/velocity/services/live/plateSession.js';
import { barMetrics } from '../../features/velocity/services/bar3d.js';
import { liftTrajectory } from '../../features/velocity/demo/scene3d.js';
import { rng } from '../../features/velocity/demo/synth.js';

const R = 0.225;
export const PLATE_REPS = [{ T: 0.6, D: 0.5 }, { T: 0.8, D: 0.5 }, { T: 1.0, D: 0.48 }, { T: 1.3, D: 0.47, dip: 0.4 }, { T: 1.6, D: 0.46 }];

/** Lifter-relative yaw (0 = facing the phone, 90 = their left side) → degrees off the nearer plate's face. */
export function plateOffAxis(yaw) {
  let d = ((((yaw - 90) % 360) + 540) % 360) - 180; // -180..180 from the left plate's face
  if (d > 90) d -= 180; else if (d < -90) d += 180; // the right plate faces the other way
  return d;
}

/**
 * One set of PLATE_REPS from a phone at lifter yaw/pitch/dist. Returns per-rep { truth (m/s), mcv, err } for
 * reps found, the reps missed, and the live gate's verdict (ok: the page would show numbers, not estimates).
 */
export function plateSet({ yaw, pitch = 0, dist = 2.6, seed = 1, fps = 30, landscape = true }) {
  const off = plateOffAxis(yaw);
  const r = rng(seed);
  const traj = liftTrajectory({ reps: PLATE_REPS, origin: [0, 1.4, 0], path: 0.04, drift: 0.02 });
  const [vw, vh] = landscape ? [1280, 720] : [720, 1280];
  const Ktrue = intrinsicsFromFov(vw, vh, 66), Klive = videoIntrinsics(vw, vh);
  const heightOffset = dist * Math.tan((pitch * Math.PI) / 180);
  const pose = placeCamera({ distance: dist, yawDeg: off, heightOffset, aim: true, rollDeg: 0, target: [0, 1.4 - 0.25, 0] });
  const n = dirToCamera(pose, [1, 0, 0]), up = dirToCamera(pose, [0, 1, 0]);
  const track = [];
  for (let t = 0; t < traj.duration; t += 1 / fps) {
    const e = Math.abs(off) >= 89.9 ? null : circleEllipse(Ktrue, toCamera(pose, traj.pos(t)), n, R);
    // A real rim fit's typical noise: ±0.15 px on the axes (scaled as the plate tests do).
    track.push(e ? { t, ok: true, fit: 0.95, e: { ...e, a: e.a + 0.15 * (r() * 2 - 1) * 1.7, b: e.b + 0.15 * (r() * 2 - 1) * 1.7 } } : { t, ok: false });
  }
  const upNoisy = unit(matVec(rotation([1, 0.3, 0.2], (1 * Math.PI) / 180), up));
  const rec = reconstruct3D(track, Klive, { up: upNoisy });
  const q = setQuality(track, { ...rec, upFrom: rec.upFrom || 'sensors' });
  const m = rec.normal ? barMetrics(heightsFromTrack(rec.frames, rec.up)) : { reps: [] };
  const reps = [], used = new Set();
  traj.reps.forEach((tr, i) => {
    const j = m.reps.findIndex((x, k) => !used.has(k) && x.tTop > tr.tStart && x.tBottom < tr.tEnd);
    if (j < 0) { reps.push({ truth: tr.mcv, mcv: null, err: null, ok: false, i }); return; }
    used.add(j);
    const x = m.reps[j];
    reps.push({ truth: tr.mcv, mcv: x.ok ? x.mcv : null, err: x.ok ? x.mcv - tr.mcv : null, ok: !!x.ok, why: x.ok ? '' : x.why || 'not measured', i });
  });
  return { offAxis: off, gateOk: !!q.ok, offAxisSeen: q.offAxisDeg, lost: q.lost, found: used.size, truthReps: traj.reps.length, extra: m.reps.length - used.size, reps };
}
