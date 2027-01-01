import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepCounter, jointAngle, oneEuro, pickPerson, armVisibility } from '../services/repEngine.js';

// Simulated elbow angle at 30 fps. Each rep: hold at `bottom`, lift to `top`
// over `up` seconds, lower back over `down` seconds.
function curlTrace(reps, { fps = 30, noise = 0, seed = 1 } = {}) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const out = []; let t = 0;
  const hold = (a, secs) => { for (let i = 0; i < secs * fps; i++) { out.push({ t, a: a + noise * rnd(), ok: true }); t += 1 / fps; } };
  const move = (a0, a1, secs) => { const n = Math.round(secs * fps); for (let i = 1; i <= n; i++) { const k = (1 - Math.cos((Math.PI * i) / n)) / 2; out.push({ t, a: a0 + (a1 - a0) * k + noise * rnd(), ok: true }); t += 1 / fps; } };
  // Each lowering goes straight to the NEXT rep's bottom, like a real set.
  hold(reps[0].bottom, 0.8);
  reps.forEach((r, i) => {
    hold(r.bottom, 0.2);
    move(r.bottom, r.top, r.up ?? 1); hold(r.top, 0.15);
    const next = reps[i + 1] ? reps[i + 1].bottom : r.bottom;
    move(r.top, next, r.down ?? 1.2);
  });
  hold(reps[reps.length - 1].bottom, 1);
  return out;
}
const run = (trace, opts) => { const rc = createRepCounter(opts); const events = []; for (const f of trace) { const e = rc.push(f.t, f.a, f.ok); if (e) events.push(e); } return { rc, events }; };
const results = (rc) => rc.reps.map((r) => r.result);

test('rep 1 locks Start and Finish; matching reps all count', () => {
  const { rc, events } = run(curlTrace(Array(6).fill({ bottom: 170, top: 45 })));
  assert.equal(events[0].type, 'standard');
  assert.ok(Math.abs(rc.standard.start - 170) < 1 && Math.abs(rc.standard.finish - 45) < 1);
  assert.deepEqual(results(rc), Array(6).fill('counted'));
  assert.deepEqual(rc.summary(), { counted: 6, short: 0, unclear: 0 });
});

test('slower reps near failure still count — speed is never judged', () => {
  const reps = [1, 1, 1.4, 2, 2.8, 3.6].map((up) => ({ bottom: 170, top: 46, up }));
  const { rc } = run(curlTrace(reps));
  assert.deepEqual(results(rc), Array(6).fill('counted'));
});

test('missing the Finish (top) makes the rep short and worth zero', () => {
  const reps = [{ bottom: 170, top: 45 }, { bottom: 170, top: 45 }, { bottom: 170, top: 70 }, { bottom: 170, top: 95 }];
  const { rc } = run(curlTrace(reps));
  assert.deepEqual(results(rc), ['counted', 'counted', 'short', 'short']);
  assert.equal(rc.reps[2].shortFinish, true);
  assert.equal(rc.reps[2].shortStart, false);
  assert.equal(rc.summary().counted, 2);
});

test('not returning to the full stretch (Start) makes the next rep short', () => {
  const reps = [{ bottom: 170, top: 45 }, { bottom: 170, top: 45 }, { bottom: 140, top: 45 }, { bottom: 170, top: 45 }];
  const { rc } = run(curlTrace(reps));
  assert.deepEqual(results(rc), ['counted', 'counted', 'short', 'counted']);
  assert.equal(rc.reps[2].shortStart, true);
});

test('small camera wobble inside the tolerance band does not cost reps', () => {
  const reps = [{ bottom: 170, top: 45 }, { bottom: 166, top: 50 }, { bottom: 172, top: 48 }, { bottom: 165, top: 51 }];
  const { rc } = run(curlTrace(reps, { noise: 2 }));
  assert.deepEqual(results(rc), Array(4).fill('counted'));
});

test('jitter at rest never invents reps', () => {
  const { rc } = run(curlTrace([{ bottom: 170, top: 45 }], { noise: 6, seed: 7 }));
  assert.equal(rc.reps.length, 1);
});

test('losing the arm mid-rep, then seeing it reach the top, still counts the rep', () => {
  const trace = curlTrace(Array(3).fill({ bottom: 170, top: 45 }));
  // Drop ~0.8 s of tracking in the middle of rep 3's lift; the arm is seen again at the top.
  const t3 = trace.filter((f) => f.a < 120).map((f) => f.t);
  const mid = t3[Math.floor(t3.length * 0.8)];
  for (const f of trace) if (f.t > mid - 0.4 && f.t < mid + 0.4) f.ok = false;
  const { rc } = run(trace);
  assert.equal(rc.reps.length, 3);
  assert.equal(rc.summary().counted, 3);
});

test('losing the arm around the top marks it unclear, never short', () => {
  const trace = curlTrace(Array(3).fill({ bottom: 170, top: 45 }));
  // Rep 3: the arm is lost from halfway up until it is on the way back down (the top is never seen).
  const reps3 = trace.filter((f) => f.t > trace[trace.length - 1].t * 0.66);
  const lo = reps3.find((f) => f.a < 110).t, hi = reps3.filter((f) => f.a < 110).pop().t;
  for (const f of trace) if (f.t >= lo && f.t <= hi) f.ok = false;
  const { rc } = run(trace);
  assert.equal(rc.reps.length, 3);
  assert.equal(rc.reps[2].result, 'unclear');
  assert.equal(rc.summary().counted, 2);
});

test('re-lock makes the next full rep the new standard', () => {
  const rc = createRepCounter();
  for (const f of curlTrace([{ bottom: 150, top: 70 }, { bottom: 150, top: 70 }])) rc.push(f.t, f.a, f.ok);
  rc.relock();
  const t0 = rc.reps.length;
  let events = [];
  for (const f of curlTrace([{ bottom: 172, top: 44 }, { bottom: 150, top: 70 }])) { const e = rc.push(f.t + 100, f.a, f.ok); if (e) events.push(e); }
  assert.equal(events[0].type, 'standard');
  assert.ok(rc.standard.start > 168);
  assert.equal(rc.reps[t0 + 1].result, 'short'); // the old, shorter range now falls short
});

test('a short rep 1 can be corrected by the user afterwards', () => {
  const { rc } = run(curlTrace([{ bottom: 170, top: 45 }, { bottom: 170, top: 80 }]));
  assert.equal(rc.reps[1].result, 'short');
  rc.override(2, 'counted');
  assert.equal(rc.summary().counted, 2);
});

test('helpers: joint angle, smoothing, person lock, arm visibility', () => {
  assert.equal(Math.round(jointAngle({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 90);
  assert.equal(Math.round(jointAngle({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 0, y: 1 })), 180);
  const f = oneEuro(); let v; for (let i = 0; i < 30; i++) v = f.filter(100 + (i % 2 ? 4 : -4), i / 30);
  assert.ok(Math.abs(v - 100) < 4);
  const person = (cx, size, vis = 0.9) => { const p = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: vis })); p[11] = { x: cx - 0.05, y: 0.3, visibility: vis }; p[12] = { x: cx + 0.05, y: 0.3, visibility: vis }; p[23] = { x: cx - 0.05, y: 0.3 + size, visibility: vis }; p[24] = { x: cx + 0.05, y: 0.3 + size, visibility: vis }; return p; };
  const lifter = person(0.5, 0.4), passer = person(0.8, 0.5);
  assert.equal(pickPerson([lifter, passer], null), 1);                // largest first
  assert.equal(pickPerson([passer, lifter], { x: 0.5, y: 0.3 }), 1);  // then stays on the lifter
  assert.equal(pickPerson([passer], { x: 0.5, y: 0.3 }), -1);         // passer can't steal the track
  assert.ok(armVisibility(lifter, 'left') > 0.8);
});

test('easier standard: a curl that stops ~15° short of the top still counts', () => {
  const { rc } = run(curlTrace([{ bottom: 170, top: 45 }, { bottom: 170, top: 60 }, { bottom: 158, top: 45 }]));
  assert.deepEqual(results(rc), ['counted', 'counted', 'counted']);
});

// ── Squat / bench: down-and-up lifts judged when you come back up ───────
import { createReturnCounter, createHeightTracker, HEIGHT_DEFAULTS, midpoint } from '../services/repEngine.js';

// Height trace at 30 fps: stand at `start`, then per rep go down to `depth`,
// pause, and come back up to `lockout` (default: the starting height).
function squatTrace(reps, { start = 100, fps = 30, noise = 0, seed = 3 } = {}) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const out = []; let t = 0, v = start;
  const hold = (secs) => { for (let i = 0; i < secs * fps; i++) { out.push({ t, a: v + noise * rnd(), ok: true }); t += 1 / fps; } };
  const move = (to, secs) => { const v0 = v, n = Math.round(secs * fps); for (let i = 1; i <= n; i++) { v = v0 + (to - v0) * (1 - Math.cos((Math.PI * i) / n)) / 2; out.push({ t, a: v + noise * rnd(), ok: true }); t += 1 / fps; } };
  hold(1);
  for (const r of reps) { move(r.depth, r.down ?? 1.2); hold(0.3); move(r.lockout ?? start, r.up ?? 1); hold(r.rest ?? 0.6); }
  return out;
}
const runReturn = (trace) => { const rc = createReturnCounter(HEIGHT_DEFAULTS); const events = []; for (const f of trace) { const e = rc.push(f.t, f.a, f.ok); if (e) events.push({ ...e, t: f.t, v: f.a }); } return { rc, events }; };

test('leaving a squat station mid-descent cannot complete a rep on return or wipe a previous rep', () => {
  const rc = createReturnCounter(HEIGHT_DEFAULTS);
  const trace = squatTrace([{ depth: 52 }, { depth: 52 }, { depth: 52 }]);
  let interrupted = false;
  for (const { t, a } of trace) {
    rc.push(t, a);
    if (!interrupted && rc.reps.length === 1 && a < 55) {
      rc.interrupt();
      interrupted = true;
    }
  }
  assert.ok(interrupted);
  assert.equal(rc.reps.length, 2);
  assert.equal(rc.summary().counted, 2);
  assert.equal(rc.reps[0].isStandard, true);
});

test('squat: rep 1 locks lockout and depth; matching reps all count', () => {
  const { rc, events } = runReturn(squatTrace(Array(5).fill({ depth: 52 })));
  assert.equal(events[0].type, 'standard');
  assert.ok(Math.abs(rc.standard.start - 100) < 1 && Math.abs(rc.standard.finish - 52) < 1);
  assert.deepEqual(results(rc), Array(5).fill('counted'));
  for (const r of rc.reps) assert.ok(r.bottom > 99, `recorded lockout ${r.bottom.toFixed(1)} should be the real top`);
});

test('squat: a rep counts when you stand back up, not at the bottom', () => {
  const { events } = runReturn(squatTrace([{ depth: 52 }, { depth: 52 }]));
  for (const e of events) assert.ok(e.v > 85, `counted at height ${e.v.toFixed(1)}, should be near lockout`);
});

test('squat: a shallow rep is short (missed the depth)', () => {
  const { rc } = runReturn(squatTrace([{ depth: 52 }, { depth: 54 }, { depth: 72 }, { depth: 52 }]));
  assert.deepEqual(results(rc), ['counted', 'counted', 'short', 'counted']);
  assert.equal(rc.reps[2].shortFinish, true);
  assert.equal(rc.reps[2].shortStart, false);
});

test('squat: not standing all the way up makes that rep short; the next one still counts', () => {
  const { rc } = runReturn(squatTrace([{ depth: 52 }, { depth: 52, lockout: 80 }, { depth: 52 }]));
  assert.deepEqual(results(rc), ['counted', 'short', 'counted']);
  assert.equal(rc.reps[1].shortStart, true);
});

test('squat: staying at the bottom when the set ends is not a rep', () => {
  const trace = squatTrace([{ depth: 52 }, { depth: 52 }]);
  const end = trace[trace.length - 1].t;
  for (let i = 1; i <= 30; i++) trace.push({ t: end + i / 30, a: 100 - (48 * i) / 30, ok: true }); // goes down, never comes up
  const { rc } = runReturn(trace);
  assert.equal(rc.reps.length, 2);
});

test('squat: noise and small dips at the top never invent reps', () => {
  const trace = squatTrace([{ depth: 52 }, { depth: 92, down: 0.4, up: 0.4 }, { depth: 52 }], { noise: 2 });
  const { rc } = runReturn(trace);
  assert.equal(rc.reps.length, 2);
  assert.deepEqual(results(rc), ['counted', 'counted']);
});

// Synthetic poses in 0–1 image coordinates. `hipY` moves; feet stay planted.
function legPose({ hipY, ankleY = 0.85, kneeX = 0.5, vis = 0.95 }) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const kneeY = (hipY + ankleY) / 2;
  Object.assign(p, {
    11: { x: 0.46, y: hipY - 0.3, visibility: vis }, 12: { x: 0.54, y: hipY - 0.3, visibility: vis },
    23: { x: 0.46, y: hipY, visibility: vis }, 24: { x: 0.54, y: hipY, visibility: vis },
    25: { x: kneeX - 0.04, y: kneeY, visibility: vis }, 26: { x: kneeX + 0.04, y: kneeY, visibility: vis },
    27: { x: 0.46, y: ankleY, visibility: vis }, 28: { x: 0.54, y: ankleY, visibility: vis },
  });
  return p;
}

test('squat height: same reading whatever the thigh looks like, and the lines stay put', () => {
  const tr = createHeightTracker('squat');
  for (let i = 0; i < 10; i++) assert.equal(tr.calibrate(legPose({ hipY: 0.45 }), 720, 1280).ok, true);
  assert.equal(tr.lock(), true);
  const lineBefore = tr.lineY(52);
  // From behind the thigh foreshortens: here the knee also swings sideways.
  // Only hip height above the feet matters.
  const a = tr.measure(legPose({ hipY: 0.65, kneeX: 0.5 }), 720, 1280);
  const b = tr.measure(legPose({ hipY: 0.65, kneeX: 0.62 }), 720, 1280);
  assert.ok(Math.abs(a.value - 50) < 0.5 && Math.abs(b.value - 50) < 0.5);
  assert.ok(Math.abs(tr.lineY(52) - lineBefore) < 0.01, 'Start / Finish lines must not move with the body');
  assert.ok(Math.abs(tr.measure(legPose({ hipY: 0.45 }), 720, 1280).value - 100) < 0.5);
});

test('squat height: calibration waits for feet in frame and straight legs', () => {
  const tr = createHeightTracker('squat');
  const noFeet = legPose({ hipY: 0.45 }); noFeet[27].visibility = 0; noFeet[28].visibility = 0;
  assert.deepEqual(tr.calibrate(noFeet, 720, 1280), { ok: false, why: 'feet' });
  const bent = legPose({ hipY: 0.6, kneeX: 0.7 });
  assert.deepEqual(tr.calibrate(bent, 720, 1280), { ok: false, why: 'stand' });
  assert.equal(tr.lock(), false);
});

test('bench height: bar height above the shoulders, hands must be visible', () => {
  const pose = (wristY, wristVis = 0.95) => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
    Object.assign(p, {
      11: { x: 0.42, y: 0.6, visibility: 0.95 }, 12: { x: 0.58, y: 0.6, visibility: 0.95 },
      15: { x: 0.36, y: wristY, visibility: wristVis }, 16: { x: 0.64, y: wristY, visibility: wristVis },
    });
    return p;
  };
  const tr = createHeightTracker('bench');
  assert.deepEqual(tr.calibrate(pose(0.3, 0), 1280, 720), { ok: false, why: 'hands' });
  for (let i = 0; i < 10; i++) tr.calibrate(pose(0.3), 1280, 720);
  assert.equal(tr.lock(), true);
  // Shoulder width = 0.16 × 1280 = 204.8 px. Wrists at shoulder level read 100.
  assert.ok(Math.abs(tr.measure(pose(0.6), 1280, 720).value - 100) < 0.5);
  const lock = tr.measure(pose(0.3), 1280, 720).value;
  assert.ok(Math.abs(lock - (100 + (0.3 * 720 / 204.8) * 100)) < 0.5);
  assert.ok(Math.abs(tr.calValue - lock) < 0.5);
  assert.equal(tr.measure(pose(0.3, 0), 1280, 720).ok, false);
});

test('midpoint uses whichever side is visible', () => {
  const p = legPose({ hipY: 0.5 }); p[24].visibility = 0;
  const m = midpoint(p, [23, 24], 100, 100);
  assert.equal(m.n, 1); assert.ok(Math.abs(m.x - 46) < 1e-9);
});

// ── Deadlift: concentric first, from the floor ──────────────────────────
// Hand height at 30 fps: set up at `floor`, then per rep pull to `lockout`,
// hold, and lower back to `down` (default: the floor).
function deadliftTrace(reps, { floor = 30, fps = 30, noise = 0, seed = 5 } = {}) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const out = []; let t = 0, v = floor;
  const hold = (secs) => { for (let i = 0; i < secs * fps; i++) { out.push({ t, a: v + noise * rnd(), ok: true }); t += 1 / fps; } };
  const move = (to, secs) => { const v0 = v, n = Math.round(secs * fps); for (let i = 1; i <= n; i++) { v = v0 + (to - v0) * (1 - Math.cos((Math.PI * i) / n)) / 2; out.push({ t, a: v + noise * rnd(), ok: true }); t += 1 / fps; } };
  hold(1);
  for (const r of reps) { move(r.lockout ?? 88, r.up ?? 1); hold(0.4); move(r.down ?? floor, r.lower ?? 0.9); hold(r.rest ?? 0.5); }
  return out;
}
const runDeadlift = (trace) => { const rc = createReturnCounter({ ...HEIGHT_DEFAULTS, invert: true }); const events = []; for (const f of trace) { const e = rc.push(f.t, f.a, f.ok); if (e) events.push({ ...e, t: f.t, v: f.a }); } return { rc, events }; };

test('deadlift: rep 1 locks the floor and lockout; each rep counts at its lockout (the concentric), in height units', () => {
  const { rc, events } = runDeadlift(deadliftTrace(Array(4).fill({}), { noise: 1 }));
  assert.equal(events[0].type, 'standard');
  assert.ok(Math.abs(events[0].standard.start - 30) < 2 && Math.abs(events[0].standard.finish - 88) < 2, JSON.stringify(events[0].standard));
  assert.ok(Math.abs(rc.standard.start - 30) < 2 && Math.abs(rc.standard.finish - 88) < 2);
  assert.deepEqual(results(rc), Array(4).fill('counted'));
  // A concentric-first lift is counted when its lift is over (turned back down at the top), never on the way
  // back to the floor: what happens after the lockout can't add or change a rep.
  // (Given as it turns back down — a hysteresis below the top — or once held there: far above the floor.)
  for (const e of events) assert.ok(e.v > 60, `counted at ${e.v.toFixed(1)}: should be at the lockout`);
  for (const r of rc.reps) { assert.ok(r.top > 85, `lockout ${r.top.toFixed(1)}`); assert.ok(r.bottom < 33, `floor ${r.bottom.toFixed(1)}`); }
  // The rep's moment is its lockout (the lifting part comes before it).
  const tr = deadliftTrace(Array(4).fill({}));
  const lock = tr.findIndex((f) => f.a > 87.9);
  assert.ok(Math.abs(rc.reps[0].topT - tr[lock].t) < 0.5);
});

test('deadlift: a pull short of lockout is short (missed the finish); a pull that did not start from the floor is short (missed the start)', () => {
  // Rep 4 is lowered only to 55 (not set down): the pull after it, rep 5, starts there.
  const { rc } = runDeadlift(deadliftTrace([{}, { lockout: 70 }, {}, { down: 55 }, {}]));
  assert.deepEqual(results(rc), ['counted', 'short', 'counted', 'counted', 'short']);
  assert.equal(rc.reps[1].shortFinish, true); assert.equal(rc.reps[1].shortStart, false);
  assert.equal(rc.reps[4].shortStart, true); assert.ok(Math.abs(rc.reps[4].bottom - 55) < 2, `it began at ${rc.reps[4].bottom}`);
});

test('deadlift: a pull that only just reached lockout as the set ends is not counted; one held there is, once', () => {
  const pullAndStay = (secs) => {
    const trace = deadliftTrace([{}, {}]);
    const end = trace[trace.length - 1].t;
    for (let i = 1; i <= 30 + secs * 30; i++) trace.push({ t: end + i / 30, a: 30 + (58 * Math.min(i, 30)) / 30, ok: true }); // pulls and stays up
    return runDeadlift(trace).rc;
  };
  assert.equal(pullAndStay(0.5).reps.length, 2, 'reached lockout 0.5 s before the end: not yet complete');
  const held = pullAndStay(10);
  assert.deepEqual(results(held), ['counted', 'counted', 'counted'], 'held at lockout 10 s: complete, and only once');
});

// Side view of a deadlift: hips back over bent knees at the set-up, standing at lockout.
function deadPose(k) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const at = (x, y) => ({ x: x / 1280, y: y / 720, visibility: 0.95 });
  const L = 122, A = { x: 640, y: 648 }, rad = (d) => (d * Math.PI) / 180;
  const shin = rad(20 * (1 - k)), thigh = rad(25 + 65 * k), torso = rad(35 + 55 * k);
  const K = { x: A.x + L * Math.sin(shin), y: A.y - L * Math.cos(shin) };
  const H = { x: K.x - L * Math.cos(thigh), y: K.y - L * Math.sin(thigh) };
  const S = { x: H.x + 173 * Math.cos(torso), y: H.y - 173 * Math.sin(torso) };
  const W = { x: S.x, y: S.y + 202 };
  Object.assign(p, { 11: at(S.x, S.y), 12: at(S.x - 4, S.y + 2), 15: at(W.x, W.y), 16: at(W.x - 4, W.y + 2), 23: at(H.x, H.y), 24: at(H.x - 4, H.y + 2),
    25: at(K.x, K.y), 26: at(K.x - 4, K.y + 2), 27: at(A.x, A.y), 28: at(A.x - 4, A.y + 2) });
  return { p, handUp: A.y - W.y };
}

test('deadlift height: calibrated bent over the bar; the hands are read in leg lengths whatever the posture', () => {
  const tr = createHeightTracker('deadlift');
  for (let i = 0; i < 6; i++) assert.equal(tr.calibrate(deadPose(0).p, 1280, 720).ok, true);
  assert.equal(tr.lock(), true);
  for (const k of [0, 0.5, 1]) {
    const { p, handUp } = deadPose(k), m = tr.measure(p, 1280, 720);
    assert.ok(m.ok);
    assert.ok(Math.abs(m.value - (handUp / 244) * 100) < 1.5, `k ${k}: ${m.value.toFixed(1)} vs ${((handUp / 244) * 100).toFixed(1)}`);
    assert.ok(Math.abs(m.bar - m.value / 100) < 1e-9);
  }
  assert.ok(Math.abs(tr.calValue - (deadPose(0).handUp / 244) * 100) < 1.5);
  const noHands = deadPose(0).p; noHands[15].visibility = 0; noHands[16].visibility = 0;
  assert.deepEqual(createHeightTracker('deadlift').calibrate(noHands, 1280, 720), { ok: false, why: 'hands' });
});

test('a rep taken back out (the bar never moved) leaves the count and, if it was rep 1, the standard', () => {
  const { rc } = runReturn(squatTrace([{ depth: 52 }, { depth: 52 }, { depth: 52 }]));
  rc.discard(2);
  assert.deepEqual(rc.reps.map((r) => r.n), [1, 2]);
  assert.equal(rc.summary().counted, 2);
  rc.discard(1);
  assert.equal(rc.standard, null);
  assert.equal(rc.discard(9), null);
});

// ── early: a rep is given the moment it reaches the Finish ─────────────────
test('early: reps after the first are given on reaching the Finish, then settle at the real top', () => {
  // Rest at the Finish between reps (a dip's lockout): without early, each rep waits for the next.
  const reps = Array(4).fill({ bottom: 170, top: 45 });
  const trace = curlTrace(reps), late = run(trace), early = run(trace, { early: true });
  assert.deepEqual(results(early.rc), results(late.rc));
  const at = (events, type) => events.filter((e) => e.type === type).map((e) => e.rep);
  const given = early.events.filter((e) => e.type === 'rep'), settled = at(early.events, 'settled');
  assert.equal(given.length, 3); // rep 1 is the standard event
  assert.deepEqual(settled, given.map((e) => e.rep)); // each settles once, the same rep object
  // Given before its top, and with the same top once settled.
  for (const r of settled) {
    const l = late.rc.reps.find((x) => x.n === r.n);
    assert.ok(Math.abs(r.top - l.top) < 1e-9 && Math.abs(r.topT - l.topT) < 1e-9);
  }
});

test('early: a rep given at the Finish arrives before the counter would otherwise see it', () => {
  const trace = curlTrace(Array(3).fill({ bottom: 170, top: 45 }));
  const when = (opts) => { const rc = createRepCounter(opts); const ts = []; for (const f of trace) { const e = rc.push(f.t, f.a, f.ok); if (e && e.type === 'rep') ts.push(f.t); } return ts; };
  const late = when({}), early = when({ early: true });
  early.forEach((t, i) => assert.ok(t < late[i] - 0.2, `rep ${i + 2}: early ${t.toFixed(2)} vs ${late[i].toFixed(2)}`));
});

test('early: a rep that never reaches the Finish is still given at its turn, short', () => {
  const { rc, events } = run(curlTrace([{ bottom: 170, top: 45 }, { bottom: 170, top: 90 }, { bottom: 170, top: 45 }]), { early: true });
  assert.deepEqual(results(rc), ['counted', 'short', 'counted']);
  assert.equal(events.filter((e) => e.type === 'settled').length, 1);
});

test('early: a rep that misses the Start is short even though given early', () => {
  const { rc } = run(curlTrace([{ bottom: 170, top: 45 }, { bottom: 120, top: 45 }, { bottom: 170, top: 45 }]), { early: true });
  assert.deepEqual(results(rc), ['counted', 'short', 'counted']);
});

test('restandard: an odd rep 1 (a jump into the first rep) is learnt again from the reps after it', () => {
  // Rep 1 reaches 25° (it overshoots); every rep after reaches 55° (the lifter's real top), consistently.
  const reps = [{ bottom: 160, top: 25 }, ...Array(5).fill({ bottom: 160, top: 55 })];
  const { rc, events } = run(curlTrace(reps), { early: true });
  assert.deepEqual(results(rc), Array(6).fill('counted'));
  assert.ok(events.some((e) => e.restandard), 'the event that re-learnt the standard says so');
  // Without it, every honest rep after rep 1 would be short.
  const off = run(curlTrace(reps), { early: true, restandard: false });
  assert.deepEqual(results(off.rc), ['counted', ...Array(5).fill('short')]);
});

test('restandard: a set that only fades at the end keeps its standard (fatigue is still short)', () => {
  const reps = [...Array(5).fill({ bottom: 160, top: 40 }), { bottom: 160, top: 75 }, { bottom: 160, top: 78 }];
  const { rc, events } = run(curlTrace(reps), { early: true });
  assert.deepEqual(results(rc), [...Array(5).fill('counted'), 'short', 'short']);
  assert.ok(!events.some((e) => e.restandard));
});

test('restandard: reps that disagree with each other (a part-rep among full ones) never re-learn the standard', () => {
  const reps = [{ bottom: 160, top: 25 }, { bottom: 160, top: 55 }, { bottom: 160, top: 100 }, { bottom: 160, top: 55 }];
  const { rc, events } = run(curlTrace(reps), { early: true });
  assert.ok(!events.some((e) => e.restandard));
  assert.equal(results(rc)[2], 'short', 'the part-rep stays short');
});

const hide = (trace, t0, t1) => { for (const f of trace) if (f.t > t0 && f.t < t1) f.ok = false; return trace; };

test('a rep found again after over a second unseen, already lifting, is unclear, never short: its start was not seen', () => {
  // Rep 2's lowering and rep 3's start happen out of sight (5.0–6.4 s); the arm is found again 0.3 s into
  // rep 3's lift. Where it started can't be known, so it isn't blamed for missing the Start.
  const trace = hide(curlTrace(Array(4).fill({ bottom: 170, top: 45 })), 5.0, 6.4);
  const { rc } = run(trace, { early: true });
  assert.deepEqual(results(rc), ['counted', 'counted', 'unclear', 'counted']);
  // Found again while still lowering (it rises to the Start in view): the start is seen, the rep counts.
  const back = hide(curlTrace(Array(4).fill({ bottom: 170, top: 45 })), 5.0, 6.05);
  assert.deepEqual(results(run(back, { early: true }).rc), ['counted', 'counted', 'counted', 'counted']);
});

test('restandard: a part-rep is never made full because the deep rep before it was unclear', () => {
  // Rep 2 goes as deep as rep 1, but its start was out of sight (unclear). Rep 3 is a part-rep, rep 4 a
  // shallower full one. Rep 2 shows rep 1's depth wasn't odd: the standard stays, and rep 3 stays short.
  const reps = [{ bottom: 170, top: 45 }, { bottom: 170, top: 45 }, { bottom: 170, top: 75 }, { bottom: 170, top: 62 }];
  const { rc, events } = run(hide(curlTrace(reps), 2.5, 3.85), { early: true });
  assert.deepEqual(results(rc), ['counted', 'unclear', 'short', 'counted']);
  assert.ok(!events.some((e) => e.restandard));
});

// ── rejudge: reps before the standard that the camera partly lost ───────────

test('rejudge: rep 1 lost mid-lift but seen at both ends counts once rep 2 sets the standard', () => {
  // Rep 1 lifts from 1.0 to 2.0 s; the arm is unseen for 0.6 s of it, then seen at the top.
  const rc = createRepCounter(), seen = [];
  let std = null;
  for (const f of hide(curlTrace(Array(3).fill({ bottom: 170, top: 45 })), 1.4, 1.99)) {
    const e = rc.push(f.t, f.a, f.ok);
    if (e) { seen.push([e.type, e.rep.n, e.rep.result]); if (e.type === 'standard') std = e; }
  }
  // Rep 1 arrives unclear (it can't set the standard); rep 2 sets it, and rep 1 counts after all.
  assert.deepEqual(seen, [['rep', 1, 'unclear'], ['standard', 2, 'counted'], ['rep', 3, 'counted']]);
  assert.deepEqual(std.rejudged, [1]);
  assert.deepEqual(results(rc), ['counted', 'counted', 'counted']);
});

test('rejudge: a partly lost rep 1 that falls short of the standard stays unclear (never counted, never short)', () => {
  const { rc, events } = run(hide(curlTrace([{ bottom: 170, top: 100 }, { bottom: 170, top: 45 }, { bottom: 170, top: 45 }]), 1.4, 1.99));
  assert.ok(!events.some((e) => e.rejudged));
  assert.deepEqual(results(rc), ['unclear', 'counted', 'counted']);
});

test('rejudge: a partly lost rep over twice the size of the standard rep stays unclear', () => {
  // Next to a standard that small, a rep twice its size says more about the standard than about itself.
  const { rc, events } = run(hide(curlTrace([{ bottom: 170, top: 45 }, { bottom: 120, top: 60 }]), 1.4, 1.99));
  assert.ok(!events.some((e) => e.rejudged));
  assert.deepEqual(results(rc), ['unclear', 'counted']);
});
