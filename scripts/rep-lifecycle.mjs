#!/usr/bin/env node
// Rep lifecycle regression: one completed concentric gives exactly one counted rep, whatever happens in its
// hold and its eccentric (repEngine.js createLifecycle). Every set here is synthetic:
//   - the lift session (liftSession.js: both sides followed on their own, as the camera page runs every lift
//     but squat, bench and deadlift) fed liftDemo.js skeletons, and
//   - the height counter (squat, bench, deadlift: createReturnCounter behind the page's median + One Euro
//     filter) fed a height trace in body-length %,
// under the scenarios that used to add reps (holds of 3, 10 and 30 s, a sag and re-lift, shaking, corrective
// movements, a rapid eccentric and its bounce, jitter, duplicated frames), the ones that must give none (an
// eccentric with no concentric, a static hold, jitter), sets of 10 (fast, slow, paused, rapid eccentric), and
// occlusion with re-acquisition. Each runs at 30 fps, at 30 fps with dropped frames and uneven timing, at 15
// and at 60 fps. Every window is a length of time, never a number of frames.
//
//   node scripts/rep-lifecycle.mjs [lift …] [--scen=a,b] [--fast] [-v]
//     --fast   30 fps only        -v   every row, not only the failures
// Exits 1 if a scenario the lifecycle must get right fails; known limitations are listed, not failed.
// The unit tests (features/standard/__tests__/repLifecycle.test.js) run a part of this matrix.
import { pathToFileURL } from 'node:url';
import { createLiftSession } from '../features/standard/services/liftSession.js';
import { demoLiftPose, DEMO_RANGE } from '../features/standard/services/liftDemo.js';
import { createReturnCounter, HEIGHT_DEFAULTS, medianEuro } from '../features/standard/services/repEngine.js';

export function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const gauss = (r) => { let u = 0; for (let i = 0; i < 6; i++) u += r(); return u - 3; };
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, k))))) / 2;

/** The exercises: the lift each runs on, who moves (one arm, both, alternating), and how the set begins. */
export const EXERCISES = [
  { name: 'Bicep curl', lift: 'curl', who: ['one', 'both', 'alternating'] },
  { name: 'Triceps pushdown', lift: 'triceps', who: ['one', 'both'] },
  { name: 'Chest press', lift: 'press', who: ['both'] },
  { name: 'Chest fly', lift: 'fly', who: ['both'] },
  { name: 'Lat pulldown', lift: 'pulldown', who: ['both'] },
  { name: 'Lateral raise', lift: 'lateralRaise', who: ['both', 'one'] },
  { name: 'Hack squat', lift: 'hackSquat', who: ['both'], eccFirst: true },
  { name: 'Leg extension', lift: 'legExtension', who: ['both', 'one'] },
  { name: 'Leg curl', lift: 'legCurl', who: ['both'] },
  { name: 'Hip thrust', lift: 'hipThrust', who: ['both'] },
  { name: 'Bench press', lift: 'bench', height: [72, 100], eccFirst: true },
  { name: 'Back squat', lift: 'squat', height: [55, 100], eccFirst: true },
  { name: 'Deadlift', lift: 'deadlift', height: [40, 90], invert: true },
  // Beyond the list: the other lifts the lift session runs.
  { name: 'Dip', lift: 'dip', who: ['both'], eccFirst: true, extra: true },
  { name: 'Row', lift: 'row', who: ['both'], extra: true },
  { name: 'Shoulder press', lift: 'shoulderPress', who: ['both'], extra: true },
];

/**
 * The scenarios: progress through the rep (0 = the start, 1 = the finish) over time, and what the camera
 * adds. `want` is the counted reps the set must give; `mandatory` marks the sixteen the lifecycle is held to.
 */
export const SCENARIOS = {
  normal: { want: 1, mandatory: true, label: 'normal eccentric', reps: 1 },
  rapidEcc: { want: 1, mandatory: true, label: 'rapid eccentric', reps: 1, down: 0.25, rebound: 0.12 },
  hold3: { want: 1, mandatory: true, label: '3 s hold', reps: 1, top: 3, tremor: 0.02 },
  hold10: { want: 1, mandatory: true, label: '10 s hold', reps: 1, top: 10, tremor: 0.02 },
  hold30: { want: 1, mandatory: true, label: '30 s hold', reps: 1, top: 30, tremor: 0.02 },
  holdRapid: { want: 1, mandatory: true, label: 'hold then rapid eccentric', reps: 1, top: 10, tremor: 0.02, down: 0.25, rebound: 0.12 },
  shaking: { want: 1, mandatory: true, label: 'shaking at the top', reps: 1, top: 5, tremor: 0.08, tremorHz: 7 },
  corrective: { want: 1, mandatory: true, label: 'corrective movements', reps: 1, top: 8, corrective: [[0.2, 0.6], [0.3, 0.8], [0.25, 0.5]] },
  eccOnly: { want: 0, mandatory: true, label: 'eccentric without a concentric', startTop: true },
  staticHold: { want: 0, mandatory: true, label: 'static hold without a concentric', static: 15 },
  jitter: { want: 0, mandatory: true, label: 'jitter', static: 15, noiseP: 0.04, spikes: 0.03 },
  fast10: { want: 10, mandatory: true, label: '10 fast reps', reps: 10, up: 0.45, top: 0.05, down: 0.45, rest: 0.1 },
  slow10: { want: 10, mandatory: true, label: '10 slow reps', reps: 10, up: 3, top: 0.5, down: 4, rest: 1 },
  paused10: { want: 10, mandatory: true, label: '10 paused reps', reps: 10, up: 1, top: 2, down: 1.5, rest: 2, tremor: 0.02 },
  rapidEcc10: { want: 10, mandatory: true, label: '10 reps, rapid eccentrics', reps: 10, up: 1, top: 0.2, down: 0.25, rest: 0.6, rebound: 0.12 },
  duplicate: { want: 1, mandatory: true, label: 'every frame delivered three times', reps: 1, dup: true },
  // Beyond the sixteen.
  sagHold: { want: 1, label: '12 s hold, sagging 40% and re-lifted 3 times', reps: 1, top: 12, sag: 0.4 },
  sagOnce: { want: 1, label: 'a hold that sags 45% once and is re-lifted', reps: 1, top: 6, sag: 0.45, sagN: 1 },
  sag25: { want: 1, label: '12 s hold, sagging 25% 3 times', reps: 1, top: 12, sag: 0.25 },
  staticMid: { want: 0, label: 'static half way', static: 15, staticAt: 0.5 },
  hold10x5: { want: 5, label: '5 reps, each held 10 s', reps: 5, top: 10, tremor: 0.02, rest: 1 },
  occludedHold: { want: 1, hidden: true, label: 'the limb hidden 2 s during a 10 s hold', reps: 1, top: 10, tremor: 0.02, occlude: { ph: 'top', after: 3, secs: 2 } },
  occludedEcc: { want: 1, hidden: true, label: 'the eccentric hidden, found again at the start', reps: 1, top: 1, down: 0.8, occlude: { ph: 'down', after: 0, secs: 0.8 } },
  lostBetween: { want: 5, hidden: true, label: '5 reps, lost 1.5 s between reps 2 and 3', reps: 5, rest: 1.5, occlude: { ph: 'rest', nth: 2, after: 0, secs: 99 } },
  dismount30: { want: 1, label: 'the weight returned after the set (30% of the range)', reps: 1, dismount: 0.3 },
  dismount50: { want: 1, shortOk: true, label: 'the weight returned after the set (50% of the range)', reps: 1, dismount: 0.5 },
  dismount: { want: 1, known: 'a return of 80% of the range at rep speed is a rep by the joint angle alone', label: 'the weight returned after the set (80%)', reps: 1, dismount: 0.8 },
};

/** Frame delivery: 30 fps; 30 fps with 10% dropped and uneven timing; 15 fps; 60 fps. */
export const CONDITIONS = [
  { name: '30 fps', fps: 30, seed: 1 },
  { name: '30 fps, 10% dropped, uneven timing', fps: 30, seed: 2, drop: 0.1, tJit: 0.3 },
  { name: '15 fps', fps: 15, seed: 3 },
  { name: '60 fps', fps: 60, seed: 4 },
];

// A set: segments of progress over time. Returns p(t), the phase there, and the set's length.
function plan(o) {
  const segs = []; let t = 0;
  const add = (dur, f, ph) => { segs.push({ t0: t, t1: t + dur, f, ph }); t += dur; };
  const reps = o.reps ?? 1, ef = !!o.eccFirst;
  const hold = (i, depth) => {
    const top = o.top ?? 0.3, corr = o.corrective || [];
    if (corr.length && top > 0) {
      const gap = top / (corr.length + 1);
      for (const [share, secs] of corr) { add(Math.max(0.05, gap - secs / 2), () => depth, 'top'); add(secs, (k) => depth - share * Math.sin(Math.PI * k), 'top'); }
      add(Math.max(0.05, gap), () => depth, 'top');
    } else if (o.sag && top > 0) {
      const n = o.sagN ?? 3, part = top / n;
      for (let j = 0; j < n; j++) { add(part * 0.85, (k) => depth - o.sag * k, 'top'); add(part * 0.15, (k) => ease(depth - o.sag, depth, k), 'top'); }
    } else add(top, () => depth, 'top');
  };
  const ecc = (from) => { add(o.down ?? 1.5, (k) => ease(from, 0, k), 'down'); if (o.rebound) { add(0.15, (k) => ease(0, o.rebound, k), 'bounce'); add(0.2, (k) => ease(o.rebound, 0, k), 'bounce'); } };
  if (o.startTop) { add(2, () => 1, 'rest'); ecc(1); add(4, () => 0, 'rest'); return finish(segs, t); } // handed the weight at the top
  if (o.static != null) { add(o.static, () => o.staticAt ?? (ef ? 1 : 0), 'rest'); return finish(segs, t); }
  add(2, () => (ef ? 1 : 0), 'rest');
  for (let i = 0; i < reps; i++) {
    if (ef) { ecc(1); add(o.rest ?? 0.15, () => 0, 'rest'); add(o.up ?? 1, (k) => ease(0, 1, k), 'up'); hold(i, 1); }
    else { add(o.up ?? 1, (k) => ease(0, 1, k), 'up'); hold(i, 1); ecc(1); add(i === reps - 1 ? 0 : o.rest ?? 0.6, () => 0, 'rest'); }
  }
  if (o.dismount) {
    if (ef) { add(1.0, (k) => ease(1, 1 - o.dismount, k), 'return'); add(0.6, (k) => ease(1 - o.dismount, 1 - 0.3 * o.dismount, k), 'return'); add(1, () => 1 - 0.3 * o.dismount, 'return'); }
    else { add(1.2, () => 0, 'rest'); add(0.8, (k) => ease(0, o.dismount, k), 'return'); add(0.4, () => o.dismount, 'return'); add(0.8, (k) => ease(o.dismount, 0, k), 'return'); }
  }
  add(2.5, () => (ef && !o.dismount ? 1 : ef ? 1 - 0.3 * o.dismount : 0), 'rest');
  return finish(segs, t);
}
function finish(segs, T) {
  return { T, at: (t) => { const s = segs.find((g) => t >= g.t0 && t < g.t1) || segs[segs.length - 1]; return { p: s.f((t - s.t0) / Math.max(1e-9, s.t1 - s.t0)), ph: s.ph, t0: s.t0 }; } };
}

/** The frames of a set: progress p, phase, and whether the camera saw the lifter (occlusion). */
export function frames(sc, { fps = 30, drop = 0, seed = 1, tJit = 0 } = {}) {
  const r = rng(seed), P = plan(sc), out = [];
  const hz = sc.tremorHz ?? 6, ph0 = r() * 6;
  const occ = sc.occlude; let seen = -1, lastPh = null, phT0 = 0;
  for (let n = 0; n / fps < P.T; n++) {
    if (drop && r() < drop) continue;
    const t = n / fps + (tJit ? ((r() - 0.5) * tJit) / fps : 0);
    let { p, ph, t0 } = P.at(n / fps);
    if (t0 !== phT0 || ph !== lastPh) { if (ph !== lastPh) { if (occ && ph === occ.ph) seen++; phT0 = t0; } lastPh = ph; }
    const hidden = !!occ && ph === occ.ph && (occ.nth == null || seen === occ.nth) && n / fps - phT0 >= occ.after && n / fps - phT0 < occ.after + occ.secs;
    if (sc.tremor && ph === 'top') p += sc.tremor * Math.sin(2 * Math.PI * hz * t + ph0) + (sc.tremor * 0.4 * gauss(r)) / 2;
    if (sc.noiseP) p += (sc.noiseP * gauss(r)) / 2;
    if (sc.spikes && r() < sc.spikes) p += (r() < 0.5 ? -1 : 1) * (0.2 + 0.3 * r());
    out.push({ t, p, ph, hidden });
    if (sc.dup) out.push({ t, p, ph, hidden }, { t: t + 1e-4, p, ph, hidden });
  }
  out.at = (tt) => P.at(Math.max(0, tt)).p; // the movement itself (no noise), for the hidden far arm
  return out;
}

const RIGHT = new Set([12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);
const ARM = new Set([13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
function poseFor(lift, vL, vR, r, ghost) {
  const a = demoLiftPose(lift, vL), b = vL === vR ? a : demoLiftPose(lift, vR);
  const pose = a.pose.map((q, i) => ({ ...(RIGHT.has(i) ? b.pose[i] : q) }));
  const world = a.world.map((q, i) => ({ ...(RIGHT.has(i) ? b.world[i] : q) }));
  for (const q of pose) { q.x += (r() - 0.5) * 0.004; q.y += (r() - 0.5) * 0.004; }
  for (const q of world) { q.x += (r() - 0.5) * 0.004; q.y += (r() - 0.5) * 0.004; q.z += (r() - 0.5) * 0.004; }
  if (ghost) for (const i of RIGHT) if (ARM.has(i)) pose[i].visibility = 0.35 + 0.3 * r(); // the far arm half hidden
  return { pose, world };
}

/**
 * One set through the lift session. who: 'one' (the left works, the right rests), 'both', 'alternating'
 * (one rep each, left first), 'ghost' (one arm; the hidden far arm copies its movement 0.3 s late).
 */
export function runLift(lift, sc0, who, cond, { eccFirst = false } = {}) {
  const sc = { ...sc0, eccFirst };
  const [start, fin] = DEMO_RANGE[lift];
  const val = (p) => start + (fin - start) * p;
  const s = createLiftSession(lift, { tolPct: 0.2 }), r = rng(cond.seed * 7 + 3), events = [];
  const fr = frames(sc, cond);
  let repIdx = 0, lastPh = 'rest';
  for (const f of fr) {
    if (f.ph === 'up' && lastPh !== 'up') repIdx++;
    lastPh = f.ph;
    if (f.hidden) { s.push(f.t, [], [], 1280, 720, null); continue; }
    let vL, vR;
    if (who === 'both') vL = vR = val(f.p);
    else if (who === 'ghost') {
      vL = val(f.p);
      let g = fr.at(f.t - 0.3);
      if (sc.noiseP) g += (sc.noiseP * gauss(r)) / 2;
      if (sc.spikes && r() < sc.spikes) g += (r() < 0.5 ? -1 : 1) * (0.2 + 0.3 * r());
      vR = val(g * 0.85);
    } else {
      const working = who === 'alternating' ? (repIdx % 2 ? 'L' : 'R') : 'L';
      vL = working === 'L' ? val(f.p) : start; vR = working === 'R' ? val(f.p) : start;
    }
    const { pose, world } = poseFor(lift, vL, vR, r, who === 'ghost');
    const out = s.push(f.t, [pose], [world], 1280, 720, null);
    for (const ev of out.events) events.push({ t: f.t, ...ev });
  }
  return { ...s.summary(), events, reps: s.reps, diagnostics: s.diagnostics() };
}

/** One set through the height counter, as the camera page runs squat, bench and deadlift. */
export function runHeight(lift, sc0, cond, { range, invert = false, eccFirst = false }) {
  const sc = { ...sc0, eccFirst };
  const [lo, hi] = range;
  const rc = createReturnCounter({ ...HEIGHT_DEFAULTS, invert }), euro = medianEuro(), r = rng(cond.seed * 11 + 5), events = [];
  for (const f of frames(sc, cond)) {
    if (f.hidden) { rc.push(f.t, NaN, false); continue; }
    const v = lo + (hi - lo) * f.p + (0.3 * gauss(r)) / 2;
    const ev = rc.push(f.t, euro.filter(v, f.t), true);
    if (ev) events.push({ t: f.t, ...ev });
  }
  return { ...rc.summary(), events, reps: rc.reps, log: rc.log };
}

/** One exercise × scenario × who × condition. */
export function run(ex, scName, who, cond) {
  const sc = SCENARIOS[scName];
  const res = ex.height
    ? runHeight(ex.lift, sc, cond, { range: ex.height, invert: !!ex.invert, eccFirst: !!ex.eccFirst })
    : runLift(ex.lift, sc, who, cond, { eccFirst: !!ex.eccFirst });
  // Part of the set out of view: the height counter doesn't count what it didn't see whole (a rep whose turn
  // or bottom was hidden is unclear; after a loss it starts again from where it finds the body). There, the
  // test is that nothing extra is counted: never more than was done.
  const underOk = !!sc.hidden && !!ex.height;
  const exact = underOk
    ? res.counted <= sc.want && res.counted + res.short + res.unclear <= sc.want
    : res.counted === sc.want && (sc.shortOk ? res.unclear === 0 : res.short + res.unclear === 0);
  return { ...res, want: sc.want, exact, under: underOk && res.counted < sc.want };
}

/** Who moves, for an exercise: its own list (the height lifts: the whole body). */
export const whosOf = (ex) => (ex.height ? ['body'] : ex.who);

function main(argv) {
  const verbose = argv.includes('-v'), fast = argv.includes('--fast');
  const only = (argv.find((a) => a.startsWith('--scen=')) || '--scen=').slice(7).split(',').filter(Boolean);
  const lifts = argv.filter((a) => !a.startsWith('-'));
  const conds = fast ? CONDITIONS.slice(0, 1) : CONDITIONS;
  const rows = [], failed = [], known = [], under = [];
  let total = 0, exactN = 0;
  // The far arm half hidden, copying the working arm late: a known weakness (it's not one of the sixteen).
  const plan = EXERCISES.map((ex) => [ex, ex.lift === 'curl' ? [...whosOf(ex), 'ghost'] : whosOf(ex)]);
  for (const [ex, whos] of plan) {
    if (lifts.length && !lifts.some((w) => ex.lift.toLowerCase().includes(w.toLowerCase()))) continue;
    for (const [name, sc] of Object.entries(SCENARIOS)) {
      if (only.length && !only.includes(name)) continue;
      for (const who of whos) {
        if (who === 'alternating' && (sc.reps ?? 1) < 2) continue;
        const res = conds.map((c) => run(ex, name, who, c));
        const bad = res.filter((x) => !x.exact);
        total += res.length; exactN += res.length - bad.length;
        const cell = res.map((x) => `${x.counted}${x.short ? `+${x.short}s` : ''}${x.unclear ? `+${x.unclear}u` : ''}`).join('  ');
        const isKnown = !!sc.known || who === 'ghost';
        if (bad.length) (isKnown ? known : failed).push(`${ex.name} (${who}) · ${sc.label}`);
        if (res.some((x) => x.under)) under.push(`${ex.name} · ${sc.label}: ${res.map((x) => x.counted).join(' ')} of ${sc.want}`);
        if (bad.length || verbose) rows.push(`${ex.name.padEnd(17)} ${who.padEnd(12)} ${name.padEnd(13)} want ${String(sc.want).padStart(2)}  got ${cell}${bad.length ? (isKnown ? '   (known)' : '   <<') : ''}`);
      }
    }
  }
  console.log(`conditions: ${conds.map((c) => c.name).join(' | ')}`);
  console.log(rows.join('\n'));
  console.log(`\n${exactN}/${total} runs exact (counted = expected; no short or unclear rep unless the scenario allows it)`);
  if (known.length) console.log(`known limitations (not failed): ${known.length} rows`);
  if (under.length) console.log(`under-counted with part of the set out of view (never over): ${under.join('; ')}`);
  if (failed.length) { console.log(`FAILED: ${failed.length} rows`); process.exitCode = 1; }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main(process.argv.slice(2));
