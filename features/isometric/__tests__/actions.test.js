import test from 'node:test';
import assert from 'node:assert/strict';
import { ISO_ACTIONS, isoActionById, isoActionByName } from '../data/actions.js';
import { isoFigure, BONES } from '../services/figure.js';
import { SETUPS, JOINTS, isoModeFor, pickSide, liveAngle, analyseBaseline, analysePush } from '../services/isometric.js';
import { MUSCLE_ACTIONS } from '../../muscles/data/muscleActions.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function gauss(rand) { return Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()); }

// The figure as a camera clip: pose-model jitter on every point, an 8 Hz tremor on the setup's shake
// points (the person's right side, the one the figure shows clearly).
function clip(action, { secs, tremor = 0, seed = 1, t0 = 0, fps = 60 }) {
  const base = isoFigure(action.pose), rand = rng(seed);
  const shakeIdx = new Set(SETUPS[action.setup].shake.map((n) => JOINTS.right[n]));
  return Array.from({ length: Math.round(secs * fps) }, (_, i) => {
    const t = t0 + i / fps, sh = tremor * Math.sin(2 * Math.PI * 8 * t);
    const pose = base.map((p, k) => p.visibility < 0.5 ? { ...p } : {
      x: p.x + 0.8 * gauss(rand) + (shakeIdx.has(k) ? sh * 0.4 : 0),
      y: p.y + 0.8 * gauss(rand) + (shakeIdx.has(k) ? sh : 0),
      visibility: p.visibility,
    });
    return { t, pose };
  });
}

test('every muscle action has exactly one isometric, and nothing else does', () => {
  const ids = ISO_ACTIONS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), MUSCLE_ACTIONS.map((m) => m.id).sort());
  assert.equal(new Set(ISO_ACTIONS.map((a) => a.name.toLowerCase())).size, ISO_ACTIONS.length);
});

test('each isometric is complete: a setup the camera knows, a sane target, words for the set-up', () => {
  for (const a of ISO_ACTIONS) {
    assert.ok(SETUPS[a.setup], `${a.id}: setup ${a.setup}`);
    assert.ok(a.target[0] >= 0 && a.target[0] < a.target[1] && a.target[1] <= 180, `${a.id}: target`);
    assert.ok(a.look && a.how && /^Isometric /.test(a.name), `${a.id}: words`);
    assert.equal((SETUPS[a.setup].view === 'front'), a.pose.view === 'front', `${a.id}: the figure faces the way the phone films`);
  }
});

test('names open the right camera setup, and look-ups work', () => {
  for (const a of ISO_ACTIONS) {
    assert.equal(isoModeFor(a.name), a.setup, a.name);
    assert.equal(isoModeFor({ name: a.name.toUpperCase() }), a.setup);
    assert.equal(isoActionById(a.id), a);
    assert.equal(isoActionByName(`  ${a.name.toLowerCase()} `), a);
  }
  assert.equal(isoActionById('nope'), null);
  assert.equal(isoModeFor('Bench press'), null);
  assert.equal(isoModeFor('Isometric pin press'), 'arms');   // free-form names still work as before
});

test('each figure shows its own position: the camera reads its angle inside the target', () => {
  for (const a of ISO_ACTIONS) {
    const frame = { t: 0, pose: isoFigure(a.pose) };
    const side = pickSide([frame], a.setup);
    assert.equal(side, 'right', `${a.id}: the working side is read`);
    const angle = liveAngle(frame, { mode: a.setup, side });
    assert.ok(angle >= a.target[0] && angle <= a.target[1], `${a.id}: ${angle?.toFixed(1)}° not in ${a.target}`);
    // Every point the angle needs is in the picture and inside it.
    for (const n of SETUPS[a.setup].angle) {
      const p = frame.pose[JOINTS[side][n]];
      assert.ok(p.visibility >= 0.5 && p.x > 0 && p.x < 720 && p.y > 0 && p.y < 1280, `${a.id}: ${n}`);
    }
  }
});

test('every setup reads shake: a push with tremor scores above relaxed, a still one about 1', () => {
  for (const a of ISO_ACTIONS) {
    const relaxed = clip(a, { secs: 2.5, seed: 3 });
    const side = pickSide(relaxed, a.setup);
    const baseline = analyseBaseline(relaxed, a.setup, side);
    assert.ok(baseline.ok, `${a.id}: baseline ${baseline.flags}`);
    const hard = analysePush(clip(a, { secs: 5, tremor: 5, seed: 4, t0: 3 }), { mode: a.setup, side, baseline });
    assert.deepEqual(hard.flags, [], `${a.id}: ${hard.flags}`);
    assert.ok(hard.shakeRatio > 1.5, `${a.id}: hard ${hard.shakeRatio}`);
    const still = analysePush(clip(a, { secs: 5, seed: 5, t0: 3 }), { mode: a.setup, side, baseline });
    assert.ok(still.shakeRatio < 1.3, `${a.id}: still ${still.shakeRatio}`);
  }
});

test('the figure is drawable: bones join points that exist', () => {
  for (const a of ISO_ACTIONS) {
    const pose = isoFigure(a.pose);
    assert.equal(pose.length, 33);
    const drawn = BONES.filter(([i, j]) => pose[i].visibility >= 0.5 && pose[j].visibility >= 0.5);
    assert.ok(drawn.length >= 5, `${a.id}: ${drawn.length} bones`);
  }
});
