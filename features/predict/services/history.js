// The Predict dataset from the app's own storage: localStorage in the app, or the same keys pulled from the person's
// own account row by the CLI (scripts/predict/cli.mjs sync). Camera set records joined to the logger's labels
// (features/velocity/services/workout.js gatherPredictionHistory), maxima tested in the logger without the camera,
// and the append-only prediction log. Only what Predict needs leaves storage.
import { gatherPredictionHistory, equipmentKeyFor } from '../../velocity/services/workout.js';
import { registryEntry, profileFor } from '../../velocity/services/trackingProfile.js';
import { adaptSet } from './measurement.js';

/** The append-only log of generated predictions (store.js). */
export const PREDICTION_LOG_KEY = 'arete_predict_log';
const finite = Number.isFinite;
const read = (storage, key, fallback) => { try { const v = JSON.parse(storage.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; } };

/**
 * Successful maximal singles ticked in the logger ("actual tested 1RM"), with the identity evaluateOneRm matches on
 * (strength.js maximumIdentity). A logged single without a camera uses the exercise's default tracking variant.
 */
export function measuredMaxima(storage, { userId = null } = {}) {
  const workouts = read(storage, 'jarvis_workouts', []);
  const out = [];
  for (const w of Array.isArray(workouts) ? workouts : []) {
    if (!w?.completedAt || w.status === 'planned' || String(w.id).startsWith('mock-')) continue;
    for (const e of w.exercises || []) {
      const entry = registryEntry(e.name);
      for (const s of e.sets || []) {
        if (!(s?.tested1RM?.verified === true && +s.reps === 1 && +s.weight > 0)) continue;
        out.push({ setId: s.id ?? null, workoutId: w.id, userId: w.userId ?? userId ?? null, registryId: entry?.id ?? null,
          variant: entry ? profileFor(entry.id, { useDefault: true })?.variant ?? null : null, equipmentKey: equipmentKeyFor(e),
          loadKg: +s.weight, at: finite(s.tested1RM.at) ? s.tested1RM.at : w.completedAt, exercise: e.name });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The logged predictions (newest last). */
export const loggedPredictions = (storage) => { const v = read(storage, PREDICTION_LOG_KEY, []); return Array.isArray(v) ? v : []; };

/** records → adapted sets, measured maxima and the prediction log, in one object. */
export function predictionDataset(storage, { userId = null } = {}) {
  const records = gatherPredictionHistory(storage);
  return { records, sets: records.map((r) => adaptSet(r, { userId })), measuredMaxima: measuredMaxima(storage, { userId }), predictions: loggedPredictions(storage) };
}

/** A Storage-like view of an account row's data (user_data.data: key → the stored string). */
export const storageFromRow = (data = {}) => ({ getItem: (k) => (typeof data?.[k] === 'string' ? data[k] : null) });
