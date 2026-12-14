import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flyVbtSpeed } from '../services/pecDeck.js';

const setup = { result: 'counted', loadKg: 30, view: 0.95 };
test('PDF-1214 estimates use wrist separation rate in shoulder widths per second', () => {
  assert.equal(flyVbtSpeed(4, setup), 0.300);
  assert.equal(flyVbtSpeed(3.85, setup), 0.289);
});
test('skip other loads, incomplete reps, bad views and unreliable tracks', () => {
  for (const change of [{ loadKg: 35 }, { loadKg: null }, { result: 'short' }, { result: 'unclear' },
    { estimate: true }, { view: null }, { view: 0.6 }]) {
    assert.equal(flyVbtSpeed(4, { ...setup, ...change }), null);
  }
  for (const rate of [null, 0, -1, Infinity, NaN]) assert.equal(flyVbtSpeed(rate, setup), null);
});
