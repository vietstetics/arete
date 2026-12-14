import test from 'node:test';
import assert from 'node:assert/strict';
import { pushdownStackSpeed } from '../services/pushdown.js';

test('straight-bar stack estimate requires the calibrated setup and clear joint tracking', () => {
  const setup = { result: 'counted', view: 0.92, heightCm: 167, loadKg: 30, mode: 'joints', fps: 30 };
  assert.equal(pushdownStackSpeed(1.22, setup), 0.61);
  for (const change of [{ result: 'short' }, { result: 'unclear' }, { estimate: true },
    { view: 0.6 }, { view: null }, { heightCm: 175 }, { loadKg: 40 }, { mode: 'hand' }, { fps: 17 }, { fps: null }]) {
    assert.equal(pushdownStackSpeed(1.22, { ...setup, ...change }), null);
  }
  for (const speed of [0, NaN, Infinity, null]) assert.equal(pushdownStackSpeed(speed, setup), null);
});
