// Validated Measurement Adapter (spec §7, §9, §10): turns a velocity set record (features/velocity/services/record.js,
// enriched with the logger's labels) into the one shape every Predict model reads. It never changes the record
// and never fills a missing measurement from another set: unknown stays null.
import { profileFor, registryEntry } from '../../velocity/services/trackingProfile.js';
import { MEASUREMENT } from '../data/models.js';

export const ADAPTER_VERSION = '2.0.0';
const finite = Number.isFinite;
const positive = (x) => finite(x) && x > 0;
const text = (x) => (typeof x === 'string' && x.trim() ? x.trim() : null);
const id = (x) => (text(x) ? x.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : null);
const ENDPOINTS = ['technical', 'momentary'];

/** Velocity fields by measurement definition: never interchanged (spec §60). */
export const METRIC_FIELDS = { 'mean-concentric-velocity': 'mcv', 'peak-velocity': 'peak', 'mean-propulsive-velocity': 'mpv' };

function registryOf(record) {
  const tp = record.trackingProfile;
  const entry = (tp?.id && registryEntry(tp.id)) || registryEntry(record.exercise) || registryEntry(record.exerciseId) || null;
  if (!entry) return { entry: null, profile: null };
  const variant = tp?.id === entry.id ? tp.variant ?? null : null;
  return { entry, profile: profileFor(entry.id, { variant, useDefault: true }) };
}

function scaleOf(record) {
  const c = record.physicalCalibration ?? record.calibration ?? {};
  const value = positive(c.diameterM) ? +c.diameterM.toFixed(3) : positive(c.heightCm) ? +c.heightCm.toFixed(1) : positive(c.distanceM) ? +c.distanceM.toFixed(3) : null;
  return { method: text(c.version) || text(c.method), status: text(c.status), value, referenceValidated: c.validated === true };
}

function repOf(rep, i, set, correction) {
  const qualityClass = rep?.measurementQuality?.class ?? null;
  const full = rep?.result === 'counted' && !correction && !rep.falseRep && !['false','failed','partial'].includes(rep.status), speedOk = rep?.velocity === 'ok';
  const physical = set.units === 'm/s';
  const why = [];
  if (correction) why.push(correction.reason || 'False rep');
  else if (!full) why.push(rep?.result === 'short' ? 'partial repetition' : 'repetition not seen clearly');
  if (['rejected','uncertain','partial','failed','false'].includes(rep?.status) || rep?.falseRep) why.push(rep.status || 'False rep');
  if (qualityClass === 'elevated') why.push('Elevated uncertainty');
  if (!speedOk) why.push('no valid speed');
  if (physical && rep?.estimate) why.push('speed marked as an estimate');
  if (rep?.excludedFromSummary) why.push('unreliable measurement');
  if (rep?.cameraView?.ok === false) why.push('camera view unsuitable or incomplete');
  if (qualityClass === 'rejected' || qualityClass === 'unsupported') why.push(`speed ${qualityClass}`);
  const mcv = physical && positive(rep?.mcv) ? rep.mcv : null, rel = positive(rep?.rel) ? rep.rel : null;
  if (speedOk && full && (physical ? mcv == null : rel == null)) why.push('no speed value');
  return {
    id: rep?.id ?? (set.recordId ? set.recordId + ':' + i : null), correction: correction || null,
    rawMcv: positive(rep?.rawMcv) ? rep.rawMcv : null, side: rep?.side ?? null, tEnd: finite(rep?.tEnd) ? rep.tEnd : null,
    eccentricSec: finite(rep?.eccentricSec) && rep.eccentricSec >= 0 ? rep.eccentricSec : null,
    pauseSec: finite(rep?.pauseSec) && rep.pauseSec >= 0 ? rep.pauseSec : null,
    index: i + 1, n: finite(rep?.n) ? rep.n : i + 1, result: rep?.result ?? null, full, valid: why.length === 0, why,
    mcv, rel, peak: physical && positive(rep?.peak) ? rep.peak : null, mpv: physical && positive(rep?.mpv) ? rep.mpv : null,
    rom: positive(rep?.rom) ? rep.rom : positive(rep?.distance) ? rep.distance : null,
    concentricSec: positive(rep?.T) ? rep.T : null, t: finite(rep?.tStart) ? rep.tStart : null, qualityClass,
  };
}

/**
 * record → the Predict set (spec §9–§10). context fills only what the logger knows and the record lacks
 * (userId, equipmentKey, setNumber, setType, plannedReps).
 */
export function adaptSet(record = {}, context = {}) {
  const { entry, profile } = registryOf(record);
  const tp = record.trackingProfile || null;
  const units = record.units === 'm/s' || record.units === 'relative' ? record.units : null;
  const failure = record.failureEndpoint ?? record.verifiedFailure ?? null;
  const endpoint = ENDPOINTS.includes(failure?.type) ? failure.type : ENDPOINTS.includes(record.rirEndpoint) ? record.rirEndpoint : null;
  const reported = record.reportedEffort ?? null;
  const set = {
    adapterVersion: ADAPTER_VERSION, calibrationVersion: text(record.calibrationVersion),
    loadConvention: text(record.loadConvention), loadUnit: text(record.loadUnit) ?? 'kg',
    protocol: text(record.protocol), captureSetup: text(record.captureSetup), reviewRevision: record.reviewRevision ?? null,
    missed: (record.annotations?.missed?.length || 0) + Object.keys(record.annotations?.uncountedReps || {}).length,
    recordId: text(record.id), setId: text(record.setId) || text(record.id), sessionId: text(record.sessionId), workoutId: text(record.workoutId),
    userId: id(record.userId ?? context.userId), at: finite(record.at) ? record.at : null,
    exercise: { name: text(record.exercise), registryId: entry?.id ?? null, variant: profile?.variant ?? null, sbd: entry?.sbd === true, mode: profile?.mode ?? null },
    equipmentKey: id(record.equipmentKey ?? record.equipmentId ?? context.equipmentKey),
    quantity: tp?.quantity ?? profile?.quantity ?? null,
    point: { target: tp?.target ?? profile?.primary ?? null, measured: tp?.measured ?? null, matches: tp ? tp.matches !== false : null },
    source: text(record.source) ? (record.lens === '0.5x' ? `${record.source}@0.5x` : record.source) : null,
    metric: text(record.metric), units, measurementVersion: text(record.measurementVersion), trackerId: text(record.tracker),
    trackingProfileVersion: text(tp?.version) || text(profile?.version), scale: scaleOf(record),
    quality: { accepted: record.quality?.accepted === true && !record.quality?.cameraMoved && !record.quality?.invalid,
      class: record.measurementQuality?.class ?? null, reasons: record.measurementQuality?.reasons ?? [] },
    synthetic: record.synthetic === true,
    loadKg: positive(record.loadKg) ? record.loadKg : null, loadUnits: 'kg',
    bodyMassKg: positive(record.bodyMassKg) ? record.bodyMassKg : null,
    intent: { maximal: record.maximalIntent === true, controlledTempo: record.controlledTempo === true },
    failure: { confirmed: failure?.verified === true && endpoint != null && ENDPOINTS.includes(failure?.type), endpoint,
      assisted: record.assisted === true, forcedReps: record.forcedReps === true },
    endedVoluntarily: record.endedVoluntarily === true, loadChanged: record.loadChanged === true || new Set([record.loadKg, ...(Array.isArray(record.reps) ? record.reps.map(r => r?.loadKg) : [])].filter(finite)).size > 1 || (Array.isArray(record.reps) && record.reps.some(r => r?.loadUnit && r.loadUnit !== (record.loadUnit || 'kg'))),
    reported: { rir: finite(reported?.rir) ? reported.rir : null, rpe: finite(reported?.rpe) ? reported.rpe : null, enteredAs: reported?.enteredAs ?? null },
    restSec: finite(record.restSec) && record.restSec >= 0 ? record.restSec : finite(record.restSeconds) && record.restSeconds >= 0 ? record.restSeconds : null,
    setNumber: Number.isInteger(record.setNumber ?? context.setNumber) ? (record.setNumber ?? context.setNumber) : null,
    setType: text(record.setType ?? context.setType),
    plannedReps: Number.isInteger(record.plannedReps ?? context.plannedReps) ? (record.plannedReps ?? context.plannedReps) : null,
    calibration: record.predictCalibration && typeof record.predictCalibration === 'object' ? { ...record.predictCalibration } : null,
    tested1RM: record.tested1RM?.verified === true && positive(record.tested1RM.loadKg) ? { loadKg: record.tested1RM.loadKg, at: finite(record.tested1RM.at) ? record.tested1RM.at : record.at } : null,
    reps: [],
  };
  let detected = 0;
  set.reps = (Array.isArray(record.reps) ? record.reps : []).map((rep, i) =>
    repOf(rep, i, set, rep?.result === 'counted' ? record.annotations?.falseReps?.[detected++] : null));
  if (set.loadChanged || set.missed || set.reps.some(r => r.correction || r.full && !r.valid)) set.quality.accepted = false;
  set.completedReps = set.reps.filter((r) => r.full).length;
  return set;
}

/** A repetition's value under one measurement definition, in the set's units; null when absent or invalid. */
export function repValue(set, rep, metric = MEASUREMENT.metric) {
  if (!rep?.valid) return null;
  if (set.units === 'relative') return metric === MEASUREMENT.metric ? rep.rel : null;
  const field = METRIC_FIELDS[metric];
  return field ? rep[field] : null;
}

/**
 * Sets compare only within one key: same person, exercise (and variant), equipment, velocity quantity, measured
 * point, source/lens, metric, units, measurement version and physical scale method. null when any part is unknown.
 * A set with no account is this device's own ('local-device'): it never matches a signed-in person's sets.
 */
export function comparabilityKey(set) {
  const parts = [set.userId ?? 'local-device', set.exercise.registryId, set.exercise.variant ?? '-', set.equipmentKey ?? '-', set.quantity, set.point.measured ?? set.point.target,
    set.source, set.metric, set.units, set.measurementVersion, set.scale.method ?? '-', set.scale.value ?? '-', set.calibrationVersion, set.loadConvention, set.loadUnit,
    set.captureSetup, set.protocol, set.trackerId, set.trackingProfileVersion, set.bodyMassKg];
  if ([0, 1, 4, 6, 7, 8, 9].some((i) => parts[i] == null)) return null;
  return JSON.stringify(parts);
}

/** The definitions recorded with every result (spec §54). */
export function measurementDefinition(set) {
  return { metric: set.metric, units: set.units, quantity: set.quantity, point: set.point.measured ?? set.point.target, measurementVersion: set.measurementVersion,
    trackerId: set.trackerId, trackingProfileVersion: set.trackingProfileVersion, scale: set.scale.method, referenceValidated: set.scale.referenceValidated };
}
