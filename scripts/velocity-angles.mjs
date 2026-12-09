// Does a lift read the same speed wherever the phone stands? Every lift in liftTrackers.js does the same
// made-up set (5 reps, the demo skeleton, liftDemo.js), filmed by a phone placed all round the lifter
// (every 45°) and low, level or high, through the camera page's lift path (liftSession.js). Each rep's
// mean speed is worked out as the page does (concentricVelocity × the lift's unit × height).
//   node scripts/velocity-angles.mjs [lift filter...] [--depth] [--all]
// Limbs hidden behind the body (from that spot) are scored as unseen, as the pose model does (the far
// shoulder and hip excepted: see TORSO).
// --depth[=k]: the pose model's 3D is weakest along the line of sight. With it, every joint's distance from
// the phone is squeezed to k (0.4 unless given; real clips show 0.2–0.8, curls about 0.3) around the hips,
// with 2 cm of noise, sideways and up/down 0.7 cm.
// --all: print every camera spot, not just the summary. --seeds=n: sets per spot (3): the speed from a spot
// is their average (any lean from the angle), and how much sets differ is shown apart (precision).
// Made-up bodies and a model of the pose model's errors: it shows what the maths does from each spot,
// not what the pose model does on real video (film one set with two phones at once for that).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const SEEDS = +((args.find((a) => a.startsWith('--seeds=')) || '--seeds=3').split('=')[1]);
const dArg = args.find((a) => a.startsWith('--depth')), DEPTH = dArg ? +(dArg.split('=')[1] || 0.4) : 0, ALL = args.includes('--all');
// --agree=x: also rate each spot by whether the lift read from the picture alone agrees with the 3D reading
// (speed ratio within x of 1), and show the error of the spots kept and cut.
const gArg = args.find((a) => a.startsWith('--agree')), AGREE = gArg ? +(gArg.split('=')[1] || 0.15) : 0;
const want = args.filter((a) => !a.startsWith('--'));
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const imp = (p) => import(pathToFileURL(join(root, p)).href);
const { LIFTS } = await imp('features/standard/services/liftTrackers.js');
const { demoLiftPose, DEMO_RANGE } = await imp('features/standard/services/liftDemo.js');
const { createLiftSession } = await imp('features/standard/services/liftSession.js');
const { concentricVelocity } = await imp('features/standard/services/velocity.js');
const { liftFeatures } = await imp('features/standard/services/liftFeatures.js');
const { VIEW_MIN } = await imp('features/standard/services/liftTrackers.js');

const HEIGHT = 1.75, VW = 1080, VH = 1920, VFOV = 65 * Math.PI / 180, FPX = VH / 2 / Math.tan(VFOV / 2);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const gauss = (r) => { let u = 0; for (let i = 0; i < 6; i++) u += r(); return u - 3; };
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

// The demo lifter's frame: faces +x, y down, their left +z, hips at the origin. A phone `yaw` degrees
// round from straight in front (90 = their left side, 180 = behind), `pitch` degrees above (+) or below
// the middle of the body, `dist` metres away, aimed at the middle of the body.
function camera(yaw, pitch, dist = 2.6) {
  const T = tilt([0, -0.25, 0], tiltNow), y = yaw * Math.PI / 180, p = pitch * Math.PI / 180; // aimed at the middle of the body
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
function view(lift, value, cam, r, depth = DEPTH) {
  const { world } = demoLiftPose(lift, value, {});
  const B = world.map((q) => [q.x, q.y, q.z]); // the body upright (what hides what is worked out here)
  // The demo poses pull-ups and calf raises in the picture only: their rise goes into the 3D body too.
  const flat = demoLiftPose(lift, value, { vw: 1, vh: 1 }).pose, flat0 = demoLiftPose(lift, DEMO_RANGE[lift][0], { vw: 1, vh: 1 }).pose;
  if (lift === 'pullUp' || lift === 'calfRaise') for (let i = 0; i < 33; i++) B[i][1] += (flat[i].y - flat0[i].y) / 0.42;
  const P = tiltNow ? B.map((q) => tilt(q, tiltNow)) : B; // the body as placed (hips at the origin, so it turns about them)
  const Cb = tiltNow ? tilt(cam.C, -tiltNow) : cam.C; // the phone, seen from the upright body
  const hip = [(P[23][0] + P[24][0]) / 2, (P[23][1] + P[24][1]) / 2, (P[23][2] + P[24][2]) / 2];
  const pose = [], w = [];
  for (let i = 0; i < 33; i++) {
    const rel = sub(P[i], cam.C), X = dot(rel, cam.right), Y = dot(rel, cam.down), Z = dot(rel, cam.f);
    const h = sub(P[i], hip);
    let wx = dot(h, cam.right), wy = dot(h, cam.down), wz = dot(h, cam.f);
    // The picture jitters too (real clips: about 0.8 cm at the body, both ways).
    const jx = depth ? (gauss(r) * 0.008 * FPX) / Z / VW : 0, jy = depth ? (gauss(r) * 0.008 * FPX) / Z / VH : 0;
    if (depth) { wz = wz * depth + gauss(r) * 0.02; wx += gauss(r) * 0.007; wy += gauss(r) * 0.007; }
    pose.push({ x: 0.5 + (FPX * X) / Z / VW + jx, y: 0.5 + (FPX * Y) / Z / VH + jy, z: wz, visibility: hidden(B, i, Cb) ? (TORSO.has(i) ? 0.6 : 0.15) : 0.95 });
    w.push({ x: wx, y: wy, z: wz });
  }
  // The hand model's hands: a hand-sized shape at each wrist the phone sees, facing it (wrist 0, then the
  // knuckles 5, 9, 13, 17 about 8 cm off). Only its size in the picture is used (presses and rows from in front).
  const hands = [];
  for (const j of [15, 16]) {
    if (pose[j].visibility < 0.5) continue; // (P: the body as placed)
    const at = (dx, dy) => { const q = [P[j][0] + cam.right[0] * dx + cam.down[0] * dy, P[j][1] + cam.right[1] * dx + cam.down[1] * dy, P[j][2] + cam.right[2] * dx + cam.down[2] * dy];
      const rel = sub(q, cam.C), Z = dot(rel, cam.f); return { x: 0.5 + (FPX * dot(rel, cam.right)) / Z / VW, y: 0.5 + (FPX * dot(rel, cam.down)) / Z / VH }; };
    const h = Array.from({ length: 21 }, () => at(0, 0));
    h[5] = at(-0.03, -0.08); h[9] = at(-0.01, -0.085); h[13] = at(0.01, -0.08); h[17] = at(0.03, -0.07);
    hands.push(h);
  }
  return { pose, world: w, hands };
}

function runSet(lift, cam, seed, depth = DEPTH) {
  const r = rng(seed), [a, b] = DEMO_RANGE[lift], fps = 30;
  const segs = []; let T = 1.5;
  for (let i = 0; i < 5; i++) { segs.push({ t0: T, t1: T + 1.0, from: a, to: b }); T += 1.0 + 0.25; segs.push({ t0: T, t1: T + 1.3, from: b, to: a }); T += 1.3 + 0.7; }
  const s = createLiftSession(lift), vel = [], agree = [], views = [];
  // The same lift read from the picture alone (2D), for each side: where the limb moves across the picture
  // the two agree; where it moves towards or away from the phone they don't.
  const def = LIFTS[lift], flat = { L: [], R: [], null: [] };
  for (let t = 0; t < T + 1.2; t += 1 / fps) {
    const g = segs.find((x) => t >= x.t0 && t < x.t1), prev = segs.filter((x) => x.t1 <= t).pop();
    const v = g ? ease(g.from, g.to, (t - g.t0) / (g.t1 - g.t0)) : prev ? prev.to : a;
    const { pose, world, hands } = view(lift, v, cam, r, depth);
    s.push(t, [pose], [world], VW, VH, hands);
    const f2 = liftFeatures(pose, null, { vw: VW, vh: VH });
    for (const sd of def.both === 'pair' ? [null] : ['L', 'R']) {
      const val = f2 ? (def.travel ? def.travel(f2) : def.value(f2, sd)) : NaN;
      flat[sd].push({ t, y: Number.isFinite(val) ? (def.travel ? val : -val * def.per) : NaN });
    }
  }
  const unit = s.tracker ? s.tracker.unit : LIFTS[lift].unit;
  for (const rep of s.reps.filter((x) => x.result === 'counted')) {
    const cv = concentricVelocity(s.traceOf(rep), rep.startT - 0.15, rep.topT + 0.15);
    if (cv) vel.push(cv.mv * unit * HEIGHT);
    const c2 = concentricVelocity(flat[rep.side ?? null] || flat.null, rep.startT - 0.15, rep.topT + 0.15);
    if (cv && c2) agree.push(c2.mv / cv.mv);
    const vq = s.viewCheck(rep); if (vq.score != null) views.push(vq.score);
  }
  views.sort((a, b) => a - b);
  agree.sort((a, b) => a - b);
  return { counted: s.reps.filter((x) => x.result === 'counted').length, vel, agree: agree.length ? agree[agree.length >> 1] : NaN, view: views.length ? views[views.length >> 1] : NaN };
}

// --yaws=0,30,...: phone positions round the lifter (default every 45°); --pitches=-15,0,25 likewise.
const listArg = (k, d) => { const a = args.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1).split(',').map(Number) : d; };
// --body=incline|lying|prone|leanFwd|leanBack|bentOver: the whole lifter tilted about the hips (the same
// movement, done inclined, lying on the back or front, leaning): speed must read the same as upright.
const BODIES = { upright: 0, leanBack: -20, incline: -45, lying: -90, leanFwd: 30, bentOver: 60, prone: 90 };
const bArg = args.find((a) => a.startsWith('--body=')), BODY = bArg ? bArg.slice(7) : 'upright';
if (!(BODY in BODIES)) throw new Error('--body: one of ' + Object.keys(BODIES).join(', '));
const TILT = (BODIES[BODY] * Math.PI) / 180;
// About the hips' left–right axis (z), forwards positive (the demo lifter faces +x, y down).
let tiltNow = TILT; // 0 while the true speed (upright) is worked out
const tilt = (q, a = TILT) => [q[0] * Math.cos(a) - q[1] * Math.sin(a), q[0] * Math.sin(a) + q[1] * Math.cos(a), q[2]];
const YAWS = listArg('--yaws', [0, 45, 90, 135, 180, 225, 270, 315]), PITCHES = listArg('--pitches', [-15, 0, 25]);
const pct = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
let worst = []; const summary = [];
for (const lift of Object.keys(LIFTS)) {
  if (want.length && !want.some((w) => (LIFTS[w] ? lift === w : lift.toLowerCase().includes(w.toLowerCase())))) continue;
  const rows = [];
  for (const pitch of PITCHES) for (const yaw of YAWS) {
    const sets = [], ags = [], vws = [];
    let counted = 5;
    for (let k = 0; k < SEEDS; k++) {
      const res = runSet(lift, camera(yaw, pitch), 7 + yaw + pitch + 1000 * k);
      counted = Math.min(counted, res.counted);
      if (res.vel.length) sets.push(res.vel.reduce((x, y) => x + y, 0) / res.vel.length);
      if (Number.isFinite(res.agree)) ags.push(res.agree);
      if (Number.isFinite(res.view)) vws.push(res.view);
    }
    const viewS = vws.length ? vws.reduce((x, y) => x + y, 0) / vws.length : NaN;
    const agree = ags.length ? ags.reduce((x, y) => x + y, 0) / ags.length : NaN;
    const mean = sets.length ? sets.reduce((x, y) => x + y, 0) / sets.length : NaN;
    const sd = sets.length > 1 ? Math.sqrt(sets.reduce((x, y) => x + (y - mean) ** 2, 0) / (sets.length - 1)) : 0;
    rows.push({ yaw, pitch, counted, mean, cv: (100 * sd) / mean, agree, view: viewS });
  }
  // The true speed: the same set with perfect 3D (the same from every spot), from the side.
  tiltNow = 0;
  const truthRes = runSet(lift, camera(90, 0), 7, 0);
  tiltNow = TILT;
  const truth = truthRes.vel.length ? truthRes.vel.reduce((x, y) => x + y, 0) / truthRes.vel.length : NaN;
  for (const x of rows) x.err = (100 * (x.mean - truth)) / truth;
  const ok = rows.filter((x) => Number.isFinite(x.mean)).map((x) => x.mean).sort((x, y) => x - y);
  const med = ok.length ? ok[ok.length >> 1] : NaN;
  const full = rows.filter((x) => x.counted === 5).length;
  const dev = rows.filter((x) => Number.isFinite(x.mean)).map((x) => ({ ...x, d: (100 * (x.mean - med)) / med }));
  const far = dev.reduce((m, x) => (Math.abs(x.d) > Math.abs(m.d) ? x : m), { d: 0 });
  const missed = rows.filter((x) => x.counted < 5).map((x) => `${x.yaw}°/${x.pitch}°:${x.counted}`);
  const cvs = rows.filter((x) => Number.isFinite(x.cv)).map((x) => x.cv).sort((a, b) => a - b), cvMed = cvs.length ? cvs[cvs.length >> 1] : NaN, cvMax = cvs.length ? cvs[cvs.length - 1] : NaN;
  console.log(`${lift.padEnd(14)} speed ${med.toFixed(2)} m/s · all 5 reps from ${full}/${rows.length} spots · speed within ${dev.length ? Math.max(...dev.map((x) => Math.abs(x.d))).toFixed(1) : '—'}% of the middle (worst ${far.yaw}° round, ${far.pitch}° up: ${pct(far.d)}) · set to set ±${cvMed.toFixed(1)}% (worst ±${cvMax.toFixed(1)}%)${missed.length ? ' · short of 5: ' + missed.join(' ') : ''}`);
  if (ALL) for (const x of dev) console.log(`    ${String(x.yaw).padStart(3)}° round ${String(x.pitch).padStart(3)}° up: ${x.counted} reps, ${x.mean.toFixed(3)} m/s (${pct(x.d)}; vs true ${pct(x.err)}), set to set ±${x.cv.toFixed(1)}%, 2D/3D ${Number.isFinite(x.agree) ? x.agree.toFixed(2) : '—'}, view ${Number.isFinite(x.view) ? x.view.toFixed(2) : '—'}${x.view < VIEW_MIN ? ' (flagged)' : ''}`);
  {
    // The app's own check (liftSession.viewOf): spots it accepts for speed, and how far off those still are.
    const rated = rows.filter((x) => Number.isFinite(x.mean) && x.counted === 5);
    const kept = rated.filter((x) => !(x.view < VIEW_MIN)), cut = rated.filter((x) => x.view < VIEW_MIN);
    const mx = (xs) => (xs.length ? Math.max(...xs.map((x) => Math.abs(x.err))) : NaN);
    const med = (xs) => { const v = xs.map((x) => Math.abs(x.err)).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : NaN; };
    console.log(`    vs the true speed (${truth.toFixed(3)} m/s): ${kept.length}/${rated.length} spots pass the view check, their error median ${med(kept).toFixed(1)}%, worst ${mx(kept).toFixed(1)}% · ${cut.length} flagged, their error median ${med(cut).toFixed(1)}%, worst ${mx(cut).toFixed(1)}%`);
    summary.push({ lift, kept: kept.length, rated: rated.length, keptMed: med(kept), keptMax: mx(kept), cut: cut.length, cutMed: med(cut), cutMax: mx(cut) });
  }
  if (AGREE) {
    // How well picture-vs-3D agreement picks out the spots whose speed is off: spots within AGREE of 1 are kept.
    const rated = rows.filter((x) => Number.isFinite(x.mean) && x.counted === 5);
    const kept = rated.filter((x) => Math.abs(x.agree - 1) <= AGREE), cut = rated.filter((x) => !(Math.abs(x.agree - 1) <= AGREE));
    const mx = (xs) => (xs.length ? Math.max(...xs.map((x) => Math.abs(x.err))) : NaN);
    console.log(`    truth ${truth.toFixed(3)} m/s · kept ${kept.length}/${rated.length} spots, worst kept ${mx(kept).toFixed(1)}% (${kept.map((x) => `${x.yaw}/${x.pitch}:${pct(x.err)}`).join(' ')}) · cut: ${cut.map((x) => `${x.yaw}/${x.pitch}:${pct(x.err)}@${Number.isFinite(x.agree) ? x.agree.toFixed(2) : '—'}`).join(' ')}`);
  }
  worst.push({ lift, spread: dev.length ? Math.max(...dev.map((x) => Math.abs(x.d))) : Infinity, full, n: rows.length });
}
console.log('\nlift           spots passing the view check: error vs true speed (median / worst) · flagged spots: (median / worst)');
for (const x of summary) console.log(`${x.lift.padEnd(14)} ${String(x.kept).padStart(2)}/${x.rated}: ${x.keptMed.toFixed(1)}% / ${x.keptMax.toFixed(1)}%   ·   ${x.cut} flagged: ${Number.isFinite(x.cutMed) ? x.cutMed.toFixed(1) + '% / ' + x.cutMax.toFixed(1) + '%' : '—'}`);
const bad = worst.filter((x) => x.spread > 5 || x.full < x.n);
console.log(`\n${worst.length} lifts · ${bad.length ? bad.length + ' not the same from every spot: ' + bad.map((x) => x.lift).join(', ') : 'every lift reads the same (within 5%) and counts every rep from every spot'}`);
