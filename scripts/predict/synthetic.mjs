// A simulated lifter for ARETE Predict pipeline checks (npm run predict:validate -- --synthetic). Never evidence,
// never a baseline, never stored with anyone's data: reports built from it say so at the top. Every number below is
// a simulation setting chosen to exercise the code paths (calibration, failure sets, 1RM tests, warm-ups), not a
// coefficient or threshold any model uses.
import { setRecord } from '../../features/predict/__tests__/fixtures.js';
import { seededRandom } from '../../features/predict/services/validation.js';

const DAY = 864e5;
export const SIMULATION = {
  note: 'Simulation settings only (not used by any model).',
  start: Date.UTC(2026, 0, 5, 9), weeks: 12,
  truth: { a: 1.55, b: -0.0105 },            // the simulated person's load–velocity line (m/s, kg)
  dailySd: 0.03, measurementSd: 0.02,         // day-to-day shift and per-repetition measurement scatter (m/s)
  repDrop: 0.05, failureSpeed: 0.25,          // speed lost per repetition, and the speed at which a repetition fails
  calibrationLoads: [40, 60, 80, 100, 120], warmupKg: 60, workKg: 100, increment: 2.5,
};

export function syntheticRecords({ seed = 1, settings = SIMULATION } = {}) {
  const rand = seededRandom(seed);
  const normal = () => { let u = 0, v = 0; while (u === 0) u = rand(); while (v === 0) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const { a, b } = settings.truth, records = [];
  const r4 = (x) => +x.toFixed(4);
  let n = 0;
  const add = (velocities, opts) => records.push(setRecord(velocities.map(r4), { id: `syn-${++n}`, ...opts }));
  for (let week = 0; week < settings.weeks; week++) {
    for (const [d, kind] of [[0, week % 4 === 0 ? 'calibration' : 'training'], [3, week % 2 === 1 ? 'failure' : 'training']]) {
      const day = settings.start + (week * 7 + d) * DAY, sessionId = `syn-w${week}-d${d}`, shift = settings.dailySd * normal();
      const speedAt = (L) => a + b * L + shift;
      let setNumber = 0;
      const at = () => day + (++setNumber) * 300e3;
      // Standardised warm-up: the first set every session (readiness).
      add([0, 1, 2].map(() => speedAt(settings.warmupKg) + settings.measurementSd * normal()), { loadKg: settings.warmupKg, sessionId, at: at(), setNumber, setType: 'warmup' });
      if (kind === 'calibration') {
        for (const L of settings.calibrationLoads) add([0, 1].map((i) => speedAt(L) - 0.02 * i + settings.measurementSd * normal()), { loadKg: L, sessionId, at: at(), setNumber, predictCalibration: { protocol: 'load-velocity', rested: true, version: 1 } });
        if (week === 4 || week === 8) {
          const max = Math.floor(((settings.failureSpeed - shift - a) / b) / settings.increment) * settings.increment;
          add([speedAt(max) + settings.measurementSd * normal()], { loadKg: max, sessionId, at: at(), setNumber, tested1RM: true });
        }
      } else if (kind === 'failure') {
        for (const L of [90, 100, 110]) {
          const v = [];
          for (let i = 0; i < 30; i++) { const s = speedAt(L) - settings.repDrop * i + settings.measurementSd * normal(); if (s < settings.failureSpeed) break; v.push(s); }
          if (v.length) add(v, { loadKg: L, sessionId, at: at(), setNumber, failure: true, restSec: 300 });
        }
      } else {
        for (let k = 0; k < 3; k++) add([0, 1, 2, 3, 4].map((i) => speedAt(settings.workKg) - settings.repDrop * 0.6 * i - 0.015 * k + settings.measurementSd * normal()), { loadKg: settings.workKg, sessionId, at: at(), setNumber, restSec: 180 });
      }
    }
  }
  return { records, settings };
}
