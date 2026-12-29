// The made-up lifter filmed from anywhere: the core of scripts/velocity-angles.mjs, shared with the 360°
// validation runner (scripts/validation-360/run.mjs). Every set goes through the camera page's own lift path
// (liftSession.js). Made-up bodies and a model of the pose model's errors: software evidence only, never
// what the pose model does on real video.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(join(root, p)).href);
export const { LIFTS, VIEW_MIN } = await imp('features/standard/services/liftTrackers.js');
const { demoLiftPose, DEMO_RANGE } = await imp('features/standard/services/liftDemo.js');
const { createLiftSession } = await imp('features/standard/services/liftSession.js');
const { repConcentric } = await imp('features/standard/services/velocity.js');
const { liftFeatures } = await imp('features/standard/services/liftFeatures.js');

export const HEIGHT = 1.75;
const VFOV = 65 * Math.PI / 180, FPX = 1920 / 2 / Math.tan(VFOV / 2); // the lens: the same focal length turned either way
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
export function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const gauss = (r) => { let u = 0; for (let i = 0; i < 6; i++) u += r(); return u - 3; };
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

// The whole lifter tilted about the hips (the same movement, done inclined, lying on the back or front, leaning).
export const BODIES = { upright: 0, leanBack: -20, incline: -45, lying: -90, leanFwd: 30, bentOver: 60, prone: 90 };
// About the hips' left–right axis (z), forwards positive (the demo lifter faces +x, y down).
const tilt = (q, a) => [q[0] * Math.cos(a) - q[1] * Math.sin(a), q[0] * Math.sin(a) + q[1] * Math.cos(a), q[2]];

// The demo lifter's frame: faces +x, y down, their left +z, hips at the origin. A phone `yaw` degrees
// round from straight in front (90 = their left side, 180 = behind), `pitch` degrees above (+) or below
// the middle of the body, `dist` metres away, aimed at the middle of the body.
export function camera(yaw, pitch, dist = 2.6, tiltA = 0) {
  const T = tilt([0, -0.25, 0], tiltA), y = yaw * Math.PI / 180, p = pitch * Math.PI / 180; // aimed at the middle of the body
  const C = [T[0] + dist * Math.cos(p) * Math.cos(y), T[1] - dist * Math.sin(p), T[2] + dist * Math.cos(p) * Math.sin(y)];
  const f = norm(sub(T, C)), right = norm(cross(f, [0, 1, 0])); // y is down: f × down = the picture's right
  const down = cross(right, f).map((v) => -v);
  return { C, f, right, down: dot(down, [0, 1, 0]) > 0 ? down : down.map((v) => -v) };
}

// What hides a joint from the phone: the torso (an elliptic cylinder from hips to shoulders) and the other
// side's limbs (capsules). The joint's own limb doesn't hide it.
const LIMBS = { L: [[11, 13, 0.045], [13, 15, 0.04], [23, 25, 0.075], [25, 27, 0.055]], R: [[12, 14, 0.045], [14, 16, 0.04], [24, 26, 0.075], [26, 28, 0.055]] };
const SIDE = (i) => (i >= 11 && i % 2 === 1 ? 'L' : i >= 11 ? 'R' : null);
function segDist(q, a, b) { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(q, a), ab) / dot(ab, ab))); return Math.hypot(...sub(q, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t])); }
function hidden(P, i, C) {
  const q = P[i], side = SIDE(i), other = side === 'L' ? 'R' : side === 'R' ? 'L' : null;
  const top = Math.min(P[11][1], P[12][1]), bottom = Math.max(P[23][1], P[24][1]);
  // The torso around the line between the shoulders and hips (it leans in some lifts).
  const sm = [(P[11][0] + P[12][0]) / 2, (P[11][1] + P[12][1]) / 2], hm = [(P[23][0] + P[24][0]) / 2, (P[23][1] + P[24][1]) / 2];
  const d = sub(C, q), L = Math.hypot(...d);
  for (let s = 0.07; s < Math.min(L, 1.4); s += 0.02) {
    const x = [q[0] + (d[0] * s) / L, q[1] + (d[1] * s) / L, q[2] + (d[2] * s) / L];
    if (x[1] >= top && x[1] <= bottom) {
      const k = (x[1] - sm[1]) / (hm[1] - sm[1] || 1), cx = sm[0] + (hm[0] - sm[0]) * k;
      if (((x[0] - cx) / 0.12) ** 2 + (x[2] / 0.18) ** 2 < 1) return true;
    }
    if (other) for (const [a, b, r] of LIMBS[other]) if (segDist(x, P[a], P[b]) < r) return true;
  }
  return false;
}

// The far shoulder and hip are still placed well and scored as seen when the body hides them (the torso is
// one rigid piece): real side-on clips never score them under 0.3.
const TORSO = new Set([11, 12, 23, 24]);
// A mirrored picture (front camera, or a phone that flips): left and right swap in the picture and the model.
const MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
function view(lift, value, cam, r, depth, tiltA, vw, vh) {
  const { world } = demoLiftPose(lift, value, {});
  const B = world.map((q) => [q.x, q.y, q.z]); // the body upright (what hides what is worked out here)
  // The demo poses pull-ups and calf raises in the picture only: their rise goes into the 3D body too.
  const flat = demoLiftPose(lift, value, { vw: 1, vh: 1 }).pose, flat0 = demoLiftPose(lift, DEMO_RANGE[lift][0], { vw: 1, vh: 1 }).pose;
  // The world pose already bends the elbows to keep the grip fixed.
  // Translate the entire skeleton by the hip shift once. Adding each
  // joint's projected delta a second time moves the bar with the lifter.
  if (['pullUp', 'pullUpShoulders', 'dipShoulders'].includes(lift)) {
    const dy = (flat[23].y - flat0[23].y) / 0.42;
    for (const joint of B) joint[1] += dy;
  } else if (lift === 'calfRaise') {
    for (let i = 0; i < 33; i++) B[i][1] += (flat[i].y - flat0[i].y) / 0.42;
  }
  const P = tiltA ? B.map((q) => tilt(q, tiltA)) : B; // the body as placed (hips at the origin, so it turns about them)
  const Cb = tiltA ? tilt(cam.C, -tiltA) : cam.C; // the phone, seen from the upright body
  const hip = [(P[23][0] + P[24][0]) / 2, (P[23][1] + P[24][1]) / 2, (P[23][2] + P[24][2]) / 2];
  const pose = [], w = [];
  for (let i = 0; i < 33; i++) {
    const rel = sub(P[i], cam.C), X = dot(rel, cam.right), Y = dot(rel, cam.down), Z = dot(rel, cam.f);
    const h = sub(P[i], hip);
    let wx = dot(h, cam.right), wy = dot(h, cam.down), wz = dot(h, cam.f);
    // The picture jitters too (real clips: about 0.8 cm at the body, both ways).
    const jx = depth ? (gauss(r) * 0.008 * FPX) / Z / vw : 0, jy = depth ? (gauss(r) * 0.008 * FPX) / Z / vh : 0;
    if (depth) { wz = wz * depth + gauss(r) * 0.02; wx += gauss(r) * 0.007; wy += gauss(r) * 0.007; }
    pose.push({ x: 0.5 + (FPX * X) / Z / vw + jx, y: 0.5 + (FPX * Y) / Z / vh + jy, z: wz, visibility: hidden(B, i, Cb) ? (TORSO.has(i) ? 0.6 : 0.15) : 0.95 });
    w.push({ x: wx, y: wy, z: wz });
  }
  // The hand model's hands: a hand-sized shape at each wrist the phone sees, facing it (wrist 0, then the
  // knuckles 5, 9, 13, 17 about 8 cm off). Only its size in the picture is used (presses and rows from in front).
  const hands = [];
  for (const j of [15, 16]) {
    if (pose[j].visibility < 0.5) continue; // (P: the body as placed)
    const at = (dx, dy) => { const q = [P[j][0] + cam.right[0] * dx + cam.down[0] * dy, P[j][1] + cam.right[1] * dx + cam.down[1] * dy, P[j][2] + cam.right[2] * dx + cam.down[2] * dy];
      const rel = sub(q, cam.C), Z = dot(rel, cam.f); return { x: 0.5 + (FPX * dot(rel, cam.right)) / Z / vw, y: 0.5 + (FPX * dot(rel, cam.down)) / Z / vh }; };
    const h = Array.from({ length: 21 }, () => at(0, 0));
    h[5] = at(-0.03, -0.08); h[9] = at(-0.01, -0.085); h[13] = at(0.01, -0.08); h[17] = at(0.03, -0.07);
    hands.push(h);
  }
  return { pose, world: w, hands };
}

const mirrored = ({ pose, world, hands }) => ({
  pose: MIRROR.map((j) => ({ ...pose[j], x: 1 - pose[j].x })),
  world: MIRROR.map((j) => ({ ...world[j], x: -world[j].x })),
  hands: hands.map((h) => h.map((q) => ({ ...q, x: 1 - q.x }))).reverse(),
});

// The landmark each lift's speed is read at (LIFTS[*].end) → pose indices [left, right].
export const TARGET = { wrist: [15, 16], elbow: [13, 14], shoulder: [11, 12], shoulders: [11, 12], hips: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30] };
export const targetOf = (lift) => TARGET[LIFTS[lift].end] || null;

/**
 * One made-up set of 5 reps (1.0 s up, 0.25 s hold, 1.3 s down, 0.7 s rest) filmed from `cam`.
 * opts: depth (pose-model depth squeeze, 0 = perfect 3D), tilt (radians), fps, landscape, mirror, drop
 * (share of frames lost at random). With the defaults it is exactly the set velocity-angles.mjs has always run.
 * Returns the summary velocity-angles prints plus, per rep, what the 360° runner scores.
 */
export function runSet(lift, cam, seed, { depth = 0, tilt: tiltA = 0, fps = 30, landscape = false, mirror = false, drop = 0 } = {}) {
  const vw = landscape ? 1920 : 1080, vh = landscape ? 1080 : 1920;
  const r = rng(seed), lose = drop ? rng(seed ^ 0x9e3779b9) : null, [a, b] = DEMO_RANGE[lift];
  const segs = []; let T = 1.5;
  for (let i = 0; i < 5; i++) { segs.push({ t0: T, t1: T + 1.0, from: a, to: b }); T += 1.0 + 0.25; segs.push({ t0: T, t1: T + 1.3, from: b, to: a }); T += 1.3 + 0.7; }
  const s = createLiftSession(lift), vel = [], agree = [], views = [];
  // The same lift read from the picture alone (2D), for each side: where the limb moves across the picture
  // the two agree; where it moves towards or away from the phone they don't.
  const def = LIFTS[lift], flat = { L: [], R: [], null: [] };
  const tgt = targetOf(lift), seen = []; // per frame: the target landmark seen on [left, right] (as the picture shows them)
  for (let t = 0; t < T + 1.2; t += 1 / fps) {
    const g = segs.find((x) => t >= x.t0 && t < x.t1), prev = segs.filter((x) => x.t1 <= t).pop();
    const v = g ? ease(g.from, g.to, (t - g.t0) / (g.t1 - g.t0)) : prev ? prev.to : a;
    if (lose && lose() < drop) continue;
    let fr = view(lift, v, cam, r, depth, tiltA, vw, vh);
    if (mirror) fr = mirrored(fr);
    const { pose, world, hands } = fr;
    s.push(t, [pose], [world], vw, vh, hands);
    if (tgt) seen.push({ t, L: pose[tgt[0]].visibility >= 0.5, R: pose[tgt[1]].visibility >= 0.5 });
    const f2 = liftFeatures(pose, null, { vw, vh });
    for (const sd of def.both === 'pair' ? [null] : ['L', 'R']) {
      const val = f2 ? (def.travel ? def.travel(f2) : def.value(f2, sd)) : NaN;
      flat[sd].push({ t, y: Number.isFinite(val) ? (def.travel ? val : -val * def.per) : NaN });
    }
  }
  const unit = s.tracker ? s.tracker.unit : LIFTS[lift].unit;
  const reps = [];
  for (const rep of s.reps.filter((x) => x.result === 'counted')) {
    const cv = repConcentric(s.traceOf(rep), rep, s.reps);
    if (cv) vel.push(cv.mv * unit * HEIGHT);
    const c2 = repConcentric(flat[rep.side ?? null] || flat.null, rep, s.reps);
    if (cv && c2) agree.push(c2.mv / cv.mv);
    const vq = s.viewCheck(rep, cv); if (vq.score != null) views.push(vq.score);
    // The truth rep it belongs to: its top inside that rep's up..down window ±0.3 s (as stress-reps.mjs).
    const k = segs.findIndex((x, i) => i % 2 === 0 && rep.topT >= x.t0 - 0.3 && rep.topT <= segs[i + 1].t1 + 0.3);
    const inRep = seen.filter((x) => x.t >= rep.startT && x.t <= rep.topT);
    const sides = rep.side === 'L' ? ['L'] : rep.side === 'R' ? ['R'] : ['L', 'R'];
    reps.push({ truth: k < 0 ? null : k / 2, side: rep.side ?? null, startT: rep.startT, topT: rep.topT, mv: cv ? cv.mv * unit * HEIGHT : null,
      view: vq.score ?? null, viewOk: vq.ok !== false, targetSeen: inRep.length ? inRep.filter((x) => sides.every((sd) => x[sd])).length / inRep.length : null });
  }
  views.sort((x, y) => x - y);
  agree.sort((x, y) => x - y);
  return { counted: reps.length, vel, agree: agree.length ? agree[agree.length >> 1] : NaN, view: views.length ? views[views.length >> 1] : NaN, reps, truthReps: 5, frames: seen.length || null };
}
