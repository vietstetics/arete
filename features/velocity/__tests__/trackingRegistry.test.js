import test from 'node:test';
import assert from 'node:assert/strict';
import { REGISTRY, TEMPLATES, POINTS, QUANTITIES, POSE } from '../data/trackingRegistry.js';
import { profileFor, registryEntry, measurePoint, observation } from '../services/trackingProfile.js';
import { coverageRows } from '../services/trackingCoverage.js';
import { loggerExerciseNames } from '../../../scripts/lib/logger-exercises.mjs';

const names = loggerExerciseNames();

test('every exercise in the logger has exactly one tracking profile, and nothing extra', () => {
  assert.equal(names.length, 138);
  const ids = REGISTRY.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'ids unique');
  assert.deepEqual(REGISTRY.map((p) => p.name).sort((a, b) => a.localeCompare(b)), names);
  for (const n of names) assert.ok(profileFor(n, { useDefault: true }), `profile for ${n}`);
  assert.equal(coverageRows(names).filter((r) => r.status === 'no-profile').length, 0);
});

test('every profile and variant points at a real template, point and quantity', () => {
  const valid = new Set(Object.values(POSE));
  for (const p of REGISTRY) {
    assert.ok(TEMPLATES[p.template], `${p.name}: template ${p.template}`);
    const targets = [p, ...(p.variants || [])];
    if (p.variants) assert.equal(new Set(p.variants.map((v) => v.id)).size, p.variants.length, `${p.name}: variant ids unique`);
    for (const v of targets) {
      assert.ok(POINTS[v.primary], `${p.name}: point ${v.primary}`);
      if (v.template) assert.ok(TEMPLATES[v.template], `${p.name}/${v.id}: template`);
      if (v.quantity) assert.ok(QUANTITIES[v.quantity], `${p.name}/${v.id}: quantity`);
      for (const i of [...(POINTS[v.primary].L || []), ...(POINTS[v.primary].R || [])]) assert.ok(valid.has(i), `${p.name}: landmark ${i}`);
      // Independent or one-sided limbs are never averaged into a midpoint.
      if (v.mode === 'independent' || v.mode === 'unilateral') assert.notEqual(POINTS[v.primary].kind, 'mid', `${p.name}/${v.id || ''}: independent limbs must not use a midpoint`);
      if (v.mode === 'equipment') assert.equal(POINTS[v.primary].kind, 'equipment', `${p.name}: equipment mode tracks equipment`);
    }
    for (const t of [...TEMPLATES[p.template].secondary, ...TEMPLATES[p.template].reference]) assert.ok(POINTS[t], `${p.name}: supporting point ${t}`);
  }
});

test('squat, bench and deadlift barbell lifts are measured at the plate, in vertical bar velocity', () => {
  for (const [name, variant] of [['Bench Press'], ['Squat', 'barbell'], ['Deadlift', 'barbell'], ['Romanian Deadlift', 'barbell'], ['Stiff-Leg Deadlift', 'barbell'], ['Incline Bench', 'barbell'], ['Smith Machine Squat', 'plates'], ['Low-Incline Smith Press', 'plates']]) {
    const p = profileFor(name, { variant });
    assert.equal(p.mode, 'equipment', name);
    assert.equal(p.tracking, 'equipment', name);
    assert.equal(p.primary, 'plate', name);
    assert.equal(p.quantity, 'vertical-bar-velocity', name);
    assert.equal(p.unit, 'm/s');
    assert.ok(p.sbd, name);
  }
  // Their non-barbell variants are anatomical, and never mixed with bar speed.
  const db = profileFor('Deadlift', { variant: 'dumbbell' });
  assert.equal(db.mode, 'independent'); assert.equal(db.primary, 'wrist'); assert.equal(db.quantity, 'landmark-velocity'); assert.equal(db.sbd, false);
  assert.equal(profileFor('Romanian Deadlift', { variant: 'barbell' }).start, 'eccentric');
  assert.equal(profileFor('Deadlift', { variant: 'barbell' }).start, 'concentric');
});

test('anatomical targets from the registry', () => {
  const at = (n, v, s) => profileFor(n, { variant: v, side: s });
  assert.equal(at('Cable Fly').primary, 'wrist'); assert.equal(at('Cable Fly').mode, 'independent');
  assert.equal(at('Hack Squat').primary, 'shoulderMid');
  assert.equal(at('Pull-Up').primary, 'shoulderMid');
  assert.equal(at('Belt Squat').primary, 'hipMid');
  assert.equal(at('Hip Thrust').primary, 'hipMid');
  assert.equal(at('Leg Extension').primary, 'shinContact');
  assert.equal(at('Leg Curl').primary, 'shinContact');
  assert.equal(at('Hip Abduction Machine').primary, 'knee');
  assert.equal(at('Standing Calf Raise', 'heel-rise').primary, 'heel');
  assert.equal(at('Seated Calf Raise', 'pad').primary, 'knee');
  assert.equal(at('Pec Deck', 'pads').primary, 'forearmContact');
  assert.equal(at('Lateral Raise', 'elbow-pads').primary, 'elbow');
  assert.equal(at('Leg Press', 'seat').primary, 'hipMid');
  assert.equal(at('Leg Press', 'footplate').primary, 'ankle');
});

test('phases follow the joint, not the screen: curl closes the elbow, pushdown opens it', () => {
  const curl = profileFor('Hammer Curl'), push = profileFor('Tricep Pushdown'), ext = profileFor('Leg Extension'), hack = profileFor('Hack Squat');
  assert.deepEqual(curl.phaseAngleJoints, ['shoulder', 'elbow', 'wrist']); assert.equal(curl.concentricAngle, 'closes');
  assert.equal(push.concentricAngle, 'opens');
  assert.deepEqual(ext.phaseAngleJoints, ['hip', 'knee', 'ankle']); assert.equal(ext.concentricAngle, 'opens');
  assert.equal(hack.phaseAngle, 'knee'); assert.equal(hack.start, 'eccentric');
  // Recognition works lying, seated and inclined, not just standing.
  for (const o of ['standing', 'seated', 'supine', 'inclined']) assert.ok(curl.orientations.includes(o));
});

test('units match the quantity: angles in deg/s, holds in seconds, distances in m/s', () => {
  for (const p of REGISTRY) {
    const pr = profileFor(p.name, { useDefault: true });
    if (pr.mode === 'angular') assert.equal(pr.unit, 'deg/s', p.name);
    else if (pr.mode === 'isometric') assert.equal(pr.unit, 's', p.name);
    else assert.equal(pr.unit, 'm/s', p.name);
  }
  assert.equal(profileFor("Farmer's Carry").supported, false);
});

test('a profile is not ready to record until its variant and side are chosen', () => {
  const a = profileFor('Incline Bench');
  assert.equal(a.ready, false); assert.match(a.ask, /Barbell or Dumbbells/);
  assert.equal(profileFor('Incline Bench', { variant: 'barbell' }).ready, true);
  const one = profileFor('One-Arm Lat-Focused Row');
  assert.equal(one.ready, false); assert.equal(one.ask, 'Choose the working side');
  assert.equal(profileFor('One-Arm Lat-Focused Row', { side: 'L' }).ready, true);
  assert.equal(profileFor('Cable Fly').ready, true);
  assert.equal(profileFor('Cable Fly').repCount, 'per-side');
  assert.equal(profileFor('Barbell Curl').repCount, 'bilateral');
});

test('names, ids and aliases resolve; unknown names do not become another exercise', () => {
  assert.equal(registryEntry('bench press').id, 'bench-press');
  assert.equal(registryEntry('RDL').id, 'romanian-deadlift');
  assert.equal(registryEntry({ name: "Farmer's Carry" }).id, 'farmers-carry');
  assert.equal(registryEntry('chin-up').id, 'pull-up');
  assert.equal(registryEntry('Zercher carry'), null);
  assert.equal(profileFor('Zercher carry'), null);
});

const pose = (over = {}) => Array.from({ length: 33 }, (_, i) => ({ x: i / 100, y: i / 50, z: 0, visibility: 0.9, ...(over[i] || {}) }));

test('the measurement point is read exactly, and never replaced by another', () => {
  const curlBar = profileFor('Barbell Curl');
  const mid = measurePoint(curlBar, pose());
  assert.ok(Math.abs(mid.x - (15 + 16) / 200) < 1e-9);
  assert.deepEqual(mid.landmarks, [15, 16]);
  // Independent limbs need a side, and read only that side.
  const fly = profileFor('Cable Fly');
  assert.match(measurePoint(fly, pose()).missing, /side not chosen/);
  assert.ok(Math.abs(measurePoint(fly, pose(), 'R').x - 0.16) < 1e-9);
  // Left wrist hidden: the left reading is missing; it does not fall back to the right wrist or the elbow.
  const hidden = pose({ 15: { visibility: 0.1 } });
  assert.match(measurePoint(fly, hidden, 'L').missing, /landmark 15/);
  assert.match(measurePoint(curlBar, hidden).missing, /landmark 15/);
  // The shin contact sits 85% of the way from knee to ankle.
  const ext = profileFor('Leg Extension');
  assert.ok(Math.abs(measurePoint(ext, pose(), 'L').x - (0.25 + 0.02 * 0.85)) < 1e-9);
  // The plate is not a body point.
  assert.match(measurePoint(profileFor('Bench Press'), pose()).missing, /equipment target/);
});

test('observations never call pixels metres', () => {
  const p = profileFor('Cable Fly');
  const raw = observation(p, { t: 1.2, side: 'L', image: { x: 100, y: 200 }, physical: { x: 1, y: 2, z: 0 }, conf: 0.9 });
  assert.equal(raw.physical, null); assert.equal(raw.unit, 'px/s'); assert.equal(raw.coords, 'image-pixels');
  const cal = observation(p, { t: 1.2, side: 'L', image: { x: 100, y: 200 }, physical: { x: 1, y: 2, z: 0 }, calibrated: true });
  assert.equal(cal.unit, 'm/s'); assert.deepEqual(cal.physical, { x: 1, y: 2, z: 0 });
  assert.equal(cal.profile, 'cable-fly@1.0.0');
});
