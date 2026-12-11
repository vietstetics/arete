// Rep counting under camera trouble. Every lift does made-up sets with known reps (from the demo poses), and the
// camera's lift path (features/standard/services/liftSession.js) counts them under 15 kinds of trouble, 3 seeds each:
// noise, the far limb hidden, left and right swapped, the body lost, the skeleton jumping, someone else in the
// picture, 15 and 60 fps, slow lowering, fast reps, a part-rep, one arm offset, visibility dips.
//   node scripts/stress-reps.mjs [lift filter...] [--root <another checkout>]
// --root runs another checkout's code on the same sets, to compare (it must have liftSession.js).
// DBG=<lift>/<who>/<scenario>/<seed> prints that run's rep events, e.g. DBG=curl/alt/swaps/1.
// It checks the counting under trouble, not tracking on real video: scripts/evaluate-trackers.mjs replays real clips.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const at = args.indexOf('--root');
const root = at >= 0 ? resolve(args[at + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
const want = args.filter((a, i) => a !== '--root' && (at < 0 || i !== at + 1) && !a.startsWith('--'));
// --scen=a,b: only these scenarios (names as in SCEN).
const only = (args.find((a) => a.startsWith('--scen=')) || '--scen=').slice(7).split(',').filter(Boolean);
// --json=<file>: per lift and scenario, for the 360° validation runner (scripts/validation-360/run.mjs).
const jsonOut = (args.find((a) => a.startsWith('--json=')) || '').slice(7) || null;
const imp = (p) => import(pathToFileURL(join(root, p)).href);
const { LIFTS } = await imp('features/standard/services/liftTrackers.js');
const { demoLiftPose, DEMO_RANGE } = await imp('features/standard/services/liftDemo.js');
const { createLiftSession } = await imp('features/standard/services/liftSession.js');

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const gauss = (r) => { let u = 0; for (let i = 0; i < 6; i++) u += r(); return u - 3; };
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

// The set: each rep moves side L, R or both (B), or the sides take turns (alt). Phases are known, so every rep
// event can be placed.
// Seconds throughout (never frames). up: seconds, or a function of the rep (a slow or explosive first rep).
// startTop: the set starts held at the top (unracked, or the weight handed over) and is lowered before rep 1.
// midPause: a stop half way up (a sticking point), in seconds. bounce: after lowering, the weight rebounds this
// share of the rep and settles again (0.3 s). gone: [after rep i, seconds] out of the picture between reps;
// restAfter: [after rep i, seconds] a longer rest in view (a drop set). hideUntil: nobody in the picture until then.
// occlude: seconds the working limb is hidden in the middle of every other lift (the model guesses it).
function plan({ start, finish, reps = 6, who = 'B', up = 1.0, top = 0.25, down = 1.3, rest = 0.7, lead = 2.0, depth = () => 1, fps = 30, jitter = 0, startTop = false, midPause = 0, bounce = 0, gone = null, restAfter = null, hideUntil = 0, occlude = 0 }, r) {
  const segs = []; let t = 0;
  const add = (dur, ph, i, f, extra = {}) => { segs.push({ t0: t, t1: t + dur, ph, i, f, ...extra }); t += dur; };
  if (startTop) { add(lead, 'rest', -1, () => ({ B: finish })); add(down, 'down', -1, (k) => ({ B: ease(finish, start, k) })); add(0.5, 'rest', -1, () => ({})); }
  else add(lead, 'rest', -1, () => ({}));
  const whoOf = (i) => (who === 'alt' ? (i % 2 ? 'R' : 'L') : who);
  const upOf = (i) => (typeof up === 'function' ? up(i) : up);
  for (let i = 0; i < reps; i++) {
    const w = whoOf(i), d = depth(i), fin = start + (finish - start) * d, u = upOf(i);
    if (midPause) {
      const half = start + (fin - start) / 2;
      add(u / 2, 'up', i, (k) => ({ [w]: ease(start, half, k) }));
      add(midPause, 'pause', i, () => ({ [w]: half }));
      add(u / 2, 'up2', i, (k) => ({ [w]: ease(half, fin, k) }));
    } else add(u, 'up', i, (k) => ({ [w]: ease(start, fin, k) }), { occ: occlude && i % 2 === 1 ? occlude : 0 });
    add(top, 'top', i, () => ({ [w]: fin }));
    if (bounce) {
      // Dropped, then the weight bounces back up a share of the rep and settles: still the same rep's lowering.
      const dur = down + 0.3, b = start + (fin - start) * bounce;
      add(dur, 'down', i, (k) => { const s = k * dur; return { [w]: s < down ? ease(fin, start, s / down) : start + (b - start) * Math.sin(Math.PI * (s - down) / 0.3) }; });
    } else add(down, 'down', i, (k) => ({ [w]: ease(fin, start, k) }));
    add(rest, 'rest', i, () => ({}));
    if (gone && gone[0] === i) add(gone[1], 'gone', i, () => ({}), { hidden: true });
    if (restAfter && restAfter[0] === i) add(restAfter[1], 'rest', i, () => ({}));
  }
  add(1.5, 'rest', reps, () => ({}));
  const frames = []; let tt = 0;
  while (tt < t) {
    const s = segs.find((g) => tt >= g.t0 && tt < g.t1);
    const k = (tt - s.t0) / (s.t1 - s.t0), m = s.f(k);
    const w = s.i >= 0 && s.i < reps ? whoOf(s.i) : null;
    const vL = m.L ?? m.B ?? start, vR = m.R ?? m.B ?? start;
    const mid = (s.t0 + s.t1) / 2, occluded = !!s.occ && Math.abs(tt - mid) <= s.occ / 2;
    frames.push({ t: tt, vL: w === 'R' ? start : vL, vR: w === 'L' ? start : vR, ph: s.ph, i: s.i, w, hidden: !!s.hidden || tt < hideUntil, occluded });
    tt += (1 / fps) * (1 + (jitter ? (r() - 0.5) * jitter : 0));
  }
  return { frames, segs };
}

const LEFT = new Set([11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]), RIGHT = new Set([12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);
function poseAt(lift, vL, vR, o, r) {
  const a = demoLiftPose(lift, vL, { front: o.front }), b = vL === vR ? a : demoLiftPose(lift, vR, { front: o.front });
  const pose = a.pose.map((q, i) => ({ ...(RIGHT.has(i) ? b.pose[i] : q) }));
  const world = a.world.map((q, i) => ({ ...(RIGHT.has(i) ? b.world[i] : q) }));
  // Far limb hidden (side-on): the model's guess copies the near limb, at low visibility.
  // (The far shoulder and hip are still scored as seen: real side-on clips never score them under 0.3.)
  if (o.farHidden) for (const i of RIGHT) { if (i === 12 || i === 24) { pose[i].visibility = 0.6; continue; } const j = i - 1; pose[i] = { ...pose[j], z: pose[i].z, visibility: o.farHidden }; world[i] = { ...world[j], z: world[i].z }; }
  if (o.noise) {
    for (const q of pose) { q.x += gauss(r) * o.noise * 0.4; q.y += gauss(r) * o.noise * 0.4; }
    for (const q of world) { q.x += gauss(r) * o.noise; q.y += gauss(r) * o.noise; q.z += gauss(r) * o.noise * 2; }
  }
  if (o.spikes && r() < o.spikes) { const j = [13, 14, 15, 16, 25, 26, 27, 28][Math.floor(r() * 8)]; world[j].x += 0.25; world[j].y -= 0.2; pose[j].x += 0.08; }
  if (o.visDip && r() < o.visDip) for (const i of [13, 14, 15, 16]) pose[i].visibility = 0.3 + 0.2 * r();
  return { pose, world };
}
function swapLR(p) { const out = p.slice(); for (const i of LEFT) { out[i] = p[i + 1]; out[i + 1] = p[i]; } return out; }

const SCEN = {
  clean: {},
  noisy: { noise: 0.012, spikes: 0.03 },
  front: { front: true, noise: 0.01 },
  farHidden: { farHidden: 0.2, noise: 0.008 },
  swaps: { noise: 0.008, swapRate: 0.5, swapLen: [3, 10] }, // left and right swapped for 3–10 frames
  dropouts: { noise: 0.008, dropRate: 0.4, dropLen: [0.15, 0.6] }, // nobody found for 0.15–0.6 s
  jumpy: { noise: 0.008, jumpRate: 0.6 }, // the whole skeleton thrown across the picture for a few frames
  bystander: { noise: 0.008, bystander: true },
  fps60: { noise: 0.01, fps: 60 },
  fps15: { noise: 0.01, fps: 15, jitter: 0.3 },
  slowEcc: { noise: 0.012, down: 3.0 },
  fastReps: { noise: 0.008, up: 0.6, down: 0.6, rest: 0.15, top: 0.05 },
  partials: { noise: 0.008, depth: (i) => (i === 3 ? 0.55 : 1) }, // rep 4 goes about half way: it must not count
  asym: { noise: 0.01, offsetR: 25 },
  visDips: { noise: 0.008, visDip: 0.15 },
  // Starting and the start of the set (no stillness asked for).
  startNow: { noise: 0.008, lead: 0 }, // lifting from the very first frame
  startTop: { noise: 0.008, startTop: true }, // held at the top first, lowered, then the reps
  startNowTop: { noise: 0.008, lead: 0, startTop: true }, // the first frame already at the top, lowering at once
  enterMoving: { noise: 0.008, lead: 0, hideUntil: 0.5 }, // found half way up rep 1: rep 1 can't count, the rest must
  slowFirst: { noise: 0.008, lead: 0.5, up: (i) => (i === 0 ? 3.5 : 1.0) },
  explosiveFirst: { noise: 0.008, lead: 0.3, up: (i) => (i === 0 ? 0.3 : 1.0) },
  // Lowering: dropped, bounced, paused.
  fastDrop: { noise: 0.008, down: 0.15 }, // the weight dropped: lowered in 0.15 s
  dropBounce: { noise: 0.008, down: 0.15, bounce: 0.25 }, // dropped and bouncing back a quarter of the rep
  midPause: { noise: 0.008, up: 1.4, midPause: 0.6 }, // a stop half way up
  topPause: { noise: 0.008, top: 1.5 },
  bottomPause: { noise: 0.008, rest: 2.5 },
  // Losing the lifter.
  leaveFrame: { noise: 0.008, gone: [2, 3.0] }, // out of the picture for 3 s after rep 3
  occluded: { noise: 0.008, occlude: 0.3 }, // the working limb hidden 0.3 s in the middle of every other lift
  // Whole sets.
  tenReps: { noise: 0.01, reps: 10 },
  failedLast: { noise: 0.008, reps: 7, depth: (i) => (i === 6 ? 0.5 : 1) }, // the last rep fails half way
  dropSet: { noise: 0.008, reps: 8, restAfter: [3, 6.0] }, // a 6 s stop after rep 4 (weight changed), then on
  fatigue: { noise: 0.008, reps: 8, depth: (i) => [1, 1, 0.97, 0.95, 0.92, 0.9, 0.7, 0.62][i] }, // reps shrink: the last two are short
};
// A rep the lifter finished (counts) or clearly didn't (must not count); in between isn't judged.
const FULL = 0.88, PART = 0.8;
const WHO = { curl: ['B', 'alt', 'L'], triceps: ['B', 'L'], lateralRaise: ['B'], shoulderPress: ['B'], pulldown: ['B'], press: ['B'], row: ['B'], dip: ['B'], legExtension: ['B'], legCurl: ['B'], backExtension: ['B'], hipThrust: ['B'], hackSquat: ['B'] };

// The camera page's path: every frame and every body go to the session; a rep the page adds is a 'rep' event, or
// the 'standard' event that sets the set's first standard (not when it redraws a rep already shown: merged).
// DBGT=<seconds> with DBG: also print each side's reading, frame by frame, up to then.
function run(lift, frames, dbg = false) {
  const s = createLiftSession(lift);
  const events = [];
  for (const fr of frames) {
    const out = s.push(fr.t, fr.poses, fr.worlds, 1280, 720, null);
    if (dbg && fr.t <= +(process.env.DBGT || 0)) console.log('  frame', fr.t.toFixed(3), out.chans.map((c) => `${c.side ?? '-'}:${c.m.ok ? c.m.value.toFixed(1) : 'NaN'}`).join(' '), out.events.map((e) => e.type).join(','));
    for (const ev of out.events) if ((ev.type === 'rep' || ev.type === 'standard') && !ev.merged) events.push({ t: fr.t, rep: ev.rep });
  }
  return { reps: s.reps, events };
}

function buildFrames(lift, who, sc, seed) {
  const r = rng(seed);
  const [start, finish] = DEMO_RANGE[lift];
  const pass = Object.fromEntries(['up', 'down', 'rest', 'top', 'depth', 'reps', 'lead', 'startTop', 'midPause', 'bounce', 'gone', 'restAfter', 'hideUntil', 'occlude'].filter((k) => k in sc).map((k) => [k, sc[k]]));
  const p = plan({ start, finish, who, ...pass, fps: sc.fps || 30, jitter: sc.jitter || 0 }, r);
  // The joints a hidden working limb takes in (the model still places them: a guess, scored low).
  const limb = LIFTS[lift].limb, OCC = limb === 'arm' ? [13, 14, 15, 16, 17, 18, 19, 20, 21, 22] : limb === 'leg' ? [25, 26, 27, 28, 29, 30, 31, 32] : limb === 'hip' ? [25, 26, 27, 28] : [];
  let swapLeft = 0, dropUntil = -1, jumpLeft = 0;
  const out = [];
  for (const f of p.frames) {
    const off = sc.offsetR ? sc.offsetR * Math.sign(finish - start) : 0;
    const { pose, world } = poseAt(lift, f.vL, f.vR + off, sc, r);
    let P = pose, W = world;
    if (f.occluded) for (const j of OCC) { P[j].visibility = 0.1; W[j].x += gauss(r) * 0.03; W[j].y += gauss(r) * 0.03; W[j].z += gauss(r) * 0.03; }
    if (sc.swapRate && swapLeft <= 0 && r() < sc.swapRate / (sc.fps || 30)) swapLeft = sc.swapLen[0] + Math.floor(r() * (sc.swapLen[1] - sc.swapLen[0]));
    if (swapLeft > 0) { P = swapLR(P); W = swapLR(W); swapLeft--; }
    if (sc.jumpRate && jumpLeft <= 0 && r() < sc.jumpRate / (sc.fps || 30)) jumpLeft = 2 + Math.floor(r() * 6);
    if (jumpLeft > 0) { P = P.map((q) => ({ ...q, x: q.x + 0.3 })); jumpLeft--; }
    if (sc.dropRate && f.t > dropUntil && r() < sc.dropRate / (sc.fps || 30)) dropUntil = f.t + sc.dropLen[0] + r() * (sc.dropLen[1] - sc.dropLen[0]);
    const poses = [], worlds = [];
    if (!(f.t <= dropUntil) && !f.hidden) { poses.push(P); worlds.push(W); }
    if (sc.bystander) {
      // Someone standing about to the side, moving a quarter of the lift's smallest rep.
      const b = demoLiftPose(lift, DEMO_RANGE[lift][0] + 0.25 * LIFTS[lift].minRange * Math.sign(DEMO_RANGE[lift][1] - DEMO_RANGE[lift][0]) * Math.abs(Math.sin(f.t)), {});
      poses.push(b.pose.map((q) => ({ ...q, x: 0.15 + (q.x - 0.5) * 0.6, y: 0.4 + (q.y - 0.5) * 0.6, visibility: 0.9 })));
      worlds.push(b.world);
    }
    out.push({ t: f.t, poses, worlds, ph: f.ph, i: f.i, w: f.w });
  }
  return { frames: out, segs: p.segs };
}

const total = { done: 0, counted: 0, extra: 0, doubled: 0, short: 0, unclear: 0, part: 0, runs: 0 }; const bad = [], perScen = {}, perLift = {};
for (const lift of Object.keys(LIFTS)) {
  if (want.length && !want.some((w) => lift.toLowerCase().includes(w.toLowerCase()))) continue;
  for (const who of WHO[lift] || ['B']) for (const [sn, sc] of Object.entries(SCEN)) {
    if (only.length && !only.includes(sn)) continue;
    if ((LIFTS[lift].both === 'pair' || who !== 'B') && sc.offsetR) continue;
    if (LIFTS[lift].both === 'pair' && sc.swapRate) continue;
    for (const seed of [1, 2, 3]) {
      const { frames, segs } = buildFrames(lift, who, sc, seed * 97 + sn.length);
      const res = run(lift, frames, process.env.DBG === `${lift}/${who}/${sn}/${seed}`);
      if (process.env.DBG === `${lift}/${who}/${sn}/${seed}`) {
        for (const g of segs) if (g.ph === 'up' || g.ph === 'down') console.log('  seg', g.ph, g.i, g.t0.toFixed(2), g.t1.toFixed(2));
        for (const e of res.events) console.log('  rep', e.t.toFixed(2), e.rep.result, e.rep.bottom.toFixed(0), e.rep.top.toFixed(0), 'top at', e.rep.topT.toFixed(2), e.rep.side ?? '');
      }
      // Each rep: finished (must count once), clearly not (a part-rep, or its start not seen: must not count), or
      // in between (not judged).
      const ups = segs.filter((g) => g.ph === 'up');
      const kind = (g) => { const d = sc.depth ? sc.depth(g.i) : 1; return g.t0 < (sc.hideUntil || 0) || d <= PART ? 'part' : d >= FULL ? 'full' : 'skip'; };
      const fullReps = ups.filter((g) => kind(g) === 'full').length;
      // Which real rep each added rep belongs to: the one whose up..down window holds its top time. A second rep
      // in the same window is a doubled rep (added while lowering); one in no window is extra.
      const repWin = segs.filter((g) => g.ph === 'up').map((g) => { const dn = segs.find((h) => h.ph === 'down' && h.i === g.i); return { i: g.i, t0: g.t0 - 0.3, t1: dn.t1 + 0.3 }; });
      const byRep = new Map(); let extra = 0, doubled = 0;
      for (const ev of res.events) {
        const w = repWin.find((x) => ev.rep.topT >= x.t0 && ev.rep.topT <= x.t1);
        if (!w) { extra++; continue; }
        if (!byRep.has(w.i)) byRep.set(w.i, []);
        byRep.get(w.i).push(ev.rep);
        if (byRep.get(w.i).length > 1) doubled++;
      }
      // Per rep: a finished rep counted (once); a part-rep never counted.
      let fullCounted = 0, partCounted = 0, fullOther = 0;
      for (const g of ups) {
        const got = byRep.get(g.i) || [], k = kind(g), c = got.filter((x) => x.result === 'counted').length;
        if (k === 'full') { if (c >= 1) fullCounted++; if (got.some((x) => x.result !== 'counted')) fullOther++; }
        if (k === 'part' && c) partCounted++;
      }
      const counted = res.reps.filter((x) => x.result === 'counted').length, short = res.reps.filter((x) => x.result === 'short').length, unclear = res.reps.filter((x) => x.result === 'unclear').length;
      total.done += fullReps; total.counted += fullCounted; total.extra += extra; total.doubled += doubled; total.short += short; total.unclear += unclear; total.part += partCounted; total.runs++;
      const okRun = fullCounted === fullReps && fullOther === 0 && partCounted === 0 && extra === 0 && doubled === 0;
      const ps = (perScen[sn] ||= { runs: 0, ok: 0, done: 0, counted: 0, extra: 0, doubled: 0, part: 0 });
      ps.runs++; ps.ok += okRun ? 1 : 0; ps.done += fullReps; ps.counted += fullCounted; ps.extra += extra; ps.doubled += doubled; ps.part += partCounted;
      // One working side (who L): a counted rep put on the other side is the tracker following the wrong limb.
      const wrongSide = who === 'L' ? res.reps.filter((x) => x.result === 'counted' && x.side === 'R').length : 0;
      const pl = (perLift[`${lift}|${who}|${sn}`] ||= { lift, who, scenario: sn, runs: 0, ok: 0, done: 0, counted: 0, extra: 0, doubled: 0, part: 0, short: 0, unclear: 0, wrongSide: 0 });
      pl.runs++; pl.ok += okRun ? 1 : 0; pl.done += fullReps; pl.counted += fullCounted; pl.extra += extra; pl.doubled += doubled; pl.part += partCounted; pl.short += short; pl.unclear += unclear; pl.wrongSide += wrongSide;
      if (!okRun) bad.push(`${lift.padEnd(14)} ${who.padEnd(3)} ${sn.padEnd(14)} seed${seed}: counted ${fullCounted}/${fullReps} (all results: ${counted} counted, ${short} short, ${unclear} unclear), part-reps counted ${partCounted}, extra ${extra}, doubled ${doubled}`);
    }
  }
}
for (const b of bad) console.log(b);
console.log('\nscenario        runs right   finished reps counted   extra doubled part-reps counted');
for (const [sn, p] of Object.entries(perScen)) console.log(`${sn.padEnd(15)} ${String(p.ok).padStart(4)}/${String(p.runs).padEnd(6)} ${String(p.counted).padStart(10)}/${String(p.done).padEnd(10)} ${String(p.extra).padStart(5)} ${String(p.doubled).padStart(7)} ${String(p.part).padStart(9)}`);
console.log(`\n${total.runs} runs · finished reps counted ${total.counted}/${total.done} (${(100 * total.counted / total.done).toFixed(1)}%) · extra ${total.extra} · doubled ${total.doubled} · part-reps counted ${total.part} · short ${total.short} · unclear ${total.unclear} · imperfect runs ${bad.length}`);
if (jsonOut) (await import('node:fs')).writeFileSync(jsonOut, JSON.stringify({ generator: 'stress-reps', args, scenarios: Object.keys(SCEN), rows: Object.values(perLift) }));
