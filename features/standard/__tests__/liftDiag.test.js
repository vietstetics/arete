// The diagnostics recorder (camera page ?diag=1): it keeps what each side read, why a reading wasn't used,
// the counter's phase and the standard, frame by frame, and every rep event — and changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiftSession } from '../services/liftSession.js';
import { createLiftDiag, whyNot } from '../services/liftDiag.js';
import { demoLiftPose, DEMO_RANGE } from '../services/liftDemo.js';

function play(lift, diag, { hideFrom = Infinity, hideTo = -Infinity } = {}) {
  const s = createLiftSession(lift), [start, finish] = DEMO_RANGE[lift];
  for (let n = 0; n < 30 * 9; n++) {
    const t = n / 30, k = t < 1 ? 0 : ((t - 1) % 2.5) / 2.5, v = start + (finish - start) * Math.sin(Math.PI * Math.min(1, k * 1.25)) ** 2;
    const seen = !(t >= hideFrom && t < hideTo), { pose, world } = demoLiftPose(lift, v);
    const out = s.push(t, seen ? [pose] : [], seen ? [world] : [], 1280, 720, null);
    if (diag) diag.record(t, out, { bodies: seen ? 1 : 0 });
  }
  return s;
}

test('diagnostics record every frame and rep event, and change nothing counted', () => {
  const diag = createLiftDiag({ lift: 'curl' });
  const withDiag = play('curl', diag, { hideFrom: 4, hideTo: 4.3 }), without = play('curl', null, { hideFrom: 4, hideTo: 4.3 });
  assert.deepEqual(withDiag.summary(), without.summary());
  const d = diag.export({ note: 'x' });
  assert.equal(d.lift, 'curl'); assert.equal(d.note, 'x');
  assert.equal(d.frames.length, 270);
  const f = d.frames[200], side = f.sides[0];
  for (const k of ['side', 'ok', 'why', 'value', 'path', 'view', 'mode', 'unit', 'phase', 'standard']) assert.ok(k in side, k);
  assert.ok(['extend', 'flex'].includes(side.phase.dir));
  assert.ok(side.standard && side.standard.start > side.standard.finish, 'the standard (range of motion) once set');
  // The frames nobody was in say why nothing was read.
  assert.ok(d.frames.filter((q) => q.t >= 4 && q.t < 4.3).every((q) => q.bodies === 0 && q.sides.every((x) => !x.ok && x.why)));
  assert.ok(d.events.some((e) => e.type === 'standard') && d.events.filter((e) => e.type === 'rep').length >= 2);
  diag.reset(); assert.equal(diag.frames, 0);
});

test('diagnostics keep only the last maxSecs of frames', () => {
  const diag = createLiftDiag({ lift: 'curl', maxSecs: 2 });
  play('curl', diag);
  const d = diag.export();
  assert.ok(d.frames[d.frames.length - 1].t - d.frames[0].t <= 2.0001);
});

test('why a reading was not used, in words', () => {
  assert.equal(whyNot({ ok: true }), null);
  assert.equal(whyNot({ ok: false }, true), 'deciding how to read this lift');
  assert.equal(whyNot({ ok: false, blocked: true }), 'someone in front of the lifter');
  assert.equal(whyNot({ ok: false, f: null }), 'lifter not found');
  assert.equal(whyNot({ ok: false, f: {} }), 'joints not clear enough');
});
