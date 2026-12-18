import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultProject, protocolItems, progress, sessionCounts, comparable, newSessionId, upgradeConfig, exerciseSummary, PLAN_SLOTS, LAB_PARTS } from '../protocol.js';
import { VBT_EXERCISES } from '../../velocity/data/vbtExercises.js';
import { agreement, repeatedLimits, detection, velocityLossError, pairedMae, judgeTargets, byGroup } from '../stats.js';
import { parseBulk, parseCsv, suggestMatches, resolveMatches } from '../matching.js';
import { createLandmarkRecorder, frameTiming, gzipJson, gunzipJson, sha256Hex, LANDMARK_FORMAT } from '../landmarks.js';
import { replayLandmarks, replayTrace, repRowsFor } from '../replay.js';
import { demoLiftPose, demoPlan, DEMO_RANGE } from '../../standard/services/liftDemo.js';

test('the lab uses the VBT tracker’s 28 exercises and plan: 150 paired reps each for you, then 20 and 15', () => {
  const p = defaultProject();
  assert.equal(p.exercises.length, 28);
  assert.deepEqual(p.exercises.map((x) => x.key), VBT_EXERCISES.filter((x) => x.how !== 'none').map((x) => x.id), 'same exercises, same order as the tracker');
  assert.equal(LAB_PARTS[0], 'Barbell');
  assert.deepEqual(p.exercises.find((x) => x.key === 'bb-deadlift').covers, ['Romanian deadlift', 'Barbell row']);
  assert.equal(p.exercises.find((x) => x.key === 'bb-back-squat').method, 'plate');
  assert.equal(p.exercises.find((x) => x.key === 'lat-pulldown').cameraPage, 'machine-cam');
  assert.equal(PLAN_SLOTS.length, 30);
  assert.deepEqual(PLAN_SLOTS.filter((s) => s.lens === '0.5x').map((s) => s.id), ['s4-1', 's4-2']);
  assert.equal(new Set(PLAN_SLOTS.map((s) => `${s.angle}|${s.distance}|${s.height}|${s.side}`)).size, 6, 'one camera spot per session');
  const items = protocolItems(p);
  const byWeek = {};
  for (const it of items) byWeek[it.week] = (byWeek[it.week] || 0) + it.reps;
  assert.deepEqual(byWeek, { 1: 28 * 150, 3: 3 * 28 * 20, 4: 2 * 28 * 15 });
  assert.equal(p.participants.filter((x) => x.partition === 'final').map((x) => x.code).join(), 'P05,P06', 'week 4 participants are the final test');
  // An old (8-exercise) config moves to the tracker's list, keeping edited targets.
  const old = { ...p, schemaVersion: 1, exercises: [{ key: 'bb-squat' }], targets: { initial: { mae: 0.04 }, advanced: {} } };
  const up = upgradeConfig(old);
  assert.equal(up.exercises.length, 28); assert.equal(up.targets.initial.mae, 0.04); assert.equal(upgradeConfig(up), up);
});

test('the tracker’s numbers: bias, sessions, days and the done rule; variations, calibration and handle sets apart', () => {
  const day = (d, visit, kind, rows, extra = {}) => ({ date: d, visit, kind, clip: 'stack', variation: null, rows, ...extra });
  const reps = (n, vit, are) => Array.from({ length: n }, () => ({ vit, are }));
  assert.equal(exerciseSummary([]).status, 'ready');
  // 6 sessions on 3 days, 25 reps each (no session over 20% of 150), Arete 0.5% fast with a little scatter.
  const sets = [];
  for (const [d, v] of [['2026-12-01', '1'], ['2026-12-01', '2'], ['2026-12-02', '1'], ['2026-12-02', '2'], ['2026-12-03', '1'], ['2026-12-03', '2']])
    sets.push(day(d, v, 'speed', [...reps(13, 0.6, 0.603), ...reps(12, 0.6, 0.6036)]));
  const ok = exerciseSummary(sets);
  assert.equal(ok.n, 150); assert.equal(ok.sessions, 6); assert.equal(ok.days, 3);
  assert.ok(Math.abs(ok.bias - 0.55) < 0.01, ok.bias);
  assert.equal(ok.status, 'validated');
  // Variation checks, calibration sets and handle sets don't count toward it.
  const more = exerciseSummary([...sets, day('2026-12-04', '1', 'speed', reps(5, 0.5, 0.509), { variation: 'Close-grip' }), day('2026-12-04', '1', 'calibration', reps(5, 0.3, 0.4)), day('2026-12-04', '1', 'work', reps(4, 0.7, 0.7), { clip: 'handle' })]);
  assert.equal(more.n, 150); assert.equal(more.calibration, 1); assert.equal(more.hand.n, 4);
  assert.ok(Math.abs(more.variations['Close-grip'].bias - 1.8) < 1e-9); assert.equal(more.variations['Close-grip'].transfers, true);
  // One day only: not validated, however many reps.
  assert.equal(exerciseSummary([day('2026-12-01', '1', 'speed', reps(200, 0.6, 0.6))]).status, 'collecting');
  // Missed reps (no speed) never pair.
  assert.equal(exerciseSummary([day('2026-12-01', '1', 'speed', [{ vit: null, are: 0.5 }, { vit: 0.5, are: null }, { vit: 0.5, are: 0.5 }])]).n, 1);
});

test('progress counts attempts, measured, rejected and referenced reps separately, failed sets included', () => {
  const reps = [
    { id: 'a', source: 'live', classification: 'counted', mcv: 0.5 },
    { id: 'b', source: 'live', classification: 'counted', mcv: null },
    { id: 'c', source: 'live', classification: 'short', mcv: 0.4 },
    { id: 'd', source: 'replay', classification: 'counted', mcv: 0.5 },
  ];
  const references = [{ id: 'r1', mcv: 0.52 }, { id: 'r2', mcv: 0.5 }, { id: 'r3', mcv: 0.48 }];
  const matches = [{ reference_id: 'r1', rep_id: 'a' }, { reference_id: 'r2', rep_id: 'b' }, { reference_id: 'r3', rep_id: null }];
  assert.deepEqual(sessionCounts({ reps, references, matches }), { attempted: 3, measured: 1, rejected: 2, withReference: 1, detected: 3, references: 3 });
  const failed = sessionCounts({ reps: [], annotations: [{ kind: 'missed-rep' }, { kind: 'missed-rep' }] });
  assert.equal(failed.attempted, 2, 'a set ARETE saw nothing of still counts its attempts');
  const p = defaultProject();
  const prog = progress(p, [{ participant_code: 'P01', exercise_key: 'bb-bench', condition: 'light', counts: { attempted: 10, measured: 9, rejected: 1, withReference: 9 } },
    { participant_code: 'P01', exercise_key: 'bb-bench', variation: 'Close-grip', counts: { attempted: 5, measured: 5, rejected: 0, withReference: 5 } }]);
  assert.equal(prog.total.attempted, 15);
  assert.equal(prog.remaining.find((r) => r.participant === 'P01' && r.exercise === 'bb-bench').need, 150 - 9, 'paired reps of main sets count toward the plan; the variation check does not');
});

test('only comparable quantities are paired', () => {
  const vit = (o) => ({ device: 'vitruve', ...o });
  assert.equal(comparable({ areteQuantity: 'vertical-resistance-velocity', areteP: 'bar', reference: vit({ attachment: 'bar', cableAligned: true }) }).ok, true);
  const same = { areteQuantity: 'vertical-resistance-velocity', areteP: 'stack' };
  for (const attachment of ['bar','handle',undefined,'stack']) {
    assert.equal(comparable({ ...same, reference: { device:'kinovea', attachment } }).ok, attachment === 'stack');
  }
  assert.equal(comparable({ areteQuantity: 'landmark-velocity', areteP: 'hand', reference: vit({ attachment: 'dumbbell', cableAligned: true }) }).ok, false, 'a wrist arc never compares with an encoder');
  assert.match(comparable({ areteQuantity: 'vertical-resistance-velocity', areteP: 'hand', reference: vit({ attachment: 'stack', cableAligned: true }) }).why, /stack/);
  assert.match(comparable({ areteQuantity: 'vertical-resistance-velocity', areteP: 'bar', reference: vit({ attachment: 'bar' }) }).why, /along the movement/);
  assert.match(newSessionId(new Date(2026, 11, 10)), /^S-20261210-[a-z0-9]{6}$/);
});

test('agreement statistics match hand-worked values', () => {
  const pairs = [{ arete: 0.52, ref: 0.50 }, { arete: 0.47, ref: 0.50 }, { arete: 0.61, ref: 0.60 }, { arete: 0.40, ref: 0.42 }];
  const a = agreement(pairs);
  const d = [0.02, -0.03, 0.01, -0.02];
  const bias = d.reduce((x, y) => x + y) / 4;
  assert.ok(Math.abs(a.bias - bias) < 1e-12);
  assert.ok(Math.abs(a.mae - 0.02) < 1e-12);
  assert.ok(Math.abs(a.rmse - Math.sqrt((4e-4 + 9e-4 + 1e-4 + 4e-4) / 4)) < 1e-12);
  assert.ok(Math.abs(a.medianAE - 0.02) < 1e-12);
  const sd = Math.sqrt(d.reduce((x, y) => x + (y - bias) ** 2, 0) / 3);
  assert.ok(Math.abs(a.loa[1] - (bias + 1.96 * sd)) < 1e-12);
  // Error growing with speed shows as a positive proportional slope.
  const grow = [0.3, 0.5, 0.7, 0.9, 1.1].map((v) => ({ ref: v, arete: v * 1.1 }));
  assert.ok(agreement(grow).proportional.slope > 0.05);
});

test('repeated-measures limits are wider when one participant is consistently off', () => {
  const pairs = [];
  for (let i = 0; i < 10; i++) { pairs.push({ participant: 'P01', ref: 0.5, arete: 0.5 + 0.05 + (i % 2 ? 0.005 : -0.005) }); pairs.push({ participant: 'P02', ref: 0.5, arete: 0.5 - 0.05 + (i % 2 ? 0.005 : -0.005) }); }
  const r = repeatedLimits(pairs);
  assert.equal(r.participants, 2);
  assert.ok(r.betweenSd > r.withinSd * 5);
  assert.ok(r.loa[1] - r.loa[0] >= agreement(pairs).loa[1] - agreement(pairs).loa[0] - 1e-9);
});

test('detection, timing, ROM and velocity-loss errors; targets need enough pairs', () => {
  const det = detection([{ counted: 10, matched: 9, references: 10, measuredMatched: 9 }, { counted: 5, matched: 5, references: 6, measuredMatched: 4 }]);
  assert.equal(det.precision, 14 / 15); assert.equal(det.recall, 14 / 16); assert.equal(det.coverage, 13 / 16);
  assert.equal(det.falseReps, 1); assert.equal(det.missedReps, 2);
  const rom = pairedMae([{ a: 0.50, b: 0.48 }, { a: 0.40, b: 0.43 }], 'a', 'b', 100);
  assert.ok(Math.abs(rom.mae - 2.5) < 1e-9);
  const vl = velocityLossError([[{ arete: 0.6, ref: 0.6 }, { arete: 0.5, ref: 0.55 }, { arete: 0.45, ref: 0.48 }]]);
  assert.ok(Math.abs(vl.mae - Math.abs(25 - 20)) < 1e-9);
  const few = judgeTargets({ agreement: agreement([{ arete: 0.5, ref: 0.5 }]), detection: det }, { mae: 0.05 });
  assert.equal(few[0].met, null, 'one pair never meets a target');
  const many = Array.from({ length: 40 }, (_, i) => ({ arete: 0.5 + (i % 2 ? 0.01 : -0.01), ref: 0.5 }));
  assert.equal(judgeTargets({ agreement: agreement(many) }, { mae: 0.05 })[0].met, true);
  assert.equal(byGroup([{ arete: 1, ref: 1, x: 'a' }, { arete: 1, ref: 1 }], 'x').find((g) => g.group === 'not recorded').n, 1, 'missing conditions are shown, not dropped');
});

test('typed and CSV readings parse; matching finds the missed and the extra rep', () => {
  assert.deepEqual(parseBulk('0.62, 48\n0.60 0.58\nx\n'), [{ mcv: 0.62, romCm: 48 }, { mcv: 0.6, romCm: null }, { mcv: 0.58, romCm: null }, { mcv: null, romCm: null }]);
  const csv = parseCsv('Set,Rep,Mean Velocity (m/s),Peak Velocity (m/s),ROM (cm)\n1,1,0.61,0.95,47\n1,2,0.58,0.90,46\n');
  assert.deepEqual(csv.rows.map((r) => [r.index, r.mcv, r.pcv, +r.romM.toFixed(2)]), [[0, 0.61, 0.95, 0.47], [1, 0.58, 0.9, 0.46]]);
  assert.ok(parseCsv('a,b\n1,2').error);
  // Equal counts: one to one.
  const same = suggestMatches([{ mcv: 0.6 }, { mcv: 0.55 }, { mcv: 0.5 }], [{ mcv: 0.61 }, { mcv: 0.56 }, { mcv: 0.49 }]);
  assert.deepEqual(same.pairs.map((p) => p.repIndex), [0, 1, 2]);
  // ARETE missed the second rep.
  const missed = suggestMatches([{ mcv: 0.70 }, { mcv: 0.50 }, { mcv: 0.40 }], [{ mcv: 0.70 }, { mcv: 0.60 }, { mcv: 0.50 }, { mcv: 0.40 }]);
  assert.deepEqual(missed.pairs.map((p) => p.repIndex), [0, null, 1, 2]);
  // ARETE counted an extra rep (a set-up movement at 0.15 m/s).
  const extra = suggestMatches([{ mcv: 0.15 }, { mcv: 0.60 }, { mcv: 0.55 }], [{ mcv: 0.61 }, { mcv: 0.54 }]);
  assert.deepEqual(extra.pairs.map((p) => p.repIndex), [1, 2]); assert.deepEqual(extra.falseReps, [0]);
  // A manual choice wins and no rep is used twice.
  const res = resolveMatches(same, { 0: 1 });
  assert.deepEqual(res.map((r) => [r.repIndex, r.method]), [[1, 'manual'], [null, 'auto'], [2, 'auto']]);
});

test('landmarks are stored on the video clock, survive gzip, and frame gaps are counted', async () => {
  const rec = createLandmarkRecorder();
  rec.setOffset(100);
  const pose = Array.from({ length: 33 }, (_, i) => ({ x: i / 33, y: 0.5, z: 0.1, visibility: 0.9 }));
  for (const t of [100, 100 + 1 / 60, 100 + 2 / 60, 100 + 5 / 60, 100 + 5 / 60]) rec.record(t, [pose], [pose], null, { inferMs: 12.34, vw: 1920, vh: 1080 });
  const data = rec.data({ session: 'S-20261210-abcd12' });
  assert.equal(data.format, LANDMARK_FORMAT); assert.equal(data.vw, 1920);
  assert.equal(data.frames[0].t, 0);
  const timing = frameTiming(data.frames);
  assert.equal(timing.dropped, 2); assert.equal(timing.duplicates, 1); assert.equal(timing.inferMs.median, 12.3);
  const gz = await gzipJson(data);
  assert.deepEqual(await gunzipJson(gz), data);
  assert.match(await sha256Hex(gz), /^[0-9a-f]{64}$/);
});

/** The demo curl set as camera frames: rep 1 sets the standard, rep 4 misses the finish, rep 6 doesn't return. */
function demoCurlFrames(fps = 60) {
  const [s, f] = DEMO_RANGE.curl, plan = demoPlan(s, f), vals = [];
  const hold = (a, secs) => { for (let i = 0; i < secs * fps; i++) vals.push(a); };
  const move = (a0, a1, secs) => { const n = Math.round(secs * fps); for (let i = 1; i <= n; i++) vals.push(a0 + (a1 - a0) * (1 - Math.cos((Math.PI * i) / n)) / 2); };
  hold(plan[0][0], 0.5);
  plan.forEach(([b, top], i) => { hold(b, 0.25); move(b, top, 0.9 + i * 0.15); hold(top, 0.2); move(top, plan[i + 1] ? plan[i + 1][0] : plan[0][0], 1.1); });
  hold(plan[0][0], 1.5);
  const rec = createLandmarkRecorder();
  vals.forEach((v, i) => { const d = demoLiftPose('curl', v, { vw: 1280, vh: 720 }); rec.record(i / fps, [d.pose], [d.world], null, { vw: 1280, vh: 720 }); });
  return { data: rec.data(), vals, fps };
}

test('landmark replay counts the demo set like the camera page and gives each rep its speeds', () => {
  const { data } = demoCurlFrames();
  const out = replayLandmarks(data, { lift: 'curl', heightCm: 180 });
  assert.equal(out.reps.filter((r) => r.classification === 'counted').length, 5);
  assert.equal(out.reps.length, 7);
  for (const r of out.reps.filter((x) => x.classification === 'counted')) {
    assert.equal(r.methods['arete-path'].units, 'm/s');
    assert.ok(r.methods['world-vertical'].mcv > 0 && r.methods['world-axis'].mcv > 0);
    assert.ok(r.con_end > r.con_start);
  }
  // The wrist's vertical rise in the demo's own 3D points, rep 1: from the start value to the finish.
  const wy = (v) => demoLiftPose('curl', v).world[16].y;
  const [s, f] = DEMO_RANGE.curl, plan = demoPlan(s, f);
  const rise = Math.abs(wy(plan[0][0]) - wy(plan[0][1]));
  const got = out.reps[0].methods['world-vertical'].rom;
  assert.ok(Math.abs(got - rise) / rise < 0.05, `rep 1 vertical range ${got.toFixed(3)} m vs ${rise.toFixed(3)} m`);
  const rows = repRowsFor(out.reps, 'world-vertical');
  assert.equal(rows.length, 7); assert.ok(rows.every((r) => r.units === 'm/s'));
  const noHeight = replayLandmarks(data, { lift: 'curl' });
  assert.equal(noHeight.reps[0].methods['arete-path'].units, 'relative', 'without a height, no m/s is claimed');
});

test('trace replay re-measures each live rep on the bar trace', () => {
  const fps = 60, ys = [];
  const reps = [];
  let t = 0;
  const push = (y) => { ys.push({ t, y }); t += 1 / fps; };
  for (let i = 0; i < 30; i++) push(0.5);
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 48; i++) push(0.5 - 0.5 * (1 - Math.cos((Math.PI * i) / 48)) / 2); // lower 0.5 m in 0.8 s
    for (let i = 0; i < 12; i++) push(0);
    const s0 = t;
    for (let i = 0; i < 48; i++) push(0.5 * (1 - Math.cos((Math.PI * i) / 48)) / 2);           // rise 0.5 m in 0.8 s
    reps.push({ rep_index: r, start: s0, end: t, classification: 'counted' });
    for (let i = 0; i < 30; i++) push(0.5);
  }
  const out = replayTrace(ys, reps);
  for (const r of out) { const m = r.methods['plate-trace']; assert.ok(Math.abs(m.mcv - 0.5 / 0.8) / (0.5 / 0.8) < 0.12, `mcv ${m.mcv}`); assert.ok(Math.abs(m.rom - 0.5) < 0.02); }
});

test('ICC(2,1) matches Shrout & Fleiss (1979) Table 2 (0.29), with a bootstrap interval around it; typical error is SD(diff)/√2', async () => {
  const { icc21, typicalError } = await import('../stats.js');
  const sf = [[9, 2, 5, 8], [6, 1, 3, 2], [8, 4, 6, 8], [7, 1, 2, 6], [10, 5, 6, 9], [6, 2, 4, 7]];
  const r = icc21(sf);
  assert.equal(r.n, 6); assert.equal(r.k, 4);
  assert.ok(Math.abs(r.icc - 0.29) < 0.005, `icc ${r.icc}`);
  assert.ok(r.ci[0] <= r.icc && r.icc <= r.ci[1], JSON.stringify(r.ci));
  assert.deepEqual(icc21(sf), r, 'seeded: the interval repeats');
  assert.ok(Number.isNaN(icc21([[1, 2], [2, 3]]).icc), 'under 3 subjects: no estimate');
  const te = typicalError([[0.5, 0.52], [0.6, 0.58], [0.7, 0.71], [0.4, 0.43]]);
  const d = [0.02, -0.02, 0.01, 0.03], m = d.reduce((a, b) => a + b) / 4, sdd = Math.sqrt(d.reduce((a, x) => a + (x - m) ** 2, 0) / 3);
  assert.ok(Math.abs(te.te - sdd / Math.SQRT2) < 1e-12);
});
