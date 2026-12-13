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
// --dists=1.5,2.6,4: phone distances (metres, default 2.6). --landscape: the phone turned sideways. --mirror: a
// mirrored picture. --fps=60. --drop=0.1: that share of frames lost at random. --json=<file>: every spot's
// numbers, per rep, for the 360° validation runner (scripts/validation-360/run.mjs).
import { writeFileSync } from 'node:fs';
import { LIFTS, VIEW_MIN, BODIES, camera, runSet as simSet } from './validation-360/sim.mjs';

const args = process.argv.slice(2);
const SEEDS = +((args.find((a) => a.startsWith('--seeds=')) || '--seeds=3').split('=')[1]);
const dArg = args.find((a) => a.startsWith('--depth')), DEPTH = dArg ? +(dArg.split('=')[1] || 0.4) : 0, ALL = args.includes('--all');
// --agree=x: also rate each spot by whether the lift read from the picture alone agrees with the 3D reading
// (speed ratio within x of 1), and show the error of the spots kept and cut.
const gArg = args.find((a) => a.startsWith('--agree')), AGREE = gArg ? +(gArg.split('=')[1] || 0.15) : 0;
const want = args.filter((a) => !a.startsWith('--'));
const num = (k, d) => { const x = args.find((y) => y.startsWith(k + '=')); return x ? +x.slice(k.length + 1) : d; };
const OPTS = { fps: num('--fps', 30), landscape: args.includes('--landscape'), mirror: args.includes('--mirror'), drop: num('--drop', 0) };
const jArg = args.find((a) => a.startsWith('--json=')), JSON_OUT = jArg ? jArg.slice(7) : null;
const runSet = (lift, cam, seed, depth = DEPTH) => simSet(lift, cam, seed, { ...OPTS, depth, tilt: tiltNow });

// --yaws=0,30,...: phone positions round the lifter (default every 45°); --pitches=-15,0,25 likewise.
const listArg = (k, d) => { const a = args.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1).split(',').map(Number) : d; };
// --body=incline|lying|prone|leanFwd|leanBack|bentOver: the whole lifter tilted about the hips (the same
// movement, done inclined, lying on the back or front, leaning): speed must read the same as upright.
const bArg = args.find((a) => a.startsWith('--body=')), BODY = bArg ? bArg.slice(7) : 'upright';
if (!(BODY in BODIES)) throw new Error('--body: one of ' + Object.keys(BODIES).join(', '));
const TILT = (BODIES[BODY] * Math.PI) / 180;
// About the hips' left–right axis (z), forwards positive (the demo lifter faces +x, y down).
let tiltNow = TILT; // 0 while the true speed (upright) is worked out
const YAWS = listArg('--yaws', [0, 45, 90, 135, 180, 225, 270, 315]), PITCHES = listArg('--pitches', [-15, 0, 25]), DISTS = listArg('--dists', [2.6]);
const out = [];
const pct = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
let worst = []; const summary = [];
for (const lift of Object.keys(LIFTS)) {
  if (want.length && !want.some((w) => (LIFTS[w] ? lift === w : lift.toLowerCase().includes(w.toLowerCase())))) continue;
  const rows = [];
  for (const dist of DISTS) for (const pitch of PITCHES) for (const yaw of YAWS) {
    const sets = [], ags = [], vws = [], runs = [];
    let counted = 5;
    for (let k = 0; k < SEEDS; k++) {
      const res = runSet(lift, camera(yaw, pitch, dist, tiltNow), 7 + yaw + pitch + 1000 * k + (dist === 2.6 ? 0 : Math.round(dist * 100)));
      runs.push(res.reps);
      counted = Math.min(counted, res.counted);
      if (res.vel.length) sets.push(res.vel.reduce((x, y) => x + y, 0) / res.vel.length);
      if (Number.isFinite(res.agree)) ags.push(res.agree);
      if (Number.isFinite(res.view)) vws.push(res.view);
    }
    const viewS = vws.length ? vws.reduce((x, y) => x + y, 0) / vws.length : NaN;
    const agree = ags.length ? ags.reduce((x, y) => x + y, 0) / ags.length : NaN;
    const mean = sets.length ? sets.reduce((x, y) => x + y, 0) / sets.length : NaN;
    const sd = sets.length > 1 ? Math.sqrt(sets.reduce((x, y) => x + (y - mean) ** 2, 0) / (sets.length - 1)) : NaN;
    rows.push({ yaw, pitch, dist, counted, mean, sd, cv: (100 * sd) / mean, agree, view: viewS, runs });
  }
  // A synthetic baseline from the intended view. Side-on can hide a limb
  // from two-sided trackers even with perfect 3D coordinates.
  tiltNow = 0;
  const truthRes = runSet(lift, camera(LIFTS[lift].plane === 'sagittal' ? 90 : 0, 0, 2.6, 0), 7, 0);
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
  console.log(`${lift.padEnd(14)} speed ${med.toFixed(2)} m/s · all 5 reps from ${full}/${rows.length} spots · speed within ${dev.length ? Math.max(...dev.map((x) => Math.abs(x.d))).toFixed(1) : '—'}% of the middle (worst ${far.yaw}° round, ${far.pitch}° up: ${pct(far.d)}) · set to set ${Number.isFinite(cvMed) ? `±${cvMed.toFixed(1)}% (worst ±${cvMax.toFixed(1)}%)` : 'untested'}${missed.length ? ' · short of 5: ' + missed.join(' ') : ''}`);
  if (ALL) for (const x of dev) console.log(`    ${String(x.yaw).padStart(3)}° round ${String(x.pitch).padStart(3)}° up: ${x.counted} reps, ${x.mean.toFixed(3)} m/s (${pct(x.d)}; vs true ${pct(x.err)}), set to set ${Number.isFinite(x.cv) ? `±${x.cv.toFixed(1)}%` : 'untested'}, 2D/3D ${Number.isFinite(x.agree) ? x.agree.toFixed(2) : '—'}, view ${Number.isFinite(x.view) ? x.view.toFixed(2) : '—'}${x.view < VIEW_MIN ? ' (flagged)' : ''}`);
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
  const truthReps = Array.from({ length: truthRes.truthReps }, (_, i) => truthRes.reps.find(r => r.truth === i)?.mv ?? null);
  out.push({ lift, plane: LIFTS[lift].plane, end: LIFTS[lift].end, truth, truthReps, rows });
  worst.push({ lift, spread: dev.length ? Math.max(...dev.map((x) => Math.abs(x.d))) : Infinity, full, n: rows.length });
}
console.log('\nlift           spots passing the view check: error vs true speed (median / worst) · flagged spots: (median / worst)');
for (const x of summary) console.log(`${x.lift.padEnd(14)} ${String(x.kept).padStart(2)}/${x.rated}: ${x.keptMed.toFixed(1)}% / ${x.keptMax.toFixed(1)}%   ·   ${x.cut} flagged: ${Number.isFinite(x.cutMed) ? x.cutMed.toFixed(1) + '% / ' + x.cutMax.toFixed(1) + '%' : '—'}`);
const bad = worst.filter((x) => x.spread > 5 || x.full < x.n);
console.log(`\n${worst.length} lifts · ${bad.length ? bad.length + ' not the same from every spot: ' + bad.map((x) => x.lift).join(', ') : 'every lift reads the same (within 5%) and counts every rep from every spot'}`);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ generator: 'velocity-angles', args, opts: { ...OPTS, depth: DEPTH, body: BODY, seeds: SEEDS }, viewMin: VIEW_MIN, lifts: out }));
