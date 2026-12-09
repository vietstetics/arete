import test from 'node:test';
import assert from 'node:assert/strict';
import { createPointPath, anchorFor, pointSpeed } from '../services/pointPath.js';
import { profileFor } from '../services/trackingProfile.js';

// A standing body in world coordinates (metres, hip-centred like the model's), every joint seen.
function body(over = {}) {
  const P = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const set = (i, x, y, z = 0) => { P[i] = { x, y, z }; };
  set(11, -0.2, -0.5); set(12, 0.2, -0.5); set(23, -0.1, 0); set(24, 0.1, 0); // torso 0.5 m
  set(13, -0.2, -0.2); set(14, 0.2, -0.2); set(15, -0.2, 0.1); set(16, 0.2, 0.1);
  set(25, -0.1, 0.45); set(26, 0.1, 0.45); set(27, -0.1, 0.9); set(28, 0.1, 0.9);
  set(29, -0.1, 0.92, -0.05); set(30, 0.1, 0.92, -0.05); set(31, -0.1, 0.95, 0.15); set(32, 0.1, 0.95, 0.15);
  set(19, -0.2, 0.18); set(20, 0.2, 0.18); set(17, -0.22, 0.17); set(18, 0.22, 0.17);
  for (const [i, q] of Object.entries(over)) P[i] = q;
  return P;
}
const seen = () => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95 }));

test('anchors: limbs from the joint they turn about, whole-body lifts from what stays put', () => {
  assert.equal(anchorFor(profileFor('Cable Fly')), 'shoulder');
  assert.equal(anchorFor(profileFor('Leg Extension')), 'hip');
  assert.equal(anchorFor(profileFor('Pull-Up')), 'wrist');
  assert.equal(anchorFor(profileFor('Hack Squat')), 'ankle');
  assert.equal(anchorFor(profileFor('Standing Calf Raise', { variant: 'heel-rise' })), 'forefoot');
});

test('a wrist on a quarter circle of 0.6 m in 1 s: path speed ≈ 0.94 m/s, whatever the hips do', () => {
  const pp = createPointPath(profileFor('Cable Fly'));
  for (let i = 0; i <= 30; i++) {
    const t = i / 30, a = (Math.PI / 2) * t;
    // The left wrist swings round the left shoulder; the whole body also drifts (hip-centred: invisible).
    pp.push(t, seen(), body({ 15: { x: -0.2 - 0.6 * Math.cos(a), y: -0.5 + 0.6 * Math.sin(a) * 0, z: 0.6 * Math.sin(a) }, 11: { x: -0.2, y: -0.5, z: 0 } }));
  }
  const r = pp.rep(0, 1, 'L');
  assert.ok(Math.abs(r.mcv - (Math.PI / 2) * 0.6) < 0.05, JSON.stringify(r));
  assert.equal(r.quantity, 'path-speed');
  assert.equal(r.scaled, false);
});

test('a pull-up rises 0.5 m past fixed hands: shoulders measured from the wrists, not the hip-centred origin', () => {
  const pp = createPointPath(profileFor('Pull-Up'));
  for (let i = 0; i <= 30; i++) {
    const t = i / 30, h = 0.5 * t; // body up 0.5 m: in hip-centred coordinates the hands come DOWN by h
    pp.push(t, seen(), body({ 15: { x: -0.2, y: -1.1 + h, z: 0 }, 16: { x: 0.2, y: -1.1 + h, z: 0 } }));
  }
  const r = pp.rep(0, 1, null);
  assert.ok(Math.abs(r.mcv - 0.5) < 0.02, JSON.stringify(r));
});

test('with a height, lengths are rescaled by the torso; a point not seen is missing, never guessed', () => {
  const pp = createPointPath(profileFor('Pull-Up'));
  for (let i = 0; i <= 30; i++) { const h = (0.5 * i) / 30; pp.push(i / 30, seen(), body({ 15: { x: -0.2, y: -1.1 + h, z: 0 }, 16: { x: 0.2, y: -1.1 + h, z: 0 } })); }
  const k = (0.288 * 1.8) / 0.5;
  assert.ok(Math.abs(pp.rep(0, 1, null, { heightCm: 180 }).mcv - 0.5 * k) < 0.02);
  const hidden = createPointPath(profileFor('Cable Fly'));
  const blind = seen(); blind[15].visibility = 0.1;
  for (let i = 0; i <= 30; i++) hidden.push(i / 30, blind, body());
  assert.match(hidden.rep(0, 1, 'L').missing, /not seen/);
  assert.match(pointSpeed([], 0, 1, 'L', profileFor('Wrist Pronation')).missing, /angular/);
});
