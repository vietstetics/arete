import { test } from 'node:test';
import assert from 'node:assert/strict';
import { concentricVelocity, repConcentric, estimateRir, setVerdict, compareToLast, metresPerUnit, lossBand, quantile, BODY } from '../services/velocity.js';
import { createHeightTracker } from '../services/repEngine.js';

// One rep at 30 fps: pause at the bottom, lift `range` over `secs` with a
// smooth (cosine) speed curve, pause at the top. Returns samples and the
// true mean velocity of the moving part.
function lift({ range = 0.5, secs = 1, pause = 0.5, fps = 30, noise = 0, seed = 5, y0 = 0 } = {}) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const out = []; let t = 0;
  const push = (y) => { out.push({ t, y: y + noise * rnd() }); t += 1 / fps; };
  for (let i = 0; i < pause * fps; i++) push(y0);
  const n = Math.round(secs * fps);
  for (let i = 1; i <= n; i++) push(y0 + range * (1 - Math.cos((Math.PI * i) / n)) / 2);
  for (let i = 0; i < pause * fps; i++) push(y0 + range);
  return { samples: out, truth: range / secs, end: t };
}
const near = (a, b, pct) => Math.abs(a - b) / b <= pct;

test('mean velocity of a clean rep is within 8% of the truth; pauses do not count', () => {
  for (const [range, secs] of [[0.5, 1], [0.45, 0.6], [0.3, 1.8], [0.35, 0.9]]) {
    const { samples, truth, end } = lift({ range, secs });
    const r = concentricVelocity(samples, 0, end);
    assert.ok(near(r.mv, truth, 0.08), `${range} m in ${secs} s: got ${r.mv.toFixed(3)} vs ${truth.toFixed(3)}`);
    assert.ok(Math.abs(r.range - range) < 1e-9);
  }
});

test('camera jitter of ±5 mm keeps the mean velocity within 12%', () => {
  const { samples, truth, end } = lift({ range: 0.5, secs: 1, noise: 0.005 });
  const r = concentricVelocity(samples, 0, end);
  assert.ok(near(r.mv, truth, 0.12), `got ${r.mv.toFixed(3)} vs ${truth}`);
});

test('a long pause at the bottom does not slow the reading', () => {
  const a = concentricVelocity(lift({ pause: 0.3 }).samples, 0, 10).mv;
  const b = concentricVelocity(lift({ pause: 2 }).samples, 0, 10).mv;
  assert.ok(near(a, b, 0.03));
});

test('nonfinite, duplicate and backwards timestamps never produce a velocity', () => {
  const { samples, end } = lift();
  for (const t of [NaN, Infinity, -Infinity, samples[9].t, samples[8].t]) {
    const bad = samples.map((p) => ({ ...p })); bad[10].t = t;
    assert.equal(concentricVelocity(bad, 0, end), null);
  }
  for (const [t0, t1] of [[NaN, end], [0, Infinity], [end, 0], [1, 1]]) assert.equal(concentricVelocity(samples, t0, t1), null);
});

test('a recording cut off during a lift and a long occlusion get no velocity', () => {
  const { samples, end } = lift({ secs: 2 });
  assert.equal(concentricVelocity(samples.filter((p) => p.t > 1), 0, end), null);
  assert.equal(concentricVelocity(samples.filter((p) => p.t < 2), 0, end), null);
  const missing = samples.map((p) => ({ ...p, y: p.t > 1.1 && p.t < 1.8 ? NaN : p.y }));
  assert.equal(concentricVelocity(missing, 0, end), null);
});

test('actual uneven timestamps preserve mean and peak speed', () => {
  const samples = [];
  for (let t = 0, i = 0; t < 2; i++, t += (1 + 0.2 * Math.sin(i * 1.7)) / 60) {
    const u = Math.min(1, Math.max(0, t - 0.5));
    samples.push({ t, y: 0.25 * (1 - Math.cos(Math.PI * u)) });
  }
  const result = concentricVelocity(samples, 0, 2);
  assert.ok(near(result.mv, 0.5, 0.08));
  assert.ok(near(result.pv, Math.PI / 4, 0.04));
});

test('reps left: fresh set says add weight, a grinding set says hold', () => {
  const add = setVerdict([0.62, 0.61, 0.58, 0.55, 0.5].map((mv) => ({ mv, result: 'counted' })), { lift: 'squat', metres: true });
  assert.equal(add.kind, 'add'); assert.ok(add.rir > 3 && add.rir < 4);
  const keep = setVerdict([0.6, 0.57, 0.52, 0.46, 0.4].map((mv) => ({ mv, result: 'counted' })), { lift: 'squat', metres: true });
  assert.equal(keep.kind, 'keep');
  const hold = setVerdict([0.6, 0.55, 0.48, 0.4, 0.33].map((mv) => ({ mv, result: 'counted' })), { lift: 'squat', metres: true });
  assert.equal(hold.kind, 'hold'); assert.ok(hold.rir < 1);
  assert.ok(Math.abs(hold.loss - 0.45) < 0.01);
});

test('bench uses its own failure speed (0.17 m/s)', () => {
  const mvs = [0.5, 0.49, 0.46, 0.42, 0.38];
  assert.equal(setVerdict(mvs.map((mv) => ({ mv, result: 'counted' })), { lift: 'bench', metres: true }).kind, 'add');
  // (0.38 − 0.17) / max(0.04 trend, 0.05 near-failure drop) = 4.2 reps left
  assert.ok(Math.abs(estimateRir(mvs, { lift: 'bench', metres: true }) - 4.2) < 0.01);
  // The same speeds on a squat (failure at 0.30) leave far fewer reps.
  assert.equal(setVerdict(mvs.map((mv) => ({ mv, result: 'counted' })), { lift: 'squat', metres: true }).kind, 'keep');
});

test('a short rep at the end means hold, whatever the speed; unclear reps are ignored', () => {
  const reps = [0.62, 0.61, 0.6, 0.6].map((mv) => ({ mv, result: 'counted' }));
  reps.push({ mv: 0.59, result: 'short' });
  assert.equal(setVerdict(reps, { lift: 'squat', metres: true }).kind, 'hold');
  assert.equal(setVerdict([{ mv: 0.6, result: 'counted' }, { mv: NaN, result: 'unclear' }], { lift: 'squat', metres: true }).kind, 'none');
});

test('short reps and invalid speeds never influence the velocity trend', () => {
  const reps = [0.62, 0.61, 0.6].map((mv) => ({ mv, result: 'counted' }));
  reps.splice(1, 0, { mv: 20, result: 'short' });
  const result = setVerdict(reps, { lift: 'squat', metres: true });
  assert.equal(result.best, 0.62); assert.equal(result.last, 0.6); assert.equal(result.kind, 'add');
  assert.equal(setVerdict([{ mv: 1, result: 'short' }, { mv: 0.6, result: 'counted' }], { lift: 'squat', metres: true }).kind, 'none');
  for (const bad of [NaN, Infinity, 0, -1]) {
    assert.equal(estimateRir([0.6, bad], { lift: 'squat', metres: true }), null);
    assert.equal(setVerdict([{ mv: 0.6, result: 'counted' }, { mv: bad, result: 'counted' }], { lift: 'squat', metres: true }).kind, 'none');
  }
});

test('a nonfinite physical calibration never claims a real-world scale', () => {
  for (const heightM of [NaN, Infinity, 0, -1]) assert.ok(Number.isNaN(metresPerUnit('curl', { heightM })));
  for (const scale of [NaN, Infinity, 0, -1]) assert.ok(Number.isNaN(metresPerUnit('squat', { heightM: 1.8, standShoulderPx: 300, scale })));
  assert.ok(Number.isNaN(metresPerUnit('bench', { heightM: 1.8, scale: 200, armPx: Infinity })));
});

test('without m/s (curl, or no height) reps left come from slowing down relative to your best', () => {
  const fresh = setVerdict([3, 3, 2.9, 2.85].map((mv) => ({ mv, result: 'counted' })), { lift: 'curl', metres: false });
  assert.equal(fresh.kind, 'add');
  const done = setVerdict([3, 2.8, 2.3, 1.8, 1.55].map((mv) => ({ mv, result: 'counted' })), { lift: 'curl', metres: false });
  assert.equal(done.kind, 'hold');
});

test('compare with the last set at the same weight', () => {
  const history = [
    { at: 1, kg: 100, metres: true, best: 0.55 },
    { at: 3, kg: 100, metres: true, best: 0.58 },
    { at: 4, kg: 110, metres: true, best: 0.45 },
  ];
  const c = compareToLast(history, { kg: 100, best: 0.63, metres: true });
  assert.equal(c.prev.at, 3); assert.ok(Math.abs(c.delta - 0.05) < 1e-9);
  assert.equal(compareToLast(history, { kg: 90, best: 0.6, metres: true }), null);
  assert.equal(compareToLast(history, { kg: 100, best: 0.6, metres: false }), null);
});

test('helpers: units, loss bands, quantile', () => {
  assert.ok(Math.abs(metresPerUnit('curl', { heightM: 1.8 }) - BODY.curlRadius * 1.8) < 1e-12);
  assert.ok(Number.isNaN(metresPerUnit('squat', { heightM: 1.8, scale: 200 })));
  assert.ok(Number.isNaN(metresPerUnit('bench', { heightM: 0, scale: 200, armPx: 300 })));
  assert.equal(lossBand(0.1), 'fresh'); assert.equal(lossBand(0.25), 'work'); assert.equal(lossBand(0.5), 'grind');
  assert.equal(quantile([5, 1, 3, 2, 4], 0.5), 3);
});

// End to end through the height tracker: a lifter 1.80 m tall squats with the
// bar dropping 0.50 m and rising in 0.80 s. 500 px per metre, portrait video.
test('squat: bar speed in m/s from the pose matches the real speed within 8%', () => {
  const H = 1.8, k = 500, vw = 1000, vh = 2000, ankle = 1900;
  const hipH = 0.49 * H, shH = BODY.shoulderAboveAnkle * H;
  const pose = (drop) => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
    const y = (h) => (ankle - h * k) / vh, at = (x, h) => ({ x, y: y(h), visibility: 0.95 });
    const hip = hipH - drop * 0.9, bend = drop / 0.5;
    Object.assign(p, { 11: at(0.46, shH - drop), 12: at(0.54, shH - drop), 23: at(0.47, hip), 24: at(0.53, hip),
      25: at(0.45 - 0.08 * bend, hip / 2), 26: at(0.55 + 0.08 * bend, hip / 2), 27: at(0.46, 0), 28: at(0.54, 0) });
    return p;
  };
  const tr = createHeightTracker('squat');
  for (let i = 0; i < 10; i++) tr.calibrate(pose(0), vw, vh);
  assert.equal(tr.lock(), true);
  const samples = []; let t = 0;
  const frame = (drop) => { samples.push({ t, y: tr.measure(pose(drop), vw, vh).bar }); t += 1 / 30; };
  for (let i = 0; i < 15; i++) frame(0);
  for (let i = 1; i <= 36; i++) frame(0.5 * (1 - Math.cos((Math.PI * i) / 36)) / 2);    // down in 1.2 s
  for (let i = 0; i < 9; i++) frame(0.5);                                               // pause
  for (let i = 1; i <= 24; i++) frame(0.5 * (1 + Math.cos((Math.PI * i) / 24)) / 2);    // up in 0.8 s
  for (let i = 0; i < 15; i++) frame(0);
  const r = concentricVelocity(samples, 1.6, t);
  const mpu = metresPerUnit('squat', { heightM: H, scale: tr.scale, standShoulderPx: tr.standShoulderPx });
  assert.ok(near(r.mv * mpu, 0.5 / 0.8, 0.08), `got ${(r.mv * mpu).toFixed(3)} m/s vs 0.625`);
  assert.ok(Math.abs(r.range * mpu - 0.5) < 0.01, 'bar travel in metres');
});

// One rep sampled at a given frame rate (positions read off the same smooth movement).
function liftAt(fps, { range = 0.4, secs = 0.8, pause = 0.6, dip = null } = {}) {
  const out = [], T = pause + secs + pause;
  // dip: [at (share of the lift), for (s)]: the speed nearly stops for a moment (a sticking point).
  const pos = (t) => {
    if (t <= pause) return 0;
    if (t >= pause + secs) return range;
    let u = (t - pause) / secs;
    if (dip) { const [at, len] = dip, a = at, b = at + len / secs; u = u < a ? u : u < b ? a + (u - a) * 0.05 : u - (b - a) * 0.95; u = Math.min(1, u / (1 - (b - a) * 0.95)); }
    return range * (1 - Math.cos(Math.PI * u)) / 2;
  };
  for (let t = 0; t <= T + 1e-9; t += 1 / fps) out.push({ t, y: pos(t) });
  return { samples: out, end: T };
}

test('the same rep gives the same speed at 24, 30 and 60 fps (within 3%), and at 15 fps (within 5%)', () => {
  for (const [range, secs] of [[0.4, 0.8], [0.3, 0.5], [0.5, 1.6]]) {
    const at = (fps) => { const { samples, end } = liftAt(fps, { range, secs }); return concentricVelocity(samples, 0, end).mv; };
    const mvs = [24, 30, 60].map(at), lo = Math.min(...mvs), hi = Math.max(...mvs);
    assert.ok(hi / lo - 1 <= 0.03, `${range} in ${secs} s: ${mvs.map((v) => v.toFixed(3)).join(' ')}`);
    // 15 fps: a half-second rep is 7 frames, so a little of the curve is lost between them.
    assert.ok(Math.abs(at(15) / at(60) - 1) <= 0.05, `${range} in ${secs} s at 15 fps: ${at(15).toFixed(3)} vs ${at(60).toFixed(3)}`);
  }
});

test('jitter at 60 fps reads the same rep as at 30 fps (a noisy frame does not end the lift early)', () => {
  let s = 9; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const a = liftAt(30), b = liftAt(60);
  const noisy = (xs) => xs.map((p) => ({ t: p.t, y: p.y + 0.004 * rnd() }));
  const va = concentricVelocity(noisy(a.samples), 0, a.end).mv, vb = concentricVelocity(noisy(b.samples), 0, b.end).mv;
  assert.ok(Math.abs(vb / va - 1) <= 0.06, `${va.toFixed(3)} vs ${vb.toFixed(3)}`);
});

test('a sticking point mid-lift is part of the lift, not where it ends', () => {
  const plain = liftAt(30, { secs: 1.0 });
  const stuck = liftAt(30, { secs: 1.0, dip: [0.45, 0.12] }); // nearly stops for 0.12 s halfway up
  const p = concentricVelocity(plain.samples, 0, plain.end), q = concentricVelocity(stuck.samples, 0, stuck.end);
  assert.ok(Math.abs(q.range - p.range) < 0.01, 'whole range');
  assert.ok(q.mv < p.mv, `the stall slows the average: ${q.mv.toFixed(3)} vs ${p.mv.toFixed(3)}`);
  assert.ok(q.dur > 0.8, `timed over the whole lift (${q.dur.toFixed(2)} s), not only the fast part after the stall`);
});

// A trace from pieces at 30 fps: [secs, toY] moves there with a cosine speed curve; [secs] holds still.
function pieces(list, { fps = 30, y = 0 } = {}) {
  const out = [{ t: 0, y }]; let t = 0;
  for (const [secs, to] of list) {
    const n = Math.round(secs * fps), from = y;
    for (let i = 1; i <= n; i++) { t += 1 / fps; out.push({ t, y: to === undefined ? from : from + (to - from) * (1 - Math.cos((Math.PI * i) / n)) / 2 }); }
    if (to !== undefined) y = to;
  }
  return out;
}

test('rep one can set ROM late and still time its own observed takeoff', () => {
  const samples = pieces([[1], [0.6, 0.5], [0.5], [0.4, 0], [0.8, 0.8]]);
  const rep = { isStandard:true, result:'counted', startT:1.22, topT:1.6 };
  const live = samples.filter(p=>p.t<=1.9);
  assert.equal(repConcentric(live,{...rep,isStandard:false}),null);
  const speed = repConcentric(live,rep,[rep]);
  assert.ok(speed && speed.start<1.1 && speed.end<1.7 && speed.mv>0);
  assert.deepEqual(repConcentric(samples,rep,[rep]),speed);
  assert.equal(repConcentric(live.filter(p=>p.t>=1.2),rep,[rep]),null);
});

test('repConcentric: a rep the tight window measures keeps exactly that reading', () => {
  const { samples } = lift({ range: 0.5, secs: 0.6 });
  const rep = { startT: 0.5, topT: 1.1 };
  assert.deepEqual(repConcentric(samples, rep, [rep]), concentricVelocity(samples, 0.35, 1.25));
});

test('repConcentric: a smoothed trace still rising 0.25 s after the counter\'s top gets its whole lift', () => {
  // The lift is 1.0–1.5 s; the counter called the top at 1.25 s (the speed trace runs behind the counter's).
  const samples = pieces([[1], [0.5, 0.6], [1]]);
  const rep = { startT: 1.0, topT: 1.25 };
  assert.equal(concentricVelocity(samples, 0.85, 1.4), null, 'the tight window cuts the lift off');
  const r = repConcentric(samples, rep, [rep]), whole = concentricVelocity(samples, 0, 3);
  assert.ok(r, 'a speed');
  assert.ok(Math.abs(r.mv - whole.mv) / whole.mv < 0.01 && Math.abs(r.range - 0.6) < 0.01, `within 1% of the uncut lift: ${r.mv.toFixed(3)} vs ${whole.mv.toFixed(3)}`);
});

test('repConcentric: the wider window stops at the next rep on the same side', () => {
  // Rep A 1.0–1.5 s up 0.6, down to 0.2 by 1.6 s; rep B shoots past A's top straight after (1.6–1.7 s).
  const samples = pieces([[1], [0.5, 0.6], [0.05], [0.05, 0.2], [0.1, 0.9], [1]]);
  const a = { startT: 1.0, topT: 1.25, side: 'R' }, b = { startT: 1.6, topT: 1.7, side: 'R' }, other = { startT: 1.3, topT: 1.5, side: 'L' };
  const alone = concentricVelocity(pieces([[1], [0.5, 0.6], [1]]), 0, 3);
  const r = repConcentric(samples, a, [a, other, b]);
  assert.ok(r && Math.abs(r.mv - alone.mv) / alone.mv < 0.02 && r.end < 1.6, `rep A's own lift: ${r && r.mv.toFixed(3)} m/s to ${r && r.end.toFixed(2)} s (the other arm's rep is not a limit)`);
  const blind = repConcentric(samples, a, []);
  assert.ok(!blind || blind.end < 1.6, 'never rep B\'s rise, even without the reps to bound it');
});

test('repConcentric: a slow creep for a second after the top is not lag: no speed rather than a third of it', () => {
  // Up 0.6 in 0.5 s (1.0–1.5 s), a stop, then shoulders creeping up 0.12 over a second; the counter's top is at 2.4 s.
  const samples = pieces([[1], [0.5, 0.6], [0.45], [1.0, 0.72], [1]]);
  const rep = { startT: 1.0, topT: 2.4 };
  assert.equal(concentricVelocity(samples, 0.85, 2.55), null);
  const wide = concentricVelocity(samples, 0.85, 3.0);
  assert.ok(wide && wide.end > 2.75 && wide.mv < 0.45, 'the wide window would time the creep with it');
  assert.equal(repConcentric(samples, rep, [rep]), null);
});

test('repConcentric: a lift that starts after the rep\'s top is not this rep\'s; a trace cut off mid-lift has none', () => {
  const late = pieces([[1.3], [0.3, 0.5], [1]]); // the only lift starts at 1.3 s, after the counter's top
  assert.equal(repConcentric(late, { startT: 1.0, topT: 1.25 }), null);
  const live = pieces([[1], [0.5, 0.6], [1]]).filter((q) => q.t <= 1.4); // live: the trace ends here, still rising
  assert.equal(repConcentric(live, { startT: 1.0, topT: 1.25 }), null);
  assert.equal(repConcentric(live, { startT: NaN, topT: 1.25 }), null);
});

test('repConcentric: the bottom hidden for a moment (a dead hang from behind) is bridged; a long gap is not', () => {
  // Rest at 0 until 1.0 s, up 0.6 in 0.5 s. The counter starts the rep at 1.0 s, so the window opens at 0.85 s.
  const full = pieces([[1], [0.5, 0.6], [1]]), whole = concentricVelocity(full, 0, 3);
  // 0.80–1.05 s unseen (the model lost the body at the turnaround): the window starts in the gap.
  const short = full.filter((p) => p.t < 0.8 || p.t > 1.05), rep = { startT: 1.0, topT: 1.5 };
  assert.equal(concentricVelocity(short, 0.85, 1.65), null, 'the lift\'s start is never seen in the window');
  const r = repConcentric(short, rep, [rep]);
  assert.ok(r && Math.abs(r.mv - whole.mv) / whole.mv < 0.08, `measured across the gap: ${r && r.mv.toFixed(3)} vs ${whole.mv.toFixed(3)}`);
  // Hidden for half a second instead: no speed rather than a guess.
  const long = full.filter((p) => p.t < 0.5 || p.t > 1.05);
  assert.equal(repConcentric(long, rep, [rep]), null);
});
