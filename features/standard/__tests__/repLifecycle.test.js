// One completed concentric gives exactly one counted rep, whatever happens in its hold and its eccentric
// (repEngine.js createLifecycle), on both counting paths: the lift session (each side followed on its own)
// and the height counter (squat, bench, deadlift). The sets are synthetic (scripts/rep-lifecycle.mjs, which
// runs the whole matrix: every exercise × scenario × frame condition); this runs the sixteen scenarios the
// lifecycle is held to on the thirteen exercises at 30 fps, and a part of them with dropped frames and
// uneven timing, at 15 fps and at 60 fps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES, SCENARIOS, CONDITIONS, run, whosOf } from '../../../scripts/rep-lifecycle.mjs';
import { createLifecycle, createRepCounter, createReturnCounter, HEIGHT_DEFAULTS, medianEuro, oneEuro } from '../services/repEngine.js';
import { createLiftSession } from '../services/liftSession.js';
import { createLiftDiag } from '../services/liftDiag.js';
import { demoLiftPose, DEMO_RANGE } from '../services/liftDemo.js';

const LISTED = EXERCISES.filter((e) => !e.extra);
const SIXTEEN = Object.keys(SCENARIOS).filter((k) => SCENARIOS[k].mandatory);
const show = (x) => `${x.counted} counted, ${x.short} short, ${x.unclear} unclear`;

test('the sixteen scenarios are the ones the lifecycle is held to', () => {
  assert.equal(SIXTEEN.length, 16);
  assert.equal(LISTED.length, 13);
});

for (const ex of LISTED) {
  test(`${ex.name}: the sixteen scenarios, 30 fps`, () => {
    const who = whosOf(ex)[0];
    for (const name of SIXTEEN) {
      const x = run(ex, name, who, CONDITIONS[0]);
      assert.ok(x.exact, `${ex.name} (${who}), ${SCENARIOS[name].label}: want ${x.want} counted and nothing else, got ${show(x)}`);
    }
  });
}

test('both arms, one arm and alternating arms: one rep per concentric', () => {
  const curl = EXERCISES.find((e) => e.lift === 'curl');
  for (const who of ['both', 'alternating', 'one']) {
    for (const name of ['hold10', 'rapidEcc10', 'paused10', 'fast10']) {
      if (who === 'alternating' && (SCENARIOS[name].reps ?? 1) < 2) continue;
      const x = run(curl, name, who, CONDITIONS[0]);
      assert.ok(x.exact, `curl (${who}), ${SCENARIOS[name].label}: got ${show(x)}`);
    }
  }
  for (const lift of ['lateralRaise', 'legExtension']) {
    const ex = EXERCISES.find((e) => e.lift === lift);
    for (const name of ['hold10', 'rapidEcc', 'paused10']) {
      const x = run(ex, name, 'one', CONDITIONS[0]);
      assert.ok(x.exact, `${lift} (one), ${SCENARIOS[name].label}: got ${show(x)}`);
    }
  }
});

test('dropped frames, uneven timing, 15 fps and 60 fps: the same count', () => {
  const lifts = ['curl', 'press', 'hackSquat', 'squat', 'deadlift'];
  for (const lift of lifts) {
    const ex = EXERCISES.find((e) => e.lift === lift);
    for (const name of ['hold10', 'holdRapid', 'jitter', 'fast10', 'duplicate']) {
      for (const cond of CONDITIONS.slice(1)) {
        const x = run(ex, name, whosOf(ex)[0], cond);
        assert.ok(x.exact, `${ex.name}, ${SCENARIOS[name].label}, ${cond.name}: got ${show(x)}`);
      }
    }
  }
});

test('a sag and re-lift during a hold, and a hold that sags once, stay one rep', () => {
  for (const lift of ['curl', 'triceps', 'press', 'legExtension', 'hackSquat', 'squat', 'deadlift']) {
    const ex = EXERCISES.find((e) => e.lift === lift);
    for (const name of ['sagHold', 'sagOnce', 'sag25']) {
      const x = run(ex, name, whosOf(ex)[0], CONDITIONS[0]);
      assert.ok(x.exact, `${ex.name}, ${SCENARIOS[name].label}: got ${show(x)}`);
    }
  }
});

test('occlusion and re-acquisition: the lift session counts each rep once; the height counter never counts more', () => {
  for (const lift of ['curl', 'press', 'hackSquat', 'squat', 'bench', 'deadlift']) {
    const ex = EXERCISES.find((e) => e.lift === lift);
    for (const name of ['occludedHold', 'occludedEcc', 'lostBetween']) {
      const x = run(ex, name, whosOf(ex)[0], CONDITIONS[0]);
      assert.ok(x.exact, `${ex.name}, ${SCENARIOS[name].label}: got ${show(x)}`);
      assert.ok(x.counted <= x.want, `${ex.name}, ${SCENARIOS[name].label}: counted more than was done (${show(x)})`);
    }
  }
});

test('the weight returned after the set (30% of the range) is not a rep', () => {
  for (const ex of LISTED) {
    const x = run(ex, 'dismount30', whosOf(ex)[0], CONDITIONS[0]);
    assert.ok(x.exact, `${ex.name}: got ${show(x)}`);
  }
});

test('the lifecycle gives each concentric one rep: a second completion of the same cycle is refused and logged', () => {
  const lc = createLifecycle();
  lc.begin(1, 'lift');
  const first = lc.give(1.5, { type: 'rep', rep: { n: 1, result: 'counted' } }, 'turned back');
  assert.equal(first.rep.cycle, 1);
  assert.equal(lc.emitted, true);
  assert.equal(lc.give(1.6, { type: 'rep', rep: { n: 2, result: 'counted' } }, 'again'), null);
  const { decisions } = lc.log();
  assert.equal(decisions.at(-1).kind, 'refused');
  lc.go(2, 'ready', 'back at the start');
  assert.equal(lc.begin(3, 'lift'), 2);
  assert.equal(lc.emitted, false);
  assert.deepEqual(lc.log().transitions.map((x) => x.to), ['concentric', 'ready', 'concentric']);
});

test('a counter held at the top is locked until the start region, then armed again', () => {
  const rc = createRepCounter(), seen = [];
  const at = (t) => (t < 1 ? 165 : t < 2 ? 165 - 115 * (t - 1) : t < 12 ? 50 + 3 * Math.sin(9 * t) : t < 13.5 ? 50 + 115 * ((t - 12) / 1.5) : 165);
  for (let i = 0; i < 16 * 30; i++) {
    const t = i / 30, ev = rc.push(t, at(t), true);
    if (ev && ev.rep) seen.push(ev.type);
    if (Math.abs(t - 7) < 1e-9) { assert.equal(rc.phase.locked, true); assert.equal(rc.phase.armed, false); assert.equal(rc.phase.state, 'hold'); }
  }
  assert.equal(rc.summary().counted, 1);
  assert.equal(rc.phase.armed, true);
  assert.equal(rc.phase.state, 'ready');
  assert.ok(rc.log.transitions.some((x) => x.to === 'eccentric'));
});

test('the same frame delivered again changes nothing (duplicate frames, duplicate events)', () => {
  const a = createRepCounter(), b = createRepCounter();
  for (let i = 0; i < 8 * 30; i++) {
    const t = i / 30, v = t < 1 ? 165 : t < 2 ? 165 - 115 * (t - 1) : t < 3 ? 50 : t < 4.5 ? 50 + 115 * ((t - 3) / 1.5) : 165;
    a.push(t, v, true);
    b.push(t, v, true); b.push(t, v, true); b.push(t - 1e-3, v, true);
  }
  assert.deepEqual(b.summary(), a.summary());
  assert.equal(b.summary().counted, 1);
});

test('medianEuro: a one-frame glitch never gets through; a real change does, within a tenth of a second', () => {
  const m = medianEuro(), e = oneEuro();
  let mMax = 0, eMax = 0;
  for (let i = 0; i < 60; i++) {
    const t = i / 30, v = i === 30 ? 140 : 100; // one frame at 140
    mMax = Math.max(mMax, m.filter(v, t)); eMax = Math.max(eMax, e.filter(v, t));
  }
  assert.ok(mMax < 101, `median let the glitch through: ${mMax}`);
  assert.ok(eMax > 110, 'the One Euro filter alone passes it (why the median comes first)');
  const s = medianEuro(); let at = null;
  for (let i = 0; i < 60; i++) { const t = i / 30, out = s.filter(i >= 30 ? 140 : 100, t); if (at === null && out > 120) at = t; }
  assert.ok(at !== null && at - 1 <= 0.1 + 1e-9, `a held change took ${at - 1} s`);
});

test('height counter: a lockout held 30 s and lowered fast is one rep (squat, deadlift)', () => {
  for (const [invert, lo, hi] of [[false, 55, 100], [true, 40, 90]]) {
    const rc = createReturnCounter({ ...HEIGHT_DEFAULTS, invert });
    const f = medianEuro();
    // squat: lockout, down, up, held 30 s, unracked; deadlift: floor, up, held 30 s, dropped fast.
    const at = invert
      ? (t) => (t < 2 ? lo : t < 3 ? lo + (hi - lo) * (t - 2) : t < 33 ? hi + Math.sin(5 * t) : t < 33.3 ? hi - (hi - lo) * ((t - 33) / 0.3) : lo)
      : (t) => (t < 2 ? hi : t < 3.5 ? hi - (hi - lo) * ((t - 2) / 1.5) : t < 4.5 ? lo + (hi - lo) * (t - 3.5) : hi + Math.sin(5 * t));
    for (let i = 0; i < 36 * 30; i++) { const t = i / 30; rc.push(t, f.filter(at(t), t), true); }
    assert.deepEqual(rc.summary(), { counted: 1, short: 0, unclear: 0 }, invert ? 'deadlift' : 'squat');
  }
});

test('session diagnostics: each shown rep has its own id and the side cycles it came from', () => {
  const s = createLiftSession('curl'), diag = createLiftDiag({ lift: 'curl' });
  const [start, fin] = DEMO_RANGE.curl;
  for (let i = 0; i < 14 * 30; i++) {
    const t = i / 30, k = t % 4.5, p = k < 1 ? 0 : k < 2 ? k - 1 : k < 2.5 ? 1 : k < 4 ? 1 - (k - 2.5) / 1.5 : 0;
    const { pose, world } = demoLiftPose('curl', start + (fin - start) * p);
    diag.record(t, s.push(t, [pose], [world], 1280, 720, null));
  }
  const d = s.diagnostics();
  assert.equal(d.counted, s.summary().counted);
  assert.ok(d.counted >= 2);
  const ids = s.reps.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of s.reps) assert.ok(r.cycles.length >= 1 && r.cycles.every((c) => Number.isInteger(c.cycle)));
  for (const side of d.sides) for (const k of ['state', 'cycle', 'armed', 'locked', 'emitted', 'why', 'transitions', 'decisions']) assert.ok(k in side, k);
  const out = diag.export({ lifecycle: d });
  assert.equal(out.version, 2);
  assert.ok(out.transitions.length > 0 && out.transitions.every((x) => typeof x.t === 'number' && x.to));
  assert.ok(out.frames.at(-1).sides[0].phase.state);
});
