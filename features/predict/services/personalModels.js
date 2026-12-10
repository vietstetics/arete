// Versioned personal models (spec §47). Every fitted personal model is kept as an immutable record: its
// coefficients, the sets it was fitted to (provenance), the measurement definition and its evaluation. A new
// calibration adds a version and marks the previous one superseded; nothing is overwritten or deleted, and a
// model measured with a different measurement version starts its own lineage (its key differs), so incompatible
// measurements are never combined. Pure functions over a plain array; storage lives in store.js.
export const PERSONAL_MODEL_SCHEMA = 1;

/** FNV-1a 32-bit: a short deterministic fingerprint of the training data. */
export function fingerprint(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
const round = (x, d = 6) => (Number.isFinite(x) ? +x.toFixed(d) : null);

/** A stored record for an available load–velocity profile (strength.js fitProfile). null when unavailable. */
export function profileModelRecord(profile, { evaluation = null, createdAt = Date.now() } = {}) {
  if (profile?.status !== 'available') return null;
  const trainingData = profile.points.map((p) => ({ setId: p.setId, at: p.at, loadKg: p.loadKg, velocity: round(p.velocity), repIndex: p.repIndex }));
  const id = `${profile.modelId}@${fingerprint(JSON.stringify([profile.key, profile.modelVersion, trainingData.map((t) => [t.setId, t.loadKg, t.velocity])]))}`;
  return {
    schema: PERSONAL_MODEL_SCHEMA, id, modelId: profile.modelId, modelVersion: profile.modelVersion, key: profile.key, protocol: profile.protocol,
    calibrationSessionId: profile.sessionId, calibratedAt: profile.calibratedAt, createdAt,
    coefficients: { a: round(profile.a, 9), b: round(profile.b, 9) }, s: round(profile.s, 9), df: profile.df, n: profile.n, distinctLoads: profile.distinctLoads,
    intervals: profile.intervals, loadRange: profile.loadRange, velocityRange: profile.velocityRange, measurement: profile.measurement, definition: profile.definition,
    trainingData, needsReview: profile.needsReview === true, review: null, evaluation, status: 'active', supersededAt: null, supersededBy: null,
  };
}

/**
 * Add a version. Returns a new array; earlier records are kept unchanged except that the previous active version of
 * the same model and key is marked superseded. Adding the same training data again changes nothing.
 */
export function appendModel(history, record) {
  const list = Array.isArray(history) ? history : [];
  if (!record?.id || list.some((m) => m.id === record.id)) return list;
  const out = list.map((m) => (m.modelId === record.modelId && m.key === record.key && m.status === 'active'
    ? { ...m, status: 'superseded', supersededAt: record.createdAt, supersededBy: record.id } : m));
  return [...out, record];
}

/** The active version of a model for one measurement key, or null. */
export const activeModel = (history, modelId, key) => (history || []).filter((m) => m.modelId === modelId && m.key === key && m.status === 'active').at(-1) ?? null;

/** Every version of a model for one key, oldest first. */
export const modelVersions = (history, modelId, key) => (history || []).filter((m) => m.modelId === modelId && m.key === key).sort((a, b) => a.createdAt - b.createdAt);

/**
 * Record the person's review of a model flagged for review (one set moved it a lot). The coefficients never change;
 * a rejected model is retired and the previous version is not silently restored.
 */
export function reviewModel(history, id, { accepted, at = Date.now(), note = null } = {}) {
  return (history || []).map((m) => (m.id !== id ? m : { ...m, review: { accepted: accepted === true, at, note }, status: accepted === true ? m.status : 'rejected' }));
}

/** Usable for predictions: active, and reviewed if it was flagged. */
export const modelUsable = (m) => m?.status === 'active' && (!m.needsReview || m.review?.accepted === true);
