// Rep standardisation engine — pure logic, no camera, no DOM.
//
// Feed it the working joint angle over time (elbow angle for a curl:
// ~170° fully stretched, ~45° at the top). The first full rep locks the
// standard: its Start (deepest stretch) and Finish (highest point). Every
// later rep must reach both, within a tolerance, to count. Speed is never
// judged — reps may slow down as the set gets hard.
//
// Results per rep: 'counted' | 'short' (missed Start and/or Finish; counts
// as zero) | 'unclear' (the camera lost the arm; not counted, not blamed).

/** Angle at b (degrees) formed by points a–b–c, in 2-D pixel space. */
export function jointAngle(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!n) return NaN;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** One Euro filter: smooths jitter at rest, stays responsive when moving. */
export function oneEuro({ minCutoff = 1.5, beta = 0.05, dCutoff = 1.0 } = {}) {
  let x = null, dx = 0, tPrev = null;
  // The exact smoothing factor for a gap of dt (not the 1 / (1 + τ/dt) shortcut): the same smoothing
  // per second whatever the frame rate, so a 60 fps phone and a 30 fps phone see the same curve.
  const alpha = (cutoff, dt) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 - Math.exp(-dt / tau); };
  return {
    filter(value, t) {
      if (x === null || tPrev === null || t <= tPrev) { x = value; tPrev = t; dx = 0; return x; }
      const dt = t - tPrev; tPrev = t;
      const dRaw = (value - x) / dt;
      dx = dx + alpha(dCutoff, dt) * (dRaw - dx);
      const cutoff = minCutoff + beta * Math.abs(dx);
      x = x + alpha(cutoff, dt) * (value - x);
      return x;
    },
    reset() { x = null; tPrev = null; dx = 0; },
  };
}

/**
 * A running median of the last `secs` of readings, then the One Euro filter: the first stage of the lift
 * trackers' smoothing (liftTrackers.js createLiftTracker), for the paths that read a value straight from the
 * pose (the squat, bench and deadlift heights; offline, pipeline.js). A reading the model put somewhere else
 * for a frame or two never gets through, so it can't become the top or the bottom of a rep that never
 * happened; anything held longer than half the window passes whole (a real turn at the bottom takes far
 * longer). A length of time, not of frames, so every phone filters the same.
 */
export function medianEuro({ secs = 0.15, ...euroOpts } = {}) {
  const smooth = oneEuro(euroOpts);
  let win = [];
  return {
    filter(value, t) {
      win.push({ t, v: value });
      while (win.length > 1 && t - win[0].t > secs - 1e-6) win.shift();
      const s = win.map((q) => q.v).sort((a, b) => a - b);
      return smooth.filter(s[(s.length - 1) >> 1], t);
    },
    reset() { win = []; smooth.reset(); },
  };
}

export const DEFAULTS = {
  minRange: 40,        // degrees a movement must cover to be a rep at all
  hysteresis: 20,      // degrees past a turning point before it's confirmed
  hysteresisPct: 0.3,  // once the standard exists: share of its range
  tolFloor: 8,         // tolerance never smaller than this (camera noise)
  tolPct: 0.15,        // tolerance as a share of the locked range (≈19° on a full curl)
  unclearShare: 0.3,   // > this share of low-confidence frames → unclear
  maxGap: 0.5,         // seconds without a confident frame → unclear
  twitchPct: 0.35,     // once the standard exists: a movement under this share of its range isn't a rep at all
  restartGap: 1.0,     // seconds unseen at rest before the next reading starts afresh (longer: they may have moved off)
  startHoldSecs: 0.2,  // seconds a just-found reading must hold still, at the furthest back it has been, to show the limb was at its start
  startHoldShare: 0.25, // how still: within this share of the hysteresis (a limb found mid-lift moves further than that in 0.1 s)
  // The rep lifecycle (createLifecycle):
  rearmShare: 0.5,     // after a rep, the counter rearms only once the limb is back past this share of the range from the finish
  holdSecs: 0.75,      // a lift held this long at its furthest point is complete (no waiting for it to be lowered)
  holdShare: 0.35,     // held: within this share of the lift's hysteresis over holdSecs
  minLiftSecs: 0.1,    // a concentric takes at least this long (the fastest real ones take 0.25 s or more): faster is
                       // the model snapping a limb somewhere for a frame or two, never a rep
};

// Squat and bench measure height in body-length percent (§ height measures
// below), not degrees, so they get their own thresholds.
export const HEIGHT_DEFAULTS = { minRange: 20, hysteresis: 10, tolFloor: 4 };

// ── The rep lifecycle ─────────────────────────────────────
// One counted event per concentric, whatever happens after it:
//   ready → concentric → complete (the rep is given once, under its cycle number) → hold → eccentric →
//   back in the start region → ready (rearmed).
// Between the rep and the return the counter is locked: a hold of any length, shaking, a squeeze, a sag and
// re-curl, a fast lowering and its bounce are that rep's own hold and eccentric, and none of them can start
// a rep. A concentric can only begin once the limb is back in the start region: past the middle of the
// range (the standard's; before rep 1 sets it, the locked rep's own). Each concentric's rep is given once:
// a second completion of the same cycle is refused, and logged. Every state change and every decision
// (counted, short, unclear, ignored, refused) is kept with its time and reason, for the diagnostics.
export const LIFECYCLE_STATES = ['ready', 'concentric', 'complete', 'hold', 'eccentric'];
export function createLifecycle({ keep = 300 } = {}) {
  let state = 'ready', cycle = 0, why = '';
  const emitted = new Set(), transitions = [], decisions = [];
  const remember = (list, x) => { list.push(x); if (list.length > keep) list.shift(); };
  const go = (t, to, reason) => { if (state !== to) { remember(transitions, { t, from: state, to, why: reason, cycle }); state = to; } };
  const decide = (t, kind, reason, rep = null) => { why = reason; remember(decisions, { t, cycle, kind, reason, ...(rep ? { n: rep.n, result: rep.result } : {}) }); };
  return {
    get state() { return state; },
    get cycle() { return cycle; },
    get why() { return why; },
    /** Has this concentric's rep been given? */
    get emitted() { return emitted.has(cycle); },
    go, decide,
    /** A concentric begins: a new cycle. */
    begin(t, reason) { cycle += 1; go(t, 'concentric', reason); return cycle; },
    /** This cycle's rep event, once. A second completion of the same cycle is refused (null) and logged. */
    give(t, ev, reason) {
      if (!ev || !ev.rep) return ev;
      if (emitted.has(cycle)) { decide(t, 'refused', 'this concentric already gave its rep (a second completion)'); return null; }
      emitted.add(cycle); ev.rep.cycle = cycle; decide(t, ev.rep.result, reason, ev.rep);
      return ev;
    },
    log() { return { transitions: transitions.slice(), decisions: decisions.slice() }; },
  };
}
const rnd = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : v);

/**
 * Rep counter for a flexion movement (angle falls during the lift).
 *   const rc = createRepCounter(); rc.push(t, angle, confident) → event|null
 * Events: { type: 'standard', standard } then { type: 'rep', rep } per rep.
 * Lifecycle (above): a rep is given once per concentric, the counter then stays locked through the hold and
 *   the eccentric, and rearms only back in the start region (rearmShare of the range from the finish).
 * A concentric is complete when it turns back (by the hysteresis) or is held still at its furthest point
 *   for holdSecs (a set that ends at the top: every eccentric-first lift's last rep; a long hold before
 *   lowering). A rep given while held part way (a sticking point) that goes on after all is the same rep:
 *   it follows the lift and is judged again ({ type: 'rejudge', rep } if its result changes; rep 1's
 *   standard goes with it).
 * early: true — once the standard exists, a rep is given the moment it reaches the standard's
 *   Finish (no waiting for the weight to come back down, or for the next rep when you rest at
 *   the finish, as on dips). Its top keeps deepening until it turns, then { type: 'settled', rep }
 *   (the same rep object, top final: measure its speed now). Reps that never reach the Finish
 *   are short, and are given when they turn, as usual.
 * restandard (default on): rep 1 can be the odd one out (a jump into the first pull-up, a movement
 *   while getting set, a model glitch), and then every honest rep after it is "short". When the last
 *   two reps were short the same way and agree with each other, and most reps since rep 1 were short
 *   that way, the standard is learnt again from those two and the short reps are judged again (never
 *   a counted rep made short). Once per set. The rep event that does it carries
 *   restandard: { standard, changed: [rep numbers now counted] }.
 *   Also once per set: rep 1 much smaller than the two reps after it (a movement while getting set,
 *   taken as rep 1, so every rep since easily passed it): the standard is learnt from those two and
 *   every rep judged again (rep 1 is then usually short). `changed` lists the reps whose result changed.
 * Judged only by what was seen: a rep the camera lost near its top (or whose start it never saw) is
 *   unclear only if what was seen falls short of the standard; one seen reaching both ends counts.
 *   That goes for reps before the standard too (a rep the camera partly lost can't set it): once rep 1
 *   sets it, each earlier unclear rep whose seen part already reached both of its ends counts (what was
 *   hidden could only have made it bigger; one over twice rep 1's size stays unclear). The standard
 *   event then carries rejudged: [rep numbers].
 * Every rep carries liftT: when it left the start (the value passed the turn threshold), and cycle: its
 *   concentric's number (unique in the set).
 */
export function createRepCounter(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  let standard = null;
  let reps = [];
  // Turning-point tracking. dir 'extend' = angle rising (lowering the weight).
  let dir = 'extend', peak = null, peakT = 0, trough = null, troughT = 0;
  let repFrames = 0, repLow = 0, lastConfT = null, gap = 0, started = false, lastT = -Infinity;
  let given = null; // this lift's rep, already given (at the Finish line, or held at its top) before it turned
  let restandardised = false;
  // liftT: when this lift left the start. startHidden: the start was found again after the camera lost
  // the limb (it may have been further out than seen); repStartHidden: that, for the lift under way.
  let liftT = 0, liftFromT = 0, startHidden = false, repStartHidden = false;
  // fresh: the reading was only just found (first of the set, or again after a long loss), and nothing
  // has yet shown the limb at its start.
  let fresh = null; // { t: when found, at: the reading then, hist: the readings since, back to startHoldSecs ago }
  // Stretches of this lift the camera lost the limb for (over 0.12 s): [value before, value after].
  let gaps = [], lastConfV = NaN;
  // The lifecycle. lock: after a rep, through its hold and eccentric, until back in the start region.
  // still: the lift's readings over the last holdSecs (held at its furthest point: complete).
  const lc = createLifecycle();
  let lock = null, still = [];
  // After a judged rep: was rep 1 the odd one out? (see `restandard` above)
  function review(ev) {
    if (restandardised || o.restandard === false || !standard || !ev || !ev.rep) return ev;
    const after = reps.filter((r) => !r.isStandard && r.result !== 'unclear');
    if (after.length < 2) return ev;
    const [a, b] = after.slice(-2);
    // Rep 1 under half the size of both reps since, which agree with each other: it was a movement
    // while getting set. Learn the standard from those two; rep 1 is judged against it (short reps since
    // are judged again too, but a counted rep is never made short).
    const first = [...reps].reverse().find((r) => r.isStandard), range = (r) => r.bottom - r.top;
    if (first && range(a) >= 2 * range(first) && range(b) >= 2 * range(first)) {
      const cand = { start: Math.min(a.bottom, b.bottom), finish: Math.max(a.top, b.top) };
      const ct = Math.max(o.tolFloor, o.tolPct * (cand.start - cand.finish));
      if (Math.abs(a.bottom - b.bottom) <= ct && Math.abs(a.top - b.top) <= ct) {
        standard = cand; restandardised = true; first.isStandard = false;
        const changed = [];
        for (const r of reps) {
          if (r.result === 'unclear' || (r.result === 'counted' && r !== first)) continue;
          const was = r.result; Object.assign(r, judge(r.bottom, r.top)); if (r.result !== was) changed.push(r.n);
        }
        return { ...ev, restandard: { standard: { ...standard, tol: tol() }, changed } };
      }
    }
    for (const flag of ['shortStart', 'shortFinish']) {
      if (!(a.result === 'short' && b.result === 'short' && a[flag] && b[flag])) continue;
      if (after.filter((r) => r.result === 'short' && r[flag]).length * 2 <= after.length) continue;
      if (Math.abs(a.bottom - b.bottom) > tol() || Math.abs(a.top - b.top) > tol()) continue;
      standard = { start: Math.min(a.bottom, b.bottom), finish: Math.max(a.top, b.top) };
      restandardised = true;
      const changed = [];
      for (const r of after) if (r.result === 'short') { Object.assign(r, judge(r.bottom, r.top, false)); if (r.result === 'counted') changed.push(r.n); }
      return { ...ev, restandard: { standard: { ...standard, tol: tol() }, changed } };
    }
    // Rep 1 went further at one end than every rep since (two or more, agreeing with each other within
    // the tolerance, one or more of them short of it there): rep 1 was the odd one out at that end (a
    // deeper first curl than the camera will see again). That end of the standard moves to the middle of
    // the reps since, and the short reps are judged again (a counted rep is never made short).
    // Every rep since, unclear ones too: what the camera saw of one is how far it went at least, so one
    // seen getting as far as rep 1 shows rep 1's reach wasn't odd (else a part-rep and one other rep,
    // with the deep rep between them unclear, would pull the standard to the part-rep).
    if (first) {
      const later = reps.slice(reps.indexOf(first) + 1), since = later.filter((r) => r.result !== 'unclear');
      for (const [flag, key, further] of [['shortFinish', 'top', (r) => r.top > first.top + tol() / 2], ['shortStart', 'bottom', (r) => r.bottom < first.bottom - tol() / 2]]) {
        if (since.length < 2 || !since.some((r) => r[flag]) || !later.every(further)) continue;
        const xs = since.map((r) => r[key]).sort((p, q) => p - q);
        if (xs[xs.length - 1] - xs[0] > tol()) continue;
        const mid = xs.length % 2 ? xs[xs.length >> 1] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
        standard = key === 'top' ? { ...standard, finish: mid } : { ...standard, start: mid };
        restandardised = true;
        const changed = [];
        for (const r of since) if (r.result === 'short') { Object.assign(r, judge(r.bottom, r.top, false)); if (r.result === 'counted') changed.push(r.n); }
        return { ...ev, restandard: { standard: { ...standard, tol: tol() }, changed } };
      }
    }
    return ev;
  }

  const H = () => (standard ? Math.max(o.hysteresis * 0.75, o.hysteresisPct * (standard.start - standard.finish)) : o.hysteresis);
  const tol = () => (standard ? Math.max(o.tolFloor, o.tolPct * (standard.start - standard.finish)) : o.tolFloor);

  // hiddenTop: the camera lost the limb for a while during the lift (its real top may not have been
  // seen); hiddenStart: the start was found again after a gap. Short only by what was seen.
  function judge(bottom, top, hiddenTop = false, hiddenStart = false) {
    const shortStart = bottom < standard.start - tol();
    const shortFinish = top > standard.finish + tol();
    if ((shortFinish && hiddenTop) || (shortStart && hiddenStart)) return { result: 'unclear', shortStart: false, shortFinish: false };
    return { result: shortStart || shortFinish ? 'short' : 'counted', shortStart, shortFinish };
  }
  const unclearNow = () => repFrames > 0 && (repLow / repFrames > o.unclearShare || gap > o.maxGap);
  // The start region: the limb is back past this (the middle of the standard's range; before rep 1 sets it,
  // of the locked rep's own range). The counter rearms there, never before.
  function rearmLine() {
    if (standard) return standard.finish + o.rearmShare * (standard.start - standard.finish);
    const r = lock && lock.rep;
    return r ? r.top + o.rearmShare * (r.bottom - r.top) : -Infinity;
  }
  const startFresh = (t, angle) => ({ t, at: angle, hist: [{ t, v: angle }] });

  // The lift from `peak` to `trough` is over (it turned back, or is held at its furthest point): its rep
  // event and why, or only why it isn't a rep (too small: a twitch).
  function finishLift(how) {
    const bottom = peak, top = trough, startT = peakT;
    // Its real top may have been missed if much of the lift went unseen, or the deepest point seen sits at
    // the edge of a stretch the camera lost the limb for (it may have gone further in there).
    const unclear = unclearNow();
    const topHidden = unclear || gaps.some(([a, b]) => Math.min(a, b) <= top + H() / 2);
    if (bottom - top < o.minRange) return { why: `${how}: moved ${rnd(bottom - top)}, under the smallest rep (${o.minRange}): not a rep` };
    if (troughT - liftFromT < o.minLiftSecs) return { why: `${how}: lifted in ${Math.round(1000 * (troughT - liftFromT))} ms — faster than any limb (a glitch of the model): not a rep` };
    if (standard && bottom - top < o.twitchPct * (standard.start - standard.finish)) return { why: `${how}: ${Math.round((100 * (bottom - top)) / (standard.start - standard.finish))}% of the standard range: not a rep` };
    if (!standard) {
      // Rep 1 sets the standard: only from a rep seen whole.
      if (unclear || repStartHidden) {
        const rep = { n: reps.length + 1, bottom, top, startT, liftT, topT: troughT, result: 'unclear', shortStart: false, shortFinish: false, isStandard: false };
        reps.push(rep);
        return { ev: { type: 'rep', rep }, why: `${how}: unclear (${repStartHidden ? 'its start was not seen' : 'the camera lost the limb'})` };
      }
      standard = { start: bottom, finish: top };
      const rep = { n: reps.length + 1, bottom, top, startT, liftT, topT: troughT, result: 'counted', shortStart: false, shortFinish: false, isStandard: true };
      // Reps before it the camera partly lost: judged now by what was seen of them. (Not one over twice
      // its size: next to a rep 1 that small, it says more about rep 1 than about itself, as in review().)
      const rejudged = [], span = standard.start - standard.finish;
      for (const r of reps) {
        const size = r.bottom - r.top;
        if (r.result === 'unclear' && size >= o.twitchPct * span && size < 2 * span && judge(r.bottom, r.top).result === 'counted') { r.result = 'counted'; rejudged.push(r.n); }
      }
      reps.push(rep);
      return { ev: { type: 'standard', standard: { ...standard, tol: tol() }, rep, ...(rejudged.length ? { rejudged } : {}) }, why: `${how}: rep 1, sets the standard` };
    }
    const rep = { n: reps.length + 1, bottom, top, startT, liftT, topT: troughT, ...judge(bottom, top, topHidden, repStartHidden), isStandard: false };
    reps.push(rep);
    const why = rep.result === 'short' ? `missed the ${[rep.shortStart && 'start', rep.shortFinish && 'finish'].filter(Boolean).join(' and the ')}` : rep.result;
    return { ev: review({ type: 'rep', rep }), why: `${how}: ${why}` };
  }
  // The rep is in: locked through its hold and eccentric until the limb is back in the start region.
  function lockOn(t, rep, why, found = false) {
    // found: the limb was only just found again after a long loss (its next start may be out of sight).
    lock = { rep, top: trough, high: trough, found };
    dir = 'extend';
    lc.go(t, 'hold', why);
  }

  function push(t, angle, confident = true) {
    if (!Number.isFinite(t) || t <= lastT) return null;
    lastT = t;
    if (!started) { lastConfT = t; started = true; }
    if (dir === 'flex') { repFrames++; if (!confident || !Number.isFinite(angle)) repLow++; }
    if (!confident || !Number.isFinite(angle)) { gap = Math.max(gap, t - (lastConfT ?? t)); return null; }
    if (dir === 'flex') { gap = Math.max(gap, t - lastConfT); if (t - lastConfT > 0.12) gaps.push([lastConfV, angle]); }
    // Reacquiring after a long while unseen must not turn whatever happened meanwhile into a rep. (A
    // shorter loss is the same lift going on: seen at the start, then seen at the finish, it's a rep.)
    // Either way, the next rep's start wasn't seen (see startHidden).
    const found = lastConfT !== null && t - lastConfT > o.restartGap;
    if (found && dir === 'extend' && !lock) { peak = angle; peakT = t; startHidden = true; fresh = startFresh(t, angle); }
    const seenBefore = lastConfT; // the last moment the limb was seen before this reading
    lastConfT = t; lastConfV = angle;

    // The very first reading: what came before it wasn't seen, so it can't be taken as where the rep
    // started (found half way up a lift, that lift would set the standard at half its size). The start
    // counts as seen once the reading moves back towards it, or holds near it (the extend branch below).
    if (peak === null) { peak = angle; peakT = t; startHidden = true; fresh = startFresh(t, angle); return null; }

    if (lock) {
      if (found) lock.found = true;
      // Back in the start region: rearmed. The next rep's start is the furthest back it goes from here.
      if (angle >= rearmLine()) {
        // Found again during this rep's lowering (or only now): the next start may have been out of sight.
        const hidden = found || lock.found;
        lock = null; dir = 'extend'; peak = angle; peakT = t;
        startHidden = hidden; fresh = hidden ? startFresh(t, angle) : null;
        lc.go(t, 'ready', 'back in the start region: rearmed');
        return null;
      }
      if (angle > lock.high) lock.high = angle;
      // Back towards the finish before getting there (a squeeze, a sag and re-curl, shaking, a bounce of the
      // weight): this rep's own hold or lowering, never a rep.
      if (lock.high - angle >= H()) { lc.decide(t, 'ignored', 'moved back towards the finish before returning to the start region: the same rep'); lock.high = angle; }
      lc.go(t, angle <= lock.top + H() ? 'hold' : 'eccentric', angle <= lock.top + H() ? 'at the top' : 'lowering');
      return null;
    }

    if (dir === 'extend') {
      // Seen at (or past) the start: not hidden. (Not on the frame it was found again: that reading is
      // where the start was put, so it can't show the limb got there.) Just after a first or re-found
      // reading it takes the reading moving back past it by a whole hysteresis (as a turn does), or holding
      // still for startHoldSecs at the furthest back it has been: the filters hold their first value for a
      // few frames while a limb found mid-lift is already moving away, and that held value wobbles a little
      // with the camera's noise — neither is the limb seen at rest there. (Every lift starts from rest or a
      // turn, so a limb seen still at the furthest back it went was at its start; one found mid-lift is
      // already moving.) Stillness is judged on the last startHoldSecs only: a limb found still settling
      // back into its start, then resting there, was at its start. A rep 1 whose start stays hidden is
      // unclear, and counts once the standard is set if it did start at the start (rejudged, below).
      if (angle >= peak) {
        if (angle > peak) { peak = angle; peakT = t; }
        if (!found && (!fresh || angle > fresh.at + H())) { startHidden = false; fresh = null; }
      }
      if (fresh && !found) {
        const w = fresh.hist; w.push({ t, v: angle });
        while (w.length > 1 && t - w[1].t >= o.startHoldSecs - 1e-6) w.shift();
        if (t - w[0].t >= o.startHoldSecs - 1e-6) {
          let lo = Infinity, hi = -Infinity;
          for (const q of w) { lo = Math.min(lo, q.v); hi = Math.max(hi, q.v); }
          if (hi - lo <= o.startHoldShare * H() && peak - lo <= o.startHoldShare * H()) { startHidden = false; fresh = null; }
        }
      }
      if (angle < peak - H()) {
        // Left the stretch: a lift (a concentric) has begun. The rep's Start is `peak`.
        dir = 'flex'; trough = angle; troughT = t; repFrames = 1; repLow = 0; gap = 0; liftT = t; repStartHidden = startHidden; gaps = [];
        // The lift's time is counted from the last moment the limb was seen at the start: a lift the camera
        // missed part of (seen at the start, found again at the top) is not "faster than any limb".
        liftFromT = seenBefore ?? t;
        still = [{ t, v: angle }];
        lc.begin(t, `left the start by ${rnd(peak - angle)}`);
      }
      return null;
    }

    // dir === 'flex' (lifting: the concentric)
    still.push({ t, v: angle });
    while (still.length > 1 && t - still[1].t >= o.holdSecs - 1e-6) still.shift();
    if (angle < trough) {
      trough = angle; troughT = t;
      if (given) {
        given.top = trough; given.topT = troughT;
        // Given while held part way, and the lift went on after all (a sticking point): the same rep, followed
        // to its real top and judged again (rep 1: its standard's finish goes with it).
        if (given.byHold && given.result !== 'unclear') {
          if (given.isStandard) standard.finish = Math.min(standard.finish, trough);
          else {
            const was = given.result;
            Object.assign(given, judge(given.bottom, given.top, false, repStartHidden));
            if (given.result !== was) { lc.decide(t, given.result, 'the lift went on after a stop: the same rep, judged again', given); return { type: 'rejudge', rep: given }; }
          }
        }
        return null;
      }
      // Reached the standard's Finish: the rep is done as far as judging goes. Give it now.
      if (o.early && standard && trough <= standard.finish + tol() && peak - trough >= o.minRange && troughT - liftFromT >= o.minLiftSecs) {
        given = { n: reps.length + 1, bottom: peak, top: trough, startT: peakT, liftT, topT: troughT, ...judge(peak, trough, false, repStartHidden), isStandard: false };
        reps.push(given);
        lc.go(t, 'complete', "reached the standard's finish");
        const out = lc.give(t, review({ type: 'rep', rep: given }), "reached the standard's finish");
        lc.go(t, 'hold', 'the rep is in: locked at its finish');
        return out;
      }
      return null;
    }
    if (angle > trough + H()) {
      // Turned back: the concentric is over. A rep already given only settles (its top is final now).
      if (given) { const rep = given; given = null; lockOn(t, rep, 'turned back: its top is final', found); return { type: 'settled', rep }; }
      const done = finishLift('turned back');
      if (!done.ev) {
        // Too small to be a rep (a twitch): never counted, and the counter is still at its start.
        lc.decide(t, 'ignored', done.why);
        dir = 'extend'; peak = angle; peakT = t; startHidden = found; fresh = found ? startFresh(t, angle) : null;
        lc.go(t, 'ready', 'not a rep');
        return null;
      }
      lc.go(t, 'complete', 'turned back');
      lockOn(t, done.ev.rep, 'locked: hold and eccentric', found);
      return lc.give(t, done.ev, done.why);
    }
    // Held still at its furthest point for holdSecs: the concentric is over (a set that ends at the top, or a
    // hold before lowering). Its rep is given now; if the lift goes on after all, the same rep follows it.
    if (!given && o.holdSecs > 0 && t - still[0].t >= o.holdSecs - 1e-6) {
      let lo = Infinity, hi = -Infinity;
      for (const q of still) { lo = Math.min(lo, q.v); hi = Math.max(hi, q.v); }
      const band = o.holdShare * o.hysteresis;
      if (hi - trough <= band) {
        const done = finishLift(`held ${o.holdSecs} s`);
        if (done.ev) {
          given = done.ev.rep; given.byHold = true;
          lc.go(t, 'complete', 'held at its furthest point');
          const out = lc.give(t, done.ev, done.why);
          lc.go(t, 'hold', 'the rep is in: locked where it was held');
          return out;
        }
      }
    }
    return null;
  }

  return {
    push,
    // A change of person or position breaks the curve. Previously issued
    // reps and the range learned from them still belong to this set.
    interrupt() {
      dir = 'extend'; peak = trough = given = lock = fresh = null;
      lastConfT = null; lastConfV = NaN; started = false; gap = 0; still = []; gaps = [];
      lc.go(lastT, 'ready', 'waiting for the lifter to return');
    },
    /** Forget the standard; the next full rep becomes the new one. */
    relock() { standard = null; restandardised = false; },
    /** Change a rep's result after the set (user correction). */
    override(n, result) { const r = reps.find((x) => x.n === n); if (r) r.result = result; return r; },
    get standard() { return standard ? { ...standard, tol: tol() } : null; },
    get reps() { return reps.slice(); },
    /**
     * Where the counter is, for diagnostics: dir 'extend' (at or going back to the start) or 'flex' (lifting),
     * the start and furthest-in reading of the lift under way, whether its start was seen, and the
     * hysteresis now (the movement that counts as a turn). Lifecycle: state (ready, concentric, complete,
     * hold, eccentric), cycle (this concentric's number), armed (a concentric can begin), locked (the
     * cycle's rep is in; waiting for the return), rearmAt (the reading that rearms it), emitted (this
     * cycle's rep was given) and why (the last decision).
     */
    get phase() {
      return {
        dir, peak, trough: dir === 'flex' ? trough : null, startSeen: !(dir === 'flex' ? repStartHidden : startHidden), fresh: !!fresh, H: H(),
        state: lc.state, cycle: lc.cycle, armed: !lock && dir === 'extend', locked: !!lock || !!given, rearmAt: lock ? rearmLine() : null,
        emitted: lc.emitted, why: lc.why,
      };
    },
    /** Every lifecycle transition and decision so far (the last 300 of each): { t, from, to, why, cycle } / { t, cycle, kind, reason }. */
    get log() { return lc.log(); },
    summary() {
      return {
        counted: reps.filter((r) => r.result === 'counted').length,
        short: reps.filter((r) => r.result === 'short').length,
        unclear: reps.filter((r) => r.result === 'unclear').length,
      };
    },
  };
}

/**
 * Rep counter for lifts that start at the top, go down and come back up
 * (squat, bench), or hang and come back down (pull-ups: the value is the
 * nose's height below the bar, so it also falls during the lift).
 * The value is a height: high at lockout, low at depth.
 * A rep is judged when you are back up, not at the bottom: it counts the
 * moment you return to the locked-out height, or it is judged short if you
 * turn back down before getting there after getting at least rearmShare of
 * the way up (less is a bounce at the bottom: still the same rep).
 *   const rc = createReturnCounter(HEIGHT_DEFAULTS); rc.push(t, height, confident)
 * Same events, API and rep shape as createRepCounter, with Start = lockout
 * and Finish = depth: rep.bottom is the lockout reached at the end of the
 * rep, rep.top the depth; shortStart = missed lockout, shortFinish = missed
 * depth. Every rep carries its cycle (createLifecycle): one rep per cycle.
 * Options for pull-ups (off unless set):
 *   swayTol    — push(t, value, confident, sway) with sway a number or an
 *                array (e.g. hip position in torso lengths). Rep 1 records how
 *                far it swayed (largest min–max range of any component); a
 *                later rep swaying more than that + swayTol is short
 *                (rep.shortSwing).
 *   emitFinish — return { type: 'finish' } the moment a rep reaches the
 *                standard's Finish, before the rep is over.
 *   invert     — the lift comes first (deadlift: up from the floor and back
 *                down). The counter runs on the height upside down; every
 *                value it gives back (bottom, top, the standard) is the
 *                height itself. Start = the floor, Finish = lockout.
 *                Such a lift (concentricFirst, on by default with invert) is
 *                complete at its top — turned back down by the hysteresis, or
 *                held there for holdSecs — not back on the floor, and stays
 *                locked through the hold and the lowering until the bar is back
 *                past the middle of the range: a lockout held any length, a
 *                sag and re-lift, a fast lowering never make another rep.
 *                rep.bottom is then where the lift began.
 */
export function createReturnCounter(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const sg = o.invert ? -1 : 1;
  const cf = o.concentricFirst ?? !!o.invert;
  let standard = null;
  let reps = [];
  // 'top' = at lockout (tracking how high it gets), 'down' = descending
  // (tracking the deepest point), 'up' = coming back up; concentric first:
  // 'top' = on the floor, 'down' = the lift, 'locked' = its hold and lowering.
  let phase = 'top', peak = null, startTop = 0, trough = 0, troughT = 0, rise = 0;
  let repFrames = 0, repLow = 0, lastConfT = null, gap = 0, started = false, lastT = -Infinity;
  // A rep counts the moment it passes the lockout line; its recorded lockout
  // keeps rising to the real top until the next descent starts.
  let finishing = null;
  let swayLo = null, swayHi = null, ticked = false;
  const lc = createLifecycle();
  let lock = null, still = [];

  const H = () => (standard ? Math.max(o.hysteresis * 0.75, o.hysteresisPct * (standard.start - standard.finish)) : o.hysteresis);
  const tol = () => (standard ? Math.max(o.tolFloor, o.tolPct * (standard.start - standard.finish)) : o.tolFloor);

  let downT = 0; // when this descent (concentric first: this lift) began: the last moment seen before it
  function beginDescent(from, v, t, seenT = t) {
    phase = 'down'; startTop = from; trough = v; troughT = t; repFrames = 1; repLow = 0; gap = 0; finishing = null; downT = seenT;
    swayLo = null; swayHi = null; ticked = false; still = [{ t, v }];
    lc.begin(t, cf ? 'the lift began' : 'the descent began');
    if (!cf) lc.go(t, 'eccentric', 'going down');
  }
  function trackSway(sway) {
    if (sway == null) return;
    const xs = [].concat(sway);
    if (xs.some((x) => !Number.isFinite(x))) return;
    if (!swayLo) { swayLo = xs.slice(); swayHi = xs.slice(); return; }
    xs.forEach((x, i) => { if (x < swayLo[i]) swayLo[i] = x; if (x > swayHi[i]) swayHi[i] = x; });
  }
  const swayRange = () => (swayLo ? Math.max(...swayHi.map((h, i) => h - swayLo[i])) : null);
  const unclearNow = () => repFrames > 0 && (repLow / repFrames > o.unclearShare || gap > o.maxGap);

  // The rep is over: `lockout` is how high it came back. `turnedDown` means
  // it never reached the lockout and the next rep's descent has begun.
  function complete(lockout, t, v, turnedDown) {
    const unclear = unclearNow();
    const sway = swayRange();
    const base = { n: reps.length + 1, bottom: sg * lockout, top: sg * trough, topT: troughT, sway, shortSwing: false };
    let event;
    if (!standard) {
      if (unclear) {
        const rep = { ...base, result: 'unclear', shortStart: false, shortFinish: false, isStandard: false };
        reps.push(rep); event = { type: 'rep', rep };
      } else if (turnedDown) {
        // The first attempt did not return to its own start. It cannot lock
        // a standard that every subsequent full rep would be judged against.
        const rep = { ...base, result: 'short', shortStart: true, shortFinish: false, isStandard: false };
        reps.push(rep); event = { type: 'rep', rep };
      } else {
        standard = { start: startTop, finish: trough, sway };
        const rep = { ...base, result: 'counted', shortStart: false, shortFinish: false, isStandard: true };
        reps.push(rep); event = { type: 'standard', standard: outward(), rep };
      }
    } else {
      const shortStart = lockout < standard.start - tol();
      const shortFinish = trough > standard.finish + tol();
      const shortSwing = o.swayTol != null && standard.sway != null && sway != null && sway > standard.sway + o.swayTol;
      const result = unclear ? 'unclear' : shortStart || shortFinish || shortSwing ? 'short' : 'counted';
      const rep = { ...base, result, shortStart: unclear ? false : shortStart, shortFinish: unclear ? false : shortFinish, shortSwing: unclear ? false : shortSwing, isStandard: false };
      reps.push(rep); event = { type: 'rep', rep };
    }
    lc.go(t, 'complete', turnedDown ? 'sank back before the lockout' : 'back at the lockout');
    const out = lc.give(t, event, turnedDown ? 'turned back down before the lockout: short' : `back at the lockout: ${event.rep.result}`);
    if (turnedDown) beginDescent(lockout, v, t);
    else { phase = 'top'; peak = v; finishing = event.rep; lc.go(t, 'hold', 'at the lockout'); }
    return out;
  }

  // Concentric first: the lift reached its top (turned back down, or held there). The rep is judged now,
  // from where it began (startTop) to its top (trough), then locked until the bar is back down.
  function completeTop(t, how) {
    if (startTop - trough < o.minRange) return null; // a tug, not a rep (the caller goes back to the floor)
    if (troughT - downT < o.minLiftSecs) return null; // faster than any lift: a glitch of the model
    const unclear = unclearNow(), sway = swayRange();
    const base = { n: reps.length + 1, bottom: sg * startTop, top: sg * trough, topT: troughT, sway, shortSwing: false };
    let event;
    if (!standard) {
      if (unclear) { const rep = { ...base, result: 'unclear', shortStart: false, shortFinish: false, isStandard: false }; reps.push(rep); event = { type: 'rep', rep }; }
      else {
        standard = { start: startTop, finish: trough, sway };
        const rep = { ...base, result: 'counted', shortStart: false, shortFinish: false, isStandard: true };
        reps.push(rep); event = { type: 'standard', standard: outward(), rep };
      }
    } else {
      const shortStart = startTop < standard.start - tol();
      const shortFinish = trough > standard.finish + tol();
      const shortSwing = o.swayTol != null && standard.sway != null && sway != null && sway > standard.sway + o.swayTol;
      const result = unclear ? 'unclear' : shortStart || shortFinish || shortSwing ? 'short' : 'counted';
      const rep = { ...base, result, shortStart: unclear ? false : shortStart, shortFinish: unclear ? false : shortFinish, shortSwing: unclear ? false : shortSwing, isStandard: false };
      reps.push(rep); event = { type: 'rep', rep };
    }
    lock = { rep: event.rep, top: trough, bottom: startTop, high: trough };
    phase = 'locked';
    lc.go(t, 'complete', how);
    const out = lc.give(t, event, `${how}: ${event.rep.result}`);
    lc.go(t, 'hold', 'locked: hold and lowering');
    return out;
  }
  // Concentric first: back past the middle of the range (the standard's; before it, the locked rep's own).
  function rearmLine() {
    if (standard) return standard.finish + o.rearmShare * (standard.start - standard.finish);
    return lock ? lock.top + o.rearmShare * (lock.bottom - lock.top) : -Infinity;
  }

  const outward = () => ({ ...standard, start: sg * standard.start, finish: sg * standard.finish, tol: tol() });

  function push(t, raw, confident = true, sway = null) {
    if (!Number.isFinite(t) || t <= lastT) return null;
    lastT = t;
    const value = sg * raw;
    const good = confident && Number.isFinite(value);
    if (!started) { lastConfT = t; started = true; }
    const inRep = phase === 'down' || phase === 'up';
    if (inRep) { repFrames++; if (!good) repLow++; }
    if (!good) { if (inRep) gap = Math.max(gap, t - (lastConfT ?? t)); return null; }
    if (inRep) { gap = Math.max(gap, t - lastConfT); trackSway(sway); }
    if (phase === 'top' && lastConfT !== null && t - lastConfT > o.maxGap) { peak = value; finishing = null; }
    const seenBefore = lastConfT;
    lastConfT = t;

    if (peak === null) { peak = value; return null; }

    if (phase === 'locked') {
      // Concentric first, the rep is in: its hold (the top may still rise a little) and its lowering, until
      // the bar is back past the middle of the range. Nothing here starts a rep.
      if (value >= rearmLine()) {
        lock = null; phase = 'top'; peak = value;
        lc.go(t, 'ready', 'back in the start region: rearmed');
        return null;
      }
      if (value < lock.top && value <= lock.high) { lock.top = value; lock.rep.top = sg * value; lock.rep.topT = t; }
      if (value > lock.high) lock.high = value;
      if (lock.high - value >= H()) { lc.decide(t, 'ignored', 'lifted again before the bar was back down: the same rep'); lock.high = value; }
      lc.go(t, value <= lock.top + H() ? 'hold' : 'eccentric', value <= lock.top + H() ? 'at the top' : 'lowering');
      return null;
    }

    if (phase === 'top') {
      if (value > peak) { peak = value; if (finishing && peak > sg * finishing.bottom) finishing.bottom = sg * peak; }
      else if (value < peak - H()) beginDescent(peak, value, t, seenBefore ?? t);
      return null;
    }

    if (phase === 'down') {
      if (cf) {
        still.push({ t, v: value });
        while (still.length > 1 && t - still[1].t >= o.holdSecs - 1e-6) still.shift();
      }
      if (value < trough) {
        trough = value; troughT = t;
        if (o.emitFinish && standard && !ticked && value <= standard.finish + tol()) { ticked = true; return { type: 'finish', t }; }
        return null;
      }
      if (cf) {
        // Concentric first: the lift is over when it turns back down, or is held at its top.
        let how = null;
        if (value > trough + H()) how = 'turned back down';
        else if (o.holdSecs > 0 && t - still[0].t >= o.holdSecs - 1e-6) {
          let lo = Infinity, hi = -Infinity;
          for (const q of still) { lo = Math.min(lo, q.v); hi = Math.max(hi, q.v); }
          if (hi - trough <= o.holdShare * o.hysteresis) how = `held ${o.holdSecs} s at the top`;
        }
        if (!how) return null;
        const ev = completeTop(t, how);
        if (ev === null && !lock) {
          if (how === 'turned back down') {
            lc.decide(t, 'ignored', startTop - trough < o.minRange ? `${how}: moved ${Math.round(startTop - trough)}, under the smallest rep (${o.minRange})` : `${how}: lifted in ${Math.round(1000 * (troughT - downT))} ms — a glitch of the model: not a rep`);
            phase = 'top'; peak = Math.max(value, startTop); lc.go(t, 'ready', 'not a rep');
          }
          return null;
        }
        return ev;
      }
      if (value <= trough + H()) return null;
      if (startTop - trough < o.minRange) { lc.decide(t, 'ignored', `a dip of ${Math.round(startTop - trough)}, under the smallest rep (${o.minRange})`); phase = 'top'; peak = value; lc.go(t, 'ready', 'not a rep'); return null; } // a dip, not a rep
      phase = 'up'; rise = value;
      lc.go(t, 'concentric', 'coming back up');
      return null;
    }

    // phase === 'up'
    if (value > rise) rise = value;
    const lockedOut = standard
      ? value >= standard.start - tol()
      : value >= startTop - Math.max(o.tolFloor, o.tolPct * (startTop - trough)); // rep 1: back where it began
    if (lockedOut) {
      // From the bottom back to the lockout faster than any body moves: the model put the body somewhere for a
      // frame or two (a glitch), not a rep. Back at the top as if nothing happened.
      if (t - troughT < o.minLiftSecs) { lc.decide(t, 'ignored', `back up in ${Math.round(1000 * (t - troughT))} ms — a glitch of the model: not a rep`); phase = 'top'; peak = Math.max(value, startTop); lc.go(t, 'ready', 'not a rep'); return null; }
      return complete(value, t, value, false);
    }
    if (value < rise - H()) {
      // Sank back before the lockout. Only an attempt that got rearmShare of the way up is a rep of its own (a
      // failed one: short); less is a bounce or a stall at the bottom, and the rep under way goes on.
      const span = standard ? standard.start - standard.finish : startTop - trough;
      if (rise - trough < o.rearmShare * span) {
        lc.decide(t, 'ignored', 'a bounce at the bottom: the same rep goes on');
        phase = 'down'; if (value < trough) { trough = value; troughT = t; }
        lc.go(t, 'eccentric', 'back down');
        return null;
      }
      return complete(rise, t, value, true);
    }
    return null;
  }

  return {
    push,
    interrupt() {
      phase = 'top'; peak = lock = finishing = lastConfT = null;
      started = false; gap = 0; still = [];
      lc.go(lastT, 'ready', 'waiting for the lifter to return');
    },
    relock() { standard = null; },
    override(n, result) { const r = reps.find((x) => x.n === n); if (r) r.result = result; return r; },
    get standard() { return standard ? outward() : null; },
    /** Take a rep back out (it wasn't one: the bar never moved). The next rep sets the standard if this did. */
    discard(n) {
      const i = reps.findIndex((x) => x.n === n);
      if (i < 0) return null;
      const [r] = reps.splice(i, 1);
      reps.forEach((x, k) => { x.n = k + 1; });
      if (r.isStandard) standard = null;
      if (finishing === r) finishing = null;
      lc.decide(lastT, 'discarded', 'taken back out: the bar never moved');
      return r;
    },
    get reps() { return reps.slice(); },
    /** Where the counter is, for diagnostics (as createRepCounter's phase; dir is this counter's phase). */
    get phase() {
      return {
        dir: phase, peak: phase === 'top' ? peak : startTop, trough: phase === 'down' || phase === 'up' || phase === 'locked' ? trough : null, startSeen: true, fresh: false, H: H(),
        state: lc.state, cycle: lc.cycle, armed: phase === 'top', locked: phase === 'locked', rearmAt: phase === 'locked' ? sg * rearmLine() : null,
        emitted: lc.emitted, why: lc.why,
      };
    },
    get log() { return lc.log(); },
    summary() {
      return {
        counted: reps.filter((r) => r.result === 'counted').length,
        short: reps.filter((r) => r.result === 'short').length,
        unclear: reps.filter((r) => r.result === 'unclear').length,
      };
    },
  };
}

/**
 * Pick the lifter among detected people. Once locked, stay on the person
 * whose shoulders are nearest the previous position (so someone walking
 * past can't steal the track); before that, take the largest person.
 * poses: arrays of landmarks {x,y,visibility} in 0–1 image coordinates.
 */
export function pickPerson(poses, prevCenter, maxJump = 0.25) {
  if (!poses || !poses.length) return -1;
  const center = (p) => ({ x: (p[11].x + p[12].x) / 2, y: (p[11].y + p[12].y) / 2 });
  if (prevCenter) {
    let best = -1, bestD = Infinity;
    poses.forEach((p, i) => { const c = center(p); const d = Math.hypot(c.x - prevCenter.x, c.y - prevCenter.y); if (d < bestD) { bestD = d; best = i; } });
    return bestD <= maxJump ? best : -1;
  }
  let best = -1, bestSize = -1;
  poses.forEach((p, i) => {
    const size = Math.hypot(p[11].x - p[23].x, p[11].y - p[23].y) + Math.hypot(p[12].x - p[24].x, p[12].y - p[24].y);
    if (size > bestSize) { bestSize = size; best = i; }
  });
  return best;
}

// Shoulder, elbow, wrist landmark indices (MediaPipe Pose), person's own sides.
export const ARMS = { left: [11, 13, 15], right: [12, 14, 16] };

/** Mean visibility of an arm's three joints. */
export function armVisibility(pose, side) {
  return ARMS[side].reduce((s, i) => s + (pose[i].visibility ?? 0), 0) / 3;
}

// ── Height measures for squat and bench ─────────────────────────────────
// Squat: hip height above the feet. Bench: wrist (bar) height above the
// shoulders. Measured straight up the image and divided by a body length
// that is locked while you hold still before rep 1, so the reading is the
// same filmed from the side, front, back or at an angle. Nothing is scaled
// by a limb that foreshortens mid-rep, and the reference (feet, shoulders)
// doesn't move during the lift, so the Start / Finish lines stay put
// instead of riding along with the body.
//
// Squat values are % of standing hip height: ~100 standing, ~50 at parallel.
// Bench values are 100 + bar height above the shoulders in % of the body
// length (shoulder width, or torso length when filmed side-on).
// Deadlift values are the hands' height above the feet in % of leg length
// (thigh + shin, the same in any posture): ~25–35 with the bar on the floor,
// ~85–95 at lockout. The set-up is bent over the bar, so nothing is measured
// standing.

export const HEIGHT_LIFTS = {
  squat: { point: [23, 24], ref: [27, 28], offset: 0 },
  bench: { point: [15, 16], ref: [11, 12], offset: 100 },
  deadlift: { point: [15, 16], ref: [27, 28], offset: 0 },
};

const LEGS = [[23, 25, 27], [24, 26, 28]];
const STRAIGHT_KNEE = 150; // degrees; legs straighter than this count as standing

/** Mean pixel position of the landmarks in `idx` that are visible, or null. */
export function midpoint(pose, idx, vw, vh, minVis = 0.55) {
  let x = 0, y = 0, n = 0;
  for (const i of idx) {
    const p = pose[i];
    if (p && (p.visibility ?? 0) >= minVis) { x += p.x * vw; y += p.y * vh; n++; }
  }
  return n ? { x: x / n, y: y / n, n } : null;
}

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Height tracker for 'squat', 'bench' or 'deadlift'.
 *   calibrate(pose, vw, vh) → { ok, why }  (call on steady frames before rep 1)
 *   lock() → true once enough frames were collected
 *   measure(pose, vw, vh)  → { ok, value, point }
 *   lineY(value)           → image y (pixels) of a height, for drawing
 * `why` names what's missing: 'feet', 'hips', 'stand', 'shoulders', 'hands'.
 */
export function createHeightTracker(kind, { minVis = 0.55, refFollow = 0.05, minFrames = 5 } = {}) {
  const spec = HEIGHT_LIFTS[kind];
  if (!spec) throw new Error(`Unknown lift: ${kind}`);
  let lens = [], refs = [], vals = [], scale = 0, refY = null, calValue = NaN;
  // For bar velocity: standing shoulder height (squat; the bar sits on the
  // shoulders) and straight-arm lengths seen so far (bench).
  let shoulders = [], standShoulderPx = 0, armLens = [];
  const mid = (pose, idx, vw, vh) => midpoint(pose, idx, vw, vh, minVis);

  function bodyLength(pose, vw, vh) {
    if (kind === 'deadlift') {
      const feet = mid(pose, spec.ref, vw, vh);
      if (!feet) return { why: 'feet' };
      const px = (i) => ({ x: pose[i].x * vw, y: pose[i].y * vh });
      const legs = LEGS.filter((l) => l.every((i) => (pose[i].visibility ?? 0) >= minVis))
        .map(([h, k, a]) => Math.hypot(px(h).x - px(k).x, px(h).y - px(k).y) + Math.hypot(px(k).x - px(a).x, px(k).y - px(a).y));
      if (!legs.length) return { why: 'hips' };
      if (!mid(pose, spec.point, vw, vh)) return { why: 'hands' };
      return { len: Math.max(...legs), ref: feet.y };
    }
    if (kind === 'squat') {
      const hip = mid(pose, spec.point, vw, vh), feet = mid(pose, spec.ref, vw, vh);
      if (!feet) return { why: 'feet' };
      if (!hip) return { why: 'hips' };
      const knees = LEGS.filter((l) => l.every((i) => (pose[i].visibility ?? 0) >= minVis))
        .map(([h, k, a]) => jointAngle({ x: pose[h].x * vw, y: pose[h].y * vh }, { x: pose[k].x * vw, y: pose[k].y * vh }, { x: pose[a].x * vw, y: pose[a].y * vh }));
      if (knees.length && Math.max(...knees) < STRAIGHT_KNEE) return { why: 'stand' };
      const len = feet.y - hip.y;
      const sh = mid(pose, [11, 12], vw, vh);
      return len > 0 ? { len, ref: feet.y, shoulder: sh ? feet.y - sh.y : null } : { why: 'stand' };
    }
    const sh = mid(pose, spec.ref, vw, vh);
    if (!sh) return { why: 'shoulders' };
    if (!mid(pose, spec.point, vw, vh)) return { why: 'hands' };
    const px = (i) => ({ x: pose[i].x * vw, y: pose[i].y * vh });
    const seen = (i) => (pose[i].visibility ?? 0) >= minVis;
    let len = 0;
    if (seen(11) && seen(12)) len = Math.max(len, Math.hypot(px(11).x - px(12).x, px(11).y - px(12).y));
    const hips = mid(pose, [23, 24], vw, vh);
    if (hips) len = Math.max(len, Math.hypot(hips.x - sh.x, hips.y - sh.y));
    return len > 0 ? { len, ref: sh.y } : { why: 'shoulders' };
  }

  const toValue = (y) => spec.offset + ((refY - y) / scale) * 100;

  return {
    calibrate(pose, vw, vh) {
      const b = bodyLength(pose, vw, vh);
      if (!b.len) return { ok: false, why: b.why };
      lens.push(b.len); refs.push(b.ref);
      if (b.shoulder > 0) shoulders.push(b.shoulder);
      const p = mid(pose, spec.point, vw, vh);
      if (p) vals.push({ y: p.y, ref: b.ref, len: b.len });
      return { ok: true };
    },
    lock() {
      if (lens.length < minFrames) return false;
      scale = median(lens); refY = median(refs);
      standShoulderPx = shoulders.length ? median(shoulders) : 0;
      calValue = vals.length ? median(vals.map((v) => spec.offset + ((v.ref - v.y) / v.len) * 100)) : NaN;
      return true;
    },
    measure(pose, vw, vh) {
      if (!scale) return { ok: false, value: NaN, point: null };
      const r = mid(pose, spec.ref, vw, vh);
      if (r) refY += refFollow * (r.y - refY); // follows the feet / shoulders slowly, never the moving body
      const point = mid(pose, spec.point, vw, vh);
      // Bar height in body units: shoulders above the feet (squat), hands
      // above the shoulders (bench), hands above the feet (deadlift).
      let bar = NaN;
      if (kind === 'squat') { const sh = mid(pose, [11, 12], vw, vh); if (sh) bar = (refY - sh.y) / scale; }
      else if (kind === 'deadlift') { if (point) bar = (refY - point.y) / scale; }
      else if (point) {
        bar = (refY - point.y) / scale;
        for (const [a, b] of [[11, 15], [12, 16]]) {
          if ((pose[a].visibility ?? 0) >= minVis && (pose[b].visibility ?? 0) >= minVis) {
            armLens.push(Math.hypot((pose[a].x - pose[b].x) * vw, (pose[a].y - pose[b].y) * vh));
            if (armLens.length > 3000) armLens.shift();
          }
        }
      }
      if (!point) return { ok: false, value: NaN, point: null, bar };
      return { ok: true, value: toValue(point.y), point, bar };
    },
    lineY(value) { return refY - ((value - spec.offset) * scale) / 100; },
    reset() { lens = []; refs = []; vals = []; scale = 0; refY = null; calValue = NaN; shoulders = []; standShoulderPx = 0; armLens = []; },
    get locked() { return scale > 0; },
    /** Pixels per body unit (locked before rep 1): leg length for the deadlift. */
    get scale() { return scale; },
    /** Squat: standing shoulder height above the feet, in pixels. */
    get standShoulderPx() { return standShoulderPx; },
    /** Bench: straight-arm length in pixels (90th percentile of what's been seen; arms are straight at every lockout). */
    get armPx() {
      if (armLens.length < 10) return 0;
      const s = armLens.slice().sort((a, b) => a - b);
      return s[Math.round(0.9 * (s.length - 1))];
    },
    /** The height held during calibration (standing / lockout). */
    get calValue() { return calValue; },
  };
}

// ── Getting set up is never rep 1 ───────────────────────────────────────
/**
 * Waits until the lifter holds still: every value stays within its band for
 * `secs` in a row. Until then nothing reaches the rep counter, so jumping to
 * the bar, picking up the dumbbell, unracking or walking out can't become
 * rep 1. A missing (non-finite) value starts the wait again.
 *   const g = createStillGate({ secs: 1, bands: [5] }); g.push(t, [value, ...]) → true once still
 */
export function createStillGate({ secs = 1, bands = [5] } = {}) {
  let win = [];
  return {
    push(t, values) {
      const vs = [].concat(values);
      if (!vs.length || vs.some((v) => !Number.isFinite(v))) { win = []; return false; }
      win.push({ t, vs });
      // Keep the longest recent run in which every value stayed in its band.
      const inBand = () => vs.every((_, i) => {
        const xs = win.map((w) => w.vs[i]).filter((x) => x !== undefined);
        return Math.max(...xs) - Math.min(...xs) <= (bands[i] ?? bands[0]);
      });
      while (win.length > 1 && !inBand()) win.shift();
      return t - win[0].t >= secs;
    },
    reset() { win = []; },
  };
}

// ── Pull-ups: the bar is fixed, the body moves ──────────────────────────
// Camera front-on, both arms visible. The bar is where the hands are: once
// both wrists hold still near the top of the picture for `lockSecs`, a bar
// line is locked at their average height, and the upper-arm and torso
// lengths are measured over that same moment (medians, so heavily smoothed).
// None of it changes until the hands move well past the model's jitter (with the head down in the hang),
// so lines drawn from it stay perfectly still while the body moves.
//   height = (nose y − bar y) / upper-arm length × 100
// About +110 in a dead hang, below 0 once the nose is over the bar: it falls
// as you pull, like the other lifts. Left and right arms are averaged.
// Swing is measured on the hips in torso lengths: sideways drift from under
// the bar, and how much the torso shortens on camera (front-on, a kip swings
// the hips towards and away from the lens, which shows up as exactly that).

export const PULLUP_DEFAULTS = { minRange: 20, hysteresis: 10, tolFloor: 3, tolPct: 0.03, swayTol: 0.1, emitFinish: true };

export function createPullupTracker({ minVis = 0.55, lockSecs = 0.5, steadyPct = 0.12, topShare = 0.55, relockPct = 0.3, wristFollow = 0.15, noseFollow = 0.6, agree = 0.7, recentSecs = 0.6, checkBelow = 90, maxSpeed = 10, jumpSecs = 0.25 } = {}) {
  let win = [], bar = null, wristY = null, noseY = null, recent = [], noseT = null, jumpT = null, headOff = null;
  // What's followed up and down: the nose, or — filmed from behind, where the face can't be seen — the
  // shoulders. Chosen when the bar locks and kept for the set (rep 1's standard is in the same terms).
  const point = (f) => (bar && bar.src === 'shoulders' ? f.sh : f.nose);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

  function read(pose, vw, vh) {
    const seen = (i) => (pose[i]?.visibility ?? 0) >= minVis;
    const P = (i) => ({ x: pose[i].x * vw, y: pose[i].y * vh });
    const mid = (a, b) => (seen(a) && seen(b) ? { x: (P(a).x + P(b).x) / 2, y: (P(a).y + P(b).y) / 2 } : seen(a) ? P(a) : seen(b) ? P(b) : null);
    const ua = [[11, 13], [12, 14]].filter(([s, e]) => seen(s) && seen(e)).map(([s, e]) => dist(P(s), P(e)));
    const arm = [[11, 13, 15], [12, 14, 16]].filter((j) => j.every(seen)).map(([s, e, w]) => dist(P(s), P(e)) + dist(P(e), P(w)));
    const sh = mid(11, 12), hip = mid(23, 24);
    return {
      // One hand at the bar is enough (an angle, the frame's edge or something in the way can hide the other).
      wrists: mid(15, 16),
      nose: seen(0) ? P(0) : null,
      sh, hip,
      ua: ua.length ? mean(ua) : NaN,
      arm: arm.length ? mean(arm) : NaN,
      torso: [11, 12, 23, 24].every(seen) ? dist(sh, hip) : NaN,
    };
  }

  function measure(f, t) {
    // Something in the way (a fan, a pillar, another person) or the head at the picture's edge can pull the
    // model's head point far off. A jump faster than a body moves (maxSpeed upper arms a second) is ignored;
    // if it stays there (jumpSecs) it's real and is followed.
    const step = noseT == null ? Infinity : maxSpeed * bar.upperArm * Math.max(t - noseT, 1 / 30);
    const fits = (q) => q && (noseY == null || Math.abs(q.y - noseY) <= step);
    let pt = point(f);
    let snap = false;
    if (pt && !fits(pt)) { if (jumpT == null) jumpT = t; if (t - jumpT < jumpSecs) pt = null; }
    if (pt) { snap = jumpT != null; jumpT = null; } // a jump that held: follow it at once
    // The head and shoulders move together: while both are clear, how far the head sits above the shoulders
    // is learned, and when the head isn't (hidden, junk) it's placed that far above the shoulders.
    if (bar.src === 'nose' && pt && f.sh) headOff = headOff == null ? pt.y - f.sh.y : headOff + 0.1 * (pt.y - f.sh.y - headOff);
    if (!pt && bar.src === 'nose' && headOff != null && f.sh) { const q = { x: f.sh.x, y: f.sh.y + headOff }; if (fits(q)) pt = q; }
    if (pt) { noseY = noseY == null || snap ? pt.y : noseY + noseFollow * (pt.y - noseY); noseT = t; }
    const ok = !!pt;
    const value = ok ? ((noseY - bar.y) / bar.upperArm) * 100 : NaN;
    const sway = Number.isFinite(bar.torso) && Number.isFinite(f.torso) ? [(f.hip.x - bar.x) / bar.torso, f.torso / bar.torso] : null;
    return { barLocked: true, justLocked: false, ok, value, sway, nose: pt ? { x: pt.x, y: noseY } : null, src: bar.src };
  }

  /**
   * One frame. Returns { barLocked, justLocked, justUnlocked, ok, value, sway, nose, why }.
   * `why` (bar not locked) is 'hands' (can't see either), 'reach' (hands not
   * up at the bar), 'steady' (hands still moving) or 'moved' (they left the bar).
   */
  function track(pose, vw, vh, t) {
    const f = read(pose, vw, vh);
    if (!bar) {
      if (!f.wrists) { win = []; return { barLocked: false, why: 'hands' }; }
      if (f.wrists.y > topShare * vh || (f.sh && f.wrists.y > f.sh.y)) { win = []; return { barLocked: false, why: 'reach' }; }
      win.push({ t, ...f });
      while (win.length && t - win[0].t > lockSecs + 0.2) win.shift();
      const arms = win.map((w) => w.arm).filter(Number.isFinite);
      const limit = steadyPct * (arms.length ? median(arms) : 0.3 * vh);
      // Hands still: most of the window's readings (agree) within the limit of their median. The pose model's
      // wrists can jump a lot on single frames (hands at the frame's edge, behind the head, half hidden), so
      // one wild frame mustn't stop the bar locking — and the bar is the median, not swayed by it.
      const ys0 = win.map((w) => w.wrists.y), xs0 = win.map((w) => w.wrists.x), my = median(ys0), mx = median(xs0);
      const inl = win.filter((w) => Math.abs(w.wrists.y - my) <= limit && Math.abs(w.wrists.x - mx) <= limit);
      if (inl.length < agree * win.length) { win = win.slice(-Math.ceil(win.length / 2)); return { barLocked: false, why: 'steady' }; }
      const ys = inl.map((w) => w.wrists.y), xs = inl.map((w) => w.wrists.x);
      const uas = win.map((w) => w.ua).filter(Number.isFinite);
      if (t - win[0].t < lockSecs || !uas.length || !arms.length) return { barLocked: false, why: 'steady' };
      const torsos = win.map((w) => w.torso).filter(Number.isFinite);
      const faceSeen = win.filter((w) => w.nose).length / win.length;
      bar = { y: median(ys), x: median(xs), upperArm: median(uas), arm: median(arms), torso: torsos.length ? median(torsos) : NaN, src: faceSeen >= 0.6 ? 'nose' : 'shoulders' };
      wristY = bar.y; noseY = null; noseT = null; jumpT = null; headOff = null; win = []; recent = [];
      return { ...measure(f, t), justLocked: true };
    }
    const m = measure(f, t);
    // Near the top of a rep the hands are often behind the head or out of the picture (filmed from behind or
    // at an angle), so the model's wrists there mean nothing: the hands are only checked with the head down
    // in the hang (or lost) — which is also where anyone letting go of the bar ends up.
    const low = !Number.isFinite(m.value) || m.value >= checkBelow;
    if (!low) recent = [];
    if (f.wrists && low) {
      wristY += wristFollow * (f.wrists.y - wristY);
      // The hands left the bar: the median of the last recentSecs of readings moved (one wild frame can't).
      recent.push({ t, y: f.wrists.y });
      while (recent.length && t - recent[0].t > recentSecs) recent.shift();
      if (recent.length >= 4 && Math.abs(median(recent.map((q) => q.y)) - bar.y) > relockPct * bar.arm) { bar = null; win = []; recent = []; return { barLocked: false, justUnlocked: true, why: 'moved' }; }
    }
    return m;
  }

  return {
    track,
    /** Image y (pixels) of a height value: fixed while the bar stays locked. */
    lineY(value) { return bar ? bar.y + (value * bar.upperArm) / 100 : NaN; },
    get bar() { return bar ? { ...bar } : null; },
    get locked() { return !!bar; },
    reset() { win = []; bar = null; wristY = null; noseY = null; recent = []; noseT = null; jumpT = null; headOff = null; },
  };
}

// ── Rows and presses from any camera angle ──────────────────────────────
/**
 * Rep counter settings for arm reach (%, see armExtension): a full row
 * covers ~60 points, so anything over 15 is a rep — a partial one is judged
 * short against rep 1, never silently ignored (the curl's 40 is in degrees).
 */
export const REACH_DEFAULTS = { minRange: 15, hysteresis: 8 };

/**
 * How far the arms reach: shoulder→wrist distance ÷ (upper arm + forearm),
 * from the pose model's 3D joints (world landmarks, metres). 1 = arm
 * straight, smaller as you pull the hands in. A flat picture loses movement
 * towards or away from the lens — filmed from the front or at an angle, a
 * row's hands barely move up the screen — but the 3D distance still shrinks,
 * so this reads the same from the side, the front or anywhere between.
 * Segment lengths come from the same frame, so no calibration is needed.
 * Both arms count, weighted by how clearly each is seen. Without 3D joints
 * it falls back to the 2D picture (vw / vh keep pixels square).
 *   pose: 33 landmarks { x, y, visibility } (0–1); world: 33 { x, y, z } (m) or null
 * Returns { ok, ratio, sides, threeD }.
 */
export function armExtension(pose, world, { minVis = 0.5, vw = 1, vh = 1 } = {}) {
  const has3D = Array.isArray(world) && world.length > 16 && world[11] && Number.isFinite(world[11].z);
  const dist = (a, b) => (has3D
    ? Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y, world[a].z - world[b].z)
    : Math.hypot((pose[a].x - pose[b].x) * vw, (pose[a].y - pose[b].y) * vh));
  let wsum = 0, rsum = 0, sides = 0;
  for (const [s, e, w] of [[11, 13, 15], [12, 14, 16]]) {
    const vis = Math.min(pose[s]?.visibility ?? 0, pose[w]?.visibility ?? 0);
    if (vis < minVis) continue;
    const arm = dist(s, e) + dist(e, w);
    if (!(arm > 0)) continue;
    const r = Math.min(1, dist(s, w) / arm);
    wsum += vis; rsum += vis * r; sides++;
  }
  return sides ? { ok: true, ratio: rsum / wsum, sides, threeD: has3D } : { ok: false, ratio: NaN, sides: 0, threeD: has3D };
}
