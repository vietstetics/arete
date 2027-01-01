// One set of one lift, frame by frame, exactly as the camera page runs it (and as
// scripts/evaluate-trackers.mjs replays recorded clips through it, so what is measured on clips is
// what happens live).
//
// Lifts done with arms or legs are followed one side at a time: a tracker and a rep counter for the
// left side and another for the right, each with its own standard (its own rep 1). That counts every
// way people do them: one arm (the resting arm never moves through a rep), alternating arms (each
// arm's reps on its own), and both together (the two sides' reps happen at the same moment and are
// merged into one). Following one side at a time, never switching between them, is what keeps the
// resting arm's reading from ever being mistaken for a rep, and the moving arm's reps from being lost
// when the tracker had picked the other one. Lifts measured on the whole body (pull-up, calf raise)
// or both limbs at once (fly, hip abduction / adduction) have a single tracker.
//
// Counting starts with the first frame: someone who starts lifting the moment the camera finds them
// still gets rep 1. Lifts that must first decide something from the set's first moments (which way the
// phone looks for a press or row, the body's size in the picture for a pull-up) keep those frames
// (WARM_SECS at most) and, once it is decided, read them again on it, so nothing before is lost.
//
//   const s = createLiftSession('curl');
//   const out = s.push(t, poses, worlds, vw, vh, hands);
//   out.events: { type: 'standard' | 'rep' | 'update' | 'settled' | 'restandard' | 'rejudged' | 'restart', rep?, ... }
//     standard: the set's first standard (merged: true when its rep was already shown, given by the other side);
//     update: a rep both sides did, judged again with the other side's view of it (or a rep given while held
//       part way that went on to its finish);
//     restandard / rejudged: reps judged again ({ changed, counted }: their numbers);
//     restart: the count started again ({ why: 'switched' | 'remeasured' }).
//   s.reps / s.summary() / s.standard / s.relock() / s.override(n, result), like a rep counter.
//   s.diagnostics(): each side's rep lifecycle (state, cycle, armed / locked, where it rearms, the last
//     decisions and transitions with their times) and the session's own decisions (reps shown, merged, refused).
//
// The count shown is the number of shown reps judged 'counted' (summary): one place, never an increment.
// Each shown rep has an id unique in the set (rep.id) and the side cycles it came from (rep.cycles): one
// concentric gives one shown rep, and a side's rep already shown is never shown again.

import { LIFTS, createLiftTracker, VIEW_MIN, VIEW_ADVICE } from './liftTrackers.js';
import { assessView, framingKey } from './cameraView.js';
import { pressSample, pressTrace, pressView, visiblePressTravel } from './pressGeometry.js';
import { createRepCounter } from './repEngine.js';
import { createLifterGuard } from './lifterGuard.js';

const RANK = { counted: 2, short: 1, unclear: 0 };
// Seconds of frames kept while a side's set-up decision is pending (they take about 1 s from the lifter
// first being seen; longer only if the lifter isn't found at first, and then there was nothing to read).
const WARM_SECS = 3;
// Seconds of the set's frames kept to read it again on a decision made part way through (a new measure, a new
// lifter): longer than any set; and how many times one set may be re-read (each re-read is from its start).
const HISTORY_SECS = 180, MAX_REBUILDS = 3;
const KEYS = ['result', 'isStandard', 'bottom', 'top', 'startT', 'liftT', 'topT', 'shortStart', 'shortFinish'];

/**
 * Two sides' reps are one rep done with both: their lifts overlap in time (or peak together). slack (s):
 * for lifts where both sides are tied together (one bar, one machine), any two sides' reps within this
 * of each other are the same rep (a side tracked badly can split a rep, or place it a little early).
 */
export function sameRep(a, b, slack = 0) {
  const a0 = a.liftT ?? a.startT, b0 = b.liftT ?? b.startT;
  if (Math.abs(a.topT - b.topT) <= 0.35) return true;
  if (slack > 0 && Math.min(a.topT, b.topT) + slack >= Math.max(a0, b0)) return true;
  const len = Math.min(a.topT - a0, b.topT - b0), ov = Math.min(a.topT, b.topT) - Math.max(a0, b0);
  return len > 0 && ov / len >= 0.4;
}

export function createLiftSession(lift, { tolPct = 0.2, early = true, lockAfter = 2, traceSecs = 120, linkedBar = false, rowArm = null, busyGym = false } = {}) {
  const def = LIFTS[lift];
  if (!def) throw new Error(`Unknown lift: ${lift}`);
  const tied = def.both === true || (lift === 'triceps' && linkedBar);
  // A chest-supported single-arm row can have the free hand on a phone or
  // handle. Its palm size and motion must not contribute to the working arm.
  const singleRow = lift === 'row' && (rowArm === 'L' || rowArm === 'R');
  const sides = singleRow ? [rowArm] : def.both === 'pair' ? [null] : ['L', 'R'];
  // One-arm lifts done alternately, filmed side-on: the far arm is often scored as hidden. Its reading
  // is still taken while the near arm rests (a copy of the near arm can't rest while it moves).
  const make = (side, preset = null) => createLiftTracker(lift, {
    ...(side ? { side, otherRest: tied ? 0 : 25 } : {}),
    preset: singleRow ? { ...preset, mode: 'joints' } : preset,
    supportedRow: singleRow || (linkedBar && lift === 'row'),
    singleRow,
    linkedMachine: linkedBar && ['legCurl','shoulderPress','pulldown','hipThrust'].includes(lift),
  });
  let chans, merged, std, lastSide, locked, act, inputs, history, rebuilds, lastOkT = -Infinity;
  // Session decisions (shown, merged, refused), with times; rep ids never repeat within the session.
  let seq = 0, decisions = [], nowT = NaN;
  const decide = (kind, reason, extra = {}) => { decisions.push({ t: nowT, kind, reason, ...extra }); if (decisions.length > 300) decisions.shift(); };
  function reset() {
    chans = sides.map((side) => { const tr = make(side); return { side, tr, warm: tr.warming, rc: null, minRange: null, trace: [], m: null }; });
    merged = []; std = null; lastSide = null; locked = false; act = null; inputs = []; history = []; rebuilds = 0;
  }
  reset();
  const counterFor = (c) => {
    const w = c.tr.counter;
    c.rc = createRepCounter({ minRange: w.minRange, hysteresis: w.hysteresis, tolFloor: w.hysteresis / 2, tolPct, early });
    c.minRange = w.minRange;
  };
  for (const c of chans) counterFor(c);

  // A merged rep: what the page shows. It mirrors the side's rep that judged it best (a rep seen by
  // both sides counts if either side saw it whole).
  function sync(view) {
    const best = view.parts.slice().sort((a, b) => RANK[b.rep.result] - RANK[a.rep.result])[0];
    view.src = best.rep;
    for (const k of KEYS) view[k] = best.rep[k];
    view.side = best.side;
    view.both = new Set(view.parts.map((p) => p.side)).size > 1;
    if (linkedBar && lift === 'hipThrust') {
      // A later adjustment while holding the bench up can exceed the
      // original lockout. End at the first sustained high plateau.
      if (view.topT - view.liftT > 0.5) {
        const trace = chans[0].trace.filter(p => p.t >= view.liftT && p.t <= view.topT);
        const threshold = -(view.top + 0.2*(view.bottom-view.top))*def.per;
        for (let i = 1; i+1 < trace.length; i++) {
          const p = trace[i];
          if (!(p.y > threshold && p.y >= trace[i-1].y && p.y >= trace[i+1].y)) continue;
          const hold = trace.slice(i).filter(q => q.t-p.t <= 0.4);
          if (hold.at(-1).t-p.t >= 0.33 && hold.every(q => q.y >= threshold && q.y <= p.y+0.04)) {
            view.topT = p.t;
            break;
          }
        }
      }
      // After a long rest a lift to release the catch can look like a rep.
      // Let the lifter confirm it instead of silently adding it to the set.
      const prior = merged.slice(0,view.n-1).filter(r => r.result === 'counted' || r.reviewRack).slice(-5);
      if (!view.reviewed && prior.length >= 3 && view.result === 'counted') {
        const periods = prior.slice(1).map((r,i) => r.liftT-prior[i].liftT).sort((a,b) => a-b);
        const gap = view.liftT-prior.at(-1).topT;
        if (gap > Math.max(2,2*periods[periods.length >> 1])) {
          view.reviewRack = true;
          view.result = 'unclear';
        }
      }
    }
    return view;
  }
  const viewOf = (rep) => merged.find((v) => v.parts.some((p) => p.rep === rep));
  // Both sides tied together (a bar, a machine): a side's reps within half a second of the other side's
  // are the same rep. Sides that move on their own (one arm, alternate arms): only reps that overlap.
  const slack = tied ? 0.5 : 0;

  function onEvent(c, ev, events) {
    if (ev.type === 'finish') return;
    if (ev.type === 'settled') {
      const v = viewOf(ev.rep);
      if (!v) return;
      const before = v.result; sync(v);
      // Its top final now, the rep turns out to be the other side's rep shown just before or after it (one arm
      // read on both sides, each giving the rep before its top was known): one rep, shown once. Sides that move
      // on their own only (tied sides are merged on giving, with slack).
      const twin = sides.length > 1 && slack === 0 ? merged.slice(-4).find((w) => w !== v && !w.parts.some((p) => v.parts.some((q) => q.side === p.side))
        && w.parts.some((p) => v.parts.some((q) => sameRep(p.rep, q.rep, slack)))) : null;
      if (twin) {
        const [keep, gone] = twin.n < v.n ? [twin, v] : [v, twin];
        keep.parts.push(...gone.parts); keep.cycles.push(...gone.cycles);
        merged.splice(merged.indexOf(gone), 1);
        merged.forEach((w, i) => { w.n = i + 1; });
        const was = keep.result; sync(keep);
        decide('merged', `${gone.id} and ${keep.id}: one rep read on both sides (found once its top was final)`, { id: keep.id });
        events.push({ type: 'update', rep: keep, removed: gone.id, ...(keep.result !== was ? { changed: true } : {}) });
        return;
      }
      events.push({ type: 'settled', rep: v, ...(v.result !== before ? { changed: true } : {}) });
      return;
    }
    // A rep given while held part way, judged again as the lift went on: the same shown rep, never a new one.
    if (ev.type === 'rejudge') {
      const v = viewOf(ev.rep);
      if (v) { const before = v.result; sync(v); if (v.result !== before) { decide('rejudged', `rep ${v.n}: ${before} → ${v.result} (the lift went on)`, { id: v.id }); events.push({ type: 'update', rep: v }); } }
      return;
    }
    const rep = ev.rep;
    if (!rep) return;
    // One concentric, one shown rep: a side's rep that is already shown is never shown again.
    if (viewOf(rep)) { decide('refused', `side ${c.side ?? '-'} cycle ${rep.cycle}: already shown`, { id: viewOf(rep).id }); return; }
    // The other side's rep at the same time: one rep, done with both.
    // A side's unclear rep (it lost the hand part way) on a tied lift has its top placed less surely: a top
    // within twice the slack of the other side's top is the same rep.
    const near = (a) => sameRep(a, rep, slack) || (slack > 0 && (a.result === 'unclear' || rep.result === 'unclear') && Math.abs(a.topT - rep.topT) <= 2 * slack);
    const twin = sides.length > 1 ? merged.slice(-3).reverse().find((v) => v.parts.some((p) => p.side !== c.side && near(p.rep)) && (slack > 0 || !v.parts.some((p) => p.side === c.side))) : null;
    if (twin) {
      twin.parts.push({ side: c.side, rep });
      twin.cycles.push({ side: c.side, cycle: rep.cycle ?? null });
      decide('merged', `side ${c.side} cycle ${rep.cycle}: the same rep as ${twin.id} (both sides at once)`, { id: twin.id });
      const before = twin.result; sync(twin);
      // The set's first standard, set by a rep the other side had already given (it saw it only in part):
      // the page is still told, on that rep.
      if (ev.type === 'standard' && !std) { std = { side: c.side }; events.push({ type: 'standard', standard: ev.standard, rep: twin, merged: true }); }
      else if (twin.result !== before) events.push({ type: 'update', rep: twin });
    } else {
      const v = sync({ n: merged.length + 1, id: `rep-${++seq}`, cycles: [{ side: c.side, cycle: rep.cycle ?? null }], parts: [{ side: c.side, rep }] });
      merged.push(v);
      decide(v.result === 'counted' ? 'counted' : v.result, `side ${c.side ?? '-'} cycle ${rep.cycle}: shown as rep ${v.n}`, { id: v.id, n: v.n });
      lastSide = c.side;
      if (ev.type === 'standard' && !std) { std = { side: c.side }; events.push({ type: 'standard', standard: ev.standard, rep: v }); }
      else events.push({ type: 'rep', rep: v });
    }
    // The side learnt its standard again (rep 1 was the odd one out), or set it and judged the reps
    // before it the camera had partly lost (rejudged): its reps were judged again.
    if (ev.restandard || ev.rejudged) {
      const changed = [];
      for (const v of merged) { const before = v.result; sync(v); if (v.result !== before) changed.push(v.n); }
      const counted = changed.filter((n) => merged[n - 1].result === 'counted');
      if (ev.restandard) events.push({ type: 'restandard', standard: ev.restandard.standard, side: c.side, changed, counted });
      else if (changed.length) events.push({ type: 'rejudged', side: c.side, changed, counted });
    }
  }

  // One frame's reading of one side into its rep counter.
  function feed(c, t, m, events) {
    const press = lift === 'press' && c.tr.mode === 'joints';
    const wrist = (singleRow || press) && m.lm?.[c.side === 'L' ? 15 : 16];
    c.trace.push({ t, y: m.ok ? m.path : NaN, view: m.ok ? m.view ?? NaN : NaN,
      cropped: !!wrist && (wrist.x < 0 || wrist.x > 1 || wrist.y < 0 || wrist.y > 1),
      framing: m.ok ? m.f?.framing : null, src: m.ok ? m.src || 'primary' : null,
      ...(press ? { press: pressSample(m, c.side) } : {}) });
    while (c.trace.length > 2 && t - c.trace[0].t > traceSecs) c.trace.shift();
    const ev = c.rc.push(t, m.ok ? m.value : NaN, m.ok);
    if (ev) onEvent(c, ev, events);
  }

  let guard = createLifterGuard(lift, { busyGym }), closeUp = false;
  // Apply interruptions on replay too. A warm-up or a change of measure
  // must never join the start of one person's rep to someone else's finish.
  function readFrame(c, q) {
    if (q.interrupt) { c.rc.interrupt(); c.tr.interrupt(); }
    return c.tr.push(q.t, q.poses, q.worlds, q.vw, q.vh, q.hands, q.scene);
  }
  function push(t, poses, worlds, vw, vh, hands = null) {
    nowT = t;
    // In a hand close-up the body detector can be seeing the gym behind
    // the hand. Let the hand tracker follow its own anchor in that mode.
    if (def.handPath && !busyGym && !linkedBar && !chans[0].tr.mode && !merged.length) {
      closeUp ||= poses.some(p => Math.abs(p[11].x - p[12].x) > 0.2 &&
        [11, 12].some(i => p[i].x < 0.05 || p[i].x > 0.95));
    }
    const byHand = !busyGym && def.handPath && (chans[0].tr.mode === 'hand' || (closeUp && !merged.length && hands?.length));
    const placement = byHand ? { index: 0 } : guard.push(t, poses, vw, vh, !!std);
    const { index, interrupt } = placement;
    const scene = poses;
    if (index < 0) {
      if (poses.length || placement.paused) hands = null;
      poses = []; worlds = [];
    } else if (!byHand && poses.length > 1) {
      poses = [poses[index]]; worlds = [worlds?.[index]];
    }
    // Discard setup motion from calibration as well as the rep curve.
    if (interrupt && !merged.length) {
      reset();
      for (const c of chans) counterFor(c);
    }
    const frame = { t, poses, worlds, vw, vh, hands, interrupt, scene: index < 0 ? [] : scene };
    const result = advance(frame);
    if (placement.message) result.positionMessage = placement.message;
    if (placement.resumed) result.resumed = true;
    return result;
  }
  function advance(frame) {
    const events = [], { t } = frame;
    if (chans.some((c) => c.warm)) { inputs.push(frame); while (inputs.length > 1 && t - inputs[0].t > WARM_SECS) inputs.shift(); }
    else if (inputs.length) inputs = [];
    // The whole set's frames (up to HISTORY_SECS): a decision made later in the set is read back over it.
    history.push(frame); while (history.length > 1 && t - history[0].t > HISTORY_SECS) history.shift();
    let restart = null;
    for (const c of chans) {
      c.m = readFrame(c, frame);
      if (c.m.ok) lastOkT = t;
      if (c.m.switched) restart = 'switched';
      else if (c.tr.counter.minRange !== c.minRange) restart = restart || 'remeasured';
    }
    if (!restart && lift === 'press' && !merged.length &&
        chans.some(c => c.tr.mode === 'palm' && visiblePressTravel(c, t))) restart = 'jointTravel';
    if (restart && rebuilds < MAX_REBUILDS) return rebuild(restart, t);
    if (restart) {
      // Re-read too often already (never seen on real sets): what was counted can't be judged on the new
      // reading, so the count starts again, as it did before re-reading existed.
      const had = merged.length > 0;
      for (const c of chans) { counterFor(c); c.trace = []; }
      merged = []; std = null; lastSide = null;
      decide('restart', restart === 'switched' ? 'someone else turned out to be the lifter: the count started again' : 'the measure changed: the count started again');
      if (had) events.push({ type: 'restart', why: restart });
    }
    step(t, events);
    return out(events);
  }

  /**
   * A set-up decision changed part way through the set: someone else turned out to be the lifter, or the
   * measure changed (the elbow went out of view, so it's the hand now). The reps counted so far were read on
   * the old decision, so they're read again, from the set's frames, on the new one: from the set's start for a
   * new measure, from when the lifter was first seen for a new lifter. Nothing the lifter did is thrown away
   * (it used to be: the count started again, and reps 1, 2 and sometimes 3 were lost). The page is told with
   * { type: 'restart', why, rebuilt: true }, then the re-read reps as usual ('standard', 'rep', 'settled', …).
   */
  function rebuild(why, t) {
    rebuilds++;
    const events = [];
    const presets = chans.map((c) => c.tr.calibration);
    // A new lifter: their own frames only (before they were first seen, someone else was followed).
    const since = why === 'switched' ? Math.min(...chans.map((c) => c.tr.lifterSince ?? Infinity)) : -Infinity;
    const frames = history.filter((q) => q.t >= since);
    const had = merged.length;
    merged = []; std = null; lastSide = null; locked = false; act = null; inputs = [];
    chans.forEach((c, i) => {
      // The measure (and, for a new lifter, who it is) stays as decided; anything decided from the set's first
      // moments is decided again from the frames read (presses and rows: a fresh palm reference).
      const p = presets[i];
      c.pressStart = null;
      c.tr = make(c.side, { hand: p.hand, sh: p.sh, lifter: why === 'switched' ? p.lifter : null,
        ...(why === 'jointTravel' ? { mode: 'joints' } : {}),
        ...(c.tr.warming ? {} : { scaleRef: p.scaleRef }) });

      c.warm = c.tr.warming && !c.tr.ready;
      counterFor(c); c.trace = [];
    });
    decide('rebuilt', why === 'switched'
      ? `someone else turned out to be the lifter: the set was read again from ${frames.length ? frames[0].t.toFixed(2) : t.toFixed(2)} s on them`
      : 'the measure changed: the set was read again from its start on the new measure', { frames: frames.length, had });
    events.push({ type: 'restart', why, rebuilt: true, had });
    for (const q of frames) {
      nowT = q.t;
      if (chans.some((c) => c.warm)) { inputs.push(q); while (inputs.length > 1 && q.t - inputs[0].t > WARM_SECS) inputs.shift(); }
      else if (inputs.length) inputs = [];
      for (const c of chans) c.m = readFrame(c, q);
      // A further change while re-reading: counted from here on that one (rare: a lifter found again while the
      // measure is re-read). The reps before stay as read.
      for (const c of chans) if (c.tr.counter.minRange !== c.minRange) { counterFor(c); c.trace = []; }
      step(q.t, events);
    }
    nowT = t;
    return out(events);
  }

  // One frame, after every side's tracker has read it: each side's counter, then the lock on the measure.
  function step(t, events) {
    for (const c of chans) {
      if (c.warm && c.tr.ready) {
        // The side's set-up is decided: read the frames kept so far again on it (this one included), from
        // a fresh tracker and counter, so a rep begun before the decision is counted whole. Its counter
        // had nothing yet (no reading before the decision), so nothing shown is undone.
        c.warm = false;
        const cal = c.tr.calibration;
        c.tr = make(c.side, { mode: cal.mode, scaleRef: cal.scaleRef, palmRef: cal.palmRef, hand: cal.hand });
        counterFor(c); c.trace = [];
        for (const q of inputs) { c.m = readFrame(c, q); feed(c, q.t, c.m, events); }
        continue;
      }
      feed(c, t, c.m, events);
    }
    // Two full reps fix the measure (elbow or hand) for the rest of the set: walking off at the end
    // can't switch it. (Not after one: a movement while getting set can pass for rep 1.)
    if (!locked && merged.filter((v) => v.result === 'counted').length >= lockAfter) { locked = true; for (const c of chans) c.tr.lock(); }
  }

  // What the page is given for the frame just read.
  function out(events) {
    const poses = history.length ? history[history.length - 1].poses : [];
    act = active();
    const sc = shownChan(), lmc = chans.find((c) => c.m.lm);
    const ok = chans.some((c) => c.m.ok);
    // Nothing read this frame: why (the side lifting now, else any side that says), and for how long nothing has been.
    const miss = ok ? null : (act && act.m.why ? act.m : chans.map((c) => c.m).find((m) => m.why) || null);
    return {
      events, ok,
      why: miss ? miss.why : null, part: miss ? miss.part || null : null,
      lostFor: ok ? 0 : Number.isFinite(lastOkT) ? nowT - lastOkT : Infinity,
      // Where this frame's reading came from on the side lifting now: 'primary' (the lift's own joints), a secondary
      // ('wrist': placed from the forearm; 'elbow'), 'hand' (measured by the hand), or null.
      src: act && act.m.ok ? act.m.src || 'primary' : null,

      // The reading and the standard to show (always the same side's), and the side lifting now with its
      // moving point (for the live speed line: a change of side is a new line, never a jump).
      value: sc && sc.m && sc.m.ok ? sc.m.value : NaN, standard: sc ? sc.rc.standard : null,
      side: act ? act.side : null, path: act && act.m.ok ? act.m.path : NaN,
      // The lifter's landmarks, to draw. Measured by the hand (filmed close), no body is followed: the
      // biggest one in the picture is drawn.
      lm: lmc ? lmc.m.lm : chans.some((c) => c.tr.mode === 'hand') ? biggest(poses) : null,
      world: lmc ? lmc.m.world || null : null,
      blocked: chans.some((c) => c.m.blocked), chans,
    };
  }
  function biggest(poses) {
    let best = null, bs = -1;
    for (const p of poses || []) {
      if (!p || p.length < 25) continue;
      const s = Math.hypot(p[11].x - p[23].x, p[11].y - p[23].y) + Math.hypot(p[12].x - p[24].x, p[12].y - p[24].y);
      if (s > bs) { bs = s; best = p; }
    }
    return best;
  }

  // The side doing the lifting now: the one furthest from its start along its own standard; before any
  // standard, the side of the last rep, else whichever side is seen. Sides moving together (both arms on
  // one bar) swap the lead back and forth by a hair: the side followed so far is kept unless another is
  // clearly (15% of a rep) further along.
  function active() {
    let best = null, bp = -Infinity, keep = -Infinity;
    for (const c of chans) {
      const st = c.rc.standard;
      if (!c.m || !c.m.ok || !st || !(st.start - st.finish > 0)) continue;
      const p = (st.start - c.m.value) / (st.start - st.finish);
      if (c === act) keep = p;
      if (p > bp) { bp = p; best = c; }
    }
    if (best && act && best !== act && bp - keep < 0.15) best = act;
    return best || chans.find((c) => c.side === lastSide && c.m && c.m.ok) || chans.find((c) => c.m && c.m.ok) || null;
  }
  // The side whose reading and standard are shown: the side lifting now if it has a standard, else the
  // side that set the first standard (a side lifting its own first rep has nothing to be measured against).
  function shownChan() {
    if (act && act.rc.standard) return act;
    return chans.find((c) => std && c.side === std.side && c.rc.standard) || chans.find((c) => c.rc.standard) || act;
  }

  return {
    def,
    push,
    /** The first side's tracker: the lift's unit, measure (joints / palm / hand) and formatting. */
    get tracker() { return chans[0].tr; },
    /** Does any side need the hand model's landmarks (measured by the hand, or might be)? */
    get needsHands() { return !!def.handPath || chans.some((c) => c.tr.mode !== 'joints'); },
    get sides() { return sides; },
    get reps() { return merged.slice(); },
    summary() {
      return {
        counted: merged.filter((r) => r.result === 'counted').length,
        short: merged.filter((r) => r.result === 'short').length,
        unclear: merged.filter((r) => r.result === 'unclear').length,
      };
    },
    /** The standard of the side lifting now (for the meter and the range shown), with its tolerance. */
    get standard() { const c = shownChan(); return c ? c.rc.standard : null; },
    /** Each side's standard: { L, R } (or { null } for one tracker). */
    get standards() { return Object.fromEntries(chans.map((c) => [c.side, c.rc.standard])); },
    /**
     * Was the phone where this rep's speed can be read? The median view score (liftTrackers.viewScore) over
     * the lift: { score, ok, advice } — ok false: the phone saw the lift's plane edge-on or nearly (speed off
     * by tens of per cent there), null score: the shoulders and hips weren't seen to tell. advice: where the
     * phone should stand, in words.
     */
    viewCheck(rep, velocity = rep?.vel) {
      const c = chans.find((x) => x.side === (rep && rep.side !== undefined ? rep.side : null)) || chans[0];
      if ((singleRow || lift === 'press') && rep && c.trace.some(q => q.cropped && q.t >= rep.startT && q.t <= rep.topT)) {
        return { ok: false, score: null, reason: 'cropped', advice: 'far enough back to see the working wrist' };
      }
      const start = velocity?.start ?? rep?.liftT ?? rep?.startT ?? c.trace[0]?.t;
      const end = velocity?.end ?? rep?.topT ?? c.trace.at(-1)?.t;
      const view = assessView(c.trace, start, end, VIEW_MIN, VIEW_ADVICE[def.plane]);
      if (lift !== 'press' || c.tr.mode !== 'joints') return view;
      return pressView(c.trace, start, end, view, VIEW_MIN, rep);
    },
    framingKey() {
      const first = merged[0]?.startT, last = merged.at(-1)?.topT;
      return framingKey(chans[0].trace.filter(q => q.t >= first && q.t <= last).map(q => q.framing));
    },
    /**
     * Where a rep's lift was read from: the share of its frames from the lift's own joints and from each secondary
     * ({ primary, wrist, elbow, hand, missing }, shares of the frames from leaving the start to the top).
     */
    sourcesOf(rep, velocity = rep?.vel) {
      const c = chans.find((x) => x.side === (rep && rep.side !== undefined ? rep.side : null)) || chans[0];
      const t0 = velocity?.start ?? rep?.liftT ?? rep?.startT ?? -Infinity, t1 = velocity?.end ?? rep?.topT ?? Infinity;
      const w = c.trace.filter((q) => q.t >= t0 && q.t <= t1), out = {};
      for (const q of w) { const k = q.src || 'missing'; out[k] = (out[k] || 0) + 1; }
      for (const k in out) out[k] = Math.round((1000 * out[k]) / w.length) / 1000;
      return out;
    },
    /** The moving point's path of a rep's side, for its speed: [{ t, y, view, src }]. */

    traceOf(rep) {
      const c = chans.find(x => x.side === (rep?.side ?? null)) || chans[0];
      return lift === 'press' && c.tr.mode === 'joints' && rep ? pressTrace(c.trace, rep) : c.trace;
    },
    /** The reading now on the side shown (for the meter), on the same side as `standard`. */
    get current() { const c = shownChan(); return c && c.m && c.m.ok ? c.m.value : NaN; },
    relock() { for (const c of chans) c.rc.relock(); std = null; },
    override(n, result) {
      const v = merged.find((x) => x.n === n);
      if (!v) return null;
      for (const p of v.parts) p.rep.result = result;
      if (v.reviewRack) { v.reviewed = true; v.reviewRack = false; }
      v.result = result;
      return v;
    },
    /**
     * The rep lifecycle, for the diagnostics overlay: per side its state, cycle, armed / locked, where it rearms,
     * the reading now and how far along its standard that is, the standard's range (the ROM each rep is held
     * to), and its last decisions and transitions; plus the session's decisions. Read-only.
     */
    diagnostics() {
      return {
        lift, counted: merged.filter((r) => r.result === 'counted').length,
        sides: chans.map((c) => {
          const ph = c.rc.phase, st = c.rc.standard, v = c.m && c.m.ok ? c.m.value : NaN, log = c.rc.log;
          const span = st ? st.start - st.finish : NaN;
          return {
            side: c.side, state: ph.state, cycle: ph.cycle, armed: ph.armed, locked: ph.locked, emitted: ph.emitted, why: ph.why,
            rearmAt: ph.rearmAt, value: v, start: ph.peak, finish: ph.trough, standard: st, rom: span,
            progress: Number.isFinite(span) && span > 0 && Number.isFinite(v) ? (st.start - v) / span : NaN,
            transitions: log.transitions.slice(-12), decisions: log.decisions.slice(-12),
          };
        }),
        decisions: decisions.slice(-20),
        reps: merged.map((v) => ({ id: v.id, n: v.n, result: v.result, side: v.side, both: v.both, cycles: v.cycles.slice(), startT: v.startT, liftT: v.liftT, topT: v.topT })),
      };
    },
    /** Start the set again (new trackers too). */
    reset() { reset(); guard = createLifterGuard(lift, { busyGym }); closeUp = false; lastOkT = -Infinity; for (const c of chans) counterFor(c); decisions = []; },
  };
}
