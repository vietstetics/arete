// The prediction log (spec §54: "Preserve prediction history for future validation"). Every estimate the engine
// generated with a value, shown or not, is kept with its model version, inputs, calibration and uncertainty, so it
// can be compared with later outcomes (validation.js evaluateTargetLoads, progression.js strengthTrend).
//   Append-only: a stored record is never edited. A result generated again (same deterministic id) is not added twice;
//   a result from another model version has another id and is kept beside the earlier one.
//   Bounded: past LOG_CAP records the oldest are removed and counted in LOG_META_KEY, never silently.
//   Synced: the key starts with arete_, so account sync (js/auth.js mergeJSON) unions records by id across devices.
import { PREDICTION_LOG_KEY, loggedPredictions } from './history.js';
import { loggable } from './engine.js';

export const STORE_VERSION = 1;
export const LOG_META_KEY = 'arete_predict_log_meta';
/** About 0.6 kB per compact record: the log stays well inside the browser's storage quota. */
export const LOG_CAP = 1000;

const read = (storage, key, fallback) => { try { const v = JSON.parse(storage.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; } };
const codes = (list) => (Array.isArray(list) ? list.map((r) => (r.detail ? { code: r.code, detail: r.detail } : { code: r.code })) : []);

/** The stored form: every §54 field, without display text the engine can regenerate. */
export function compactRecord(r) {
  const u = r.uncertainty || null;
  return {
    id: r.id, predictionId: r.predictionId ?? r.id, storeVersion: STORE_VERSION, engineVersion: r.engineVersion, registryVersion: r.registryVersion,
    userId: r.userId ?? null, exerciseId: r.exerciseId, sessionId: r.sessionId ?? null, setId: r.setId ?? null, repIndex: r.repIndex ?? null,
    type: r.type, value: r.value, lower: r.lower, upper: r.upper, units: r.units, modelId: r.modelId, modelVersion: r.modelVersion, evidenceIds: r.evidenceIds ?? [],
    calibrationProfileId: r.calibrationProfileId ?? null, inputRefs: r.inputRefs ?? [], measurementDefinition: r.measurementDefinition ?? null,
    trackingAlgorithmVersion: r.trackingAlgorithmVersion ?? null, eligibility: r.eligibility, validationStatus: r.validationStatus, category: r.category,
    unavailableReasons: codes(r.unavailableReasons), gates: codes(r.gates),
    uncertainty: u ? { state: u.state, level: u.level ?? null, lower: u.lower ?? null, upper: u.upper ?? null, shownLower: u.shownLower ?? null, shownUpper: u.shownUpper ?? null,
      widenedBy: u.widenedBy ?? null, method: u.method ?? null, empirical: u.empirical ?? null, reason: u.reason ?? null } : null,
    generatedAt: r.generatedAt, at: r.at ?? r.generatedAt, asOf: r.asOf ?? null, key: r.key ?? null, details: r.details ?? null,
  };
}

/** The log's bookkeeping: how many records were removed to stay under the cap, and when. */
export const logMeta = (storage) => ({ dropped: 0, lastDroppedAt: null, oldestKeptAt: null, ...read(storage, LOG_META_KEY, {}) });

/**
 * Append the loggable records (engine.js loggable). → { added, duplicates, skipped, dropped, size, error? }
 * Existing records are kept exactly as stored.
 */
export function appendPredictions(storage, records = [], { cap = LOG_CAP, now = Date.now() } = {}) {
  const log = loggedPredictions(storage), ids = new Set(log.map((r) => r?.id));
  let added = 0, duplicates = 0, skipped = 0;
  for (const r of records) {
    if (!loggable(r)) { skipped++; continue; }
    if (ids.has(r.id)) { duplicates++; continue; }
    log.push(compactRecord(r)); ids.add(r.id); added++;
  }
  let dropped = 0;
  if (log.length > cap) {
    log.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    dropped = log.length - cap;
    log.splice(0, dropped);
  }
  if (!added && !dropped) return { added, duplicates, skipped, dropped, size: log.length };
  try {
    storage.setItem(PREDICTION_LOG_KEY, JSON.stringify(log));
    if (dropped) {
      const meta = logMeta(storage);
      storage.setItem(LOG_META_KEY, JSON.stringify({ ...meta, dropped: meta.dropped + dropped, lastDroppedAt: now, oldestKeptAt: log[0]?.at ?? null }));
    }
  } catch (err) {
    return { added: 0, duplicates, skipped, dropped: 0, size: log.length - added, error: String(err?.name || err) };
  }
  return { added, duplicates, skipped, dropped, size: log.length };
}

/** Logged records for one set, type or setup (newest last). */
export function findPredictions(storage, { setId = null, type = null, key = null, modelId = null } = {}) {
  return loggedPredictions(storage).filter((r) => (setId == null || r.setId === setId) && (type == null || r.type === type)
    && (key == null || r.key === key) && (modelId == null || r.modelId === modelId));
}
