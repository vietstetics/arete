// Regression tests for the bugs reported against rep counting and body-tracked speed (velocity overhaul,
// Dec 2026). Each test names the bug it guards. The ones marked "(failed before)" failed on the code at
// commit 4d4779e and pass now; the others passed then too and stay as guards.
// The set is played through the lift session exactly as the camera page runs it: every frame, every body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiftSession } from '../services/liftSession.js';
import * as trackers from '../services/liftTrackers.js';
import { demoLiftPose, DEMO_RANGE } from '../services/liftDemo.js';
import { concentricVelocity } from '../services/velocity.js';

const { LIFTS, createLiftTracker } = trackers;
const ALL = Object.keys(LIFTS);
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const ease = (a, b, k) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2;

/**
 * A set in the lift's own value, every limb together, in seconds (never frames): lead (held at the start
 * first), then reps of up / top / down / rest. up may be a function of the rep (an explosive first rep).
 * bounce: after lowering, the weight rebounds that share of the rep and settles (0.3 s). depth(i): the share
 * of the range rep i reaches. hideUntil: nobody in the picture before then (found mid-lift).
 * Returns frames { t, v, i, ph, hidden } and each rep's [start, end] time.
 */
function plan(lift, { reps = 6, lead = 1.5, up = 1, top = 0.25, down = 1.3, rest = 0.6, bounce = 0, depth = () => 1, hideUntil = 0, fps = 30 } = {}) {
  const [start, finish] = DEMO_RANGE[lift];
  const segs = []; let t = 0;
  const add = (dur, ph, i, f) => { segs.push({ t0: t, t1: t + dur, ph, i, f }); t += dur; };
  add(lead, 'rest', -1, () => start);
  const times = [];
  for (let i = 0; i < reps; i++) {
    const fin = start + (finish - start) * depth(i), u = typeof up === 'function' ? up(i) : up, t0 = t;
    add(u, 'up', i, (k) => ease(start, fin, k));
    add(top, 'top', i, () => fin);
    if (bounce) {
      const dur = down + 0.3, b = start + (fin - start) * bounce;
      add(dur, 'down', i, (k) => { const s = k * dur; return s < down ? ease(fin, start, s / down) : start + (b - start) * Math.sin((Math.PI * (s - down)) / 0.3); });
    } else add(down, 'down', i, (k) => ease(fin, start, k));
    add(rest, 'rest', i, () => start);
    times.push([t0, t]);
  }
  add(1.5, 'rest', reps, () => start);
  const frames = [];
  for (let n = 0; n / fps < t; n++) {
    const tt = n / fps, s = segs.find((g) => tt >= g.t0 && tt < g.t1);
    frames.push({ t: tt, v: s.f((tt - s.t0) / (s.t1 - s.t0)), i: s.i, ph: s.ph, hidden: tt < hideUntil });
  }
  return { frames, times };
}

/** The picture turned by deg about its middle (the lifter lying or inclined, filmed side-on), the 3D with it. */
function turn({ pose, world }, deg, vw = 1280, vh = 720) {
  if (!deg) return { pose, world };
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return {
    pose: pose.map((q) => { const x = (q.x - 0.5) * vw, y = (q.y - 0.5) * vh; return { ...q, x: 0.5 + (c * x - s * y) / vw, y: 0.5 + (s * x + c * y) / vh }; }),
    world: world.map((q) => ({ ...q, x: c * q.x - s * q.y, y: s * q.x + c * q.y })),
  };
}

/** Plays a set through a session. Returns the session and the reps the page would add, in order. */
function run(lift, frames, { seed = 1, noise = 0.006, front = false, deg = 0 } = {}) {
  const s = createLiftSession(lift), r = rng(seed), added = [];
  for (const f of frames) {
    let poses = [], worlds = [];
    if (!f.hidden) {
      const { pose, world } = turn(demoLiftPose(lift, f.v, { front }), deg);
      for (const q of pose) { q.x += gauss(r) * noise * 0.4; q.y += gauss(r) * noise * 0.4; }
      for (const q of world) { q.x += gauss(r) * noise; q.y += gauss(r) * noise; q.z += gauss(r) * noise * 2; }
      poses = [pose]; worlds = [world];
    }
    const out = s.push(f.t, poses, worlds, 1280, 720, null);
    for (const ev of out.events) if ((ev.type === 'rep' || ev.type === 'standard') && !ev.merged && ev.rep) added.push(ev.rep);
  }
  return { s, added, ...s.summary() };
}
const show = (s) => JSON.stringify(s.reps.map((x) => [x.result, +(x.topT ?? NaN).toFixed(2)]));
/** Which planned rep a counted rep is: the one whose time holds its top. */
const repOf = (times, rep) => times.findIndex(([a, b]) => rep.topT >= a && rep.topT <= b);

test('10 full reps give exactly 10 on every lift: normal lowering, a dropped weight, a drop that bounces', () => {
  const bad = [];
  for (const lift of ALL) {
    for (const [name, o] of [['normal', {}], ['fast drop', { down: 0.15 }], ['drop + bounce', { down: 0.15, bounce: 0.25 }]]) {
      const { frames } = plan(lift, { reps: 10, ...o });
      const { s, counted, short, unclear, added } = run(lift, frames, { seed: 3 });
      if (counted !== 10 || short + unclear !== 0 || added.length !== 10) bad.push(`${lift} ${name}: ${counted} counted, ${short} short, ${unclear} unclear, ${added.length} added ${show(s)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('lifting from the very first frame counts rep 1 on every lift (failed before: press, row, pull-up)', () => {
  // Lifts that first decide how to read the body (press and row: the hands' size or the joints; the
  // pull-up: the body's size in the picture) used to skip the frames spent deciding, and rep 1 with them.
  const bad = [];
  for (const lift of ALL) {
    const { frames, times } = plan(lift, { lead: 0 });
    const { s, counted } = run(lift, frames, { seed: 5 });
    const first = s.reps.find((x) => x.result === 'counted');
    if (counted !== 6 || !first || repOf(times, first) !== 0) bad.push(`${lift}: ${counted} counted ${show(s)}`);
  }
  assert.deepEqual(bad, []);
});

test('an explosive first rep (0.3 s up) moments after the camera finds you counts on every lift (failed before: press, row, pull-up)', () => {
  const bad = [];
  for (const lift of ALL) {
    const { frames, times } = plan(lift, { lead: 0.3, up: (i) => (i === 0 ? 0.3 : 1) });
    const { s, counted } = run(lift, frames, { seed: 6 });
    const first = s.reps.find((x) => x.result === 'counted');
    if (counted !== 6 || !first || repOf(times, first) !== 0) bad.push(`${lift}: ${counted} counted ${show(s)}`);
  }
  assert.deepEqual(bad, []);
});

test('found half way up rep 1: that half rep never counts, and the 5 after it all do (failed before)', () => {
  // The camera first sees the lifter already lifting: the start of rep 1 was never seen, so it can't be
  // judged a full rep. Before, the first reading was taken as the start and the half rep counted.
  const bad = [];
  for (const lift of ALL) {
    const { frames, times } = plan(lift, { lead: 0, hideUntil: 0.5 });
    const { s } = run(lift, frames, { seed: 7 });
    const counted = s.reps.filter((x) => x.result === 'counted').map((x) => repOf(times, x));
    if (counted.includes(0) || [1, 2, 3, 4, 5].some((i) => !counted.includes(i))) bad.push(`${lift}: counted reps ${JSON.stringify(counted)} ${show(s)}`);
  }
  assert.deepEqual(bad, []);
});

test('fatigue: reps that shrink at the end of a set are short, and the standard stays rep 1’s (failed before: hip abduction)', () => {
  // Hip machines read the knees' gap against the hips' width: the width taken frame by frame (noisy in 3D)
  // put hip abduction's standard 20 units past its real finish. It is now a 1 s running median.
  const depth = (i) => [1, 1, 0.97, 0.95, 0.92, 0.9, 0.7, 0.62][i];
  const bad = [];
  for (const lift of ALL) {
    const { frames, times } = plan(lift, { reps: 8, depth });
    const { s } = run(lift, frames, { seed: 8 });
    const res = Array.from({ length: 8 }, (_, i) => s.reps.find((x) => repOf(times, x) === i)?.result ?? 'missed');
    const std = s.standard, [start, finish] = DEMO_RANGE[lift];
    const keptFinish = std && Math.abs(std.finish - finish) <= 0.12 * Math.abs(start - finish);
    if (res.slice(0, 6).some((x) => x !== 'counted') || res.slice(6).some((x) => x !== 'short') || !keptFinish) bad.push(`${lift}: ${JSON.stringify(res)} standard ${std && [std.start, std.finish].map(Math.round)}`);
  }
  assert.deepEqual(bad, []);
});

test('camera angle: a rep filmed edge-on to its movement is flagged, face-on passes (failed before: no check)', () => {
  assert.equal(typeof trackers.viewScore, 'function', 'no camera-angle check');
  const check = (lift, front) => {
    const { frames } = plan(lift);
    const { s } = run(lift, frames, { seed: 9, front });
    return s.reps.filter((x) => x.result === 'counted').map((x) => s.viewCheck(x));
  };
  // A curl moves front-to-back (the phone must be side-on); a lateral raise moves out to the sides (the
  // phone in front or behind); a pull-up moves straight up (anywhere).
  for (const [lift, good, bad] of [['curl', false, true], ['legExtension', false, true], ['lateralRaise', true, false], ['shoulderPress', true, false]]) {
    const ok = check(lift, good), flagged = check(lift, bad);
    assert.ok(ok.length >= 5 && ok.every((v) => v.ok && v.score >= trackers.VIEW_MIN), `${lift} filmed well: ${JSON.stringify(ok)}`);
    assert.ok(flagged.length && flagged.every((v) => !v.ok), `${lift} filmed edge-on: ${JSON.stringify(flagged)}`);
    assert.ok(flagged.every((v) => v.advice === trackers.VIEW_ADVICE[LIFTS[lift].plane]));
  }
  for (const front of [false, true]) assert.ok(check('pullUp', front).every((v) => v.ok && v.score > 0.99), 'level pull-up from either yaw');
  const { frames } = plan('pullUp');
  const rolled = run('pullUp', frames, { deg: 55, noise: 0 }).s;
  assert.ok(rolled.reps.length && rolled.reps.every(r => !rolled.viewCheck(r).ok), 'a severely rolled phone foreshortens body rise');
});

test('lying down or inclined, a curl and a leg extension read the same speed as upright', () => {
  // Filmed side-on, the lifter on a bench or lying: the whole picture is turned, and the body-frame reading
  // (and the speed taken from it) must not change. Without camera noise, so only the turn differs (with
  // this file's noise, six identical reps already spread ±7% about their mean: that is a limit of one rep's
  // speed, not of the turn).
  for (const lift of ['curl', 'legExtension']) {
    const speeds = (deg) => {
      const { frames } = plan(lift);
      const { s } = run(lift, frames, { seed: 10, deg, noise: 0 });
      const unit = s.tracker.unit;
      return s.reps.filter((x) => x.result === 'counted').map((x) => concentricVelocity(s.traceOf(x), x.startT - 0.15, x.topT + 0.15).mv * unit);
    };
    const upright = speeds(0);
    assert.equal(upright.length, 6, lift);
    for (const deg of [-45, -90, 30]) {
      const other = speeds(deg);
      assert.equal(other.length, 6, `${lift} at ${deg}°`);
      other.forEach((v, i) => assert.ok(Math.abs(v / upright[i] - 1) < 0.01, `${lift} at ${deg}°, rep ${i + 1}: ${v.toFixed(3)} vs ${upright[i].toFixed(3)}`));
    }
  }
});

test('the hands’ size is only used with the phone nearly straight in front (failed before: used 45° round)', () => {
  // Hands growing as they come towards the phone tell the push only when the phone is in front: from 45°
  // round they also slide across the picture and the joints read the push better (and give m/s). The
  // decision is made from how wide the shoulders look in the picture against the torso, with the model's
  // 3D agreeing for a narrow build (whose shoulders look narrow even straight on).
  const pressAt = (yaw, build = 1) => {
    const tr = createLiftTracker('press'), c = Math.cos((yaw * Math.PI) / 180), sn = Math.sin((yaw * Math.PI) / 180);
    for (let i = 0; i < 60; i++) {
      const { world } = demoLiftPose('press', 42);
      // A narrower build: the shoulders closer together (build × their spread), the arms with them.
      const mx = (world[11].z + world[12].z) / 2;
      for (const i of [11, 12, 13, 14, 15, 16]) world[i].z = mx + (world[i].z - mx) * build;
      // Turned yaw° from side-on about the vertical; pictured as the demo pictures (0.42 of the height a metre).
      const P = world.map((q) => ({ x: c * q.x + sn * q.z, y: q.y, z: -sn * q.x + c * q.z }));
      const pose = P.map((q) => ({ x: 0.5 + (q.x * 0.42 * 720) / 1280, y: 0.28 + q.y * 0.42, z: q.z, visibility: 0.98 }));
      const hands = [15, 16].map((w) => Array.from({ length: 21 }, (_, j) => ({ x: pose[w].x + (j % 5) * 0.006, y: pose[w].y + Math.floor(j / 5) * 0.006 })));
      tr.push(i / 30, [pose], [P], 1280, 720, hands);
    }
    return tr.mode;
  };
  assert.equal(pressAt(90), 'palm', 'straight in front');
  assert.equal(pressAt(45), 'joints', '45° round');
  assert.equal(pressAt(0), 'joints', 'side-on');
  // Shoulders 85% as wide as average: straight on, the picture reads only 0.85, and the model's 3D says
  // straight on, so it's palm; 45° round it's still the joints.
  assert.equal(pressAt(90, 0.85), 'palm', 'narrow build, straight in front');
  assert.equal(pressAt(45, 0.85), 'joints', 'narrow build, 45° round');
});
