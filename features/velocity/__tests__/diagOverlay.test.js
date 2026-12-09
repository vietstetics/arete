// The developer overlay's points (VBT 2.0 brief §25): green measured, blue movement, orange reference, red missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { diagPoints, fallbackProfile, primaryConfidence, speedNow, DIAG_COLORS } from '../services/diagOverlay.js';
import { profileFor } from '../services/trackingProfile.js';
import { POSE } from '../data/trackingRegistry.js';

const pose = (vis = 0.9, hide = []) => Array.from({ length: 33 }, (_, i) => ({ x: 0.3 + i / 100, y: 0.2 + i / 80, visibility: hide.includes(i) ? 0.1 : vis }));
const role = (pts, r) => pts.filter((p) => p.role === r).map((p) => p.id).sort((a, b) => a - b);

test('the brief’s examples: chest fly → wrists, hack squat → shoulders, hip thrust → hips, leg extension → near the ankles', () => {
  const P = pose();
  const at = (ids, along = null) => along === null
    ? { x: ids.reduce((a, i) => a + P[i].x, 0) / ids.length, y: ids.reduce((a, i) => a + P[i].y, 0) / ids.length }
    : { x: P[ids[0]].x + along * (P[ids[1]].x - P[ids[0]].x), y: P[ids[0]].y + along * (P[ids[1]].y - P[ids[0]].y) };
  const cases = [
    ['Cable Fly', [at([POSE.wristL]), at([POSE.wristR])]],
    ['Hack Squat', [at([POSE.shoulderL, POSE.shoulderR])]],
    ['Hip Thrust', [at([POSE.hipL, POSE.hipR])]],
    ['Leg Extension', [at([POSE.kneeL, POSE.ankleL], 0.85), at([POSE.kneeR, POSE.ankleR], 0.85)]],
  ];
  for (const [name, want] of cases) {
    const p = profileFor(name, { useDefault: true });
    assert.ok(p, name);
    const prim = diagPoints(p, P).filter((q) => q.role === 'primary');
    assert.equal(prim.length, want.length, `${name}: ${p.primary}`);
    prim.forEach((q, i) => { assert.ok(Math.abs(q.x - want[i].x) < 1e-9 && Math.abs(q.y - want[i].y) < 1e-9, `${name} point ${i}`); assert.equal(q.color, DIAG_COLORS.primary); });
  }
});

test('bench press: the plate is measured (drawn by the page), the arms recognise the movement', () => {
  const p = profileFor('Bench Press', { useDefault: true });
  const pts = diagPoints(p, pose());
  assert.equal(role(pts, 'primary').length, 0, 'the plate is equipment, not a landmark');
  assert.ok(role(pts, 'secondary').includes(POSE.wristL));
  assert.ok(pts.filter((q) => q.role === 'secondary').every((q) => q.color === DIAG_COLORS.secondary));
  assert.ok(pts.filter((q) => q.role === 'reference').every((q) => q.color === DIAG_COLORS.reference));
});

test('missing or faint landmarks are red, whatever their role; each landmark is drawn once', () => {
  const p = profileFor('Leg Extension', { useDefault: true });
  const pts = diagPoints(p, pose(0.9, [POSE.ankleL, POSE.hipR]));
  const shinL = pts.find((q) => q.role === 'primary' && q.side === 'L'), shinR = pts.find((q) => q.role === 'primary' && q.side === 'R');
  assert.equal(shinL.ok, false, 'a built point is missing when one of its landmarks is'); assert.equal(shinL.color, DIAG_COLORS.missing);
  assert.equal(shinR.ok, true); assert.equal(shinR.color, DIAG_COLORS.primary);
  assert.equal(pts.find((q) => q.id === POSE.hipR)?.color, DIAG_COLORS.missing);
  assert.equal(new Set(pts.map((q) => q.id)).size, pts.length);
  const none = diagPoints(p, null);
  assert.ok(none.length && none.every((q) => !q.ok && q.color === DIAG_COLORS.missing));
});

test('confidence is the measured point’s mean visibility', () => {
  const p = profileFor('Cable Fly', { useDefault: true });
  assert.ok(Math.abs(primaryConfidence(diagPoints(p, pose(0.8))) - 0.8) < 1e-9);
  assert.equal(primaryConfidence([]), null);
});

test('without a registry profile the lift tracker’s own end is used (plural ends mapped)', () => {
  assert.equal(fallbackProfile({ end: 'wrist', limb: 'arm' }).primary, 'wrist');
  assert.equal(fallbackProfile({ end: 'hips', limb: 'hip' }).primary, 'hip');
  assert.equal(fallbackProfile({ end: 'shoulders', limb: 'leg' }).primary, 'shoulder');
  assert.equal(fallbackProfile({ end: 'nowhere' }), null);
  assert.ok(fallbackProfile({ end: 'wrist', limb: 'arm' }).fallback);
});

test('speed now: the last 0.2 s of a path, scaled', () => {
  const tr = Array.from({ length: 31 }, (_, i) => ({ t: i / 30, y: (0.5 * i) / 30 }));
  assert.ok(Math.abs(speedNow(tr) - 0.5) < 1e-9);
  assert.ok(Math.abs(speedNow(tr, { scale: 2 }) - 1) < 1e-9);
  assert.equal(speedNow([{ t: 0, y: 1 }]), null);
  assert.equal(speedNow([{ t: 0, y: 1 }, { t: 0.1, y: NaN }]), null);
});
