import { adaptSet, comparabilityKey } from '../../predict/services/measurement.js';
import { velocityLoss } from '../../predict/services/fatigue.js';
import { standardVelocity, readinessBaseline } from '../../predict/services/readiness.js';

export const MCV = 'mean-concentric-velocity';
const finite = Number.isFinite;
export const targetKey = name => 'arete_velocity_target_' + encodeURIComponent(String(name).trim().toLowerCase());
export function targets(storage, name) {
  try {
    const { loss, low, high } = JSON.parse(storage.getItem(targetKey(name)) || '{}');
    const range = finite(low) && finite(high) && low > 0 && high >= low;
    return { loss: finite(loss) && loss > 0 && loss < 100 ? loss : null, low: range ? low : null, high: range ? high : null };
  } catch { return {}; }
}

export function analyze(record) {
  const set = adaptSet(record);
  const physical = set.units === 'm/s' && (!set.metric || set.metric === MCV);
  const mixed = set.loadChanged;
  const valid = set.reps.filter(r => r.valid && physical);
  const unavailable = ['unsupported','rejected'].includes(set.quality.class) || record.quality?.invalid || record.quality?.cameraMoved;
  if (unavailable) valid.length = 0;
  const complete = valid.length > 0 && valid.length === set.reps.length && !set.missed && !mixed
    && set.point.matches && set.quality.accepted && !set.synthetic && set.intent.maximal && !set.intent.controlledTempo;
  const best = mixed ? null : valid.reduce((a,b) => !a || b.mcv > a.mcv ? b : a, null);
  const loss = physical && !unavailable ? velocityLoss(set) : null;
  const reference = valid.find(r => record.reps[r.index - 1].isStandard && r.rom > 0);
  const key = complete && set.sessionId && set.metric === MCV && set.equipmentKey && set.loadConvention &&
    set.calibrationVersion && set.protocol && set.point.measured && set.trackerId && set.scale.method && set.loadKg > 0 && set.loadUnit === 'kg' && set.at != null
    ? comparabilityKey(set) : null;
  return { record, set, valid, physical, mixed, complete, key, reference, best, first: valid[0], final: valid.at(-1),
    mean: best ? valid.reduce((sum,r) => sum + r.mcv,0) / valid.length : null,
    end: loss?.current?.vlPct, maximum: loss?.maxVlPct, perRep: loss?.perRep || [],
    velocity: best && standardVelocity(set)?.value };
}

// Match the same exercise position and rest protocol. Unknown rest is permissible only on an opening set.
export function matches(a,b) {
  if (!a?.key || a.key !== b?.key || a.set.loadKg !== b.set.loadKg || a.set.setType !== b.set.setType) return false;
  const x = a.set, y = b.set;
  if (x.setNumber !== y.setNumber || !x.setNumber) return false;
  if (x.setNumber !== 1 && (x.restSec == null || y.restSec == null)) return false;
  if (x.restSec != null || y.restSec != null) {
    if (x.restSec == null || y.restSec == null || Math.abs(x.restSec-y.restSec) > 15) return false;
  }
  return true;
}

export function benchmark(current, rows, days = 90) {
  const sessions = new Map();
  for (const row of rows) {
    if (!matches(current,row) || current.set.sessionId === row.set.sessionId || row.set.at >= current.set.at
      || current.set.at - row.set.at > days * 864e5) continue;
    const prev = sessions.get(row.set.sessionId);
    if (!prev || prev.at > row.set.at) sessions.set(row.set.sessionId, { at: row.set.at, value: row.velocity });
  }
  const history = [...sessions.values()].sort((a,b) => a.at - b.at);
  if (history.length < 5) return { sessions: history.length };
  const base = readinessBaseline(history);
  const change = current.velocity - base.baseline;
  const verified = current.set.scale.referenceValidated && rows.filter(r => matches(current,r) && history.some(h => h.at === r.set.at)).every(r => r.set.scale.referenceValidated);
  return { ...base, changePct: 100 * change / base.baseline,
    band: verified ? base.sdc95 : null,
    pr: !!(verified && base.sdc95 && current.velocity > Math.max(...history.map(h => h.value)) + base.sdc95) };
}

// A read-only display projection. Detection and calibration retain the original observations.
export function displayRecord(record, review) {
  const a = analyze(review ? { ...record, annotations: review.annotations } : record);
  const reps = record.reps.map((r,i) => {
    const v = a.set.reps[i];
    if (a.valid.includes(v) || (!a.physical && !v.correction && !r.falseRep && record.units === 'relative' &&
      !r.estimate && r.cameraView?.ok !== false && r.measurementQuality?.class !== 'rejected')) return r;
    return { ...r, result: v.correction ? 'false' : r.result, velocity: 'unclear', why: v.why.join(' · ') || r.why };
  });
  return { ...record, reps, counted: a.set.completedReps,
    predictions: !review && record.predictions?.engineVersion === '2.0.0' && !record.predictions.experimental ? record.predictions : null,
    lossPct: a.valid.length >= 2 && !a.mixed ? a.end ?? null : null };
}
