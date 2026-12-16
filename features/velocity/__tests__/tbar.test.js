import test from 'node:test';
import assert from 'node:assert/strict';
import { createTbarPath } from '../services/tbar.js';

const setup = { heightCm: 167, loadKg: 30, mode: 'joints', fps: 30, handMps: 0.3 };
const rep = { side: 'R', startT: 0.3, topT: 0.8, result: 'counted', vel: { view: 0.9 } };

function pull({ mirror = false, fps = 30, size = 1, gap = false, cropped = false, duration = 0.4 } = {}) {
  const path = createTbarPath();
  for (let i = 0; i <= fps; i++) {
    const t = i / fps;
    if (gap && t > 0.4 && t < 0.65) continue;
    const progress = Math.max(0, Math.min(1, (t - 0.3) / duration));
    const x = v => mirror ? 1 - v : v;
    const lm = [];
    lm[11] = lm[12] = { x: x(0.5), y: 0.4 };
    lm[23] = lm[24] = { x: cropped ? -0.01 : x(0.38), y: 0.56 };
    lm[15] = { visibility: 0 };
    lm[16] = { x: x(0.75 - 0.18 * progress), y: 0.6 - 0.088 * progress, visibility: 1 };
    path.push(t, lm, size * 720, size * 720);
  }
  return path;
}

test('T-bar speed follows wrist travel across mirrored views, resolutions and frame rates', () => {
  const speed = pull().speed(rep, setup);
  assert.ok(speed > 0.45 && speed < 0.55);
  assert.equal(pull({ mirror: true, size: 3 }).speed(rep, setup), speed);
  assert.ok(Math.abs(pull({ fps: 60 }).speed(rep, { ...setup, fps: 60 }) - speed) < 0.01);
  assert.ok(pull({ duration: 0.5 }).speed(rep, setup) < speed);
});

test('T-bar estimates require the supported setup and a visible, uninterrupted pull', () => {
  const path = pull();
  for (const change of [{ heightCm: 180 }, { loadKg: 40 }, { mode: 'palm' }, { fps: 23 }, { handMps: NaN }])
    assert.equal(path.speed(rep, { ...setup, ...change }), null);
  for (const change of [{ side: 'L' }, { result: 'short' }, { vel: { view: 0.6 } }, { vel: { view: 0.9, estimate: true } }])
    assert.equal(path.speed({ ...rep, ...change }, setup), null);
  assert.equal(pull({ gap: true }).speed(rep, setup), null);
  assert.equal(path.speed({ ...rep, vel: { view: 0.9, sources: { missing: 0.25 } } }, setup), null);
  const cropped = pull({ cropped: true });
  assert.equal(cropped.cropped, true);
  assert.equal(cropped.speed(rep, setup), null);
});
