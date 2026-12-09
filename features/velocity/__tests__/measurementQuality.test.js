// Measurement quality (VBT 2.0 brief §24): four classes, every reason kept, speed judged apart from the rep count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { repQuality, setQuality, setReasons, QC } from '../services/measurementQuality.js';

const good = { speed: true, matches: true, scaled: true, source: 'plate', calibration: { status: 'confirmed' }, timing: { fps: 60, refusedShare: 0 }, plate: { ok: true, clear: true, slow: false } };
const rep = (o = {}) => ({ result: 'counted', mps: 0.62, gap: 0.02, cameraView: 0.95, ...o });

test('a clean plate rep at 60 fps with a confirmed plate size is reliable, with no reasons', () => {
  assert.deepEqual(repQuality(rep(), good), { class: 'reliable', reasons: [] });
});

test('an assumed plate size makes every speed elevated, with the reason', () => {
  const q = repQuality(rep(), { ...good, calibration: { status: 'assumed', note: 'plate size not confirmed: a 45 cm plate assumed' } });
  assert.equal(q.class, 'elevated');
  assert.match(q.reasons[0].why, /45 cm plate assumed/);
});

test('unsupported setups: speed off, another point, no scale', () => {
  assert.equal(repQuality(rep(), { ...good, speed: false, speedWhy: 'Pads are measured at the forearm' }).class, 'unsupported');
  assert.equal(repQuality(rep(), { ...good, matches: false }).class, 'unsupported');
  const q = repQuality(rep({ mps: null, hasSpeed: true }), { ...good, scaled: false, source: 'body', calibration: { status: 'missing' } });
  assert.equal(q.class, 'unsupported');
  assert.match(q.reasons[0].why, /relative speed only/);
});

test('rejections each carry a reason, and the value is never replaced', () => {
  const cases = [
    [rep({ result: 'unclear', why: 'lost the arm' }), good, /seen clearly: lost the arm/],
    [rep({ mps: 5.2 }), good, /outside what a loaded lift does/],
    [rep({ mps: 0.01 }), good, /outside what a loaded lift does/],
    [rep({ gap: 0.7 }), good, /no frame for 0\.70 s/],
    [rep(), { ...good, timing: { fps: 11 } }, /too few to time a rep/],
    [rep(), { ...good, plateBroke: true }, /plate tracking failed/],
    [rep({ mps: null }), good, /no speed could be measured/],
  ];
  for (const [r, ctx, why] of cases) {
    const q = repQuality(r, ctx);
    assert.equal(q.class, 'rejected', JSON.stringify(r));
    assert.ok(q.reasons.some((x) => x.level === 'rejected' && why.test(x.why)), JSON.stringify(q));
  }
  const r = rep({ mps: 5.2 }); repQuality(r, good);
  assert.equal(r.mps, 5.2, 'the measured value is kept as it was');
});

test('elevated uncertainty: coarse timing, a short gap, an angled view, a part plate edge, an estimate', () => {
  const cases = [
    [rep(), { ...good, timing: { fps: 20 } }, /coarse timing/],
    [rep({ gap: 0.3 }), good, /0\.30 s gap/],
    [rep({ cameraView: 0.5 }), good, /at an angle/],
    [rep(), { ...good, plate: { ok: true, clear: false } }, /only partly clear/],
    [rep(), { ...good, plate: { ok: true, clear: true, slow: true } }, /too few frames of the plate/],
    [rep({ estimate: true }), good, /estimate/],
    [rep(), { ...good, timing: { fps: 60, refusedShare: 0.1 } }, /repeats or out of order/],
  ];
  for (const [r, ctx, why] of cases) {
    const q = repQuality(r, ctx);
    assert.equal(q.class, 'elevated', why.source);
    assert.ok(q.reasons.some((x) => why.test(x.why)), JSON.stringify(q));
  }
});

test('rep counting stays separate: a part rep with no speed is rejected for speed, and says it is a part rep', () => {
  const q = repQuality({ result: 'short', mps: null }, good);
  assert.equal(q.class, 'rejected');
  assert.match(q.reasons[0].why, /part rep/);
});

test('the most serious reason comes first; every reason is kept', () => {
  const q = repQuality(rep({ gap: 0.3, cameraView: 0.4 }), { ...good, matches: false, timing: { fps: 20 } });
  assert.equal(q.class, 'unsupported');
  assert.deepEqual(q.reasons.map((x) => x.level), ['unsupported', 'elevated', 'elevated', 'elevated']);
});

test('the set: reliable only when every counted rep is; reasons for the set; counts by class', () => {
  const reps = [rep(), rep(), rep()].map((r) => ({ result: r.result, quality: repQuality(r, good) }));
  assert.equal(setQuality(reps, good).class, 'reliable');
  const mixed = [...reps, { result: 'counted', quality: repQuality(rep({ gap: 0.9 }), good) }, { result: 'short', quality: repQuality({ result: 'short' }, good) }];
  const s = setQuality(mixed, good);
  assert.equal(s.class, 'elevated');
  assert.deepEqual(s.counts, { reliable: 3, elevated: 0, rejected: 1, unsupported: 0 });
  assert.match(s.reasons.map((x) => x.why).join('; '), /1 of 4 counted reps had their speed rejected/);
  assert.equal(setQuality([], good).class, 'rejected');
  assert.equal(setQuality(reps, { ...good, scaled: false }).class, 'unsupported');
  assert.equal(setQuality(reps, { ...good, timing: { fps: 9 } }).class, 'rejected');
});

test('limits are stated with their units and stay in seconds, not frames', () => {
  assert.ok(QC.maxRepGap > QC.warnRepGap && QC.warnRepGap < 1);
  assert.ok(QC.minFps < QC.goodFps);
  assert.deepEqual(setReasons(good), []);
});
