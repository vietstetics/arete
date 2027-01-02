// The lift session (what the camera page runs for every lift but squat, bench and deadlift): each side
// followed on its own, every frame from the first, every body in the picture handed over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiftSession, sameRep } from '../services/liftSession.js';
import { createLiftTracker, LIFTS, unswap } from '../services/liftTrackers.js';
import { demoLiftPose, DEMO_RANGE } from '../services/liftDemo.js';
import { concentricVelocity, repConcentric } from '../services/velocity.js';
import { createFrameClock } from '../../velocity/services/live/frameClock.js';

const FPS = 30;
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const RIGHT = new Set([12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

/**
 * A set as per-frame values for the left and right limbs. who per rep: 'L', 'R' or 'B' (both).
 * The limb not lifting stays at the start. Returns frames { t, vL, vR, ph, i } (ph: 'up' | 'top' | 'down' | 'rest').
 */
function setFrames(lift, who, { reps = 6, lead = 1.5, up = 1, top = 0.25, down = 1.3, rest = 0.6, depth = () => 1 } = {}) {
  const [start, finish] = DEMO_RANGE[lift];
  const segs = []; let t = 0;
  const add = (dur, ph, i, f) => { segs.push({ t0: t, t1: t + dur, ph, i, f }); t += dur; };
  add(lead, 'rest', -1, () => start);
  for (let i = 0; i < reps; i++) {
    const fin = start + (finish - start) * depth(i);
    add(up, 'up', i, (k) => ease(start, fin, k)); add(top, 'top', i, () => fin); add(down, 'down', i, (k) => ease(fin, start, k)); add(rest, 'rest', i, () => start);
  }
  add(1.2, 'rest', reps, () => start);
  const whoOf = typeof who === 'function' ? who : () => who;
  const frames = [];
  for (let n = 0; n / FPS < t; n++) {
    const tt = n / FPS, s = segs.find((g) => tt >= g.t0 && tt < g.t1), v = s.f((tt - s.t0) / (s.t1 - s.t0));
    const w = s.i >= 0 && s.i < reps ? whoOf(s.i) : null;
    frames.push({ t: tt, vL: w === 'L' || w === 'B' ? v : start, vR: w === 'R' || w === 'B' ? v : start, ph: s.ph, i: s.i });
  }
  return frames;
}

/** One frame's pose: the left limb at vL, the right at vR, with a little camera noise. */
function poseAt(lift, vL, vR, r, noise = 0.004) {
  const a = demoLiftPose(lift, vL), b = vL === vR ? a : demoLiftPose(lift, vR);
  const pose = a.pose.map((q, i) => ({ ...(RIGHT.has(i) ? b.pose[i] : q) }));
  const world = a.world.map((q, i) => ({ ...(RIGHT.has(i) ? b.world[i] : q) }));
  for (const q of pose) { q.x += (r() - 0.5) * noise; q.y += (r() - 0.5) * noise; }
  for (const q of world) { q.x += (r() - 0.5) * noise; q.y += (r() - 0.5) * noise; q.z += (r() - 0.5) * noise; }
  return { pose, world };
}
const swapLR = (p) => p.map((q, i) => (i >= 11 && i <= 32 ? p[i % 2 ? i + 1 : i - 1] : q));

/** Runs frames through a session; edit(frame, pose, world) may change a frame (or return null: nobody seen). */
function run(lift, frames, { seed = 1, edit = null, extra = null } = {}) {
  const s = createLiftSession(lift), r = rng(seed), events = [];
  for (const f of frames) {
    let { pose, world } = poseAt(lift, f.vL, f.vR, r);
    let poses = [pose], worlds = [world];
    if (edit) { const e = edit(f, pose, world); if (e === null) { poses = []; worlds = []; } else if (e) { poses = [e.pose]; worlds = [e.world]; } }
    if (extra) { const x = extra(f); if (x) { poses.push(x.pose); worlds.push(x.world); } }
    const out = s.push(f.t, poses, worlds, 1280, 720, null);
    for (const ev of out.events) events.push({ t: f.t, ...ev });
  }
  return { s, events, ...s.summary() };
}

test('pivoting hip thrust tracks hip height independently of the moving backrest', () => {
  const random = rng(1);
  for (const movingHips of [false, true]) {
    const s = createLiftSession('hipThrust', { linkedBar: true });
    for (const f of setFrames('hipThrust', 'B', { reps: 4 })) {
      const { pose, world } = poseAt('hipThrust', f.vL, f.vR, random);
      for (const i of [11,12]) {
        pose[i].x = 0.7;
        pose[i].y = 0.35 + f.vL / 500;
        pose[i+12].x = 0.5;
        pose[i+12].y = 0.4 + (movingHips ? f.vL / 250 : 0);
      }
      s.push(f.t, [pose], [world], 1280, 720);
    }
    assert.equal(s.reps.length, movingHips ? 4 : 0);
    for (const rep of s.reps) {
      assert.equal(rep.result, 'counted');
      assert.ok(repConcentric(s.traceOf(rep), rep, s.reps)?.mv > 0);
    }
  }
});

test('machine hip thrust ignores an opening partial rise before the first descent', () => {
  const s = createLiftSession('hipThrust', { linkedBar: true });
  const random = rng(3);
  for (let i=0; i<150; i++) {
    const { pose, world } = poseAt('hipThrust', 58, 58, random);
    const phase = Math.min(1,i/12) - Math.min(1,Math.max(0,(i-50)/20)) +
      Math.min(1,Math.max(0,(i-80)/20)) - Math.min(1,Math.max(0,(i-110)/20));
    for (const j of [11,12]) {
      pose[j].x = 0.7;
      pose[j].y = 0.4;
      pose[j+12].x = 0.5;
      pose[j+12].y = 0.6 - phase*0.2;
    }
    s.push(i/FPS, [pose], [world], 1280, 720);
  }
  assert.equal(s.reps.length, 1);
  assert.ok(s.reps[0].liftT > 2);
});

test('machine hip thrust asks for review after a long pause and accepts confirmation', () => {
  const random = rng(3);
  const s = createLiftSession('hipThrust', { linkedBar: true });
  let offset = 0;
  for (const f of setFrames('hipThrust', 'B', { reps: 5, up: 0.45, down: 0.5, rest: 0.2 })) {
    const { pose, world } = poseAt('hipThrust', f.vL, f.vR, random);
    for (const i of [11,12]) {
      pose[i].x = 0.7;
      pose[i].y = 0.4;
      pose[i+12].x = 0.5;
      pose[i+12].y = 0.4 + f.vL / 250;
    }
    if (f.i === 4 && !offset) {
      for (let j=0; j<4*FPS; j++) s.push(f.t+j/FPS, [pose], [world], 1280, 720);
      offset = 4;
    }
    s.push(f.t+offset, [pose], [world], 1280, 720);
  }
  assert.equal(s.summary().counted, 4);
  assert.equal(s.reps.at(-1).reviewRack, true);
  s.override(5, 'counted');
  assert.equal(s.summary().counted, 5);
  assert.equal(s.reps.at(-1).reviewRack, false);
});

test('supported row flags a cropped working wrist even with high pose confidence', () => {
  const s = createLiftSession('row', { rowArm: 'L' });
  const { pose, world } = poseAt('row', 96, 96, rng(1));
  pose[15].x = 1.05;
  pose[15].visibility = 1;
  s.push(0, [pose], [world], 1280, 720);
  const view = s.viewCheck({ side: 'L', startT: 0, topT: 0.5 });
  assert.equal(view.ok, false);
  assert.equal(view.reason, 'cropped');
});

for (const side of ['L','R']) test(`supported row ${side}: ignore the free hand and the downward handle release`, () => {
  const s = createLiftSession('row', { rowArm: side });
  const random = rng(9);
  const frames = setFrames('row', i => i === 0 ? (side === 'L' ? 'R' : 'L') : side,
    { reps: 5, up: 0.45, down: 0.6 });
  for (const f of frames) {
    const { pose, world } = poseAt('row', f.vL, f.vR, random);
    const sign = side === 'L' ? -1 : 1;
    for (const i of [11,12]) {
      pose[i].x = 0.5;
      pose[i].y = 0.3;
      pose[i+12].x = 0.5 - sign * 0.1;
      pose[i+12].y = 0.65;
      const k = (96 - (i === 11 ? f.vL : f.vR)) / 51;
      pose[i+4].x = 0.5 + sign * (0.16 - 0.2 * k);
      pose[i+4].y = 0.52 + (f.i === 4 ? 0.18 : -0.08) * k;
    }
    s.push(f.t, [pose], [world], 1280, 720);
  }
  assert.deepEqual(s.sides, [side]);
  assert.equal(s.tracker.mode, 'joints');
  assert.deepEqual(s.reps.map(r => r.side), [side, side, side]);
});

for (const lift of Object.keys(DEMO_RANGE)) test(`${lift}: camera and upload agree on identical frames`, () => {
  const frames = setFrames(lift, 'B', { reps: 3 });
  function track(file, magnification = 1) {
    const clock = createFrameClock();
    const session = createLiftSession(lift);
    for (const { t, vL } of frames) {
      const { pose, world } = demoLiftPose(lift, vL, { vw: 1280, vh: 720, front: LIFTS[lift].plane === 'frontal' });
      // Project a wider centred view at the same distance. Joint
      // positions change in pixels, while the physical movement is fixed.
      if (magnification !== 1) for (const p of pose) {
        p.x = 0.5 + magnification * (p.x - 0.5);
        p.y = 0.5 + magnification * (p.y - 0.5);
      }
      const captureTime = 5240 + 1000 * t + 9 * Math.sin(t * 12);
      const time = clock.time(t, captureTime + 35, { file, captureTime });
      session.push(time / 1000, [pose], [world], 1280, 720);
    }
    assert.equal(session.summary().counted, 3);
    return session.reps.map(rep => {
      const speed = repConcentric(session.traceOf(rep), rep, session.reps)?.mv;
      assert.ok(speed > 0, `missing concentric velocity for rep ${rep.n}`);
      return speed;
    });
  }
  const live = track(false), uploaded = track(true);
  assert.equal(live.length, uploaded.length);
  live.forEach((speed, i) => assert.ok(Math.abs(speed - uploaded[i]) < 0.001, `${speed} vs ${uploaded[i]}`));
  const wide = track(false, 0.5);
  live.forEach((speed, i) => assert.ok(Math.abs(speed - wide[i]) < 0.001, `0.5× scale: ${speed} vs ${wide[i]}`));
});

for (const lift of ['triceps', 'row']) test(`linked ${lift} keeps the lifter when another person enters the picture`, () => {
  const session = createLiftSession(lift, { linkedBar: true });
  const random = rng(7);
  for (const f of setFrames(lift, 'B')) {
    const { pose, world } = poseAt(lift, f.vL, f.vR, random);
    const other = pose.map(p => ({ ...p, x: p.x + 0.4 }));
    const out = f.i >= 3 ? session.push(f.t, [other, pose], [world, world], 1280, 720)
      : session.push(f.t, [pose], [world], 1280, 720);
    if (f.i >= 3 && out.lm) assert.ok(Math.abs(out.lm[11].x - pose[11].x) < 0.2);
  }
  assert.equal(session.summary().counted, 6);
});

test('alternating curls: every rep of both arms counts, each on its own arm', () => {
  const frames = setFrames('curl', (i) => (i % 2 ? 'R' : 'L'));
  const { s, counted, short, unclear } = run('curl', frames);
  assert.equal(counted, 6, JSON.stringify(s.reps.map((x) => [x.side, x.result])));
  assert.equal(short + unclear, 0);
  assert.deepEqual(s.reps.map((x) => x.side), ['L', 'R', 'L', 'R', 'L', 'R']);
  // Each arm has its own standard (its own rep 1).
  assert.ok(s.standards.L && s.standards.R);
});

test('one-arm curls: the resting arm never counts, whichever arm works', () => {
  for (const arm of ['L', 'R']) {
    const { s, counted, short, unclear } = run('curl', setFrames('curl', arm), { seed: arm === 'L' ? 3 : 4 });
    assert.equal(counted, 6, `${arm}: ${JSON.stringify(s.reps.map((x) => [x.side, x.result]))}`);
    assert.equal(short + unclear, 0);
    assert.ok(s.reps.every((x) => x.side === arm), `${arm}: a rep on the resting arm`);
  }
});

test('both arms together: one rep each time, not two', () => {
  const { s, counted, short, unclear } = run('curl', setFrames('curl', 'B'));
  assert.equal(counted, 6);
  assert.equal(s.reps.length, 6);
  assert.equal(short + unclear, 0);
  assert.ok(s.reps.every((x) => x.both), 'a rep seen by only one arm');
});

function positionedCurl(angle, dx = 0, scale = 1) {
  const { pose, world } = demoLiftPose('curl', angle);
  return { pose: pose.map(p => ({ ...p, x: 0.5 + dx + scale * (p.x - 0.5), y: 0.28 + scale * (p.y - 0.28) })), world };
}

test('arm motion walking to and from the station cannot set ROM, add reps or change the speed of the working set', () => {
  const set = setFrames('curl', 'B', { reps: 3 });
  function replay(walk) {
    const session = createLiftSession('curl');
    function send(t, angle, dx, scale) {
      const p = positionedCurl(angle, dx, scale);
      session.push(t, [p.pose], [p.world], 1280, 720);
    }
    // Deliberately make the arm swing large enough to count as a curl.
    function steps(start, leaving) {
      for (let i = 0; i < 60; i++) {
        const progress = i / 60;
        const [dx, size] = walk(leaving ? progress : 1 - progress);
        send(start + i / FPS, ease(165, 60, progress * 4), dx, size);
      }
    }
    if (walk) steps(0, false);
    assert.equal(session.reps.length, 0);
    assert.equal(session.standard, null);
    for (const f of set) send(2 + f.t, f.vL, 0, 1);
    assert.equal(session.summary().counted, 3);
    if (walk) steps(2 + set.at(-1).t + 1 / FPS, true);
    return session.reps.map(r => [r.result, r.topT, repConcentric(session.traceOf(r), r, session.reps).mv.toFixed(3)]);
  }
  const baseline = replay(null);
  assert.deepEqual(replay(d => [d * 0.42, 1]), baseline);
  assert.deepEqual(replay(d => [0, 1 + 1.6 * d]), baseline);
});

test('a lone replacement after a long gap cannot inherit the set, even after a single rep', () => {
  const s = createLiftSession('curl');
  const set = setFrames('curl', 'B', { reps: 1 });
  let tick = 0;
  const send = (...people) => s.push(tick++ / FPS, people.map(p => p.pose), people.map(p => p.world), 1280, 720);
  for (const f of set) send(positionedCurl(f.vL));
  assert.equal(s.summary().counted, 1);
  const before = s.standard;
  for (let i = 0; i < 3 * FPS; i++) send();
  for (const [dx, size] of [[0.29, 1], [0, 1.8]]) {
    for (const f of set) {
      const frame = send(positionedCurl(f.vL, dx, size));
      assert.equal(frame.lm, null);
      assert.equal(frame.ok, false);
    }
  }
  assert.equal(s.reps.length, 1);
  assert.deepEqual(s.standard, before);
  for (const f of set) send(positionedCurl(f.vL));
  assert.equal(s.summary().counted, 2);
  s.reset();
  for (const f of set) send(positionedCurl(f.vL, 0.29));
  assert.equal(s.summary().counted, 1);
});

test('busy gym follows the centred lifter, even if the larger neighbour moves first and detector order changes', () => {
  const s = createLiftSession('curl', { busyGym: true });
  const set = setFrames('curl', 'B', { reps: 2 });
  let tick = 0;
  const send = people => s.push(tick++ / FPS, people.map(p => p.pose), people.map(p => p.world), 1280, 720);
  for (const f of set) send([positionedCurl(f.vL, 0.34, 1.25)]);
  assert.equal(s.reps.length, 0);
  for (const f of set) {
    const pair = [positionedCurl(f.vL), positionedCurl(165, 0.34, 1.25)];
    const frame = send(tick % 2 ? pair : pair.reverse());
    if (frame.lm) assert.ok(Math.abs(frame.lm[23].x - 0.5) < 0.15);
  }
  assert.equal(s.summary().counted, 2);
});

test('left and right swapped by the model while lowering add no reps (the curl-lowering bug)', () => {
  for (const who of ['L', 'B', 'alt']) {
    const frames = setFrames('curl', who === 'alt' ? (i) => (i % 2 ? 'R' : 'L') : who);
    // 6 frames swapped in the middle of every lowering, and 3 more near its end.
    const swapped = (f) => f.ph === 'down' && (() => { const seg = frames.filter((g) => g.ph === 'down' && g.i === f.i); const k = seg.indexOf(f); return (k >= 12 && k < 18) || (k >= 30 && k < 33); })();
    const { s, counted, events } = run('curl', frames, { seed: 7, edit: (f, pose, world) => (swapped(f) ? { pose: swapLR(pose), world: swapLR(world) } : undefined) });
    const added = events.filter((e) => (e.type === 'rep' || e.type === 'standard') && !e.merged);
    assert.equal(added.length, 6, `${who}: ${added.length} reps added (${JSON.stringify(s.reps.map((x) => [x.side, x.result, +x.topT.toFixed(2)]))})`);
    assert.equal(counted, 6, who);
  }
});

test('counts from the first frame: lifting the moment the camera finds you still gives rep 1', () => {
  const frames = setFrames('curl', 'L', { lead: 0.1 });
  const { s, counted } = run('curl', frames);
  assert.equal(counted, 6, JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)])));
  assert.ok(s.reps[0].isStandard && s.reps[0].topT < 1.5);
});

test('someone else in the picture never stops the count (every body goes in, the lifter is kept)', () => {
  const frames = setFrames('curl', 'L');
  // A bystander standing nearer the middle of the picture, listed first, the whole set.
  const r2 = rng(9);
  const bystander = () => {
    const b = demoLiftPose('curl', DEMO_RANGE.curl[0] + 8 * r2(), {});
    return { pose: b.pose.map((q) => ({ ...q, x: 0.5 + (q.x - 0.5) * 0.5, y: 0.45 + (q.y - 0.5) * 0.5 })), world: b.world };
  };
  const s = createLiftSession('curl'), r = rng(2);
  for (const f of frames) {
    const me = poseAt('curl', f.vL, f.vR, r), other = bystander();
    s.push(f.t, [other.pose, me.pose], [other.world, me.world], 1280, 720, null);
  }
  assert.equal(s.summary().counted, 6, JSON.stringify(s.reps.map((x) => [x.side, x.result])));
});

test('the camera losing the arm for a moment mid-lift still counts the rep (seen at both ends)', () => {
  const frames = setFrames('curl', 'L');
  const { s, counted } = run('curl', frames, { edit: (f) => (f.ph === 'up' && f.i === 3 && f.t % 1 > 0.2 && f.t % 1 < 0.45 ? null : undefined) });
  assert.equal(counted, 6, JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)])));
});

test('lifts on both sides at once (one bar, one machine): one rep each time', () => {
  for (const lift of ['shoulderPress', 'pulldown', 'legExtension', 'dip']) {
    const { s, counted, short, unclear } = run(lift, setFrames(lift, 'B'), { seed: 5 });
    assert.equal(counted, 6, `${lift}: ${JSON.stringify(s.reps.map((x) => [x.side, x.result]))}`);
    assert.equal(s.reps.length, 6, lift);
    assert.equal(short + unclear, 0, lift);
  }
});

test('lifts measured on both limbs together or the whole body (one tracker): fly, hip abduction, pull-up', () => {
  for (const lift of ['fly', 'hipAbduction', 'pullUp']) {
    const { s, counted } = run(lift, setFrames(lift, 'B'), { seed: 6 });
    assert.deepEqual(s.sides, [null]);
    assert.equal(counted, 6, `${lift}: ${JSON.stringify(s.reps.map((x) => x.result))}`);
  }
});

test("each rep's speed comes from its own arm's path", () => {
  const frames = setFrames('curl', (i) => (i % 2 ? 'R' : 'L'));
  const { s } = run('curl', frames);
  for (const rep of s.reps) {
    const v = concentricVelocity(s.traceOf(rep), rep.startT - 0.15, rep.topT + 0.15);
    assert.ok(v && v.mv > 0, `rep ${rep.n} (${rep.side}) has no speed`);
    // The resting arm's path over the same moment barely moves: had it been used, there'd be no speed.
    const other = s.traceOf({ side: rep.side === 'L' ? 'R' : 'L' });
    const still = concentricVelocity(other, rep.startT - 0.15, rep.topT + 0.15);
    assert.ok(!still || still.mv < 0.2 * v.mv, `rep ${rep.n}: the other arm's path moves as much`);
  }
});

test('the meter shows one side: its reading and its standard together', () => {
  const frames = setFrames('curl', (i) => (i % 2 ? 'R' : 'L'));
  const s = createLiftSession('curl'), r = rng(1);
  for (const f of frames) {
    const { pose, world } = poseAt('curl', f.vL, f.vR, r);
    const out = s.push(f.t, [pose], [world], 1280, 720, null);
    if (!out.standard || !Number.isFinite(out.value)) continue;
    // The reading is always on the scale of the standard shown with it (never one arm against the other's).
    const p = (out.standard.start - out.value) / (out.standard.start - out.standard.finish);
    assert.ok(p > -0.5 && p < 1.5, `at ${f.t.toFixed(2)}: ${out.value} against ${JSON.stringify(out.standard)}`);
    assert.equal(s.standard.start, out.standard.start);
  }
});

test('a rep 1 the camera partly lost counts once rep 2 shows it reached both ends, and the page is told', () => {
  // Rep 1's lift runs 1.5–2.5 s; the arm is unseen for its last 0.6 s, then seen at the top.
  const frames = setFrames('curl', 'L');
  const { s, events, counted } = run('curl', frames, { edit: (f) => (f.i === 0 && f.ph === 'up' && f.t > 1.9 ? null : undefined) });
  const first = events.find((e) => e.type === 'rep' || e.type === 'standard');
  assert.equal(first.type, 'rep', 'rep 1 should arrive first, unclear (it cannot set the standard)');
  const rj = events.find((e) => e.type === 'rejudged');
  assert.ok(rj, JSON.stringify(events.map((e) => [e.type, e.rep && e.rep.n, e.rep && e.rep.result])));
  assert.deepEqual(rj.counted, [1]);
  assert.equal(counted, 6, JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)])));
});

test('both arms, rep 1 seen whole by one arm only: the page is told the standard is set, once, on rep 1', () => {
  // The left arm is hidden for the end of rep 1's lift (its rep 1 is unclear); the right arm sees it whole.
  const frames = setFrames('curl', 'B');
  const hideL = (f, pose, world) => (f.i === 0 && f.ph === 'up' && f.t > 1.9 ? { pose: pose.map((q, i) => ([13, 15, 17, 19, 21].includes(i) ? { ...q, visibility: 0.05 } : q)), world } : undefined);
  const { s, events, counted } = run('curl', frames, { edit: hideL });
  const stds = events.filter((e) => e.type === 'standard');
  assert.equal(stds.length, 1, JSON.stringify(events.map((e) => [e.type, e.rep && e.rep.n, e.rep && e.rep.result, e.merged])));
  assert.equal(stds[0].rep.n, 1);
  assert.equal(counted, 6);
  assert.equal(s.reps.length, 6);
  assert.equal(stds[0].merged, true, 'rep 1 was first given by the arm that saw it in part');
});

test('nobody in the picture for half a second, early in the set, does not change the measure and wipe the reps', () => {
  // Triceps can be measured by the elbow or, filmed close, by the hand. Frames with nobody in them say
  // nothing about which: counted as the elbow unreadable, they switched the measure and restarted the count.
  for (const way of ['L', 'B']) {
    const frames = setFrames('triceps', way);
    const k = new Map(); let prev = null, n = 0;
    for (const f of frames) { n = prev && prev.ph === f.ph && prev.i === f.i ? n + 1 : 0; k.set(f, n); prev = f; }
    const { s, events, counted } = run('triceps', frames, { seed: 4, edit: (f) => (f.ph === 'up' && f.i === 1 && k.get(f) >= 10 && k.get(f) < 26 ? null : undefined) });
    assert.ok(!events.some((e) => e.type === 'restart'), `${way}: the count restarted`);
    assert.equal(counted, 6, `${way}: ${JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)]))}`);
  }
});

test('the model putting the body somewhere else, a frame at a time, during rep 1 does not wipe it', () => {
  // The whole skeleton thrown a third of the picture sideways on every other frame of rep 1's lift, before
  // the lifter has shown who they are (so the frame before the one they're found on is always elsewhere).
  // Followed for a moment at a time, that 'someone else' made no rep.
  const frames = setFrames('fly', 'B');
  const k = new Map(); let prev = null, n = 0;
  for (const f of frames) { n = prev && prev.ph === f.ph && prev.i === f.i ? n + 1 : 0; k.set(f, n); prev = f; }
  const jump = (f, pose, world) => (f.ph === 'up' && f.i === 0 && k.get(f) % 2 === 1 ? { pose: pose.map((q) => ({ ...q, x: q.x + 0.3 })), world } : undefined);
  for (const seed of [1, 2, 3]) {
    const { s, events, counted } = run('fly', frames, { seed, edit: jump });
    assert.ok(!events.some((e) => e.type === 'restart'), `seed ${seed}: the count restarted`);
    assert.equal(counted, 6, `seed ${seed}: ${JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)]))}`);
    assert.ok(s.reps[0].topT < 3, `seed ${seed}: rep 1 lost`);
  }
});

test('a body seen for one frame after a third of a second hidden, far off, is not taken as the lifter moving', () => {
  // A fly: the lifter's hands wide apart; someone walking in front hides them, and one frame shows the
  // walker's hands nearly together (as on a real clip: an extra rep). It must not be read.
  const tr = createLiftTracker('fly'), r = rng(3);
  let t = 0, before = null;
  for (; t < 2; t += 1 / FPS) { const { pose, world } = poseAt('fly', 360, 360, r); before = tr.push(t, [pose], [world], 1280, 720, null); }
  assert.ok(before.ok);
  for (let k = 0; k < 11; k++) { t += 1 / FPS; tr.push(t, [], [], 1280, 720, null); }
  t += 1 / FPS;
  const odd = poseAt('fly', 60, 60, r), m = tr.push(t, [odd.pose], [odd.world], 1280, 720, null);
  assert.ok(!m.ok, `a jump from ${Math.round(before.value)} after ${Math.round((12 / FPS) * 1000)} ms hidden was read: ${m.value}`);
});

test('every lift in the app: clean, with left and right swapped while lowering, and with the limb lost mid-lift, exactly 6 reps', () => {
  const bad = [];
  for (const lift of Object.keys(LIFTS)) {
    const ways = LIFTS[lift].both === false ? ['L', 'alt'] : ['B'];
    for (const way of ways) {
      const frames = setFrames(lift, way === 'alt' ? (i) => (i % 2 ? 'R' : 'L') : way);
      // Each frame's place in its phase (k-th frame of rep i's lowering, …).
      const k = new Map(); let prev = null, n = 0;
      for (const f of frames) { n = prev && prev.ph === f.ph && prev.i === f.i ? n + 1 : 0; k.set(f, n); prev = f; }
      const edits = {
        clean: null,
        // 6 frames swapped in the middle of every lowering, and 3 more near its end.
        swapped: (f, pose, world) => (f.ph === 'down' && ((k.get(f) >= 12 && k.get(f) < 18) || (k.get(f) >= 30 && k.get(f) < 33)) ? { pose: swapLR(pose), world: swapLR(world) } : undefined),
        // A quarter of a second unseen in the middle of rep 4's lift.
        dropout: (f) => (f.ph === 'up' && f.i === 3 && k.get(f) >= 9 && k.get(f) < 17 ? null : undefined),
      };
      for (const [name, edit] of Object.entries(edits)) {
        const { s, events, counted } = run(lift, frames, { seed: 11, edit });
        const added = events.filter((e) => (e.type === 'rep' || e.type === 'standard') && !e.merged).length;
        if (added !== 6 || counted !== 6) bad.push(`${lift} ${way} ${name}: ${added} added, ${counted} counted ${JSON.stringify(s.reps.map((x) => [x.result, +x.topT.toFixed(2)]))}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('a wrist snapped to the wrong place for a few frames while lowering adds no rep (the glitch guard)', () => {
  // Mid-lowering, the model puts the lifting arm's wrist on its shoulder for 4 frames: read as is, the
  // elbow would shut and open again, a rep while going down. (A side swap repair can't fix one joint.)
  for (const arm of ['L', 'R']) {
    const frames = setFrames('curl', arm), [w, sh] = arm === 'L' ? [15, 11] : [16, 12];
    const k = new Map(); let prev = null, n = 0;
    for (const f of frames) { n = prev && prev.ph === f.ph && prev.i === f.i ? n + 1 : 0; k.set(f, n); prev = f; }
    const snap = (f, pose, world) => {
      if (!(f.ph === 'down' && k.get(f) >= 14 && k.get(f) < 18)) return undefined;
      const p = pose.map((q) => ({ ...q })), wd = world.map((q) => ({ ...q }));
      p[w] = { ...p[sh] }; wd[w] = { ...wd[sh] };
      return { pose: p, world: wd };
    };
    const { s, events, counted } = run('curl', frames, { seed: 12, edit: snap });
    const added = events.filter((e) => (e.type === 'rep' || e.type === 'standard') && !e.merged).length;
    assert.equal(added, 6, `${arm}: ${JSON.stringify(s.reps.map((x) => [x.side, x.result, +x.topT.toFixed(2)]))}`);
    assert.equal(counted, 6, arm);
  }
});

test('a side swap repair: left and right put back where they were a moment ago', () => {
  const r = rng(5), a = poseAt('curl', 165, 60, r), b = poseAt('curl', 165, 60, r);
  const swapped = { lm: swapLR(b.pose), w: swapLR(b.world) };
  const fixed = unswap(swapped, a.pose, 1280, 720, 300);
  for (const i of [11, 12, 13, 14, 15, 16]) assert.ok(Math.abs(fixed.lm[i].x - b.pose[i].x) < 1e-9 && Math.abs(fixed.lm[i].y - b.pose[i].y) < 1e-9, `landmark ${i} not put back`);
  // Not swapped: left as it is.
  const same = { lm: b.pose, w: b.world };
  assert.equal(unswap(same, a.pose, 1280, 720, 300), same);
});

test('sameRep: the two sides of one rep (overlapping in time), not two reps one after the other', () => {
  assert.ok(sameRep({ liftT: 1, startT: 0.9, topT: 2 }, { liftT: 1.1, startT: 1, topT: 2.1 }));
  assert.ok(!sameRep({ liftT: 1, startT: 0.9, topT: 2 }, { liftT: 3, startT: 2.9, topT: 4 }));
  // Tied sides (a bar): within half a second is the same rep, even if one side placed it early.
  assert.ok(sameRep({ liftT: 1, startT: 0.9, topT: 1.6 }, { liftT: 2, startT: 1.9, topT: 2.6 }, 0.5));
});
