// How far a rep's speed can be trusted, from what the camera, the tracker and the calibration achieved, with
// every reason: reliable, elevated uncertainty, rejected, unsupported (the VBT 2.0 brief, §24).
//   - Speed only. Rep counting is judged on its own (counted / short / unclear): a rep can count while its speed
//     is rejected, and a speed is never swapped for a guess. A rejected speed keeps its value and its reasons.
//   - "Reliable" means the measurement worked as designed (the intended point, a confirmed physical scale, a
//     steady camera feed). It is not a claim of accuracy: agreement with a reference device (the Vitruve) is
//     judged apart, in the Validation Lab (every exercise stays `validation: 'unverified'` until then).
export const QUALITY_CLASSES = ['reliable', 'elevated', 'rejected', 'unsupported'];
export const QUALITY_LABELS = { reliable: 'Reliable', elevated: 'Elevated uncertainty', rejected: 'Rejected', unsupported: 'Unsupported' };

/** Limits, each with its unit. */
export const QC = {
  minFps: 15,            // lower bound for normal grading
  minDisplayFps: 10,     // only long, continuously sampled body lifts can show a coarse estimate below 15
  goodFps: 24,           // below this, timing is coarse (one frame is over 4% of a 1 s lift)
  maxRepGap: 0.5,        // s without an analysed frame inside a rep: its speed is rejected
  warnRepGap: 0.25,      // s: its speed is uncertain
  maxRefusedShare: 0.05, // share of frames refused as repeats or out of order
  minMps: 0.03,          // m/s: below this nothing was lifted (or the scale is wrong)
  maxMps: 3.5,           // m/s: above this no loaded lift moves (a glitch, or the scale is wrong)
  minView: Math.SQRT1_2, // same boundary as liftTrackers VIEW_MIN
};
const ORDER = { unsupported: 0, rejected: 1, elevated: 2 };

// A local slowdown can occur even on a fast feed. Only the timing warning
// permits a display-only body estimate. Never waive angle or tracking checks.
export function coarseTimingOnly(quality, repFps, setFps) {
  const coarse = fps => Number.isFinite(fps) && fps >= QC.minFps && fps < QC.goodFps;
  return quality.class === 'elevated' && quality.reasons.length === 1 &&
    quality.reasons[0].coarseTiming === true &&
    (quality.reasons[0].displayOnly === true || coarse(repFps) || coarse(setFps));
}

/**
 * What the whole set's setup allows, from ctx:
 *   speed: false when this setup can't give this exercise's speed (speedWhy says why)
 *   matches: false when the measured point isn't the registry's point
 *   scaled: false when no metres are known (no plate size, height or machine taps)
 *   source: 'plate' | 'body' | 'machine'
 *   calibration: { status: 'confirmed' | 'assumed' | 'missing', note }
 *   timing: a frameStats summary ({ fps, refusedShare, … })
 *   plate: { ok, clear, slow } (plate sets)   plateBroke: plate tracking failed during the set
 * → [{ level, why }]
 */
export function setReasons(ctx = {}) {
  const found = [];
  const add = (level, why) => found.push({ level, why });
  if (ctx.speed === false) add('unsupported', ctx.speedWhy || 'this camera setup can’t measure this exercise’s speed');
  if (ctx.matches === false) add('unsupported', 'measured at another point than the exercise’s');
  if (ctx.scaled === false) add('unsupported', 'no physical scale (no plate size, height or machine taps): relative speed only');
  if (ctx.source === 'plate' && (ctx.plateBroke || (ctx.plate && ctx.plate.ok === false))) add('rejected', 'plate tracking failed');
  if (ctx.phoneMoved) add('rejected', 'the phone moved during the measurement');
  const fps = ctx.timing?.fps;
  if (Number.isFinite(fps) && fps > 0 && fps < QC.minFps) {
    add('rejected', ctx.source === 'body' && fps >= QC.minDisplayFps
      ? `${Math.round(fps)} fps · individual estimates only, no set comparison`
      : `${Math.round(fps)} frames a second: too few to time a rep (${QC.minFps}+ needed)`);
  }
  if (Number.isFinite(fps) && fps >= QC.minFps && fps < QC.goodFps)
    found.push({ level: 'elevated', why: `${Math.round(fps)} frames a second: coarse timing (${QC.goodFps}+ is better)`, coarseTiming: true });
  if (Number.isFinite(ctx.timing?.refusedShare) && ctx.timing.refusedShare > QC.maxRefusedShare) add('elevated', `${Math.round(100 * ctx.timing.refusedShare)}% of frames were repeats or out of order`);
  if (ctx.source === 'plate' && ctx.plate && ctx.plate.ok !== false && !ctx.plateBroke && (ctx.plate.clear === false || ctx.plate.slow)) add('elevated', ctx.plate.slow ? 'the phone analysed too few frames of the plate' : 'the plate’s edge was only partly clear');
  if (ctx.calibration?.status === 'assumed') add('elevated', ctx.calibration.note || 'the physical scale was assumed, not confirmed');
  return found;
}

/**
 * One rep: rep = { result: 'counted' | 'short' | 'unclear', hasSpeed (default: mps is a number), mps (m/s, only
 * when scaled), cameraView (view score), gap (s: the longest wait between analysed frames in the rep),
 * estimate (marked an estimate when measured), why (the counter's reason, if any) }, ctx as setReasons.
 * → { class, reasons: [{ level, why }] }: every problem found, the most serious first.
 */
export function repQuality(rep = {}, ctx = {}) {
  // Refused callbacks never reached the tracker. With a measured lift
  // window, judge the unique frames and gaps in it. A noisy startup or
  // a later stall must not change a completed rep's display or saved grade.
  const localTiming = Number.isFinite(rep.fps) && Number.isFinite(rep.gap);
  const found = setReasons(localTiming ? { ...ctx, timing: null } : ctx);
  const add = (level, why) => found.push({ level, why });
  const has = rep.hasSpeed ?? Number.isFinite(rep.mps);
  if (Number.isFinite(rep.fps) && rep.fps < QC.minFps) {
    // A slow camera can still see a long concentric clearly. Require at
    // least five actual intervals and limit the largest one to a fifth
    // of the stroke. This never qualifies for loss, calibration or RIR.
    const continuous = ctx.source === 'body' && rep.result === 'counted' && has && Number.isFinite(rep.mps) &&
      rep.fps >= QC.minDisplayFps && rep.frames >= 6 && rep.gap > 0 &&
      rep.gap <= 0.12 && rep.gap * 5 <= rep.duration + 0.001;
    if (continuous) found.push({ level: 'elevated', why: 'coarse timing during this lift', coarseTiming: true, displayOnly: true });
    else add('rejected', rep.gap > 0.12 ? 'Gap in tracking during the lift' : 'Too few frames to time this rep');
  }
  else if (Number.isFinite(rep.fps) && rep.fps < QC.goodFps && (localTiming || !(ctx.timing?.fps < QC.goodFps)))
    found.push({ level: 'elevated', why: 'coarse timing during this lift', coarseTiming: true });
  if (rep.viewOk === false) add('rejected', 'the camera did not show enough of the movement from a suitable angle');
  if (rep.result === 'unclear') add('rejected', `the rep wasn’t seen clearly${rep.why ? `: ${rep.why}` : ''}`);
  if (!has) {
    if (rep.result === 'short') add('rejected', 'a part rep: speed is kept for full reps only');
    else if (ctx.speed !== false && rep.result !== 'unclear') add('rejected', 'no speed could be measured for this rep');
  } else {
    if (Number.isFinite(rep.mps) && (rep.mps < QC.minMps || rep.mps > QC.maxMps)) add('rejected', `${rep.mps.toFixed(2)} m/s is outside what a loaded lift does (${QC.minMps}–${QC.maxMps})`);
    if (rep.result === 'short') add('elevated', 'a part rep: its speed is over a shorter distance than the standard');
  }
  if (Number.isFinite(rep.gap) && rep.gap > QC.maxRepGap) add('rejected', `no frame for ${rep.gap.toFixed(2)} s during the rep`);
  else if (Number.isFinite(rep.gap) && rep.gap > QC.warnRepGap) add('elevated', `a ${rep.gap.toFixed(2)} s gap between frames during the rep`);
  if (Number.isFinite(rep.cameraView) && rep.cameraView < QC.minView) add('elevated', 'filmed at an angle to the movement: it looks shorter than it is');
  if (rep.estimate) add('elevated', 'the speed was marked as an estimate when it was measured');
  found.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  return { class: found.length ? found[0].level : 'reliable', reasons: found };
}

/**
 * The set: the class of its counted reps' speeds, the reasons that apply to the whole set, and how many counted
 * reps fell in each class. reps: [{ result, quality: repQuality(...) }].
 */
export function setQuality(reps = [], ctx = {}) {
  const counted = reps.filter((r) => r.result === 'counted');
  const counts = Object.fromEntries(QUALITY_CLASSES.map((c) => [c, counted.filter((r) => r.quality?.class === c).length]));
  const reasons = setReasons(ctx).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const worst = reasons.length ? reasons[0].level : null;
  let cls;
  if (worst === 'unsupported') cls = 'unsupported';
  else if (worst === 'rejected' || !counted.length || counts.rejected === counted.length) cls = 'rejected';
  else if (!worst && counts.reliable === counted.length) cls = 'reliable';
  else cls = 'elevated';
  if (!counted.length) reasons.push({ level: 'rejected', why: 'no counted reps' });
  else if (counts.rejected) reasons.push({ level: cls === 'rejected' ? 'rejected' : 'elevated', why: `${counts.rejected} of ${counted.length} counted reps had their speed rejected` });
  else if (counts.elevated && !reasons.some((x) => x.level === 'elevated')) reasons.push({ level: 'elevated', why: `${counts.elevated} of ${counted.length} counted reps had uncertain speeds` });
  reasons.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  return { class: cls, label: QUALITY_LABELS[cls], counts, reasons };
}
