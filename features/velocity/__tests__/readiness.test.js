import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setSpeed, READINESS } from '../services/readiness.js';

const rec = (mcvs, units = 'm/s') => ({ units, reps: mcvs.map((mcv, i) => ({ n: i + 1, result: 'counted', velocity: 'ok', mcv })) });

test('set speed: fastest of the first three clean counted reps, m/s only', () => {
  assert.equal(setSpeed(rec([0.5, 0.62, 0.55, 0.9])), 0.62);
  assert.ok(Number.isNaN(setSpeed(rec([0.5], 'relative'))));
  assert.ok(Number.isNaN(setSpeed({ units: 'm/s', reps: [{ result: 'short', velocity: 'ok', mcv: 0.6 }] })));
});

test('set speed skips speeds marked as estimates or rejected by the quality check', () => {
  const r = rec([0.7, 0.6, 0.55, 0.5]);
  r.reps[0].estimate = true;
  assert.equal(setSpeed(r), 0.6);
  r.reps[1].measurementQuality = { class: 'rejected' };
  assert.equal(setSpeed(r), 0.55, 'the first three clean reps are reps 3 and 4');
});

test('one same-load definition, no fixed readiness percentages', () => {
  assert.deepEqual(Object.keys(READINESS).sort(), ['loadTol', 'minLoadKg', 'windowDays']);
});
