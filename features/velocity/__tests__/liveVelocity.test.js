import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameClock, fileGrid } from '../services/live/frameClock.js';

test('camera uploads and extracted poses seek the same midpoints, never the video end', () => {
  for (const fps of [15, 24, 25, 30, 60]) {
    const grid = fileGrid(2, fps);
    assert.equal(grid.count, fps * 2);
    assert.equal(grid.time(0), 0.5 / fps);
    assert.ok(grid.time(grid.count - 1) < 2);
    assert.equal(fileGrid(2 + 0.5 / fps, fps).count, 2 * fps);
  }
  assert.equal(fileGrid(0.001).time(0), 0.0005);
  assert.throws(() => fileGrid(Infinity), RangeError);
});

test('missing, zero or late capture metadata cannot change the clock origin mid-lift', () => {
  const clock = createFrameClock();
  assert.equal(clock.time(0, 5000, { captureTime: 0 }), 5000);
  assert.equal(clock.time(0.04, 5040, { captureTime: 4940 }), 5040);
  clock.reset();
  assert.equal(clock.time(0, 5000, { captureTime: 4900 }), 4900);
  assert.equal(clock.time(0.04, 5040, { captureTime: 0 }), 4940);
  assert.equal(clock.time(0.08, 5100), 4980);
});

test('frame timing follows media time at variable rates despite processing jitter', () => {
  const clock = createFrameClock();
  assert.equal(clock.time(1, 5000), 5000);
  assert.equal(clock.time(1.02, 5100), 5020);
  assert.equal(clock.time(1.07, 5400), 5070);
  assert.equal(clock.time(1.07, 5500), null);
  assert.equal(clock.time(1.06, 5600), null);
  assert.equal(clock.time(NaN, 5700), null);
  clock.reset();
  assert.equal(clock.time(0, 9000, { file: true }), 0);
  assert.equal(clock.time(0.04, 9200, { file: true }), 40);
});

test('live capture timestamps align to sensor clock when supplied', () => {
  const clock = createFrameClock();
  assert.equal(clock.time(0.5, 2000, { captureTime: 1900 }), 1900);
  assert.equal(clock.time(0.52, 2100, { captureTime: 1920 }), 1920);
});
