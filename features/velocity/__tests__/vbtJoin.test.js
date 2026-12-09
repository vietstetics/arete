import test from 'node:test';
import assert from 'node:assert/strict';
import { codeIn, validCode, encodeTrace, decodeTrace, pruneTraces, trackerEntries, joinAll, intakeChecks, compareRules, RULES, agreementPct, pairsOf } from '../services/vbtJoin.js';
import { barMetrics } from '../services/bar3d.js';

test('video codes are found in file names and notes', () => {
  assert.equal(codeIn('IMG_2231 BSQ-1205-3.MOV'), 'BSQ-1205-3');
  assert.equal(codeIn('lat pulldown lpu-1207-12 take 2.mp4'), 'LPU-1207-12');
  assert.equal(codeIn('IMG_2231.MOV'), null);
  assert.ok(validCode('BSQ-1205-3')); assert.ok(!validCode('BSQ1205')); assert.ok(!validCode(''));
});

test('traces are stored compactly and come back the same', () => {
  const s = Array.from({ length: 600 }, (_, i) => ({ t: 3.2 + i / 60 + (i % 7) * 0.0003, y: i % 50 === 0 ? NaN : 0.3 * Math.sin(i / 40) }));
  const enc = encodeTrace(s), back = decodeTrace(enc);
  assert.equal(back.length, s.length);
  back.forEach((b, i) => {
    assert.ok(Math.abs(b.t - s[i].t) < 0.0011);
    if (Number.isNaN(s[i].y)) assert.ok(Number.isNaN(b.y)); else assert.ok(Math.abs(b.y - s[i].y) < 0.00006);
  });
  assert.ok(JSON.stringify(enc).length < 600 * 12, 'small enough to keep in a set record');
  const recs = Array.from({ length: 5 }, () => ({ observations: { heights: enc } }));
  pruneTraces(recs, 2);
  assert.deepEqual(recs.map((r) => !!r.observations.heights), [false, false, false, true, true]);
});

const entry = (o = {}) => ({ code: 'LPU-1205-1', reps: [{ vitruve: 0.6, arete: 0.61 }, { vitruve: 0.55, arete: 0.56 }], checks: { rom: true, cable: true, view: true, reps: true }, angle: 'side', distance: 'mid', height: 'bar', side: 'left', ...o });

test('tracker entries join their Arete record and clip, by code then by name and size', () => {
  const entries = trackerEntries({ 'lat-pulldown': { sets: [entry(), entry({ code: 'LPU-1205-2', video: { name: 'IMG_9.MOV', size: 1234 } })] } });
  assert.equal(entries.length, 2); assert.equal(entries[0].exId, 'lat-pulldown');
  const records = [{ code: 'LPU-1205-1' }, { code: 'ZZZ-0101-1' }];
  const clips = [{ name: 'IMG_1 lpu-1205-1.mov', size: 5 }, { name: 'IMG_9.MOV', size: 1234 }, { name: 'other.mov', size: 9 }];
  const { joined, unmatchedRecords, unmatchedClips } = joinAll({ entries, records, clips });
  assert.equal(joined[0].record.code, 'LPU-1205-1'); assert.equal(joined[0].clip.name, 'IMG_1 lpu-1205-1.mov');
  assert.equal(joined[1].record, null); assert.equal(joined[1].clip.name, 'IMG_9.MOV');
  assert.deepEqual(unmatchedRecords.map((r) => r.code), ['ZZZ-0101-1']);
  assert.deepEqual(unmatchedClips.map((c) => c.name), ['other.mov']);
});

test('intake: every problem has a plain reason', () => {
  const good = intakeChecks({ entry: entry(), record: { observations: { heights: {}, cal: {} } }, clip: { name: 'x' } }, { machine: true });
  assert.ok(good.ok); assert.deepEqual(good.notes, []);
  const bad = intakeChecks({ entry: entry({ code: null, reps: [{ vitruve: 0.6, arete: 0.6 }, { vitruve: 0.5 }], checks: {}, angle: null }), record: { observations: {} }, clip: null }, { machine: true });
  assert.ok(!bad.ok);
  const all = [...bad.problems, ...bad.notes].join(' | ');
  for (const w of ['No video code', 'Rep 2 has an empty speed that isn’t marked as missed (Vitruve 2, Arete 1)', 'tap calibration', 'Session checks not ticked', 'Camera spot', 'No saved trace', 'Clip not found']) assert.ok(all.includes(w), w + ' in: ' + all);
  assert.ok(intakeChecks({ entry: entry({ reps: [] }), record: null, clip: null }).problems.includes('No rep has both a Vitruve and an Arete speed'));
});

// A clean stack trace with reps of different speeds.
function trace(seed = 1) {
  const out = []; let t = 0; const segs = [{ a: 0, b: 0.6, f: () => 0 }]; t = 0.6;
  [[0.5, 0.6], [0.45, 0.8], [0.55, 1.1]].forEach(([D, Tc]) => {
    const a = t; segs.push({ a, b: a + Tc, f: (s) => D * (1 - Math.cos((Math.PI * (s - a)) / Tc)) / 2 }); t += Tc;
    segs.push({ a: t, b: t + 0.3, f: () => D }); t += 0.3; const b = t; segs.push({ a: b, b: b + 1.3, f: (s) => D * (1 + Math.cos((Math.PI * (s - b)) / 1.3)) / 2 }); t += 1.3;
    segs.push({ a: t, b: t + 0.5, f: () => 0 }); t += 0.5;
  });
  for (let k = 0; k / 60 <= t; k++) { const s = k / 60, g = segs.find((q) => s >= q.a && s <= q.b) || segs.at(-1); out.push({ t: s, y: g.f(s) }); }
  return out;
}

test('the rule comparison finds the rule the Vitruve uses', () => {
  const samples = trace();
  // Pretend the Vitruve times reps with "10% of peak, no tail".
  const truthRule = RULES.find((r) => r.id === 't10-notail');
  const vitruve = barMetrics(samples, { minRom: 0.05, threshold: truthRule.threshold, tail: truthRule.tail }).reps.filter((r) => r.ok).map((r) => r.mcv);
  const ranked = compareRules([{ samples, vitruve, minRom: 0.05 }]);
  assert.equal(ranked[0].id, 't10-notail');
  assert.ok(ranked[0].mae < 0.01);
  assert.ok(ranked.find((r) => r.id === 'arete').mae > 0.2, 'Arete’s current rule differs from it');
});

test('agreement in % of the Vitruve', () => {
  const a = agreementPct(pairsOf(entry()));
  assert.equal(a.n, 2); assert.ok(Math.abs(a.bias - (1.667 + 1.818) / 2) < 0.01);
});

test('what Claude can see: every missing piece is named', async () => {
  const { claudeSees } = await import('../services/vbtJoin.js');
  const records = [{ code: 'LPD-1206-1', source: 'machine' }, { code: 'LPD-1206-2', source: 'machine' }, { code: 'HSQ-1206-1', source: 'machine' }, { source: 'machine', at: 1 }, { source: 'pose', at: 2 }];
  const status = {
    records: { codes: ['LPD-1206-1', 'LPD-1206-2'], count: 2 },
    clips: [{ name: 'LPD-1206-1 a.mov', codes: ['LPD-1206-1'], framesRead: true }, { name: 'x.mov', codes: [], framesRead: false }, { name: 'LPD-1206-2.mov', codes: ['LPD-1206-2'], framesRead: false }],
    tracker: { codes: ['LPD-1206-1', 'BSQ-1206-1'], sets: 2 }, sandbox: { codes: ['SBX-1206-1'], tries: 1 }, sandboxClips: [],
  };
  const r = claudeSees({ records, sandboxTries: [{ code: 'SBX-1206-1', video: { size: 1 } }, { code: 'SBX-1206-2' }], status });
  const kinds = r.problems.map((p) => `${p.kind}${p.code ? ':' + p.code : ''}`).sort();
  assert.deepEqual(kinds, ['clipNoCode', 'framesNotRead:LPD-1206-2', 'noClip:HSQ-1206-1', 'noCode', 'notExported:HSQ-1206-1', 'sandboxNoClip:SBX-1206-1', 'sandboxNotSent:SBX-1206-2', 'trackerOnly:BSQ-1206-1']);
  assert.equal(r.allGood, false);
  const ok = claudeSees({ records: [records[0]], status: { ...status, clips: [status.clips[0]], tracker: { codes: ['LPD-1206-1'] } } });
  assert.equal(ok.allGood, true, JSON.stringify(ok.problems));
  assert.equal(claudeSees({ records }).computer, null);
});

test('a rep the camera missed is kept as a miss, not a reason to reject the video', async () => {
  const { intakeChecks } = await import('../services/vbtJoin.js');
  const e = { code: 'LPD-1206-1', exId: 'lat-pulldown', checks: { rom: 1, cable: 1, view: 1, reps: 1 }, angle: 'side', distance: 'mid', height: 'bar', side: 'left',
    reps: [{ vitruve: 0.6, arete: 0.61 }, { vitruve: 0.55, arete: 'missed' }, { vitruve: 'missed', arete: 0.5 }, { vitruve: 0.5, arete: 0.49 }] };
  const r = intakeChecks({ entry: e, record: { observations: { heights: {}, cal: {} } }, clip: { name: 'x' } }, { machine: true });
  assert.ok(r.ok, r.problems.join('; '));
  assert.ok(r.notes.some((n) => /1 rep\(s\) the camera missed, 1 the Vitruve missed/.test(n)), r.notes.join('; '));
});

test('clip names start with the code; videos still on the phone are named in what Claude can see', async () => {
  const { clipName } = await import('../services/clipVault.js');
  const n = clipName({ code: 'LPD-1206-3', exercise: 'Lat pulldown', at: new Date(2026, 11, 6, 9, 5, 7).getTime(), type: 'video/mp4' });
  assert.equal(n, 'LPD-1206-3 Lat pulldown 2026-12-06 09-05-07.mp4');
  assert.match(clipName({ exercise: 'a/b:c', type: 'video/webm' }), /^NOCODE a-b-c .*\.webm$/);
  const { claudeSees, codeIn } = await import('../services/vbtJoin.js');
  assert.equal(codeIn(n), 'LPD-1206-3');
  const r = claudeSees({ records: [{ code: 'LPD-1206-3', source: 'machine' }], phoneClips: [{ code: 'LPD-1206-3' }, { code: null }],
    status: { records: { codes: ['LPD-1206-3'] }, clips: [], tracker: { codes: [] } } });
  const kinds = r.problems.map((p) => p.kind).sort();
  assert.deepEqual(kinds, ['clipOnPhone', 'clipOnPhone'], 'the set’s clip is reported once, as still on the phone');
});

test('validation statistics: MAE, RMSE, bias and Bland–Altman limits in m/s, with a verdict only on enough reps', async () => {
  const { velocityStats, MAE_TARGET, MIN_VERDICT_PAIRS } = await import('../services/vbtJoin.js');
  // Differences +0.02, −0.04, +0.02, 0: bias 0, MAE 0.02, RMSE √(0.0024/4), SD √(0.0024/3).
  const s = velocityStats([{ vitruve: 0.5, arete: 0.52 }, { vitruve: 0.8, arete: 0.76 }, { vitruve: 0.4, arete: 0.42 }, { vitruve: 0.6, arete: 0.6 }, { vitruve: 0, arete: 0.5 }]);
  assert.equal(s.n, 4);
  assert.ok(Math.abs(s.bias) < 1e-12);
  assert.ok(Math.abs(s.mae - 0.02) < 1e-12);
  assert.ok(Math.abs(s.rmse - Math.sqrt(0.0024 / 4)) < 1e-12);
  assert.ok(Math.abs(s.sd - Math.sqrt(0.0024 / 3)) < 1e-12);
  assert.ok(Math.abs(s.loa[1] - 1.96 * Math.sqrt(0.0024 / 3)) < 1e-12 && Math.abs(s.loa[0] + s.loa[1]) < 1e-12);
  assert.equal(s.verdict, 'few', 'no verdict on 4 reps');
  const many = (err) => Array.from({ length: MIN_VERDICT_PAIRS }, (_, i) => ({ vitruve: 0.5, arete: 0.5 + (i % 2 ? err : -err) }));
  assert.equal(velocityStats(many(MAE_TARGET * 0.8)).verdict, 'met');
  assert.equal(velocityStats(many(MAE_TARGET * 1.2)).verdict, 'not met');
  assert.equal(velocityStats([]).verdict, 'few');
});

test('rep counting: missed reps from the tracker rows, extra reps from Arete’s own count', async () => {
  const { countStats } = await import('../services/vbtJoin.js');
  const rows = (n, missedAt = []) => Array.from({ length: n }, (_, i) => ({ vitruve: 0.5, arete: missedAt.includes(i) ? 'missed' : 0.5 }));
  const c = countStats([
    { rows: rows(10), counted: 10 }, // exact
    { rows: rows(8, [0]), counted: 7 }, // the camera missed rep 1
    { rows: rows(6), counted: 7 }, // one extra rep counted while lowering
    { rows: rows(5, [4]), counted: null }, // typed numbers only: the miss is seen, an extra couldn't be
  ]);
  assert.deepEqual([c.reps, c.missed, c.extra, c.withRecord, c.exact], [29, 2, 1, 3, 1]);
  assert.ok(Math.abs(c.missedRate - 2 / 29) < 1e-12);
  assert.ok(Math.abs(c.falsePositiveRate - 1 / 24) < 1e-12);
  assert.ok(Math.abs(c.exactRate - 1 / 3) < 1e-12);
});

test('rejected measurements: counted reps without a trusted speed', async () => {
  const { rejectedStats } = await import('../services/vbtJoin.js');
  const r = rejectedStats([{ reps: [{ result: 'counted', velocity: 'ok', cameraView: { score: 0.9, ok: true } }, { result: 'counted', velocity: 'unclear' }, { result: 'counted', velocity: 'ok', cameraView: { score: 0.4, ok: false } }, { result: 'short', velocity: 'none' }] }, null]);
  assert.deepEqual([r.counted, r.noSpeed, r.badView], [3, 1, 1]);
  assert.ok(Math.abs(r.pct - 200 / 3) < 1e-9);
});

test('tuning and validation sessions: fixed per session, about a third held out, never moved by new data', async () => {
  const { splitOf, VALIDATION_SHARE } = await import('../services/vbtJoin.js');
  const sessions = [];
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) for (const visit of [1, 2]) sessions.push({ date: `2027-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, visit });
  const held = sessions.filter((s) => splitOf(s) === 'validation').length / sessions.length;
  assert.ok(Math.abs(held - VALIDATION_SHARE) < 0.05, `held out ${held}`);
  // Every set of one session is on the same side, whatever else is in the data.
  assert.equal(splitOf({ date: '2027-01-05', visit: 2, code: 'A' }), splitOf({ date: '2027-01-05', visit: 2, code: 'B' }));
  assert.equal(splitOf({ date: '2027-01-05', split: 'tuning' }), 'tuning');
});

test('per-rep export rows line the record’s reps up with the tracker’s, skipping reps the camera missed', async () => {
  const { repRows, toCsv, REP_COLUMNS } = await import('../services/vbtJoin.js');
  const entry = { code: 'LPD-1206-1', exId: 'lat-pulldown', kg: 50, date: '2026-12-06', visit: 1, angle: 'side', distance: 'mid', height: 'bar', side: 'left',
    reps: [{ vitruve: 0.6, arete: 0.61 }, { vitruve: 0.55, arete: 'missed' }, { vitruve: 0.5, arete: 0.49 }] };
  const record = { lens: '1x', calibration: { version: 'height-proportions-v1' }, quality: { accepted: false }, reps: [
    { result: 'counted', velocity: 'ok', peak: 1.1, T: 0.8, cameraView: { score: 0.92, ok: true } },
    { result: 'short', velocity: 'none' },
    { result: 'counted', velocity: 'ok', peak: 0.9, T: 0.95, estimate: true, cameraView: { score: 0.5, ok: false } }] };
  const rows = repRows(entry, record, 'Lat pulldown');
  assert.deepEqual(rows.map((r) => [r.rep, r.arete, r.aretePeak, r.concentricS, r.viewScore, r.estimate]), [[1, 0.61, 1.1, 0.8, 0.92, false], [2, 'missed', '', '', '', ''], [3, 0.49, 0.9, 0.95, 0.5, true]]);
  assert.equal(rows[0].calibration, 'height-proportions-v1');
  const csv = toCsv(rows);
  assert.equal(csv.split('\n')[0], REP_COLUMNS.join(','));
  assert.equal(csv.trim().split('\n').length, 4);
});

// ── Stage 8: systematic errors, recovered from planted ones ──
{
  const rnd = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const gauss = (r) => () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const make = (n, f, seed = 7) => { const r = rnd(seed), g = gauss(r); return Array.from({ length: n }, (_, i) => { const v = 0.3 + (0.9 * i) / (n - 1); return f(v, g, i); }); };

  test('diagnoseErrors: a planted 8% scale error is proportional, with the slope recovered', async () => {
    const { diagnoseErrors } = await import('../services/vbtJoin.js');
    const d = diagnoseErrors(make(60, (v, g) => ({ vitruve: v, arete: 1.08 * v + 0.008 * g() })));
    assert.equal(d.kind, 'proportional');
    assert.ok(Math.abs(d.fit.slope - 1.08) < 0.02, String(d.fit.slope));
    assert.ok(d.fit.slopeCi[0] < 1.08 && d.fit.slopeCi[1] > 1.08);
    assert.match(d.findings[0], /Proportional error.*scale problem/);
  });

  test('diagnoseErrors: a planted −0.04 m/s offset is constant, not proportional', async () => {
    const { diagnoseErrors } = await import('../services/vbtJoin.js');
    const d = diagnoseErrors(make(60, (v, g) => ({ vitruve: v, arete: v - 0.04 + 0.008 * g() })));
    assert.equal(d.kind, 'constant');
    assert.ok(Math.abs(d.fit.intercept + 0.04) < 0.01, String(d.fit.intercept));
    assert.match(d.findings[0], /Constant offset.*start and end/);
  });

  test('diagnoseErrors: scatter alone shows no systematic error; too few pairs gives no diagnosis', async () => {
    const { diagnoseErrors } = await import('../services/vbtJoin.js');
    const d = diagnoseErrors(make(60, (v, g) => ({ vitruve: v, arete: v + 0.01 * g() })));
    assert.equal(d.kind, 'none', JSON.stringify(d.fit));
    assert.match(d.findings[0], /No systematic error/);
    assert.equal(diagnoseErrors(make(6, (v) => ({ vitruve: v, arete: v }))).kind, 'few');
  });

  test('diagnoseErrors: a steady +3% over a narrow speed range is reported as bias, with what to film next', async () => {
    const { diagnoseErrors } = await import('../services/vbtJoin.js');
    const d = diagnoseErrors(make(60, (v, g, i) => { const w = 0.6 + (0.15 * i) / 59; return { vitruve: w, arete: w * 1.03 + 0.008 * g() }; }));
    assert.equal(d.kind, 'bias', JSON.stringify(d.fit));
    assert.ok(Math.abs(d.biasPct - 3) < 0.5, String(d.biasPct));
    assert.match(d.findings[0], /Overall bias \+3\.\d%.*film lighter and heavier sets/);
  });

  test('diagnoseErrors: distance vs timing, and the camera spot that carries the error', async () => {
    const { diagnoseErrors } = await import('../services/vbtJoin.js');
    // ROM reads 5% long; durations right: the error is distance.
    const d1 = diagnoseErrors(make(40, (v, g) => ({ vitruve: v, arete: v * 1.05, vitruveRom: 0.5, areteRom: 0.525 })));
    assert.ok(Math.abs(d1.split.distancePct - 5) < 0.01 && Math.abs(d1.split.timingPct) < 0.01, JSON.stringify(d1.split));
    assert.ok(d1.findings.some((f) => /Most of the error is distance/.test(f)));
    // Filmed side-on, speed reads 10% high; from the front it's right: the angle explains the error.
    const d2 = diagnoseErrors(make(60, (v, g, i) => ({ vitruve: v, arete: v * (i % 2 ? 1.1 : 1) * (1 + 0.005 * g()), angle: i % 2 ? 'side' : 'front', lens: '1x' })));
    assert.equal(d2.factors[0].factor, 'angle');
    assert.ok(d2.factors[0].eta2 > 0.8, String(d2.factors[0].eta2));
    assert.equal(d2.factors[0].groups[0].value, 'side');
    assert.ok(Math.abs(d2.factors[0].groups[0].biasPct - 10) < 0.5);
    assert.ok(!d2.factors.some((f) => f.factor === 'lens'), 'a factor with one value explains nothing');
    assert.ok(d2.findings.some((f) => /angle explains \d+% of the error's spread: side reads \+10/.test(f)), d2.findings.join(' | '));
  });

  test('repRows carries each rep’s measurement quality and the feed it came from', async () => {
    const { repRows } = await import('../services/vbtJoin.js');
    const rows = repRows({ code: 'LPU-1207-1', reps: [{ vitruve: 0.6, arete: 0.62 }] }, { timing: { fps: 59.9, model: 'full' }, reps: [{ result: 'counted', velocity: 'ok', measurementQuality: { class: 'elevated', reasons: [] } }] });
    assert.equal(rows[0].quality, 'elevated'); assert.equal(rows[0].fps, 59.9); assert.equal(rows[0].model, 'full');
  });
}
