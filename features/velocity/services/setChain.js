// Chain mode: the camera stays on for every set of one exercise. Pure logic: no DOM, no storage.
//
// A set ends when the lifter stops: no rep for idleSec after at least one rep, or out of view for
// lostSec. Both are in seconds of the source clock, never frames, so they hold at any frame rate.
// They are starting points to tune in real use, not values fitted to anyone's videos.
import { analyze } from './analytics.js';

export const CHAIN = { idleSec: 10, lostSec: 4, maxRestSec: 600 };

export function createSetEndDetector({ idleSec = CHAIN.idleSec, lostSec = CHAIN.lostSec } = {}) {
  let reps = 0, lastRepT = NaN, lostSince = NaN, fired = false;
  return {
    /** t in seconds; returns 'end' once per set. */
    push(t, { rep = false, visible = true } = {}) {
      if (!Number.isFinite(t) || fired) return null;
      if (rep) { reps++; lastRepT = t; }
      if (visible) lostSince = NaN; else if (!Number.isFinite(lostSince)) lostSince = t;
      if (!reps) return null;
      if (t - lastRepT >= idleSec || (Number.isFinite(lostSince) && t - lostSince >= lostSec)) { fired = true; return 'end'; }
      return null;
    },
    reset() { reps = 0; lastRepT = NaN; lostSince = NaN; fired = false; },
    get reps() { return reps; },
  };
}

const loadOf = (s) => {
  const v = s?.velocity?.loadKg;
  if (Number.isFinite(v)) return v;
  return s?.weight !== '' && s?.weight != null && Number.isFinite(+s.weight) ? +s.weight : NaN;
};

/**
 * Set-to-set fatigue for one exercise's sets.
 * Returns { sets: [{ n, setId, loadKg, units, first, lossPct, counted }], drop: { pct, from, to, loadKg } | null, reason }.
 * A drop is only given between sets in m/s at the same load: relative speeds are each set's own rep 1.
 */
export function fatigueAcrossSets(sets) {
  const tracked = (sets || []).map((s, i) => ({ s, n: i + 1 })).filter(({ s }) => s?.velocity && Array.isArray(s.velocity.reps) && s.velocity.reps.length);
  const rows = tracked.map(({s}) => analyze(s.velocity));
  const out = tracked.map(({ s, n },i) => ({
    n, setId: s.id, loadKg: loadOf(s), units: s.velocity.units || 'relative',
    first: rows[i].best?.mcv ?? NaN, lossPct: rows[i].valid.length > 1 ? rows[i].end ?? null : null,
    counted: rows[i].set.completedReps,
  }));
  const skip = reason => ({sets:out,drop:null,reason});
  if (out.length < 2) return skip('Track 2 or more sets to compare them');
  if (out.some(x => x.units !== 'm/s')) return skip('Relative speeds have no common m/s scale');
  const a = out[0], b = out.at(-1);
  if (!out.every(x => Number.isFinite(x.loadKg) && x.loadKg === a.loadKg)) return skip('The weight changed or was not recorded');
  if (out.some(x => !Number.isFinite(x.first))) return skip('Comparison unavailable because a set has no accepted speed for this tracking point');
  if (!rows[0].key || rows.some(r => r.key !== rows[0].key || r.set.setType !== rows[0].set.setType))
    return skip('Comparison needs complete, maximal-intent sets with a matching setup and protocol');
  return { sets: out, drop: { pct: 100 * (1 - b.first / a.first), from: a.n, to: b.n, loadKg: a.loadKg }, reason: null };
}
