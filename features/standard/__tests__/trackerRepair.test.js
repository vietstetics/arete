// The velocity-tracker repair (December 2026): early reps, the hand hidden mid-rep, reading the same set
// again, and holds at the top. Synthetic sets only: what real clips show is checked by
// scripts/tracker-repair.mjs over the recorded poses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiftSession } from '../services/liftSession.js';
import { demoLiftPose, DEMO_RANGE } from '../services/liftDemo.js';
import { concentricVelocity } from '../services/velocity.js';

const FPS = 30;
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;
const L_WRIST = 15, R_WRIST = 16, L_HAND = [17, 19, 21], R_HAND = [18, 20, 22];

/** A set of one value per frame, both sides together. tops: seconds held at the top, per rep. */
function setFrames(lift, { reps = 5, lead = 1.5, up = 1, top = () => 0.25, down = 1.3, rest = 0.6, tail = 1.2, jitter = 0 } = {}) {
  const [start, finish] = DEMO_RANGE[lift];
  const segs = []; let t = 0;
  const add = (dur, ph, i, f) => { segs.push({ t0: t, t1: t + dur, ph, i, f }); t += dur; };
  add(lead, 'rest', -1, () => start);
  for (let i = 0; i < reps; i++) {
    add(up, 'up', i, (k) => ease(start, finish, k));
    add(top(i), 'top', i, (k, tt) => finish + jitter * Math.sin(tt * 17) * (finish - start));
    add(down, 'down', i, (k) => ease(finish, start, k)); add(rest, 'rest', i, () => start);
  }
  if (tail) add(tail, 'rest', reps, () => start);
  const frames = [];
  for (let n = 0; n / FPS < t; n++) {
    const tt = n / FPS, s = segs.find((g) => tt >= g.t0 && tt < g.t1) || segs[segs.length - 1];
    frames.push({ t: tt, v: s.f(Math.min(1, (tt - s.t0) / (s.t1 - s.t0)), tt), ph: s.ph, i: s.i });
  }
  return frames;
}

function run(lift, frames, { seed = 1, edit = null } = {}) {
  const s = createLiftSession(lift), r = rng(seed), outs = [];
  for (const f of frames) {
    const { pose, world } = demoLiftPose(lift, f.v);
    for (const q of pose) { q.x += (r() - 0.5) * 0.004; q.y += (r() - 0.5) * 0.004; }
    for (const q of world) { q.x += (r() - 0.5) * 0.004; q.y += (r() - 0.5) * 0.004; q.z += (r() - 0.5) * 0.004; }
    if (edit) edit(f, pose, world);
    outs.push(s.push(f.t, [pose], [world], 1280, 720, null));
  }
  return { s, outs, ...s.summary() };
}
const speeds = (s) => s.reps.map((rep) => { const v = concentricVelocity(s.traceOf(rep), rep.startT - 0.15, rep.topT + 0.15); return v ? Math.round(v.mv * 1e6) / 1e6 : null; });
const show = (s) => JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)]));

test('reading the same set five times gives the same reps and the same speed for each', () => {
  const frames = setFrames('curl', { reps: 6 });
  const first = run('curl', frames, { seed: 7 });
  const ref = { reps: show(first.s), v: JSON.stringify(speeds(first.s)) };
  for (let k = 0; k < 4; k++) {
    // Another set read in between (a fresh session each time, nothing carried over).
    run('shoulderPress', setFrames('shoulderPress', { reps: 3 }), { seed: 11 + k });
    const again = run('curl', frames, { seed: 7 });
    assert.equal(show(again.s), ref.reps);
    assert.equal(JSON.stringify(speeds(again.s)), ref.v);
  }
});

test('the first rep counts when the set starts straight away, for every lift kind', () => {
  for (const lift of ['curl', 'triceps', 'shoulderPress', 'pulldown', 'lateralRaise', 'legExtension']) {
    const { s, counted } = run(lift, setFrames(lift, { reps: 4, lead: 0.1 }), { seed: 3 });
    assert.equal(counted, 4, `${lift}: ${show(s)}`);
  }
});

test('a clip that starts part way up a rep does not count that rep', () => {
  const all = setFrames('curl', { reps: 5 });
  // From half way up rep 1.
  const t0 = all.find((f) => f.ph === 'up' && f.i === 0).t + 0.5;
  const frames = all.filter((f) => f.t >= t0).map((f) => ({ ...f, t: f.t - t0 }));
  const { s, counted } = run('curl', frames, { seed: 5 });
  assert.equal(counted, 4, show(s));
  assert.ok(s.reps.every((x) => x.topT > 1 || x.result !== 'counted'), `the cut rep was counted: ${show(s)}`);
});

test('a dumbbell hiding the hand mid-rep: the rep still counts, from the wrist, with no speed spike', () => {
  const frames = setFrames('curl', { reps: 6 });
  // Rep 4's lift: the hand points gone, the wrist faint (the model still places it from the forearm).
  const hide = (f, pose) => {
    if (!(f.i === 3 && (f.ph === 'up' || f.ph === 'top'))) return;
    for (const i of [L_WRIST, R_WRIST]) pose[i].visibility = 0.3;
    for (const i of [...L_HAND, ...R_HAND]) pose[i].visibility = 0.05;
  };
  const clear = run('curl', frames, { seed: 9 });
  const hidden = run('curl', frames, { seed: 9, edit: hide });
  assert.equal(hidden.counted, 6, show(hidden.s));
  const src = hidden.s.sourcesOf(hidden.s.reps[3]);
  assert.ok((src.wrist || 0) > 0.3, `rep 4 not read from the wrist: ${JSON.stringify(src)}`);
  // The hidden rep's speed stays near the same rep seen clearly (no jump at the hand-over).
  const a = speeds(clear.s)[3], b = speeds(hidden.s)[3];
  assert.ok(Math.abs(b - a) / a < 0.1, `speed ${b} vs ${a} seen clearly`);
  // No frame-to-frame jump bigger than the clear set's biggest.
  const step = (s) => { const tr = s.traceOf(s.reps[3]); let m = 0; for (let i = 1; i < tr.length; i++) if (Number.isFinite(tr[i].y) && Number.isFinite(tr[i - 1].y)) m = Math.max(m, Math.abs(tr[i].y - tr[i - 1].y)); return m; };
  assert.ok(step(hidden.s) <= step(clear.s) * 1.5 + 1e-9, `jump ${step(hidden.s)} vs ${step(clear.s)}`);
  // Back in view afterwards: the reps after count as before.
  assert.deepEqual(hidden.s.reps.slice(4).map((x) => x.result), ['counted', 'counted']);
});

test('the hand and the wrist both lost: nothing is made up for the rep', () => {
  const frames = setFrames('curl', { reps: 6 });
  const lose = (f, pose) => {
    if (!(f.i === 3 && (f.ph === 'up' || f.ph === 'top'))) return;
    for (const i of [L_WRIST, R_WRIST, ...L_HAND, ...R_HAND]) pose[i].visibility = 0.05;
  };
  const { s, outs } = run('curl', frames, { seed: 9, edit: lose });
  const rep4 = s.reps.find((x) => x.topT > frames.find((f) => f.i === 3 && f.ph === 'up').t && x.topT < frames.find((f) => f.i === 4 && f.ph === 'up').t);
  assert.ok(!rep4 || rep4.result !== 'counted', `a rep nobody saw was counted: ${show(s)}`);
  // The page is told why: the hand, hidden.
  assert.ok(outs.some((o) => !o.ok && o.why === 'hidden' && o.part === 'hand' && o.lostFor > 0.5));
  // The reps either side still count.
  assert.ok(s.reps.filter((x) => x.result === 'counted').length >= 5, show(s));
});

test('a lateral raise never needs the wrist', () => {
  const frames = setFrames('lateralRaise', { reps: 5 });
  const { s, counted } = run('lateralRaise', frames, { seed: 2, edit: (f, pose) => { for (const i of [L_WRIST, R_WRIST, ...L_HAND, ...R_HAND]) pose[i].visibility = 0.05; } });
  assert.equal(counted, 5, show(s));
});

test('holds at the top: one rep each, however long, and a still clip counts none', () => {
  for (const lift of ['curl', 'shoulderPress', 'legExtension']) {
    const brief = run(lift, setFrames(lift, { reps: 4, top: () => 0.8 }), { seed: 4 });
    assert.equal(brief.counted, 4, `${lift} brief: ${show(brief.s)}`);
    const long = run(lift, setFrames(lift, { reps: 4, top: () => 4, jitter: 0.04 }), { seed: 4 });
    assert.equal(long.counted, 4, `${lift} long with jitter: ${show(long.s)}`);
    assert.equal(long.s.reps.length, 4, `${lift} long: ${show(long.s)}`);
    // The last rep ends held at the top (the clip stops there).
    const last = run(lift, setFrames(lift, { reps: 3, top: (i) => (i === 2 ? 3 : 0.25), tail: 0 }).filter((f, i, a) => !(f.i === 2 && (f.ph === 'down' || f.ph === 'rest'))), { seed: 4 });
    assert.equal(last.s.reps.length, 3, `${lift} final hold: ${show(last.s)}`);
    // A set resumed after a long rest at the bottom: one rep each still.
    const resumed = run(lift, setFrames(lift, { reps: 4, rest: 6 }), { seed: 4 });
    assert.equal(resumed.counted, 4, `${lift} resumed: ${show(resumed.s)}`);
    // Standing still the whole clip.
    const still = run(lift, setFrames(lift, { reps: 0, lead: 12 }), { seed: 4 });
    assert.equal(still.s.reps.length, 0, `${lift} still: ${show(still.s)}`);
  }
});
