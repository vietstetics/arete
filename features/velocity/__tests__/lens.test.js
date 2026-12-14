import test from 'node:test';
import assert from 'node:assert/strict';
import { findUltraWide, lensConstraints, zoomOut, hfovFor, ULTRA_HFOV_DEG, lensOf, savedLens, saveLens } from '../services/live/lens.js';
import { DEFAULT_HFOV_DEG } from '../services/live/plateSession.js';
import { speedReadiness } from '../../predict/services/readiness.js';
import { predictionProfile, strengthProfileKey } from '../services/predictions.js';
import { buildLiveSetRecord } from '../services/record.js';

const cam = (label, deviceId = label) => ({ kind: 'videoinput', label, deviceId });

test('finds the ultra-wide back camera by its label, never the front or a combined camera', () => {
  const iphone = [cam('Front Camera'), cam('Back Camera'), cam('Back Ultra Wide Camera', 'uw'), cam('Back Dual Wide Camera'), cam('Back Triple Camera'), { kind: 'audioinput', label: 'Mic' }];
  assert.equal(findUltraWide(iphone).deviceId, 'uw');
  assert.equal(findUltraWide([cam('camera2 0, facing back'), cam('camera2 2, facing back, ultra-wide', 'a')]).deviceId, 'a');
  assert.equal(findUltraWide([cam('Back Camera'), cam('Front Camera')]), null);
  assert.equal(findUltraWide([cam('Front Ultra Wide Camera')]), null);
  assert.equal(findUltraWide([{ kind: 'videoinput', label: '', deviceId: 'x' }]), null);   // no labels before permission
});

test('constraints pick that camera for 0.5×, and the back camera otherwise', () => {
  const base = { width: { ideal: 1280 } };
  assert.deepEqual(lensConstraints('0.5x', { deviceId: 'uw' }, base), { width: { ideal: 1280 }, deviceId: { exact: 'uw' } });
  assert.deepEqual(lensConstraints('0.5x', null, base), { width: { ideal: 1280 }, facingMode: 'environment' });
  assert.deepEqual(lensConstraints('1x', { deviceId: 'uw' }, base), { width: { ideal: 1280 }, facingMode: 'environment' });
});

test('zoom below 1 is used where the camera offers it', async () => {
  let applied = null;
  const track = (min) => ({ getCapabilities: () => ({ zoom: { min, max: 10 } }), applyConstraints: async (c) => { applied = c; } });
  assert.equal(await zoomOut(track(0.5)), true);
  assert.deepEqual(applied, { advanced: [{ zoom: 0.5 }] });
  assert.equal(await zoomOut(track(1)), false);
  assert.equal(await zoomOut({}), false);
});

test('0.5× assumes about twice the field of view of the main lens, for the plate’s 3D fit', () => {
  assert.equal(hfovFor('1x'), DEFAULT_HFOV_DEG);
  assert.ok(ULTRA_HFOV_DEG > 95 && ULTRA_HFOV_DEG < 110, String(ULTRA_HFOV_DEG));
  const f = (deg) => 1 / Math.tan((deg * Math.PI) / 360);
  assert.ok(Math.abs(f(DEFAULT_HFOV_DEG) / f(ULTRA_HFOV_DEG) - 2) < 0.05);   // half the focal length
});

test('the lens is remembered, and sets from before lenses count as 1×', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(savedLens(storage), '1x');
  saveLens(storage, '0.5x'); assert.equal(savedLens(storage), '0.5x');
  assert.equal(lensOf({}), '1x'); assert.equal(lensOf({ lens: '0.5x' }), '0.5x');
  const rec = buildLiveSetRecord({ reps: [], lens: '0.5x', source: 'plate', scaled: true, fps: 60 });
  assert.equal(rec.lens, '0.5x');
});

test('a 0.5× set is never compared with 1× sets, for readiness or predictions', () => {
  const day = 864e5, now = Date.now();
  const rec = (v, lens) => ({ units: 'm/s', exercise: 'Squat', userId: 'u', source: 'plate', metric: 'mean-concentric-velocity', measurementVersion: 'own-concentric-v2',
    maximalIntent: true, quality: { accepted: true }, calibration: { version: 'plate-diameter-v1', diameterM: 0.45, status: 'confirmed' },
    trackingProfile: { id: 'squat', version: '1.0.0', variant: 'barbell', quantity: 'vertical-bar-velocity', target: 'plate', measured: 'plate', matches: true },
    ...(lens ? { lens } : {}), reps: [{ result: 'counted', velocity: 'ok', mcv: v, mcvOwn: v }] });
  const history = [1, 2, 3, 4, 5].map((i) => ({ record: rec(0.6 + i / 100), loadKg: 100, sessionId: 's' + i, at: now - i * day }));
  const today = (lens) => ({ record: rec(0.5, lens), loadKg: 100, sessionId: 'today', at: now });
  assert.notEqual(speedReadiness(today(), history).status, 'unavailable');
  assert.equal(speedReadiness(today('0.5x'), history).status, 'unavailable');
  const p1 = strengthProfileKey(predictionProfile({ userId: 'u', exerciseId: 'squat', equipmentKey: 'bar', source: 'plate', units: 'm/s', metric: 'mean-concentric-velocity' }));
  const p05 = strengthProfileKey(predictionProfile({ userId: 'u', exerciseId: 'squat', equipmentKey: 'bar', source: 'plate', units: 'm/s', metric: 'mean-concentric-velocity', lens: '0.5x' }));
  assert.ok(p1 && p05 && p1 !== p05);
  const old = strengthProfileKey(predictionProfile({ userId: 'u', exerciseId: 'squat', equipmentKey: 'bar', source: 'plate', units: 'm/s', metric: 'mean-concentric-velocity', lens: '1x' }));
  assert.equal(old, p1);
});
