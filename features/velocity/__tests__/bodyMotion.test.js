import test from 'node:test';
import assert from 'node:assert/strict';
import { readingStats, analyseTry, readingsFor, defaultDefinition, packFrames, unpackFrames, loadSandbox, saveSandbox, bestView, pickSide, POINTS } from '../services/bodyMotion.js';
import { VBT_EXERCISES, VBT_ACTION } from '../data/vbtExercises.js';

// A made-up arm, side-on: the shoulder and hip fixed, the elbow at 90° then curling from 170° to 40° and
// back over 2 s at 60 fps. The right side is clear; the left is nearly invisible.
function curlFrames({ fps = 60, sec = 2, visible = 0.95, lostEvery = 0 } = {}) {
  const frames = [];
  for (let i = 0; i <= fps * sec; i++) {
    const t = i / fps, u = t / sec;
    const elbowDeg = 170 - 130 * Math.sin(Math.PI * u);       // 170 → 40 → 170
    const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.05 }));
    const R = POINTS.right;
    pose[R.hip] = { x: 300, y: 800, visibility: visible };
    pose[R.shoulder] = { x: 300, y: 500, visibility: visible };
    pose[R.elbow] = { x: 300, y: 670, visibility: visible };
    pose[R.ear] = { x: 300, y: 420, visibility: visible };
    pose[R.knee] = { x: 300, y: 1000, visibility: visible };
    const a = (Math.PI / 180) * (90 + (180 - elbowDeg));         // forearm direction on screen
    pose[R.wrist] = { x: 300 + Math.cos(a) * 150 * -1, y: 670 + Math.sin(a) * 150 * -1, visibility: lostEvery && i % lostEvery === 0 ? 0.1 : visible };
    frames.push({ t, pose });
  }
  return frames;
}

test('a curl: the elbow reading sees about 130° of range at a sensible speed', () => {
  const f = curlFrames();
  assert.equal(pickSide(f), 'right');
  const s = readingStats(f, 'elbow', 'right');
  assert.ok(s.rangeDeg >= 115 && s.rangeDeg <= 131, `range ${s.rangeDeg}`);
  // Peak of 130·π/2 /s ≈ 204°/s for this sine.
  assert.ok(s.peakDegPerSec > 170 && s.peakDegPerSec < 215, `peak ${s.peakDegPerSec}`);
  assert.equal(s.seenPct, 100);
  assert.equal(s.score, 1);
});

test('speed is in seconds: the same curl at 30 fps reads the same', () => {
  const a = readingStats(curlFrames({ fps: 60 }), 'elbow', 'right');
  const b = readingStats(curlFrames({ fps: 30 }), 'elbow', 'right');
  assert.ok(Math.abs(a.peakDegPerSec - b.peakDegPerSec) / a.peakDegPerSec < 0.06, `${a.peakDegPerSec} vs ${b.peakDegPerSec}`);
});

test('a hidden hand lowers the score; a marked joint that did not move scores low', () => {
  const lost = readingStats(curlFrames({ lostEvery: 2 }), 'elbow', 'right');
  assert.ok(lost.score < 0.6 && lost.seenPct < 55, JSON.stringify(lost));
  const t = analyseTry(curlFrames(), { joints: ['knee'], view: 'side' });
  assert.ok(t.score < 0.5, 'the knee did not move');
  assert.equal(t.mostMoved.reading, 'elbow', 'but it says the elbow moved most');
});

test('analyseTry picks the reading for the camera spot', () => {
  assert.equal(readingsFor('shoulder', 'side')[0], 'shoulderSide');
  assert.equal(readingsFor('shoulder', 'front')[0], 'shoulderFront');
  assert.equal(readingsFor('hip', 'front')[0], 'hipFront');
  const t = analyseTry(curlFrames(), { joints: ['elbow'], view: 'side' });
  assert.equal(t.marked[0].reading, 'elbow');
  assert.equal(t.score, 1);
  assert.ok(t.fps > 55 && t.fps < 65);
});

test('every exercise on the Vitruve list starts with a definition', () => {
  for (const x of VBT_EXERCISES) {
    const d = defaultDefinition({ exerciseId: x.id, actionId: VBT_ACTION[x.id] });
    assert.ok(d.joints.length > 0, x.id);
  }
  assert.deepEqual(defaultDefinition({ actionId: 'deltoid-middle' }).view, 'front');
  assert.deepEqual(defaultDefinition({ exerciseId: 'cable-wrist-curl' }).joints, ['wrist']);
});

test('frames pack small and come back', () => {
  const f = curlFrames({ fps: 60 });
  const p = packFrames(f);
  assert.ok(p.rows.length <= 62, `thinned to 30 Hz: ${p.rows.length}`);
  const back = unpackFrames(p);
  const a = readingStats(f, 'elbow', 'right'), b = readingStats(back, 'elbow', 'right');
  assert.ok(Math.abs(a.rangeDeg - b.rangeDeg) <= 4, `${a.rangeDeg} vs ${b.rangeDeg}`);
  assert.ok(JSON.stringify(p).length < 30000);
});

test('saving keeps numbers when space runs out; best camera spot ranks', () => {
  let room = 2000; const mem = {};
  const store = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { if (v.length > room) throw new Error('full'); mem[k] = v; } };
  const big = { frames: { rows: Array(200).fill([1, 2, 3]) } };
  const tries = [{ key: 'x', view: 'side', result: { score: 0.9 }, ...big }, { key: 'x', view: 'front', result: { score: 0.4 }, ...big }];
  assert.ok(saveSandbox(store, { definitions: { x: { joints: ['elbow'] } }, tries }));
  const d = loadSandbox(store);
  assert.equal(d.tries.length, 2);
  assert.equal(d.tries[0].frames, null, 'oldest frames dropped first');
  assert.equal(bestView(d.tries, 'x')[0].view, 'side');
  room = 1e6;
});

test('frames arriving unevenly (bursts and gaps) still read the right speed', () => {
  const even = curlFrames({ fps: 60 });
  // Keep frames in bursts: 3 close together, then a gap.
  const uneven = even.filter((_, i) => i % 6 < 3);
  const a = readingStats(even, 'elbow', 'right'), b = readingStats(uneven, 'elbow', 'right');
  assert.ok(Math.abs(b.peakDegPerSec - a.peakDegPerSec) / a.peakDegPerSec < 0.08, `${b.peakDegPerSec} vs ${a.peakDegPerSec}`);
});
