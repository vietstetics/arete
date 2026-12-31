// Frame timing of a set (VBT 2.0 brief §13): effective fps, dropped and refused frames, gaps, model time, lag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameStats } from '../services/live/frameStats.js';

const feed = (s, ts, o = {}) => ts.forEach((t) => s.frame(t, o));

test('a sub-frame lift includes the actual frames bracketing its two crossings', () => {
  const s=createFrameStats();
  feed(s,[0,.05,.10,.15,.20]);
  const lift=s.timingIn(.001,.147);
  assert.equal(lift.frames,4);
  assert.equal(lift.fps,20);
  assert.ok(Math.abs(lift.gap-.05)<1e-9);
  assert.equal(s.fpsIn(0,.15),20);
  assert.equal(s.fpsIn(.06,.09),0,'one interval is insufficient');
  assert.equal(s.fpsIn(.1,.4),0,'missing finish');
  assert.equal(s.fpsIn(-.1,.15),0,'missing start');
});

test('millisecond rounding and duplicate or out-of-order frames cannot change lift coverage', () => {
  const s=createFrameStats();
  feed(s,[0,1/30,1/30,.02,2/30,3/30,4/30,5/30,1]);
  const t=s.timingIn(.033,.167);
  assert.equal(t.frames,5);
  assert.equal(t.fps,30);
  assert.ok(t.gap<.034);
  assert.equal(s.summary().refused,2);
});

test('a steady 30 fps feed: fps, no drops, an even interval', () => {
  const s = createFrameStats();
  feed(s, Array.from({ length: 91 }, (_, i) => i / 30), { inferMs: 18, lagMs: 40 });
  const x = s.summary();
  assert.equal(x.frames, 91);
  assert.ok(Math.abs(x.fps - 30) < 0.1, String(x.fps));
  assert.equal(x.dropped, 0);
  assert.equal(x.refused, 0);
  assert.ok(x.intervalCv < 0.01);
  assert.deepEqual(x.inferMs, { median: 18, p95: 18 });
  assert.deepEqual(x.lagMs, { median: 40, p95: 40 });
});

test('dropped frames, the longest gap and gaps inside a window', () => {
  const s = createFrameStats();
  const ts = Array.from({ length: 61 }, (_, i) => i / 30).filter((t) => !(t > 0.91 && t < 1.29)); // 0.4 s without a frame
  feed(s, ts);
  const x = s.summary();
  assert.ok(x.dropped >= 1, JSON.stringify(x));
  assert.ok(Math.abs(x.maxGap - 0.4) < 0.01, String(x.maxGap));
  assert.ok(Math.abs(s.maxGapIn(0.8, 1.5) - 0.4) < 0.01);
  assert.ok(s.maxGapIn(0, 0.8) < 0.05);
  assert.ok(s.maxGapIn(1.5, 2) < 0.05);
});

test('refused frames (repeats, out of order) are counted with their share', () => {
  const s = createFrameStats();
  feed(s, [0, 1 / 30, 2 / 30, 3 / 30]);
  s.refuse(); s.refuse();
  const x = s.summary();
  assert.equal(x.refused, 2);
  assert.equal(x.refusedShare, Math.round((2 / 6) * 1e4) / 1e4);
});

test('the live readout covers only the last seconds; reset clears everything', () => {
  const s = createFrameStats();
  feed(s, Array.from({ length: 60 }, (_, i) => i / 15), { inferMs: 30 }); // 4 s at 15 fps
  feed(s, Array.from({ length: 60 }, (_, i) => 4 + (i + 1) / 30), { inferMs: 10 }); // then 2 s at 30 fps
  const r = s.recent(1.5);
  assert.ok(Math.abs(r.fps - 30) < 1, String(r.fps));
  assert.equal(r.inferMs, 10);
  s.reset();
  assert.equal(s.summary().frames, 0);
  assert.equal(s.recent().fps, null);
});

test('bounded memory: frames older than keepSecs are let go', () => {
  const s = createFrameStats({ keepSecs: 10 });
  feed(s, Array.from({ length: 3001 }, (_, i) => i / 100));
  assert.ok(s.frames <= 1002, String(s.frames));
});
