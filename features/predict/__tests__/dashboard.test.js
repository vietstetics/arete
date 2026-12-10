// Stage 7 (spec §55–§58): the Predict dashboard renders the engine's state as it is. Every tab renders, text from data
// is escaped, an UNAVAILABLE card never carries a number, the experimental setting is off by default, and mounting
// logs the computed estimates once. Simulated data for tests only, never a baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSet } from '../services/measurement.js';
import { predictDashboard } from '../services/engine.js';
import { renderDashboard, renderItem, mountPredict, exerciseProfileHtml, TABS, esc, INPUTS_KEY } from '../ui/dashboard.js';
import { EXPERIMENTAL_FLAG } from '../data/models.js';
import { PREDICTION_LOG_KEY } from '../services/history.js';
import { syntheticRecords } from '../../../scripts/predict/synthetic.mjs';

const NOW = Date.UTC(2026, 3, 1);
const { records } = syntheticRecords({ seed: 3 });
const SETS = records.map((r) => adaptSet(r));
const state = (opts = {}) => predictDashboard({ sets: SETS, measuredMaxima: [], predictions: [] }, { targetVelocity: 0.6, targetPercent: 80, incrementKg: 2.5, now: NOW, ...opts });
const strip = (html) => html.replace(/<[^>]+>/g, ' ');

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}
function fakeRoot() {
  const handlers = {};
  return { innerHTML: '', addEventListener: (type, fn) => { handlers[type] = fn; }, fire: (type, target) => handlers[type]({ target }), handlers };
}

test('every tab renders for both settings, with a category badge on every result', () => {
  for (const experimental of [false, true]) {
    const s = state({ experimental });
    for (const [tab] of TABS) {
      const html = renderDashboard(s, { tab, inputs: { targetVelocity: 0.6, targetPercent: 80, incrementKg: 2.5 } });
      assert.ok(html.length > 500, tab);
      assert.ok(/class="pd-badge pd-(measured|calculated|experimental|unavailable)"/.test(html), `${tab}: badges`);
      assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, `${tab} (${experimental}) prints no broken values`);
    }
  }
});

test('an UNAVAILABLE card shows its headline and reasons, never the computed number', () => {
  const s = state({ experimental: false });
  const e1rm = s.sections.strength.e1rm;
  assert.equal(e1rm.category, 'UNAVAILABLE');
  const html = renderItem(e1rm);
  assert.match(html, /Experimental predictions are off\./);
  assert.ok(Number.isFinite(e1rm.record.value), 'the engine computed a value for later evaluation');
  for (const d of [1, 0]) assert.ok(!strip(html).includes(e1rm.record.value.toFixed(d)), 'the hidden estimate is not on screen');
  assert.doesNotMatch(html, /pd-value/);
});

test('an EXPERIMENTAL estimate shows its range, the rule it passed and how its range was checked', () => {
  const s = state({ experimental: true });
  const rir = s.sections.setPerformance.rir;
  assert.equal(rir.category, 'EXPERIMENTAL');
  const html = renderItem(rir);
  assert.match(html, /pd-experimental/);
  assert.match(html, new RegExp(`${rir.display.lower}–${rir.display.upper} RIR`));
  assert.match(html, /Shown only after/);
  assert.match(html, /How this is worked out/);
});

test('text from the person’s data is escaped', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const sets = records.map((r) => adaptSet({ ...r, exercise: evil }));
  const s = predictDashboard({ sets, measuredMaxima: [], predictions: [] }, { now: NOW });
  for (const [tab] of TABS) assert.ok(!renderDashboard(s, { tab }).includes(evil), tab);
  assert.ok(renderDashboard(s).includes(esc(evil)), 'the name is shown, escaped');
  assert.equal(esc(evil), '&lt;img src=x onerror=alert(1)&gt;');
});

test('with no camera sets the page explains what to do and still shows the calibration guide', () => {
  const s = predictDashboard({ sets: [], measuredMaxima: [], predictions: [] }, { now: NOW });
  const html = renderDashboard(s);
  assert.match(html, /Nothing to predict from yet/);
  assert.match(html, /Load–velocity strength profile/);
  assert.match(html, /What ARETE does not predict/);
});

test('mounting reads storage, keeps the experimental setting off by default, logs estimates once and saves targets', () => {
  const storage = memoryStorage({ arete_velocity_sets: JSON.stringify(records) });
  const root = fakeRoot();
  let clock = NOW;
  const view = mountPredict(root, { storage, now: () => clock });
  assert.equal(view.state().experimental, false);
  assert.match(root.innerHTML, /Experimental predictions are off\./);
  const logged = JSON.parse(storage.getItem(PREDICTION_LOG_KEY));
  assert.ok(logged.length > 0, 'computed estimates are kept for later evaluation');
  clock += 3 * 864e5;
  view.refresh();
  mountPredict(fakeRoot(), { storage, now: () => clock + 1 });
  assert.equal(JSON.parse(storage.getItem(PREDICTION_LOG_KEY)).length, logged.length, 'viewing the same data again, later, never logs it twice');

  root.fire('change', { matches: (sel) => sel === '[data-pd-exp]', checked: true });
  assert.equal(storage.getItem(EXPERIMENTAL_FLAG), '1');
  assert.equal(view.state().experimental, true);
  root.fire('change', { matches: (sel) => sel === '[data-pd-exp]', checked: false });
  assert.equal(storage.getItem(EXPERIMENTAL_FLAG), null, 'turning it off removes the setting');

  root.fire('change', { matches: (sel) => sel === '[data-pd-input]', dataset: { pdInput: 'targetPercent' }, value: '80' });
  const inputs = JSON.parse(storage.getItem(INPUTS_KEY));
  assert.equal(inputs[view.state().key].targetPercent, 80);
  root.fire('click', { closest: (sel) => (sel === '[data-pd-tab]' ? { dataset: { pdTab: 'calibration' } } : null) });
  assert.match(root.innerHTML, /Calibration guide/);
});

test('the logger’s profile card draws only calibration sets and links to Predict', () => {
  const storage = memoryStorage({ arete_velocity_sets: JSON.stringify(records) });
  const name = records.find((r) => r.predictCalibration).exercise;
  const html = exerciseProfileHtml(storage, name);
  assert.match(html, /<svg class="pd-chart"/, 'the profile is drawn');
  assert.match(html, /pd-calculated/);
  assert.match(html, /velocity\.html#predict/);
  assert.match(html, /Load–velocity profile/);
  assert.match(exerciseProfileHtml(memoryStorage(), 'Bench Press'), /build it from calibration sets/);
});
