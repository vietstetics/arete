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
const want = args.filter((a, i) => a !== '--root' && (at < 0 || i !== at + 1));
const imp = (p) => import(pathToFileURL(join(root, p)).href);
const { LIFTS } = await imp('features/standard/services/liftTrackers.js');
const { demoLiftPose, DEMO_RANGE } = await imp('features/standard/services/liftDemo.js');
const { createLiftSession } = await imp('features/standard/services/liftSession.js');

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const gauss = (r) => { let u = 0; for (let i = 0; i < 6; i++) u += r(); return u - 3; };
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

// The set: each rep moves side L, R or both (B), or the sides take turns (alt). Phases are known, so every rep
// event can be placed.
function plan({ start, finish, reps = 6, who = 'B', up = 1.0, top = 0.25, down = 1.3, rest = 0.7, lead = 2.0, depth = () => 1, fps = 30, jitter = 0 }, r) {
  const segs = []; let t = 0;
  const add = (dur, ph, i, f) => { segs.push({ t0: t, t1: t + dur, ph, i, f }); t += dur; };
  add(lead, 'rest', -1, () => ({}));
  const whoOf = (i) => (who === 'alt' ? (i % 2 ? 'R' : 'L') : who);
  for (let i = 0; i < reps; i++) {
    const w = whoOf(i), d = depth(i), fin = start + (finish - start) * d;
    add(up, 'up', i, (k) => ({ [w]: ease(start, fin, k) }));
    add(top, 'top', i, () => ({ [w]: fin }));
    add(down, 'down', i, (k) => ({ [w]: ease(fin, start, k) }));
    add(rest, 'rest', i, () => ({}));
  }
  add(1.5, 'rest', reps, () => ({}));
  const frames = []; let tt = 0;
  while (tt < t) {
    const s = segs.find((g) => tt >= g.t0 && tt < g.t1);
    const k = (tt - s.t0) / (s.t1 - s.t0), m = s.f(k);
    const w = s.i >= 0 && s.i < reps ? whoOf(s.i) : null;
    const vL = m.L ?? m.B ?? start, vR = m.R ?? m.B ?? start;
    frames.push({ t: tt, vL: w === 'R' ? start : vL, vR: w === 'L' ? start : vR, ph: s.ph, i: s.i, w });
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
};
const WHO = { curl: ['B', 'alt', 'L'], triceps: ['B', 'L'], lateralRaise: ['B'], shoulderPress: ['B'], pulldown: ['B'], press: ['B'], row: ['B'], dip: ['B'], legExtension: ['B'], legCurl: ['B'], backExtension: ['B'], hipThrust: ['B'], hackSquat: ['B'] };

// The camera page's path: every frame and every body go to the session; a rep the page adds is a 'rep' event, or
// the 'standard' event that sets the set's first standard (not when it redraws a rep already shown: merged).
function run(lift, frames) {
  const s = createLiftSession(lift);
  const events = [];
  for (const fr of frames) {
    const out = s.push(fr.t, fr.poses, fr.worlds, 1280, 720, null);
    for (const ev of out.events) if ((ev.type === 'rep' || ev.type === 'standard') && !ev.merged) events.push({ t: fr.t, rep: ev.rep });
  }
  return { reps: s.reps, events };
}

function buildFrames(lift, who, sc, seed) {
  const r = rng(seed);
  const [start, finish] = DEMO_RANGE[lift];
  const p = plan({ start, finish, who, ...('up' in sc ? { up: sc.up } : {}), ...('down' in sc ? { down: sc.down } : {}), ...('rest' in sc ? { rest: sc.rest } : {}), ...('top' in sc ? { top: sc.top } : {}), ...(sc.depth ? { depth: sc.depth } : {}), fps: sc.fps || 30, jitter: sc.jitter || 0 }, r);
  let swapLeft = 0, dropUntil = -1, jumpLeft = 0;
  const out = [];
  for (const f of p.frames) {
    const off = sc.offsetR ? sc.offsetR * Math.sign(finish - start) : 0;
    const { pose, world } = poseAt(lift, f.vL, f.vR + off, sc, r);
    let P = pose, W = world;
    if (sc.swapRate && swapLeft <= 0 && r() < sc.swapRate / (sc.fps || 30)) swapLeft = sc.swapLen[0] + Math.floor(r() * (sc.swapLen[1] - sc.swapLen[0]));
    if (swapLeft > 0) { P = swapLR(P); W = swapLR(W); swapLeft--; }
    if (sc.jumpRate && jumpLeft <= 0 && r() < sc.jumpRate / (sc.fps || 30)) jumpLeft = 2 + Math.floor(r() * 6);
    if (jumpLeft > 0) { P = P.map((q) => ({ ...q, x: q.x + 0.3 })); jumpLeft--; }
    if (sc.dropRate && f.t > dropUntil && r() < sc.dropRate / (sc.fps || 30)) dropUntil = f.t + sc.dropLen[0] + r() * (sc.dropLen[1] - sc.dropLen[0]);
    const poses = [], worlds = [];
    if (!(f.t <= dropUntil)) { poses.push(P); worlds.push(W); }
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

const total = { done: 0, counted: 0, extra: 0, doubled: 0, short: 0, unclear: 0, runs: 0 }; const bad = [];
for (const lift of Object.keys(LIFTS)) {
  if (want.length && !want.some((w) => lift.toLowerCase().includes(w.toLowerCase()))) continue;
  for (const who of WHO[lift] || ['B']) for (const [sn, sc] of Object.entries(SCEN)) {
    if ((LIFTS[lift].both === 'pair' || who !== 'B') && sc.offsetR) continue;
    if (LIFTS[lift].both === 'pair' && sc.swapRate) continue;
    for (const seed of [1, 2, 3]) {
      const { frames, segs } = buildFrames(lift, who, sc, seed * 97 + sn.length);
      const res = run(lift, frames);
      if (process.env.DBG === `${lift}/${who}/${sn}/${seed}`) {
        for (const g of segs) if (g.ph === 'up' || g.ph === 'down') console.log('  seg', g.ph, g.i, g.t0.toFixed(2), g.t1.toFixed(2));
        for (const e of res.events) console.log('  rep', e.t.toFixed(2), e.rep.result, e.rep.bottom.toFixed(0), e.rep.top.toFixed(0), 'top at', e.rep.topT.toFixed(2), e.rep.side ?? '');
      }
      const nReps = segs.filter((g) => g.ph === 'up').length;
      const fullReps = segs.filter((g) => g.ph === 'up' && !(sc.depth && sc.depth(g.i) < 1)).length;
      // Which real rep each added rep belongs to: the one whose up..down window holds its top time. A second rep
      // in the same window is a doubled rep (added while lowering); one in no window is extra.
      const repWin = segs.filter((g) => g.ph === 'up').map((g) => { const dn = segs.find((h) => h.ph === 'down' && h.i === g.i); return { i: g.i, t0: g.t0 - 0.3, t1: dn.t1 + 0.3 }; });
      const byRep = new Map(); let extra = 0, doubled = 0;
      for (const ev of res.events) {
        const w = repWin.find((x) => ev.rep.topT >= x.t0 && ev.rep.topT <= x.t1);
        if (!w) { extra++; continue; }
        byRep.set(w.i, (byRep.get(w.i) || 0) + 1);
        if (byRep.get(w.i) > 1) doubled++;
      }
      const counted = res.reps.filter((x) => x.result === 'counted').length, short = res.reps.filter((x) => x.result === 'short').length, unclear = res.reps.filter((x) => x.result === 'unclear').length;
      total.done += fullReps; total.counted += Math.min(counted, fullReps); total.extra += extra; total.doubled += doubled; total.short += short; total.unclear += unclear; total.runs++;
      const okRun = counted === fullReps && extra === 0 && doubled === 0 && short === nReps - fullReps && unclear === 0;
      if (!okRun) bad.push(`${lift.padEnd(14)} ${who.padEnd(3)} ${sn.padEnd(10)} seed${seed}: counted ${counted}/${fullReps}, short ${short}, unclear ${unclear}, extra ${extra}, doubled ${doubled}`);
    }
  }
}
for (const b of bad) console.log(b);
console.log(`\n${total.runs} runs · counted ${total.counted}/${total.done} (${(100 * total.counted / total.done).toFixed(1)}%) · extra ${total.extra} · doubled ${total.doubled} · short ${total.short} · unclear ${total.unclear} · imperfect runs ${bad.length}`);
